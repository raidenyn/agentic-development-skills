// Shared set-up for the verify gate tests: a temp repo whose verify command is `verify.sh` in the
// git dir (outside the hashed tree). The script logs its handover env to `verify.log` and exits per
// control files, all in the git dir: `verify.exit` (exit code), `verify.out` (printed),
// `verify.sleep` (seconds), `verify.touch` (a repo-relative path the command writes).
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readHarnessConfig } from '../../modules/hook-runtime/api/lib/config.mts';
import { ASSETS } from './assets.mts';
import { sessionStateDir, toolStateDir } from '../../modules/hook-runtime/api/lib/state.mts';
import type { EventPayload, Handler, WorkerContext } from '../../modules/hook-runtime/api/lib/handler.types.mts';
import { HANG_GUARD_MS, directSpawn, runNode, guardDeadlines } from './process.mts';
import { tempDir, tempRepo, type TempDir, type TempRepo } from './temp.mts';

export const VERIFY_SH = `#!/bin/sh
G="$(dirname "$0")"
if [ -n "$VERIFY_CHANGED_FILES" ] && [ -f "$VERIFY_CHANGED_FILES" ]; then CH="$(tr '\\n' ',' < "$VERIFY_CHANGED_FILES")"; else CH="<none>"; fi
printf '%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n' "$VERIFY_TRIGGER" "\${VERIFY_FILE-<unset>}" "\${VERIFY_PHASES_FILE-<unset>}" "$VERIFY_BASE" "$VERIFY_CHANGED_FILES" "$CH" >> "$G/verify.log"
[ -f "$G/verify.out" ] && cat "$G/verify.out"
[ -f "$G/verify.touch" ] && date +%s%N > "$(cat "$G/verify.touch")"
[ -f "$G/verify.sleep" ] && sleep "$(cat "$G/verify.sleep")"
exit "$(cat "$G/verify.exit" 2>/dev/null || echo 0)"
`;

export interface VerifyLogEntry {
  trigger: string;
  file: string;
  phasesFile: string;
  base: string;
  changedPath: string;
  changed: string[] | null;
}

export interface VerifyRepoOptions {
  files?: Record<string, string>;
  config?: Record<string, unknown>;
  commit?: boolean;
  // false: an empty `.git/` folder and no git, for unit tests behind the fs git lookup.
  git?: boolean;
}

export interface VerifyRepo extends TempRepo {
  gitDir: string;
  script: string;
  toolDir: string;
  setExit(code: number): void;
  setOut(text: string): void;
  setSleep(s: number | string): void;
  setTouch(rel: string | null): void;
  fail(text?: string): void;
  pass(): void;
  log(): VerifyLogEntry[];
  setConfig(patch: Record<string, unknown>): Promise<void>;
  passRecord(): any;
  blocks(host?: string, session?: string): any;
}

export async function verifyRepo({
  files = {},
  config = {},
  commit = true,
  git = true,
}: VerifyRepoOptions = {}): Promise<VerifyRepo> {
  let base: TempDir;
  if (git) {
    base = await tempRepo({ files });
  } else {
    base = await tempDir({ git: true });
    for (const [rel, text] of Object.entries(files)) await base.write(rel, text);
  }
  const runGit = (...args: string[]): string => {
    if (!git) throw new Error('verifyRepo: this repo has no real git');
    return (base as TempRepo).git(...args);
  };
  const gitDir = git ? runGit('rev-parse', '--absolute-git-dir').trim() : realpathSync(join(base.dir, '.git'));
  const script = join(gitDir, 'verify.sh');
  writeFileSync(script, VERIFY_SH);
  chmodSync(script, 0o755);
  const section = { command: ['sh', script], base: 'main', ...config };
  await base.write('.agents/harness.json', `${JSON.stringify({ 'verify-gate': section }, null, 2)}\n`);
  guardDeadlines(base.dir);
  if (git && commit) {
    runGit('add', '-A');
    runGit('commit', '-q', '-m', 'config');
  }
  const ctl = (name: string): string => join(gitDir, name);
  return {
    ...(base as TempRepo),
    dir: base.dir,
    write: base.write,
    cleanup: base.cleanup,
    git: runGit,
    gitDir,
    script,
    toolDir: join(gitDir, 'agent-harness', 'verify-gate'),
    setExit: (code) => writeFileSync(ctl('verify.exit'), String(code)),
    setOut: (text) => writeFileSync(ctl('verify.out'), text),
    setSleep: (s) =>
      s === 0 || s === '0'
        ? rmSync(ctl('verify.sleep'), { force: true })
        : writeFileSync(ctl('verify.sleep'), String(s)),
    setTouch: (rel) =>
      rel ? writeFileSync(ctl('verify.touch'), join(base.dir, rel)) : rmSync(ctl('verify.touch'), { force: true }),
    fail: (text = 'E101 something broke\n') => {
      writeFileSync(ctl('verify.exit'), '1');
      writeFileSync(ctl('verify.out'), text);
    },
    pass: () => {
      writeFileSync(ctl('verify.exit'), '0');
      rmSync(ctl('verify.out'), { force: true });
    },
    log: () => {
      if (!existsSync(ctl('verify.log'))) return [];
      return readFileSync(ctl('verify.log'), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => {
          const [trigger, file, phasesFile, base, changedPath, changed] = l.split('\t');
          return {
            trigger: trigger ?? '',
            file: file ?? '',
            phasesFile: phasesFile ?? '',
            base: base ?? '',
            changedPath: changedPath ?? '',
            changed: changed === '<none>' || changed === undefined ? null : changed.split(',').filter(Boolean),
          };
        });
    },
    setConfig: async (patch) => {
      const cfg = readHarnessConfig(base.dir);
      cfg['verify-gate'] = { ...(cfg['verify-gate'] as Record<string, unknown> | undefined), ...patch };
      await base.write('.agents/harness.json', `${JSON.stringify(cfg, null, 2)}\n`);
    },
    passRecord: () => {
      const f = join(gitDir, 'agent-harness', 'verify-gate', 'pass.json');
      return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
    },
    blocks: (host = 'claude-code', session = 's1') => {
      const f = join(gitDir, 'agent-harness', 'verify-gate', 'sessions', `${host}-${session}`, 'blocks.json');
      return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
    },
  };
}

export interface FireOptions {
  agentId?: string;
  sessionId?: string;
  host?: string;
  budgetMs?: number;
  signal?: AbortSignal;
  spawn?: typeof directSpawn;
  lock?: object;
}

export interface FireResult {
  result: any;
  traced: unknown[];
  ctx: WorkerContext;
}

// Calls a handler in process with a worker-like context (directSpawn as `spawn`, no `lock`, so the
// gate falls back to the local gate lock).
export async function fire(
  handler: Pick<Handler, 'handle'>,
  r: { dir: string },
  event: EventPayload,
  {
    agentId = 'main',
    sessionId = 's1',
    host = 'claude-code',
    budgetMs = 60000,
    signal,
    spawn = directSpawn,
    lock,
  }: FireOptions = {},
): Promise<FireResult> {
  const traced: unknown[] = [];
  const ctx = {
    repoRoot: r.dir,
    host,
    sessionId,
    agentId,
    deadline: Date.now() + budgetMs,
    signal: signal ?? new AbortController().signal,
    stateDir: sessionStateDir({ repoRoot: r.dir, tool: 'verify-gate', host, sessionId, agentId }),
    config: (readHarnessConfig(r.dir)['verify-gate'] as Record<string, unknown> | undefined) ?? {},
    trace: (o: unknown) => traced.push(o),
    proof: async () => null,
    spawn,
    ...(lock ? { lock } : {}),
  } as unknown as WorkerContext;
  const result = await handler.handle(structuredClone(event), ctx);
  return { result, traced, ctx };
}

export function proofCtx(
  r: { dir: string },
  { budgetMs = HANG_GUARD_MS, host = 'claude-code', sessionId = 's1' } = {},
): WorkerContext {
  return {
    repoRoot: r.dir,
    host,
    sessionId,
    agentId: 'main',
    deadline: Date.now() + budgetMs,
    signal: new AbortController().signal,
    stateDir: sessionStateDir({ repoRoot: r.dir, tool: 'verify-gate', host, sessionId, agentId: 'main' }),
    config: (readHarnessConfig(r.dir)['verify-gate'] as Record<string, unknown> | undefined) ?? {},
    spawn: directSpawn,
  } as unknown as WorkerContext;
}

// Marks an agent as having edited, as the handler does, without an edit run.
export function markAgentEdited(
  r: { dir: string },
  { host = 'claude-code', sessionId = 's1', agentId = 'main' } = {},
): void {
  const dir = sessionStateDir({ repoRoot: r.dir, tool: 'verify-gate', host, sessionId, agentId });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'edited'), '');
}

export const edit = (files: string[], callId = 'c-edit'): EventPayload => ({
  type: 'tool.after',
  host: 'claude-code',
  tool: { name: 'Edit', kind: 'edit', input: {}, callId },
  files,
});
export const editBefore = (files: string[], callId = 'c-edit'): EventPayload => ({
  type: 'tool.before',
  host: 'claude-code',
  tool: { name: 'Edit', kind: 'edit', input: {}, callId },
  files,
});
export const shellBefore = (callId: string | undefined, command = 'sed -i'): EventPayload => ({
  type: 'tool.before',
  host: 'claude-code',
  tool: { name: 'Bash', kind: 'shell', input: { command }, callId },
  command,
});
export const shellAfter = (callId: string | undefined, command = 'sed -i'): EventPayload => ({
  type: 'tool.after',
  host: 'claude-code',
  tool: { name: 'Bash', kind: 'shell', input: { command }, callId },
  command,
});
export const turnEnd = (background = 0): EventPayload => ({ type: 'turn.end', host: 'claude-code', background });

// Installs hook-runtime and verify-gate through their CLIs and sets the verify command.
export async function installBoth(r: VerifyRepo): Promise<void> {
  const hr = await runNode(join(ASSETS.hookRuntime, 'cli.mjs'), ['install', '--repo', r.dir], { cwd: r.dir });
  if (hr.code !== 0) throw new Error(`hook-runtime install failed: ${hr.stderr}${hr.stdout}`);
  const vg = await runNode(join(ASSETS.verifyGate, 'cli.mjs'), ['install', '--repo', r.dir], { cwd: r.dir });
  if (vg.code !== 0) throw new Error(`verify-gate install failed: ${vg.stderr}${vg.stdout}`);
  await r.setConfig({ command: ['sh', r.script], base: 'main' });
}

export { toolStateDir };
