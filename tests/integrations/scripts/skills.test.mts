// Integration tests for the TypeScript skill tooling: the real git commit-msg hook, install-hooks,
// the CLI title and file modes, build-pages and claude plugin validate. These start real programs,
// so the git isolation variables go on process.env for the tempRepo and linkedWorktree helpers.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import test from 'node:test';
import type { TestContext } from 'node:test';

import { checkCommitMsg, gitCommentChar } from '../../../modules/commits/src/commits/lib/message.mts';
import { readFrontmatter } from '../../../modules/skill-authoring/api/lib/frontmatter.mts';
import { buildPages, STAMP_KEY } from '../../../scripts/skills/pages.mts';
import { validate } from '../../../scripts/skills/validate.mts';
import { runNode } from '../../support/process.mts';
import { makeRepo, writeDist } from '../../support/skills-repo.mts';
import { linkedWorktree, tempRepo } from '../../support/temp.mts';
import type { TempRepo } from '../../support/temp.mts';

process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';
process.env.GIT_AUTHOR_NAME = 'Test';
process.env.GIT_AUTHOR_EMAIL = 'test@example.invalid';
process.env.GIT_COMMITTER_NAME = 'Test';
process.env.GIT_COMMITTER_EMAIL = 'test@example.invalid';
process.env.GIT_TERMINAL_PROMPT = '0';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const CLI = join(ROOT, 'scripts', 'skills.mts');
const SCISSORS = ' ------------------------ >8 ------------------------';

interface CaptureRepo {
  repo: TempRepo;
  capture: string;
  editor: string;
}

/** A valid SKILL.md for a skill directory of the same name. */
function skillMd(name: string): string {
  return `---\nname: ${name}\ndescription: Use when testing.\nlicense: MIT\n---\n# Demo\n`;
}

/** A marketplace manifest listing the given skills with one sorted entry each. */
function marketplace(descriptions: Record<string, string>): string {
  const plugins = Object.keys(descriptions)
    .sort()
    .map((name) => ({
      name,
      source: `./modules/demo/skills/${name}`,
      description: descriptions[name],
      category: 'development',
    }));
  return `${JSON.stringify({ name: 'test-marketplace', owner: { name: 'Test' }, plugins }, null, 2)}\n`;
}

/**
 * A real repo with the copied scripts, the copied commits validator and hook, one valid skill and
 * a matching marketplace. The hook is made executable before the fixture commit, so the index
 * records 100755 and a linked worktree checks it out executable; the copied validator goes in
 * before that commit for the same reason.
 */
async function fixtureRepo(): Promise<TempRepo> {
  const repo = await tempRepo({ commit: false });
  cpSync(join(ROOT, 'scripts'), join(repo.dir, 'scripts'), { recursive: true });
  cpSync(join(ROOT, '.agents', 'harness', 'commits'), join(repo.dir, '.agents', 'harness', 'commits'), {
    recursive: true,
  });
  cpSync(join(ROOT, '.githooks'), join(repo.dir, '.githooks'), { recursive: true });
  chmodSync(join(repo.dir, '.githooks', 'commit-msg'), 0o755);
  await repo.write('modules/demo/skills/demo-skill/SKILL.md', skillMd('demo-skill'));
  await repo.write('.claude-plugin/marketplace.json', marketplace({ 'demo-skill': 'demo-skill test skill.' }));
  repo.git('add', '-A');
  repo.git('commit', '-q', '-m', 'chore: fixture');
  return repo;
}

/** Copies the skill-authoring api/ that validate and new import from the scripts. */
function copySkillAuthoringApi(dir: string): void {
  const api = join('modules', 'skill-authoring', 'api');
  cpSync(join(ROOT, api), join(dir, api), { recursive: true });
}

/** Writes an executable script; the explicit chmod makes the mode independent of the umask. */
function executable(path: string, text: string): void {
  writeFileSync(path, text, { mode: 0o755 });
  chmodSync(path, 0o755);
}

/** Runs git and fails the test on a non-zero status, merging extra environment variables. */
function runGit(dir: string, args: string[], env: Record<string, string> = {}): void {
  execFileSync('git', args, {
    cwd: dir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...env },
  });
}

/** Runs git expecting failure and returns the captured stderr. */
function failedCommit(dir: string, args: string[]): string {
  try {
    execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    return String((error as { stderr?: string }).stderr ?? '');
  }
  assert.fail(`git ${args.join(' ')} should have failed`);
}

/** A fixture repo with a capturing commit-msg hook and an editor that prepends a header. */
async function captureRepo(t: TestContext): Promise<CaptureRepo> {
  const repo = await fixtureRepo();
  t.after(() => repo.cleanup());
  writeFileSync(join(repo.dir, 'a.txt'), 'a\n');
  repo.git('add', 'a.txt');
  const capture = join(repo.dir, 'captured-msg');
  executable(join(repo.dir, '.git', 'hooks', 'commit-msg'), '#!/bin/sh\ncat "$1" > "$CAPTURE"\n');
  const editor = join(repo.dir, 'editor.sh');
  executable(editor, '#!/bin/sh\n{ printf "feat: x\\n\\n"; cat "$1"; } > "$1.tmp"\nmv "$1.tmp" "$1"\n');
  return { repo, capture, editor };
}

/** Runs `git [args] commit -v` with the capture hook and editor, returning the hook's file. */
function verboseCommit(c: CaptureRepo, args: string[] = []): string {
  runGit(c.repo.dir, [...args, 'commit', '-v'], { CAPTURE: c.capture, GIT_EDITOR: c.editor });
  return readFileSync(c.capture, 'utf8');
}

/** Runs a git command that invokes the capture hook. */
function commitWithHook(c: CaptureRepo, args: string[]): void {
  runGit(c.repo.dir, args, { CAPTURE: c.capture });
}

/** True when command is an executable on PATH. */
function onPath(command: string): boolean {
  return (process.env.PATH ?? '').split(delimiter).some((dir) => existsSync(join(dir, command)));
}

const PR_TITLE_WORKFLOW = join(ROOT, '.github', 'workflows', 'pr-title.yml');

/** The `run` text of the PR-title step, read from the workflow file itself. */
function prTitleRun(): string {
  const lines = readFileSync(PR_TITLE_WORKFLOW, 'utf8').split('\n');
  const step = lines.findIndex((line) => line.trim() === '- name: Check the PR title against Conventional Commits');
  assert.notEqual(step, -1, 'pr-title.yml has no PR-title step');
  const run = lines.findIndex((line, index) => index > step && line.trim() === 'run: |');
  assert.ok(run > step, 'the PR-title step has no run block');
  const block: string[] = [];
  for (const line of lines.slice(run + 1)) {
    if (line.trim() !== '' && line.search(/\S/) <= lines[run].search(/\S/)) break;
    block.push(line);
  }
  const indent = Math.min(...block.filter((line) => line.trim() !== '').map((line) => line.search(/\S/)));
  return block.map((line) => (line.trim() === '' ? '' : line.slice(indent))).join('\n');
}

/** Runs the PR-title step's `run` text through sh in dir, with the title only in TITLE. */
function runPrTitleStep(dir: string, title: string): { status: number | null; stdout: string; stderr: string } {
  return spawnSync('sh', ['-c', prTitleRun()], {
    cwd: dir,
    env: { ...process.env, TITLE: title },
    encoding: 'utf8',
  });
}

// -- install-hooks and the hook ----------------------------------------------------------------

test('install-hooks sets .githooks once and is idempotent', async (t) => {
  const repo = await fixtureRepo();
  t.after(() => repo.cleanup());
  const script = join(repo.dir, 'scripts', 'skills.mts');

  const first = await runNode(script, ['install-hooks'], { cwd: repo.dir });
  assert.equal(first.code, 0, first.stderr);
  assert.equal(first.stdout.trim(), 'core.hooksPath set to .githooks');

  const second = await runNode(script, ['install-hooks'], { cwd: repo.dir });
  assert.equal(second.code, 0, second.stderr);
  assert.equal(second.stdout.trim(), 'core.hooksPath already .githooks');
  assert.equal(repo.git('config', 'core.hooksPath').trim(), '.githooks');
});

test('the hook rejects a non-conventional header and accepts a conventional one', async (t) => {
  const repo = await fixtureRepo();
  t.after(() => repo.cleanup());
  repo.git('config', 'core.hooksPath', '.githooks');

  const stderr = failedCommit(repo.dir, ['commit', '--allow-empty', '-m', 'update stuff']);
  assert.match(stderr, /invalid commit header/);
  repo.git('commit', '--allow-empty', '-m', 'feat: x');
});

test('the hook applies in a linked worktree', async (t) => {
  const repo = await fixtureRepo();
  t.after(() => repo.cleanup());
  repo.git('config', 'core.hooksPath', '.githooks');
  const wt = await linkedWorktree(repo);
  try {
    const stderr = failedCommit(wt.dir, ['commit', '--allow-empty', '-m', 'update stuff']);
    assert.match(stderr, /invalid commit header/);
    wt.git('commit', '--allow-empty', '-m', 'feat: x');
  } finally {
    await wt.cleanup();
  }
});

test('another core.hooksPath value is refused unless --force is given', async (t) => {
  const repo = await fixtureRepo();
  t.after(() => repo.cleanup());
  const script = join(repo.dir, 'scripts', 'skills.mts');
  repo.git('config', 'core.hooksPath', '/somewhere/else');

  const refused = await runNode(script, ['install-hooks'], { cwd: repo.dir });
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /core\.hooksPath is '\/somewhere\/else'; refusing to replace it \(use --force\)/);
  assert.equal(repo.git('config', 'core.hooksPath').trim(), '/somewhere/else');

  const forced = await runNode(script, ['install-hooks', '--force'], { cwd: repo.dir });
  assert.equal(forced.code, 0, forced.stderr);
  assert.equal(forced.stdout.trim(), 'core.hooksPath set to .githooks');
  assert.equal(repo.git('config', 'core.hooksPath').trim(), '.githooks');
});

test('outside a checkout the error has no stack trace', async (t) => {
  const repo = await fixtureRepo();
  t.after(() => repo.cleanup());
  const outside = mkdtempSync(join(tmpdir(), 'no-checkout-'));
  try {
    const result = await runNode(join(repo.dir, 'scripts', 'skills.mts'), ['install-hooks'], { cwd: outside });
    assert.equal(result.code, 1);
    assert.match(result.stderr, /not a git checkout \(or git not found\)/);
    assert.doesNotMatch(result.stderr, /\n\s+at /);
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});

// -- real git messages -------------------------------------------------------------------------

test('a real verbose commit with the default comment char is accepted', async (t) => {
  const c = await captureRepo(t);
  const message = verboseCommit(c);
  assert.ok(message.includes(`#${SCISSORS}`), message);
  assert.ok(message.includes('diff --git'), message);
  assert.equal(checkCommitMsg(message, 'file'), null);
});

test('a real verbose commit with core.commentChar=; is accepted', async (t) => {
  const c = await captureRepo(t);
  const message = verboseCommit(c, ['-c', 'core.commentChar=;']);
  assert.ok(message.includes(`;${SCISSORS}`), message);
  assert.ok(message.includes('diff --git'), message);
  assert.equal(checkCommitMsg(message, 'file', ';'), null);
});

test('core.commentString takes precedence over core.commentChar', async (t) => {
  const c = await captureRepo(t);
  c.repo.git('config', 'core.commentChar', ';');
  c.repo.git('config', 'core.commentString', '%');
  assert.equal(gitCommentChar(c.repo.dir), '%');

  const message = verboseCommit(c, ['-c', 'core.commentString=%']);
  assert.ok(message.includes(`%${SCISSORS}`), message);
  assert.equal(checkCommitMsg(message, 'file', '%'), null);
});

test('a real merge message starts with Merge branch and is accepted', async (t) => {
  const c = await captureRepo(t);
  commitWithHook(c, ['commit', '--allow-empty', '-m', 'feat: a']);
  c.repo.git('checkout', '-q', '-b', 'feature');
  writeFileSync(join(c.repo.dir, 'b.txt'), 'b\n');
  c.repo.git('add', 'b.txt');
  commitWithHook(c, ['commit', '-m', 'feat: b']);
  c.repo.git('checkout', '-q', 'main');
  writeFileSync(join(c.repo.dir, 'c.txt'), 'c\n');
  c.repo.git('add', 'c.txt');
  commitWithHook(c, ['commit', '-m', 'feat: c']);
  commitWithHook(c, ['merge', '--no-ff', '--no-edit', 'feature']);

  const message = readFileSync(c.capture, 'utf8');
  assert.ok(message.startsWith("Merge branch 'feature'"), message);
  assert.equal(checkCommitMsg(message, 'file'), null);
});

// -- CLI and build -----------------------------------------------------------------------------

test('the workflow rejects a non-conventional title through the copy', async (t) => {
  const repo = await fixtureRepo();
  t.after(() => repo.cleanup());
  assert.ok(existsSync(join(repo.dir, '.agents', 'harness', 'commits', 'cli.mjs')), 'the fixture has no copy');
  // The fixture's scripts/skills.mts would delegate to the same copy, so the fallback would give
  // the same verdict and hide a missing `if` branch (design D9). This stub fails instead, so only
  // the copy branch can satisfy the assertions below.
  writeFileSync(
    join(repo.dir, 'scripts', 'skills.mts'),
    "process.stderr.write('fallback checker ran\\n');\nprocess.exitCode = 3;\n",
  );
  const result = runPrTitleStep(repo.dir, 'update stuff');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /invalid commit header: 'update stuff'/);
});

test('the workflow falls back to the base checker without the copy', async (t) => {
  const repo = await fixtureRepo();
  t.after(() => repo.cleanup());
  rmSync(join(repo.dir, '.agents', 'harness', 'commits'), { recursive: true, force: true });
  // Stands in for the base commit's own checker, which the workflow runs when the base has no
  // copy (design D9); it records its arguments so the test can assert them.
  writeFileSync(
    join(repo.dir, 'scripts', 'skills.mts'),
    "import { writeFileSync } from 'node:fs';\nwriteFileSync('argv.json', JSON.stringify(process.argv.slice(2)));\n",
  );
  const result = runPrTitleStep(repo.dir, 'feat: x');
  assert.equal(result.status, 0, result.stderr);
  const argv = JSON.parse(readFileSync(join(repo.dir, 'argv.json'), 'utf8'));
  assert.deepEqual(argv, ['check-commit-msg', '--text=feat: x']);
});

test('the title stays data through the workflow shell line', async (t) => {
  const repo = await fixtureRepo();
  t.after(() => repo.cleanup());
  const result = runPrTitleStep(repo.dir, 'feat: $(touch pwned)');
  assert.equal(result.status, 0, result.stderr);
  assert.ok(!existsSync(join(repo.dir, 'pwned')), 'the title was executed as shell code');
});

test('check-commit-msg names the missing copy', async (t) => {
  const repo = await fixtureRepo();
  t.after(() => repo.cleanup());
  rmSync(join(repo.dir, '.agents', 'harness', 'commits'), { recursive: true, force: true });
  const script = join(repo.dir, 'scripts', 'skills.mts');
  const result = await runNode(script, ['check-commit-msg', '--text=feat: x'], { cwd: repo.dir });
  assert.equal(result.code, 1);
  assert.match(
    result.stderr,
    /error: \.agents\/harness\/commits\/cli\.mjs is missing; restore \.agents\/harness from a commit that has it/,
  );
});

test('the CLI checks titles and commit message files', async (t) => {
  const repo = await fixtureRepo();
  t.after(() => repo.cleanup());
  const script = join(repo.dir, 'scripts', 'skills.mts');

  const okTitle = await runNode(script, ['check-commit-msg', '--text=feat(harness-audit): add sandbox checks'], {
    cwd: repo.dir,
  });
  assert.equal(okTitle.code, 0, okTitle.stderr);

  const badTitle = await runNode(script, ['check-commit-msg', '--text=Added sandbox checks'], { cwd: repo.dir });
  assert.equal(badTitle.code, 1);
  assert.match(badTitle.stderr, /invalid commit header: 'Added sandbox checks'/);

  const file = join(repo.dir, 'COMMIT_EDITMSG');
  writeFileSync(file, 'feat: x\n\n# comment\n');
  const okFile = await runNode(script, ['check-commit-msg', file], { cwd: repo.dir });
  assert.equal(okFile.code, 0, okFile.stderr);

  writeFileSync(file, 'update stuff\n');
  const badFile = await runNode(script, ['check-commit-msg', file], { cwd: repo.dir });
  assert.equal(badFile.code, 1);
  assert.match(badFile.stderr, /invalid commit header: 'update stuff'/);
});

test('build-pages writes the catalog through the CLI', async () => {
  const parent = mkdtempSync(join(tmpdir(), 'build-pages-'));
  try {
    const out = join(parent, 'site');
    const result = await runNode(CLI, ['build-pages', '--version', '0.1.0', '--out', out], {
      cwd: ROOT,
      env: { GITHUB_REPOSITORY: 'raidenyn/agentic-development-skills' },
    });
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stderr, '', 'build-pages wrote to stderr');
    const index = JSON.parse(readFileSync(join(out, 'opencode', 'index.json'), 'utf8'));
    const names = index.skills.map((skill: { name: string }) => skill.name);
    assert.ok(names.includes('harness-audit'), names.join(', '));
    const source = readFileSync(join(ROOT, 'modules', 'onboarding', 'skills', 'harness-audit', 'SKILL.md'), 'utf8');
    const stamped = source.replace('\n---\n', '\nmetadata:\n  agentic-development-skills-release: "0.1.0"\n---\n');
    assert.equal(readFileSync(join(out, 'opencode', 'harness-audit', 'SKILL.md'), 'utf8'), stamped);
    const market = JSON.parse(readFileSync(join(out, 'claude', 'marketplace.json'), 'utf8'));
    const audit = market.plugins.find((plugin: { name: string }) => plugin.name === 'harness-audit');
    assert.equal(audit.source.path, 'skills/harness-audit');
    assert.equal(audit.source.ref, 'dist-v0.1.0');
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test('new scaffolds into a module through the CLI and validate accepts it', async (t) => {
  const repo = await fixtureRepo();
  t.after(() => repo.cleanup());
  copySkillAuthoringApi(repo.dir);
  const script = join(repo.dir, 'scripts', 'skills.mts');

  const missing = await runNode(script, ['new', 'my-skill', 'Use when testing.'], { cwd: repo.dir });
  assert.equal(missing.code, 1);
  assert.equal(missing.stdout, 'error: --module must name one of: demo, skill-authoring\n');
  assert.ok(!existsSync(join(repo.dir, 'modules', 'demo', 'skills', 'my-skill')));

  const created = await runNode(script, ['new', 'my-skill', 'Use when testing.', '--module', 'demo'], {
    cwd: repo.dir,
  });
  assert.equal(created.code, 0, created.stdout + created.stderr);
  assert.ok(existsSync(join(repo.dir, 'modules', 'demo', 'skills', 'my-skill', 'SKILL.md')));
  const market = JSON.parse(readFileSync(join(repo.dir, '.claude-plugin', 'marketplace.json'), 'utf8'));
  const entry = market.plugins.find((plugin: { name: string }) => plugin.name === 'my-skill');
  assert.equal(entry.source, './modules/demo/skills/my-skill');

  const validate = await runNode(script, ['validate'], { cwd: repo.dir });
  assert.equal(validate.code, 0, validate.stdout + validate.stderr);
  assert.match(validate.stdout, /2 skill\(s\), 0 error\(s\)/);
});

// -- no dependencies ---------------------------------------------------------------------------

test('without node_modules every command but build-pages runs', async () => {
  const temp = mkdtempSync(join(tmpdir(), 'no-node-modules-'));
  try {
    const root = await makeRepo(temp, { demo: { 'SKILL.md': skillMd('demo') } });
    cpSync(join(ROOT, 'scripts'), join(root, 'scripts'), { recursive: true });
    copySkillAuthoringApi(root);
    cpSync(join(ROOT, '.agents', 'harness', 'commits'), join(root, '.agents', 'harness', 'commits'), {
      recursive: true,
    });
    cpSync(join(ROOT, '.githooks'), join(root, '.githooks'), { recursive: true });
    chmodSync(join(root, '.githooks', 'commit-msg'), 0o755);
    runGit(root, ['init', '-q', '-b', 'main']);
    runGit(root, ['add', '-A']);
    runGit(root, ['commit', '-q', '-m', 'chore: fixture']);
    const script = join(root, 'scripts', 'skills.mts');

    const check = await runNode(script, ['check-commit-msg', '--text', 'feat: x'], { cwd: root });
    assert.equal(check.code, 0, check.stderr);

    const hooks = await runNode(script, ['install-hooks'], { cwd: root });
    assert.equal(hooks.code, 0, hooks.stderr);

    const validate = await runNode(script, ['validate'], { cwd: root });
    assert.deepEqual(validate, { code: 0, stdout: '1 skill(s), 0 error(s), 0 warning(s)\n', stderr: '' });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

/** The manifest of the fixture's demo module, whose one tool ships in the skill demo. */
const DEMO_MANIFEST = {
  name: 'demo',
  description: 'A demo module.',
  layer: 'checks',
  uses: [],
  external: [],
  offers: { api: [], contracts: [], extensionPoints: [] },
  specs: [],
  tools: { demo: { skill: 'demo', copy: [] } },
  misplaced: [],
};

test('without node_modules build-pages names the install hint before it builds', async () => {
  const temp = mkdtempSync(join(tmpdir(), 'no-yaml-'));
  try {
    const root = await makeRepo(temp, { demo: { 'SKILL.md': skillMd('demo') } });
    cpSync(join(ROOT, 'scripts'), join(root, 'scripts'), { recursive: true });
    copySkillAuthoringApi(root);
    // The tool makes the build call Biome, which node_modules would hold too.
    const demo = join(root, 'modules', 'demo');
    writeFileSync(join(demo, 'module.json'), JSON.stringify(DEMO_MANIFEST));
    mkdirSync(join(demo, 'src', 'demo'), { recursive: true });
    writeFileSync(join(demo, 'src', 'demo', 'cli.mts'), 'export const demo: number = 1;\n');
    const out = join(temp, 'site');

    const script = join(root, 'scripts', 'skills.mts');
    const result = await runNode(script, ['build-pages', '--version', '0.9.0', '--out', out], { cwd: root });
    assert.equal(result.code, 1, result.stdout + result.stderr);
    assert.equal(result.stderr, 'yaml is required: pnpm install --frozen-lockfile\n');
    assert.equal(result.stdout, '');
    assert.ok(!existsSync(join(root, 'dist')), 'dist/ was written');
    assert.ok(!existsSync(out), 'the output directory was written');
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

// -- claude marketplace ------------------------------------------------------------------------

test('the generated marketplace passes claude plugin validate', { skip: !onPath('pnpm') }, async () => {
  const temp = mkdtempSync(join(tmpdir(), 'claude-validate-'));
  try {
    const root = await makeRepo(temp, { demo: { 'SKILL.md': skillMd('demo') } });
    const out = join(temp, 'site');
    writeDist(root);
    assert.equal(await buildPages('0.1.0', out, 'owner/repo', root), 0);
    const scratch = join(temp, 'scratch');
    mkdirSync(join(scratch, '.claude-plugin'), { recursive: true });
    copyFileSync(join(out, 'claude', 'marketplace.json'), join(scratch, '.claude-plugin', 'marketplace.json'));

    const result = spawnSync('pnpm', ['dlx', '@anthropic-ai/claude-code@2.1.330', 'plugin', 'validate', scratch], {
      cwd: temp,
      env: process.env,
      encoding: 'utf8',
      timeout: 240_000,
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout + result.stderr, /Validation passed/);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

// -- build-pages on this repository's built skills ---------------------------------------------------
// test:integration builds dist/ first, so these read the current build of this checkout.

type Built = { code: number; output: string };

/** Runs buildPages on this checkout with both console streams captured. */
async function buildRoot(version: string, out: string, slug: string): Promise<Built> {
  const lines: string[] = [];
  const originalLog = console.log;
  const originalError = console.error;
  console.log = (...args: unknown[]) => lines.push(args.map(String).join(' '));
  console.error = (...args: unknown[]) => lines.push(args.map(String).join(' '));
  try {
    return { code: await buildPages(version, out, slug, ROOT), output: lines.join('\n') };
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }
}

/** Every file under dir as POSIX paths relative to it. */
function relativeFiles(dir: string, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    return entry.isDirectory() ? relativeFiles(join(dir, entry.name), rel) : [rel];
  });
}

/** Asserts that every <dir>/<skill>/SKILL.md parses with the release stamp in its metadata. */
function assertStampedCatalog(dir: string, version: string): void {
  const skills = readdirSync(dir, { withFileTypes: true }).filter(
    (entry) => entry.isDirectory() && entry.name !== 'groups',
  );
  assert.ok(skills.length > 0, `${dir} has no skill directories`);
  for (const skill of skills) {
    const frontmatter = readFrontmatter(readFileSync(join(dir, skill.name, 'SKILL.md'), 'utf8'));
    assert.ok(frontmatter.ok, skill.name);
    const { metadata } = frontmatter.data as { metadata?: Record<string, unknown> };
    assert.equal(metadata?.[STAMP_KEY], version, skill.name);
  }
}

/** A fresh output path in its own temp parent, removed after the test. */
function outPath(t: TestContext): string {
  const parent = mkdtempSync(join(tmpdir(), 'pages-root-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  return join(parent, 'site');
}

test('build-pages leaves the committed marketplace unchanged', async (t) => {
  const path = join(ROOT, '.claude-plugin', 'marketplace.json');
  const before = readFileSync(path);
  const result = await buildRoot('0.2.0', outPath(t), 'o/r');
  assert.equal(result.code, 0, result.output);
  assert.deepEqual(readFileSync(path), before);
});

test('build-pages publishes the harness assets from the real repo', async (t) => {
  const version = '0.0.1';
  const out = outPath(t);
  const result = await buildRoot(version, out, 'raidenyn/agentic-development-skills');
  assert.equal(result.code, 0, result.output);
  const index = JSON.parse(readFileSync(join(out, 'opencode', 'index.json'), 'utf8'));
  const files = new Map<string, string[]>(
    index.skills.map((entry: any): [string, string[]] => [entry.name, entry.files]),
  );
  for (const skill of ['harness-setup', 'project-conductor']) {
    const assets = relativeFiles(join(ROOT, 'dist', 'skills', skill, 'assets')).map((rel) => `assets/${rel}`);
    assert.ok(assets.length > 0, skill);
    for (const rel of assets) {
      assert.ok(files.get(skill)?.includes(rel), `${skill}: ${rel} is missing from the catalog`);
      assert.ok(statSync(join(out, 'opencode', skill, rel)).isFile(), `${skill}: ${rel} was not copied`);
    }
  }
  for (const [skill, listed] of files) {
    if (!skill.startsWith('agent-harness-')) continue;
    assert.deepEqual(
      listed.filter((rel) => rel.startsWith('assets/')),
      [],
      `${skill} is a day-to-day skill and lists no assets`,
    );
  }
  assertStampedCatalog(join(out, 'opencode'), version);
  for (const group of readdirSync(join(out, 'opencode', 'groups'))) {
    assertStampedCatalog(join(out, 'opencode', 'groups', group), version);
  }
});

test('build-pages: the stamped catalog skills pass validate', async (t) => {
  const version = '0.9.0';
  const out = outPath(t);
  const result = await buildRoot(version, out, 'o/r');
  assert.equal(result.code, 0, result.output);
  // validate() checks the source before the build; this proves the stamped catalog validates too.
  const repo = mkdtempSync(join(tmpdir(), 'validate-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  // The catalog is flat; each copy goes back to the module folder its marketplace source names.
  const market = JSON.parse(readFileSync(join(ROOT, '.claude-plugin', 'marketplace.json'), 'utf8'));
  for (const entry of market.plugins) {
    if (entry.source.startsWith('./groups/')) continue;
    cpSync(join(out, 'opencode', entry.name), join(repo, entry.source), { recursive: true });
  }
  cpSync(join(ROOT, 'groups'), join(repo, 'groups'), { recursive: true });
  cpSync(join(ROOT, '.claude-plugin', 'marketplace.json'), join(repo, '.claude-plugin', 'marketplace.json'));
  assert.equal(await validate(repo, () => {}), 0);
  assertStampedCatalog(join(out, 'opencode'), version);
});

test('build-pages publishes the four groups of this repository', async (t) => {
  const out = outPath(t);
  const result = await buildRoot('0.2.0', out, 'o/r');
  assert.equal(result.code, 0, result.output);
  const groups = join(out, 'opencode', 'groups');
  const members = Object.fromEntries(
    readdirSync(groups).map((group) => {
      const index = JSON.parse(readFileSync(join(groups, group, 'index.json'), 'utf8'));
      return [group, index.skills.map((skill: { name: string }) => skill.name)];
    }),
  );
  assert.deepEqual(members, {
    'board-runs': ['project-conductor', 'task-run'],
    'feature-planning': ['feature-rfc', 'milestone-breakdown', 'rfc-breakdown', 'task-publishing'],
    'harness-daily': [
      'agent-harness-commits',
      'agent-harness-conductor-guards',
      'agent-harness-hook-runtime',
      'agent-harness-hooked-rules',
      'agent-harness-instruction-files',
      'agent-harness-rule-engine',
      'agent-harness-superspec-guards',
      'agent-harness-telemetry',
      'agent-harness-verify-gate',
    ],
    'harness-onboarding': ['harness-audit', 'harness-setup', 'superspec-setup'],
  });
});

test('scan finds no error on the built skills of this repository and writes SARIF', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'skills-scan-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 's.sarif');
  const result = await runNode(CLI, ['scan', '--sarif', file], { cwd: ROOT });
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout.trimEnd().split('\n').at(-1)!, /, 0 error\(s\), /);
  const sarif = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(
    sarif.runs[0].results.filter((found: { level: string }) => found.level === 'error'),
    [],
  );
});
