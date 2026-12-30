// The migration from the single `hooked-rules` tool (spec "Migration from the single tool"): the
// commands of references/migrate-hooked-rules.md, run on a repository with a real hook runtime and a
// written `hooked-rules` 0.17.0.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { installTool } from '../../../hook-runtime/api/lib/install.mts';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { fenceStartingWith, runFence } from '../../../../tests/support/doc-fence.mts';
import { runNode } from '../../../../tests/support/process.mts';
import { type TempRepo, tempDir, tempRepo } from '../../../../tests/support/temp.mts';

const ROOT = join(import.meta.dirname, '..', '..', '..', '..');
const DOC = readFileSync(
  join(ROOT, 'modules/onboarding/skills/harness-setup/references/migrate-hooked-rules.md'),
  'utf8',
);
const SKILL = join(ROOT, 'dist', 'skills', 'harness-setup');
const STOPS = ['conductor-phase-open', 'superspec-finalize-pending'];
// The seven rules 0.17 shipped, taken from the modules that ship them now; a newer rule is left out.
const NEWER = ['superspec-scenario.md'];
const RULE_FOLDERS = ['hooked-rules', 'commits', 'superspec-guards', 'execution'].map((module) =>
  join(ROOT, 'modules', module, 'rules'),
);
const OLD_RULES = RULE_FOLDERS.flatMap((dir) =>
  readdirSync(dir)
    .filter((file) => file.endsWith('.md') && !NEWER.includes(file))
    .map((file) => ({ name: file.slice(0, -'.md'.length), path: join(dir, file) })),
);

const cleanups: (() => Promise<unknown>)[] = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

/** A repository as 0.17 left it: the runtime, the old tool with its lock entry and its settings. */
async function oldRepo(rules: string[]): Promise<TempRepo> {
  const r = await tempRepo({ files: { 'AGENTS.md': '# Project\n' } });
  const old = await tempDir();
  cleanups.push(r.cleanup, old.cleanup);
  const runtime = await runNode(join(ASSETS.hookRuntime, 'cli.mjs'), ['install', '--repo', r.dir], { cwd: r.dir });
  assert.equal(runtime.code, 0, runtime.stderr);
  await old.write('tool.json', '{"name": "hooked-rules", "version": "0.17.0"}\n');
  await old.write('cli.mjs', 'process.exit(0);\n');
  for (const rule of OLD_RULES) await old.write(`rules/${rule.name}.md`, readFileSync(rule.path, 'utf8'));
  const installed = installTool({ sourceDir: old.dir, repoRoot: r.dir, mode: 'install' });
  assert.equal(installed.code, 0, installed.messages.join('\n'));
  const config = JSON.parse(readFileSync(join(r.dir, '.agents/harness.json'), 'utf8'));
  config['hooked-rules'] = { rules, stops: STOPS };
  await r.write('.agents/harness.json', `${JSON.stringify(config, null, 2)}\n`);
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'hooked-rules 0.17');
  return r;
}

async function step(r: TempRepo, name: string, expected = 0): Promise<string> {
  const script = fenceStartingWith(DOC, `# migrate: ${name}\\n`);
  const run = await runFence(script, { '<skill>': SKILL, '<repo>': r.dir }, {});
  await rm(run.dir, { recursive: true, force: true });
  assert.equal(run.code, expected, `${name}: ${run.out}`);
  return run.out;
}

const STEPS = ['engine', 'settings', 'hooked-rules', 'conductor-guards', 'superspec-guards', 'commits', 'checks'];

async function migrate(r: TempRepo): Promise<void> {
  for (const name of STEPS) await step(r, name);
}

const config = (r: TempRepo) => JSON.parse(readFileSync(join(r.dir, '.agents/harness.json'), 'utf8'));

/** Every file of the working tree outside `.git`, with its content. */
function snapshot(r: TempRepo): string {
  return readdirSync(r.dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !join(entry.parentPath, entry.name).includes(`${r.dir}/.git/`))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((path) => `${path}\n${readFileSync(path, 'utf8')}`)
    .join('\n');
}

test('a repository with every rule and both stops migrates, and every check passes', async () => {
  const names = OLD_RULES.map((rule) => rule.name);
  assert.equal(names.length, 7);
  const r = await oldRepo(names);
  await migrate(r);
  assert.deepEqual(config(r)['rule-engine'], { rules: names, stops: STOPS });
  assert.equal(config(r)['hooked-rules'], undefined, 'the old section is gone');
  for (const tool of [
    'hook-runtime',
    'rule-engine',
    'hooked-rules',
    'conductor-guards',
    'superspec-guards',
    'commits',
  ]) {
    const checked = await runNode(join(r.dir, '.agents/harness', tool, 'cli.mjs'), ['check'], { cwd: r.dir });
    assert.equal(checked.code, 0, `${tool}: ${checked.stderr}`);
  }
  const pointers = await runNode(join(r.dir, '.agents/harness/rule-engine/cli.mjs'), ['pointers', '--check'], {
    cwd: r.dir,
  });
  assert.equal(pointers.code, 0, pointers.stderr);
});

test('commit-types keeps gating a commit where the commits tool was missing', async () => {
  const r = await oldRepo(['commit-types']);
  await migrate(r);
  assert.ok(existsSync(join(r.dir, '.agents/harness/commits/cli.mjs')));
  const tool = (...parts: string[]) => import(pathToFileURL(join(r.dir, '.agents/harness', ...parts)).href);
  const { createRuntime } = await tool('hook-runtime', 'lib', 'runtime.mjs');
  const { default: handler } = await tool('rule-engine', 'handler.mjs');
  const runtime = createRuntime({ repoRoot: r.dir, host: 'claude-code', handlers: [handler] });
  const command = 'git commit -m x';
  const out = await runtime.dispatch(
    { type: 'tool.before', host: 'claude-code', tool: { name: 'Bash', kind: 'shell', input: { command } }, command },
    { sessionId: 's1', agentId: 'main' },
  );
  assert.match(out.deny ?? '', /Conventional Commits/);
});

test('updating hooked-rules before the engine or before the settings move refuses and changes nothing', async () => {
  const r = await oldRepo(['push-verified']);
  let before = snapshot(r);
  await step(r, 'hooked-rules', 1);
  assert.equal(snapshot(r), before, 'without the engine');
  await step(r, 'engine');
  before = snapshot(r);
  await step(r, 'hooked-rules', 1);
  assert.equal(snapshot(r), before, 'with the old settings');
});

test('the writable-child guard stays where Superspec is not used', async () => {
  assert.doesNotMatch(DOC, /Where Superspec is used, install/, 'the guard must not depend on Superspec');
  const r = await oldRepo(['push-verified']);
  await migrate(r);
  const tool = (...parts: string[]) => import(pathToFileURL(join(r.dir, '.agents/harness', ...parts)).href);
  const { createRuntime } = await tool('hook-runtime', 'lib', 'runtime.mjs');
  const { default: handler } = await tool('rule-engine', 'handler.mjs');
  const runtime = createRuntime({ repoRoot: r.dir, host: 'claude-code', handlers: [handler] });
  const writer = (callId: string) =>
    runtime.dispatch(
      {
        type: 'tool.before',
        host: 'claude-code',
        tool: { name: 'Agent', kind: 'other', callId, input: { subagent_type: 'general-purpose', prompt: 'x' } },
      },
      { sessionId: 's1', agentId: 'main' },
    );
  assert.equal((await writer('c1')).deny, undefined);
  assert.match((await writer('c2')).deny ?? '', /superspec-guards/);
});
