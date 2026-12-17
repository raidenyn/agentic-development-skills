// superspec-setup's onboard mode: the wording SKILL.md gives the agent, and its `# onboard:lifecycle`
// block run as the skill runs it, from inside a temp consumer repository.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { tempRepo } from '../../support/temp.mts';
import type { TempRepo } from '../../support/temp.mts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SKILL = join(ROOT, 'skills', 'superspec-setup', 'SKILL.md');
const skill = (): string => readFileSync(SKILL, 'utf8');

test('onboard names the recommended version, both scopes and the machine-wide skill folders', () => {
  const text = skill();
  assert.match(text, /2\.3\.0 or newer is recommended/);
  assert.match(text, /--scope global/);
  const find = text.split('\n').find((line) => line.includes('$(find '));
  assert.ok(find !== undefined, 'SKILL.md has the find line');
  assert.ok(find.includes('~/.claude/skills'), find);
  assert.ok(find.includes('~/.agents/skills'), find);
  assert.doesNotMatch(text, /2\.2\.0 is tested/);
  assert.doesNotMatch(text, /Run `openspec init` without `--scope project`/);
});

const CONFIG = 'openspec/config.yaml';
const ENTRY = 'openspec/schemas/superspec/entrypoints/apply-completed.md';
const BLOCK = `lifecycle:
  actions:
    superspec-apply-completed:
      title: Finish Superspec apply
      description: Write the apply receipt and verify the change
      instructions: |
        After the last task, follow \`openspec/schemas/superspec/entrypoints/apply-completed.md\`.
  triggers:
    - on: change.apply.completed
      action: superspec-apply-completed
      mode: auto
`;
const PLAIN = 'schema: superspec\n# lifecycle:\n';

const cleanups: (() => Promise<void>)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

/** The fence of SKILL.md whose first line is `# onboard:lifecycle`. */
function lifecycleBlock(): string {
  const fences = [...skill().matchAll(/^```bash\n([\s\S]*?)^```$/gm)].map((match) => match[1]!);
  const found = fences.find((text) => text.startsWith('# onboard:lifecycle\n'));
  assert.ok(found !== undefined, 'SKILL.md has a bash block that starts with # onboard:lifecycle');
  return found;
}

/** A consumer repository; `null` leaves a file out. */
async function consumer({
  config = PLAIN,
  entry = true,
}: {
  config?: string | null;
  entry?: boolean;
} = {}): Promise<TempRepo> {
  const files: Record<string, string> = {};
  if (config !== null) files[CONFIG] = config;
  if (entry) files[ENTRY] = '# apply completed\n';
  const repo = await tempRepo({ files });
  cleanups.push(repo.cleanup);
  return repo;
}

const run = (repo: TempRepo, shell = 'bash') =>
  spawnSync(shell, ['-s'], { input: lifecycleBlock(), cwd: repo.dir, encoding: 'utf8' });

const config = (repo: TempRepo): string => readFileSync(join(repo.dir, CONFIG), 'utf8');

/** Runs the block and returns its stdout lines, after checking it exits 0. */
function lines(repo: TempRepo, shell = 'bash'): string[] {
  const result = run(repo, shell);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trimEnd().split('\n');
}

for (const shell of ['bash', 'sh']) {
  test(`appends the action to a committed config (${shell})`, async () => {
    const repo = await consumer();
    assert.deepEqual(lines(repo, shell), [`wrote: ${CONFIG}`]);
    assert.equal(config(repo), PLAIN + BLOCK);
  });
}

test('adds the missing newline', async () => {
  const repo = await consumer({ config: 'schema: superspec' });
  assert.deepEqual(lines(repo), [`wrote: ${CONFIG}`]);
  assert.equal(config(repo), `schema: superspec\n${BLOCK}`);
});

test('appends after a CRLF line', async () => {
  const repo = await consumer({ config: 'schema: superspec\r\n' });
  assert.deepEqual(lines(repo), [`wrote: ${CONFIG}`]);
  assert.equal(config(repo), `schema: superspec\r\n${BLOCK}`);
});

test('keeps a registered action', async () => {
  const repo = await consumer();
  lines(repo);
  assert.deepEqual(lines(repo), [`dirty: ${CONFIG}`, `kept: ${CONFIG}`]);
  assert.equal(config(repo), PLAIN + BLOCK);
});

const NO_TRIGGER = BLOCK.slice(0, BLOCK.indexOf('  triggers:\n'));
const EXISTING = [
  'lifecycle:\n  actions: {}\n',
  '"lifecycle": {}\n',
  'lifecycle\t: {}\n',
  '\uFEFFlifecycle:\n  actions: {}\n',
  NO_TRIGGER,
];

for (const shell of ['bash', 'sh']) {
  for (const existing of EXISTING) {
    test(`leaves an existing lifecycle key to the agent (${shell}): ${JSON.stringify(existing)}`, async () => {
      const repo = await consumer({ config: existing });
      assert.deepEqual(lines(repo, shell), [`merge: ${CONFIG}`]);
      assert.equal(config(repo), existing);
    });
  }
}

test('reports a dirty config', async () => {
  const repo = await consumer();
  await repo.write(CONFIG, `${PLAIN}context: mine\n`);
  assert.deepEqual(lines(repo), [`dirty: ${CONFIG}`, `wrote: ${CONFIG}`]);
  assert.equal(config(repo), `${PLAIN}context: mine\n${BLOCK}`);
});

test('skips without the entry point', async () => {
  const repo = await consumer({ entry: false });
  assert.match(lines(repo).join('\n'), /^skipped: /);
  assert.equal(config(repo), PLAIN);
});

test('stops without a config', async () => {
  const repo = await consumer({ config: null });
  const result = run(repo);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^stop: openspec\/config\.yaml is missing$/m);
});
