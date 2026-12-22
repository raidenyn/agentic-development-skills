// A temp repo whose verify gate has two levels. Every command runs `check.sh <id>` in the git dir
// (outside the hashed tree), which logs what it was given to `tiers.log` and then sources `<id>.sh`
// when a test wrote one, so a test decides per command whether it fails, writes files or waits.
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { verifyRepo } from './verify.mts';
import type { VerifyRepo } from './verify.mts';

const CHECK_SH = `#!/bin/sh
G="$(dirname "$0")"
if [ -n "\${VERIFY_PENDING_FILES+set}" ]; then P="$(tr '\\n' ',' < "$VERIFY_PENDING_FILES")"; else P='<unset>'; fi
C="$(tr '\\n' ',' < "$VERIFY_CHANGED_FILES")"
printf '%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n' "$1" "$VERIFY_TRIGGER" "$P" "$C" "\${VERIFY_FILE-<unset>}" "\${VERIFY_PHASES_FILE-<unset>}" >> "$G/tiers.log"
[ ! -f "$G/$1.sh" ] || . "$G/$1.sh"
exit 0
`;

export interface TieredLogEntry {
  id: string;
  trigger: string;
  /** null: the variable was unset. */
  pending: string[] | null;
  changed: string[];
  file: string;
  phasesFile: string;
}

export interface TieredRepo extends VerifyRepo {
  /** The shell text `id` runs from now on; '' lets it pass. */
  on(id: string, shell: string): void;
  /** The commands started since the last call, sorted by id. */
  ran(): TieredLogEntry[];
  /** The ids of `ran()`. */
  ids(): string[];
  section: Record<string, any>;
  setSection(section: Record<string, any>): Promise<void>;
}

const list = (text: string): string[] => text.split(',').filter(Boolean);

/** `lint` and `unit` at turn-end; `build`, and `integration` after it, at task-end; base is `main`. */
export async function tieredRepo(files: Record<string, string> = { 'src/a.js': 'a\n' }): Promise<TieredRepo> {
  const base = await verifyRepo({ files });
  const script = join(base.gitDir, 'check.sh');
  writeFileSync(script, CHECK_SH);
  chmodSync(script, 0o755);
  const command = (id: string) => ({ id, command: ['sh', script, id] });
  const section = {
    base: 'main',
    gates: {
      'turn-end': { timeoutSeconds: 60, commands: [command('lint'), command('unit')] },
      'task-end': {
        timeoutSeconds: 120,
        commands: [command('build'), { ...command('integration'), dependsOn: ['build'] }],
      },
    },
  };
  const setSection = async (value: Record<string, any>): Promise<void> => {
    const file = join(base.dir, '.agents/harness.json');
    const config = JSON.parse(readFileSync(file, 'utf8'));
    await base.write('.agents/harness.json', `${JSON.stringify({ ...config, 'verify-gate': value }, null, 2)}\n`);
  };
  await setSection(section);
  base.git('commit', '-q', '-am', 'tiers');
  base.git('checkout', '-q', '-b', 'work');
  const log = join(base.gitDir, 'tiers.log');
  const ran = (): TieredLogEntry[] => {
    if (!existsSync(log)) return [];
    const lines = readFileSync(log, 'utf8').split('\n').filter(Boolean);
    rmSync(log);
    return lines
      .map((line) => {
        const [id = '', trigger = '', pending = '', changed = '', file = '', phasesFile = ''] = line.split('\t');
        return {
          id,
          trigger,
          pending: pending === '<unset>' ? null : list(pending),
          changed: list(changed),
          file,
          phasesFile,
        };
      })
      .sort((a, b) => a.id.localeCompare(b.id));
  };
  return {
    ...base,
    section,
    setSection,
    on: (id, shell) => writeFileSync(join(base.gitDir, `${id}.sh`), `${shell}\n`),
    ran,
    ids: () => ran().map((e) => e.id),
  };
}
