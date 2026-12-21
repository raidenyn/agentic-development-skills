// instruction-files lint.mjs (design D4) spawned against throwaway git repos: the clean fixture
// prints the ok line, one fixture per finding, the environment and config failures as one line, and
// the git cases the in-memory snapshot cannot show (ignored and untracked files, a nested worktree
// entry, an untracked link, a `core.symlinks=false` stand-in). Every fixture is written by the test
// inside `tempRepo()`, so no committed tree holds an instruction file (design D9).
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { ASSETS, importAsset } from '../../../../tests/support/assets.mts';
import { runNode } from '../../../../tests/support/process.mts';
import { tempDir, tempRepo } from '../../../../tests/support/temp.mts';
import { childLimitsEnv } from '../../../../tests/support/test-clock.mts';

const CLI = join(ASSETS.instructionFiles, 'cli.mjs');
const SNAPSHOT = join(ASSETS.instructionFiles, 'lib', 'snapshot.mjs');
const CONFIG = '.agents/harness.json';
const STAND_IN =
  'is not a symlink in this checkout; set `core.symlinks=true` and enable Developer Mode on Windows so git checks the link out';
const AS_ROOT = typeof process.getuid === 'function' && process.getuid() === 0;

const { gitSnapshot } = await importAsset<typeof import('../../src/instruction-files/lib/snapshot.mts')>(SNAPSHOT);

type Cleanup = () => Promise<void> | void;
const cleanups: Cleanup[] = [];
after(async () => {
  for (const c of cleanups.reverse()) await c();
});

async function repo(files: Record<string, string> = {}) {
  const r = await tempRepo({ files });
  cleanups.push(r.cleanup);
  return r;
}

// The CLI's git calls have a 2 s limit, which a loaded machine must not reach.
const lint = (dir: string, ...args: string[]) => runNode(CLI, ['lint', ...args], { cwd: dir, env: childLimitsEnv() });

function write(dir: string, rel: string, content: string | Buffer): void {
  const file = join(dir, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function addLink(dir: string, rel: string, target: string): void {
  const file = join(dir, rel);
  mkdirSync(dirname(file), { recursive: true });
  symlinkSync(target, file);
}

function section(value: unknown): string {
  return `${JSON.stringify({ 'instruction-files': value }, null, 2)}\n`;
}

function commit(r: { git(...args: string[]): string }, message: string): void {
  r.git('add', '-A');
  r.git('commit', '-q', '-m', message);
}

/** The clean repository: every group runs with findings of its own to avoid, and the rules link. */
async function cleanRepo() {
  const r = await repo({
    [CONFIG]: section({
      root: { lines: ['## Rules'] },
      nodes: { paths: ['android'], lines: ['## Rules'] },
      claudeMd: 'none',
      legacy: { 'CLAUDE.local.md': 'personal notes are not shared' },
      rules: { alwaysOn: ['repo-shared.md'] },
      links: { rules: true },
    }),
    'AGENTS.md': '# AGENTS.md\n\n## Rules\n\n- `.agents/rules/repo-shared.md`\n\n- `android/` \u2014 the Android app\n',
    'android/AGENTS.md': '# AGENTS.md\n\n## Rules\n',
    '.agents/rules/repo-shared.md': '---\ntrigger: always_on\n---\n',
  });
  addLink(r.dir, '.claude/rules', '../.agents/rules');
  commit(r, 'claude link');
  return r;
}

/** A committed fixture whose whole stdout is the one expected line, with exit 1 and no stderr. */
async function expectLine(files: Record<string, string>, value: unknown, line: string): Promise<void> {
  const r = await repo({ [CONFIG]: section(value), ...files });
  const out = await lint(r.dir);
  assert.equal(out.code, 1, out.stderr);
  assert.equal(out.stdout, `${line}\n`);
  assert.equal(out.stderr, '');
}

test('a clean repository prints the ok line and exits 0', async () => {
  const r = await cleanRepo();
  const out = await lint(r.dir);
  assert.equal(out.code, 0, out.stderr);
  assert.equal(out.stdout, 'instruction-files: ok\n');
  assert.equal(out.stderr, '');
});

test('a root file over its cap fails with its line count and the cap', () =>
  expectLine(
    { 'AGENTS.md': 'one\ntwo\nthree\nfour\n' },
    { root: { cap: 3 } },
    'error AGENTS.md: has 4 lines; the cap is 3 lines',
  ));

test('a missing node file is reported as required and missing', () =>
  expectLine(
    { 'AGENTS.md': '# AGENTS.md\n' },
    { nodes: { paths: ['android'] } },
    'error android/AGENTS.md: is a required AGENTS.md and is missing',
  ));

test('a root node map entry without a tracked file is reported', () =>
  expectLine(
    { 'AGENTS.md': '# AGENTS.md\n\n- `web/` \u2014 the web app\n' },
    {},
    'error web/AGENTS.md: is listed in the root node map but is not a tracked AGENTS.md',
  ));

test('a tracked nested file without a node map entry is reported', () =>
  expectLine(
    { 'AGENTS.md': '# AGENTS.md\n', 'android/AGENTS.md': '# AGENTS.md\n' },
    {},
    'error android/AGENTS.md: is not listed in the root node map',
  ));

test('a missing required line names that line', () =>
  expectLine(
    { 'AGENTS.md': '# AGENTS.md\n' },
    { root: { lines: ['run from the root'] } },
    'error AGENTS.md: is missing the required line "run from the root"',
  ));

test('claudeMd "none" reports a CLAUDE.md', () =>
  expectLine(
    { 'AGENTS.md': '# AGENTS.md\n', 'CLAUDE.md': '@AGENTS.md\n' },
    {},
    'error CLAUDE.md: must not exist; claudeMd is "none"',
  ));

test('claudeMd "import" reports a CLAUDE.md holding more than the import', () =>
  expectLine(
    { 'AGENTS.md': '# AGENTS.md\n', 'CLAUDE.md': '@AGENTS.md\nmore\n' },
    { claudeMd: 'import' },
    'error CLAUDE.md: must be exactly "@AGENTS.md"',
  ));

test('claudeMd "symlink" reports a CLAUDE.md pointing at the wrong file', async () => {
  const r = await repo({ [CONFIG]: section({ claudeMd: 'symlink' }), 'AGENTS.md': '# AGENTS.md\n' });
  addLink(r.dir, 'CLAUDE.md', 'README.md');
  commit(r, 'claude link');
  const out = await lint(r.dir);
  assert.equal(out.code, 1, out.stderr);
  assert.equal(out.stdout, 'error CLAUDE.md: points to `README.md`; expected `AGENTS.md`\n');
  assert.equal(out.stderr, '');
});

test('a tracked legacy path is reported with its configured hint', () =>
  expectLine(
    { 'AGENTS.md': '# AGENTS.md\n', 'docs/CLAUDE.local.md': 'personal\n' },
    { legacy: { 'CLAUDE.local.md': 'remove it' } },
    'error docs/CLAUDE.local.md: is a legacy path; remove it',
  ));

test('veles: test_main_reports_findings', async () => {
  const r = await repo({
    [CONFIG]: section({ root: { cap: 2 }, nodes: { paths: ['android'] } }),
    'AGENTS.md': 'one\ntwo\nthree\n',
  });
  const out = await lint(r.dir);
  assert.equal(out.code, 1);
  assert.equal(
    out.stdout,
    'error AGENTS.md: has 3 lines; the cap is 2 lines\n' +
      'error android/AGENTS.md: is a required AGENTS.md and is missing\n',
  );
  assert.equal(out.stderr, '');
});

test('veles: test_invalid_root_reports_environment_failure', async () => {
  const dir = await tempDir();
  cleanups.push(dir.cleanup);
  const out = await lint(dir.dir, '--repo', dir.dir);
  assert.equal(out.code, 1);
  assert.equal(out.stdout, `error ${dir.dir}: ${dir.dir} is not a git work tree\n`);
  assert.equal(out.stderr, '');
});

test('veles: test_list_files_ignores_ignored_and_keeps_untracked', async () => {
  const r = await repo({ '.gitignore': 'ignored.md\n', 'tracked.md': 'x\n' });
  write(r.dir, 'ignored.md', 'x\n');
  write(r.dir, 'untracked.md', 'x\n');
  const snap = gitSnapshot(r.dir);
  assert.ok(snap.files.includes('tracked.md'));
  assert.ok(snap.files.includes('untracked.md'));
  assert.ok(!snap.files.includes('ignored.md'));
});

test('veles: test_list_files_drops_nested_worktree_directory_entry', async () => {
  const r = await repo({ 'AGENTS.md': '# AGENTS.md\n' });
  execFileSync('git', ['init', '-q', join(r.dir, 'nested')], { stdio: 'ignore' });
  const snap = gitSnapshot(r.dir);
  assert.ok(!snap.files.some((path) => path.endsWith('/')));
  assert.ok(!snap.files.includes('nested/'));
});

test('veles: test_untracked_symlink_is_reported_as_link', async () => {
  const r = await repo({ 'tracked.md': 'x\n' });
  addLink(r.dir, 'link', 'tracked.md');
  const snap = gitSnapshot(r.dir);
  assert.ok(snap.files.includes('link'));
  assert.ok(snap.links.has('link'));
});

test('a committed .claude/rules link in a core.symlinks=false checkout is a stand-in', async () => {
  const r = await repo({ [CONFIG]: section({ rules: {}, links: { rules: true } }), 'AGENTS.md': '# AGENTS.md\n' });
  addLink(r.dir, '.claude/rules', '../.agents/rules');
  commit(r, 'claude link');
  const parent = mkdtempSync(join(tmpdir(), 'agent-harness-clone-'));
  cleanups.push(() => rmSync(parent, { recursive: true, force: true }));
  const clone = join(parent, 'clone');
  execFileSync('git', ['clone', '-q', '-c', 'core.symlinks=false', r.dir, clone], { stdio: 'ignore' });
  const out = await lint(clone, '--repo', clone);
  assert.equal(out.code, 1, out.stderr);
  assert.equal(out.stdout, `error .claude/rules: ${STAND_IN}\n`);
  assert.equal(out.stderr, '');
});

test('a rules-and-links fixture reports the bad rule first and the missing link next', async () => {
  const r = await repo({
    [CONFIG]: section({ rules: {}, links: { rules: true } }),
    'AGENTS.md': '# AGENTS.md\n',
    '.agents/rules/unknown-x.md': '---\ntrigger: always_on\n---\n',
  });
  const out = await lint(r.dir);
  assert.equal(out.code, 1, out.stderr);
  assert.equal(
    out.stdout,
    'error .agents/rules/unknown-x.md: has no known scope; name rules `<scope>-<topic>.md`\n' +
      'error .claude/rules: is missing; expected a symlink to `../.agents/rules`\n',
  );
  assert.equal(out.stderr, '');
});

test('a config file with no instruction-files section names the install command', async () => {
  const r = await repo({ [CONFIG]: '{"other-tool": {"x": 1}}\n' });
  const out = await lint(r.dir);
  assert.equal(out.code, 1);
  assert.equal(out.stdout, 'error .agents/harness.json: no "instruction-files" section; run install\n');
  assert.equal(out.stderr, '');
});

test('a missing config file names the install command too', async () => {
  const r = await repo({ 'AGENTS.md': '# AGENTS.md\n' });
  const out = await lint(r.dir);
  assert.equal(out.code, 1);
  assert.equal(out.stdout, 'error .agents/harness.json: no "instruction-files" section; run install\n');
  assert.equal(out.stderr, '');
});

test('an unparsable config file is one line naming the file', async () => {
  const r = await repo({ [CONFIG]: '{not json\n' });
  const out = await lint(r.dir);
  assert.equal(out.code, 1);
  const lines = out.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 1);
  assert.ok(lines[0]?.startsWith(`error .agents/harness.json: ${join(r.dir, CONFIG)} is not valid JSON: `), out.stdout);
  assert.equal(out.stderr, '');
});

test('an unreadable config file is one line naming the file', {
  skip: AS_ROOT ? 'running as root can read a 000 file anyway' : false,
}, async () => {
  const r = await repo({ [CONFIG]: section({}) });
  chmodSync(join(r.dir, CONFIG), 0o000);
  const out = await lint(r.dir);
  assert.equal(out.code, 1);
  const lines = out.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 1);
  assert.ok(lines[0]?.startsWith(`error .agents/harness.json: cannot read ${join(r.dir, CONFIG)}: `), out.stdout);
  assert.equal(out.stderr, '');
});

test('a tracked non-ASCII path is printed raw', () =>
  expectLine(
    { 'AGENTS.md': '# AGENTS.md\n', 'docs/\u00e4 b/AGENTS.md': '# AGENTS.md\n' },
    {},
    'error docs/\u00e4 b/AGENTS.md: is not listed in the root node map',
  ));

test('the installed copy run without --repo from the repository root finds the repo', async () => {
  const r = await repo({ [CONFIG]: section({}), 'AGENTS.md': '# AGENTS.md\n' });
  const installed = await runNode(CLI, ['install', '--repo', r.dir], { cwd: r.dir });
  assert.equal(installed.code, 0, installed.stderr);
  const out = await runNode(join(r.dir, '.agents', 'harness', 'instruction-files', 'cli.mjs'), ['lint'], {
    env: childLimitsEnv(),
    cwd: r.dir,
  });
  assert.equal(out.code, 0, out.stderr);
  assert.equal(out.stdout, 'instruction-files: ok\n');
  assert.equal(out.stderr, '');
});

test('an AGENTS.md with invalid UTF-8 is counted, not a crash', async () => {
  const r = await repo({ [CONFIG]: section({}) });
  write(r.dir, 'AGENTS.md', Buffer.concat([Buffer.from([0xff, 0xfe, 0x41]), Buffer.from('\n'.repeat(70))]));
  commit(r, 'binary agents');
  const out = await lint(r.dir);
  assert.equal(out.code, 1, out.stderr);
  assert.equal(out.stdout, 'error AGENTS.md: has 70 lines; the cap is 40 lines\n');
  assert.equal(out.stderr, '');
});
