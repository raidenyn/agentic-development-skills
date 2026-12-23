// superspec-setup's onboard mode: the wording SKILL.md gives the agent, and its `# onboard:lifecycle`
// block run as the skill runs it, from inside a temp consumer repository.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { runNode } from '../../../../tests/support/process.mts';
import { tempRepo } from '../../../../tests/support/temp.mts';
import type { TempRepo } from '../../../../tests/support/temp.mts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const SKILL = join(ROOT, 'modules', 'onboarding', 'skills', 'superspec-setup', 'SKILL.md');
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
const without = (line: string): string =>
  BLOCK.split('\n')
    .filter((l) => l.trim() !== line)
    .join('\n');
const EXISTING = [
  'lifecycle:\n  actions: {}\n',
  '"lifecycle": {}\n',
  'lifecycle\t: {}\n',
  '\uFEFFlifecycle:\n  actions: {}\n',
  NO_TRIGGER,
  without('superspec-apply-completed:'),
  without('- on: change.apply.completed'),
  without('action: superspec-apply-completed'),
  BLOCK.replace('action: superspec-apply-completed\n', 'action: superspec-apply-completed-old\n'),
  BLOCK.replace('on: change.apply.completed\n', 'on: change.apply.completed.later\n'),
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

test('appends when the three lines sit under no lifecycle key', async () => {
  const nested = BLOCK.replace('lifecycle:\n', 'notes:\n');
  const repo = await consumer({ config: nested });
  assert.deepEqual(lines(repo), [`wrote: ${CONFIG}`]);
  assert.equal(config(repo), nested + BLOCK);
});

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

// ---- the reminder block, with the split tools -------------------------------------------------------

const RULE = '.agents/hooked-rules/superspec-reminder.md';
const STOP = 'superspec-finalize-pending';
const LOCK = '.agents/harness/lock.json';

/** The `# onboard:reminder` fence, with the skill's folder filled in. */
function reminderBlock(): string {
  const fences = [...skill().matchAll(/^```bash\n([\s\S]*?)^```$/gm)].map((match) => match[1]!);
  const found = fences.find((text) => text.startsWith('# onboard:reminder\n'));
  assert.ok(found !== undefined, 'SKILL.md has a bash block that starts with # onboard:reminder');
  return found.replaceAll('<skill>', dirname(SKILL));
}

function remind(repo: TempRepo): string[] {
  const result = spawnSync('bash', ['-s'], { input: reminderBlock(), cwd: repo.dir, encoding: 'utf8' });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return result.stdout.trimEnd().split('\n');
}

const at = (repo: TempRepo, rel: string): string => readFileSync(join(repo.dir, rel), 'utf8');
const harnessConfig = (repo: TempRepo): any => JSON.parse(at(repo, '.agents/harness.json'));

async function install(repo: TempRepo, ...tools: string[]): Promise<void> {
  for (const tool of tools) {
    const out = await runNode(join(tool, 'cli.mjs'), ['install', '--repo', repo.dir], { cwd: repo.dir });
    assert.equal(out.code, 0, out.stderr);
  }
}

async function harnessRepo(files: Record<string, string> = {}): Promise<TempRepo> {
  const repo = await tempRepo({ files: { 'AGENTS.md': '', ...files } });
  cleanups.push(repo.cleanup);
  return repo;
}

/** A `hooked-rules` of 0.17 or older: it holds the stop itself. The stub CLI records its calls. */
const OLD_HOOKED_RULES = {
  '.agents/harness.json': '{}\n',
  '.agents/harness/hooked-rules/tool.json': '{"name": "hooked-rules", "version": "0.17.0", "handler": true}\n',
  '.agents/harness/hooked-rules/cli.mjs':
    "import { appendFileSync } from 'node:fs';\nappendFileSync('calls.log', process.argv.slice(2).join(' ') + '\\n');\n",
};

test('the engine with superspec-guards gets the stop and writes the pointers', async () => {
  const repo = await harnessRepo();
  await install(repo, ASSETS.hookRuntime, ASSETS.ruleEngine, ASSETS.superspecGuards);
  assert.equal(remind(repo)[0], 'tool: rule-engine');
  remind(repo);
  assert.deepEqual(harnessConfig(repo)['rule-engine'].stops, [STOP]);
  assert.equal(harnessConfig(repo)['hooked-rules'], undefined);
  assert.ok(at(repo, 'AGENTS.md').includes(RULE), 'the AGENTS.md block names the rule');
});

test('the engine alone gets superspec-guards installed before the stop', async () => {
  const repo = await harnessRepo();
  await install(repo, ASSETS.hookRuntime, ASSETS.ruleEngine);
  const before = at(repo, '.agents/harness.json');
  assert.deepEqual(remind(repo), ['tool: rule-engine', 'install: superspec-guards']);
  assert.equal(at(repo, '.agents/harness.json'), before, 'nothing is switched on yet');
  assert.equal(existsSync(join(repo.dir, RULE)), false);
  repo.git('add', '-A');
  repo.git('commit', '-q', '-m', 'chore: the harness');

  await install(repo, ASSETS.superspecGuards);
  const shown = repo.git('status', '--porcelain', '--untracked-files=all');
  assert.ok(shown.includes(LOCK) && shown.includes('.agents/harness/superspec-guards/cli.mjs'), shown);
  remind(repo);
  assert.deepEqual(harnessConfig(repo)['rule-engine'].stops, [STOP]);
});

test('an older hooked-rules gets the stop in its own section', async () => {
  const repo = await harnessRepo(OLD_HOOKED_RULES);
  assert.equal(remind(repo)[0], 'tool: hooked-rules');
  assert.deepEqual(harnessConfig(repo), { 'hooked-rules': { stops: [STOP] } });
  assert.equal(at(repo, 'calls.log'), 'pointers\ncheck\npointers --check\n');
});

test('without a tool that delivers rules the block writes nothing', async () => {
  // 0.18 and newer `hooked-rules` has no handler of its own.
  for (const files of [{}, { ...OLD_HOOKED_RULES, '.agents/harness/hooked-rules/tool.json': '{}\n' }]) {
    const repo = await harnessRepo(files);
    assert.deepEqual(remind(repo), ['tool: none']);
    assert.equal(repo.git('status', '--porcelain'), '');
  }
});

test('onboard names harness-setup for the guards and shows what that install writes', () => {
  const text = skill();
  assert.match(text, /install: superspec-guards[\s\S]*`harness-setup`[\s\S]*superspec-guards\.md/);
  assert.match(text, /\*\*Stop if\*\*[^\n]*(\n[^\n]+)*`harness-setup`/);
  const finish = text.slice(text.indexOf('### Step 8: Finish'), text.indexOf('## Lifecycle action'));
  assert.ok(finish.includes('`.agents/harness/superspec-guards/`') && finish.includes(`\`${LOCK}\``));
});
