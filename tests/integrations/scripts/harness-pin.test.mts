// Proves scripts/harness-pin.mts end to end on a fixture repository: the real hook-runtime and
// verify-gate tools are built and installed at an older version and committed, a newer release is
// published as the built tag dist-v0.2.0 against a bare file:// remote and fetched, and the pin
// installs it through the built tools' own update in a temporary checkout. Integration only: it runs
// git, the real build (Biome) and the built tools. gh is answered by the injected runner, and the
// wrappers below act as another program writing to the working tree while the updates run.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { after, test } from 'node:test';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { installTool } from '../../../modules/hook-runtime/api/lib/install.mts';
import { writeBuild } from '../../../scripts/build.mts';
import { checkPin, pin, RECORD, readRecord, status as pinStatus } from '../../../scripts/harness-pin.mts';
import { publishBuilt } from '../../../scripts/publish-built.mts';
import { realRun } from '../../../scripts/skills/git.mts';
import type { Run } from '../../../scripts/skills/git.types.mts';
import { stubOnboarding } from '../../support/stub-onboarding.mts';

const REPO = fileURLToPath(new URL('../../..', import.meta.url));
const MODULES = [
  'hook-runtime',
  'telemetry',
  'verify-gate',
  'rule-engine',
  'instruction-files',
  'hooked-rules',
  'commits',
  'superspec-guards',
  'execution',
];
// Every tool with a tool.json, in install order: the engine before the plug-ins it delivers. All ship
// from the one setup skill.
const TOOLS: Record<string, string> = Object.fromEntries(
  [
    'hook-runtime',
    'verify-gate',
    'rule-engine',
    'instruction-files',
    'hooked-rules',
    'commits',
    'superspec-guards',
    'conductor-guards',
  ].map((tool) => [tool, 'harness-setup']),
);
const MODULE_OF: Record<string, string> = { 'conductor-guards': 'execution' };
const HARNESS_CONFIG = '{"verify-gate": {"command": ["node", "--version"]}}\n';

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function tempFolder(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function commitAll(root: string, message: string): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', message);
}

/** Runs node with args in cwd and returns its exit code and both streams. */
function node(cwd: string, ...args: string[]): { code: number | null; out: string } {
  const result = spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
  return { code: result.status, out: `${result.stdout}${result.stderr}` };
}

/** A Run that answers `gh release view` as a published release and hands the rest to realRun. */
const ghRun: Run = (cmd, args, opts) => {
  if (cmd !== 'gh') return realRun(cmd, args, opts);
  return { status: 0, stdout: '{"isDraft":false,"isPrerelease":false}\n' };
};

/** Copies the real modules the two tools need, tests left out. */
function copyModules(root: string): void {
  for (const module of MODULES) {
    for (const part of ['module.json', 'api', 'src', 'skills', 'rules']) {
      const from = join(REPO, 'modules', module, part);
      if (!existsSync(from)) continue;
      cpSync(from, join(root, 'modules', module, part), {
        recursive: true,
        filter: (path) => !path.endsWith('.test.mts'),
      });
    }
  }
  writeFileSync(join(root, 'modules', 'repo.json'), '{"specs": []}\n');
  stubOnboarding(root, MODULES);
  writeFileSync(join(root, '.gitignore'), 'dist/\n');
}

/** Builds the fixture's tools and installs them from dist/, hook-runtime first, then commits. */
function installOlderTools(root: string): void {
  writeBuild(root);
  mkdirSync(join(root, '.agents'), { recursive: true });
  writeFileSync(join(root, '.agents', 'harness.json'), HARNESS_CONFIG);
  for (const [tool, skill] of Object.entries(TOOLS)) {
    const result = node(root, join(root, 'dist', 'skills', skill, 'assets', tool, 'cli.mjs'), 'install');
    assert.equal(result.code, 0, result.out);
  }
  commitAll(root, 'chore: install the tools of 0.1.0');
}

/** Gives every tool a newer version in its source and commits it. */
function bumpTools(root: string): void {
  for (const tool of Object.keys(TOOLS)) {
    const file = join(root, 'modules', MODULE_OF[tool] ?? tool, 'src', tool, 'tool.json');
    const meta = JSON.parse(readFileSync(file, 'utf8'));
    meta.version = '9.0.0';
    writeFileSync(file, `${JSON.stringify(meta)}\n`);
  }
  commitAll(root, 'feat: the tools of 0.2.0');
}

/** Publishes dist-v0.2.0 for the release tag v0.2.0 at HEAD to the bare remote and fetches it. */
function publishRelease(root: string): void {
  git(root, 'tag', 'v0.2.0');
  git(root, 'push', '-q', 'origin', 'main', 'v0.2.0');
  const log = console.log;
  console.log = () => {};
  try {
    assert.equal(publishBuilt(root, { run: ghRun }), 0);
  } finally {
    console.log = log;
  }
  git(root, 'fetch', '-q', 'origin', 'refs/tags/dist-v0.2.0:refs/tags/dist-v0.2.0');
}

/** The skills/ tree of a built tag, extracted to a temporary folder. */
function extract(root: string, tag: string): string {
  const dir = tempFolder('harness-pin-extract-');
  const tar = join(dir, 'built.tar');
  git(root, 'archive', '--format=tar', `--output=${tar}`, tag, 'skills');
  execFileSync('tar', ['-xf', tar, '-C', dir]);
  rmSync(tar);
  return dir;
}

/** Makes the release <version>: a parentless built tag from dist-v0.2.0 changed by mutate, and v<version>. */
function deriveRelease(root: string, version: string, mutate: (skills: string) => void): void {
  const dir = extract(root, 'dist-v0.2.0');
  mutate(join(dir, 'skills'));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '-A');
  git(dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', `build: ${version}`);
  git(root, 'fetch', '-q', dir, 'HEAD');
  git(root, 'tag', `dist-v${version}`, 'FETCH_HEAD');
  git(root, 'tag', `v${version}`);
}

let base: Promise<string> | null = null;

/** The fixture every test copies: tools of 0.1.0 installed and committed, releases 0.2.0 to 0.2.2. */
async function makeBase(): Promise<string> {
  const remote = join(tempFolder('harness-pin-remote-'), 'remote.git');
  git(dirname(remote), 'init', '-q', '--bare', '-b', 'main', remote);
  const root = join(tempFolder('harness-pin-base-'), 'repo');
  mkdirSync(root);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.com');
  git(root, 'config', 'user.name', 'Test');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'remote', 'add', 'origin', `file://${remote}`);
  copyModules(root);
  commitAll(root, 'feat: skills');
  installOlderTools(root);
  bumpTools(root);
  publishRelease(root);
  deriveRelease(root, '0.2.1', (skills) => {
    writeFileSync(join(skills, TOOLS['verify-gate'], 'assets', 'verify-gate', 'cli.mjs'), 'process.exit(1);\n');
  });
  deriveRelease(root, '0.2.2', (skills) => {
    // Only the gate is missing: the skill folder still holds the hook runtime.
    rmSync(join(skills, TOOLS['verify-gate'], 'assets', 'verify-gate'), { recursive: true });
  });
  return root;
}

/** A fresh copy of the base fixture for one test. */
async function fixture(): Promise<string> {
  base ??= makeBase();
  const root = join(tempFolder('harness-pin-repo-'), 'repo');
  cpSync(await base, root, { recursive: true });
  return root;
}

type Pinned = { code: number; out: string; stage: string | null };
type Captured = { code: number; out: string };

/** Runs fn with console captured and returns its exit code and every printed line. */
function captured(t: TestContext, fn: () => number): Captured {
  const log = t.mock.method(console, 'log', () => {});
  const err = t.mock.method(console, 'error', () => {});
  try {
    const code = fn();
    const lines = [...log.mock.calls, ...err.mock.calls].map((call) => call.arguments.join(' '));
    return { code, out: lines.join('\n') };
  } finally {
    log.mock.restore();
    err.mock.restore();
  }
}

/** Runs pin with console captured; onUpdate runs before each tool's update, given the tool name. */
function runPin(t: TestContext, root: string, version: string, onUpdate?: (tool: string) => void): Pinned {
  let stage: string | null = null;
  const run: Run = (cmd, args, opts) => {
    if (cmd === 'git' && args[0] === 'worktree' && args[1] === 'add') stage = args.at(-2) ?? null;
    const tool = cmd === 'node' && args[1] === 'update' ? /([^/]+)\/cli\.mjs$/.exec(args[0])?.[1] : undefined;
    if (tool !== undefined && onUpdate !== undefined) onUpdate(tool);
    return realRun(cmd, args, opts);
  };
  const log = t.mock.method(console, 'log', () => {});
  const err = t.mock.method(console, 'error', () => {});
  try {
    const code = pin(version, root, run);
    const lines = [...log.mock.calls, ...err.mock.calls].map((call) => call.arguments.join(' '));
    return { code, out: lines.join('\n'), stage };
  } finally {
    log.mock.restore();
    err.mock.restore();
  }
}

/** No extra checkout is registered and the pin's temporary folder is gone. */
function assertCleanedUp(root: string, pinned: Pinned): void {
  const worktrees = git(root, 'worktree', 'list', '--porcelain').split('\n');
  assert.equal(worktrees.filter((line) => line.startsWith('worktree ')).length, 1, worktrees.join('\n'));
  assert.ok(pinned.stage !== null, 'the pin made a temporary checkout');
  assert.equal(existsSync(dirname(pinned.stage)), false, 'the temporary folder is gone');
}

/** The porcelain status lines, each line's leading status column kept. */
function status(root: string): string {
  const args = ['status', '--porcelain', '--untracked-files=all'];
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trimEnd();
}

/** Every file under dir, relative to dir, sorted. */
function filesUnder(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .sort();
}

function assertSameFiles(actual: string, expected: string): void {
  const files = filesUnder(expected);
  assert.deepEqual(filesUnder(actual), files);
  for (const file of files) {
    assert.ok(readFileSync(join(actual, file)).equals(readFileSync(join(expected, file))), `${file} differs`);
  }
}

function assertChecksPass(root: string): void {
  for (const tool of Object.keys(TOOLS)) {
    const result = node(root, join('.agents', 'harness', tool, 'cli.mjs'), 'check');
    assert.equal(result.code, 0, `${tool} check: ${result.out}`);
  }
}

/** Every installed tool equals the built tag's tool, its check passes and the record names the release. */
function assertPinned(root: string): void {
  const built = extract(root, 'dist-v0.2.0');
  for (const [tool, skill] of Object.entries(TOOLS)) {
    assertSameFiles(join(root, '.agents', 'harness', tool), join(built, 'skills', skill, 'assets', tool));
  }
  assertChecksPass(root);
  assert.deepEqual(readRecord(root), {
    release: '0.2.0',
    commit: git(root, 'rev-parse', 'refs/tags/dist-v0.2.0^{commit}'),
  });
  assert.ok(readFileSync(join(root, RECORD), 'utf8').endsWith('}\n'), 'the record ends with a newline');
}

test('a newer release replaces the installed tools and writes the record', async (t) => {
  const root = await fixture();
  const pinned = runPin(t, root, '0.2.0');
  assert.equal(pinned.code, 0, pinned.out);
  assertPinned(root);
  assertCleanedUp(root, pinned);
});

test('a folder the release no longer has is removed, not left empty', async (t) => {
  const root = await fixture();
  const dir = extract(root, 'dist-v0.2.0');
  const tool = join(dir, 'skills', TOOLS['verify-gate'], 'assets', 'verify-gate');
  mkdirSync(join(tool, 'old', 'deep'), { recursive: true });
  writeFileSync(join(tool, 'old', 'deep', 'gone.mjs'), 'export {};\n');
  const updated = node(root, join(tool, 'cli.mjs'), 'update');
  assert.equal(updated.code, 0, updated.out);
  commitAll(root, 'chore: install a tool with one more folder');
  const old = join(root, '.agents', 'harness', 'verify-gate', 'old');
  assert.ok(existsSync(join(old, 'deep', 'gone.mjs')));
  const pinned = runPin(t, root, '0.2.0');
  assert.equal(pinned.code, 0, pinned.out);
  assert.equal(existsSync(old), false, 'the emptied folders are gone');
  assertPinned(root);
});

test('an edited copy is refused with its check message until it is restored', async (t) => {
  const root = await fixture();
  const before = git(root, 'rev-parse', 'HEAD');
  const cli = join(root, '.agents', 'harness', 'verify-gate', 'cli.mjs');
  writeFileSync(cli, `${readFileSync(cli, 'utf8')}// edited\n`);
  commitAll(root, 'chore: edit the copy');
  const refused = runPin(t, root, '0.2.0');
  assert.equal(refused.code, 1, refused.out);
  assert.match(refused.out, /verify-gate/);
  assert.match(refused.out, /cli\.mjs differs from the lock/);
  assert.match(refused.out, /git checkout \S+ -- \.agents\/harness/);
  assert.equal(status(root), '');
  assertCleanedUp(root, refused);

  git(root, 'checkout', before, '--', '.agents/harness');
  commitAll(root, 'chore: restore the copy');
  assertChecksPass(root);
  const pinned = runPin(t, root, '0.2.0');
  assert.equal(pinned.code, 0, pinned.out);
  assertPinned(root);
  assertCleanedUp(root, pinned);
});

test('a release that needs the rule engine is refused where only the old hooked-rules is installed', async (t) => {
  const root = await fixture();
  rmSync(join(root, '.agents'), { recursive: true });
  mkdirSync(join(root, '.agents'));
  writeFileSync(join(root, '.agents', 'harness.json'), HARNESS_CONFIG);
  const built = join(root, 'dist', 'skills', 'harness-setup', 'assets');
  const runtime = node(root, join(built, 'hook-runtime', 'cli.mjs'), 'install');
  assert.equal(runtime.code, 0, runtime.out);
  // A stand-in for hooked-rules 0.17, which needed no engine: its own check passes.
  const old = tempFolder('harness-pin-old-');
  writeFileSync(join(old, 'tool.json'), '{"name": "hooked-rules", "version": "0.17.0"}\n');
  writeFileSync(join(old, 'cli.mjs'), 'process.exit(0);\n');
  const installed = installTool({ sourceDir: old, repoRoot: root, mode: 'install' });
  assert.equal(installed.code, 0, installed.messages.join('\n'));
  commitAll(root, 'chore: install hooked-rules 0.17');

  const pinned = runPin(t, root, '0.2.0');
  assert.equal(pinned.code, 1, pinned.out);
  assert.match(pinned.out, /hooked-rules needs rule-engine .*harness-setup/);
  assert.equal(status(root), '');
  assertCleanedUp(root, pinned);
});

test('a release without an installed tool is refused naming the tool', async (t) => {
  const root = await fixture();
  const pinned = runPin(t, root, '0.2.2');
  assert.equal(pinned.code, 1, pinned.out);
  assert.match(pinned.out, /verify-gate/);
  assert.ok(!pinned.out.includes('hook-runtime'), pinned.out);
  assert.equal(status(root), '');
  assertCleanedUp(root, pinned);
});

test('a failing update leaves the working tree with only the changes another program made', async (t) => {
  const root = await fixture();
  const pinned = runPin(t, root, '0.2.1', (tool) => {
    if (tool !== 'verify-gate') return;
    writeFileSync(join(root, 'untracked.txt'), 'new\n');
    writeFileSync(join(root, 'modules', 'repo.json'), '{"specs": [], "edited": true}\n');
  });
  assert.equal(pinned.code, 1, pinned.out);
  assert.match(pinned.out, /verify-gate/);
  assert.equal(status(root), ' M modules/repo.json\n?? untracked.txt');
  assert.equal(readFileSync(join(root, 'untracked.txt'), 'utf8'), 'new\n');
  assert.equal(readFileSync(join(root, 'modules', 'repo.json'), 'utf8'), '{"specs": [], "edited": true}\n');
  assertCleanedUp(root, pinned);
});

test('a path edited in the working tree during the updates is named and nothing is copied', async (t) => {
  const root = await fixture();
  const lock = join(root, '.agents', 'harness', 'lock.json');
  const edited = `${readFileSync(lock, 'utf8')}\n`;
  const pinned = runPin(t, root, '0.2.0', (tool) => {
    if (tool === 'hook-runtime') writeFileSync(lock, edited);
  });
  assert.equal(pinned.code, 1, pinned.out);
  assert.match(pinned.out, /\.agents\/harness\/lock\.json/);
  assert.equal(status(root), ' M .agents/harness/lock.json');
  assert.equal(readFileSync(lock, 'utf8'), edited);
  assertCleanedUp(root, pinned);
});

test('a file that cannot be written during the copy is named with how to restore the tree', async (t) => {
  const root = await fixture();
  const lock = join(root, '.agents', 'harness', 'lock.json');
  const pinned = runPin(t, root, '0.2.0', (tool) => {
    if (tool === 'hook-runtime') chmodSync(lock, 0o444);
  });
  chmodSync(lock, 0o644);
  assert.equal(pinned.code, 1, pinned.out);
  assert.match(pinned.out, /\.agents\/harness\/lock\.json/);
  assert.match(pinned.out, /git checkout -- \.agents\/harness/);
  assertCleanedUp(root, pinned);
});

test('a commit made during the updates stops the pin before it copies anything', async (t) => {
  const root = await fixture();
  const file = join(root, 'opencode.json');
  const content = '{"fixture": "committed during the pin"}\n';
  const pinned = runPin(t, root, '0.2.0', (tool) => {
    if (tool !== 'hook-runtime') return;
    writeFileSync(file, content);
    commitAll(root, 'chore: change opencode.json');
  });
  assert.equal(pinned.code, 1, pinned.out);
  assert.match(pinned.out, /the working tree moved/);
  assert.equal(status(root), '');
  assert.equal(git(root, 'show', 'HEAD:opencode.json'), content.trim());
  assert.equal(readFileSync(file, 'utf8'), content);
  assert.equal(git(root, 'diff', '--name-only', 'HEAD~1', 'HEAD'), 'opencode.json');
  assertCleanedUp(root, pinned);
});

test('a malformed built tool.json is refused naming the tag and the tool', async (t) => {
  const root = await fixture();
  deriveRelease(root, '0.2.3', (skills) => {
    writeFileSync(join(skills, TOOLS['verify-gate'], 'assets', 'verify-gate', 'tool.json'), '{"name":');
  });
  const pinned = runPin(t, root, '0.2.3');
  assert.equal(pinned.code, 1, pinned.out);
  assert.match(pinned.out, /dist-v0\.2\.3/);
  assert.match(pinned.out, /verify-gate/);
  assert.equal(status(root), '');
  assertCleanedUp(root, pinned);
});

/** Writes a release record naming version and commit into the fixture. */
function writeRecord(root: string, version: string, commit: string): void {
  writeFileSync(join(root, RECORD), `${JSON.stringify({ release: version, commit })}\n`);
}

test('--check without a record fails, and passes with --allow-unpinned', async (t) => {
  const root = await fixture();
  const strict = captured(t, () => checkPin(root, false));
  assert.equal(strict.code, 1, strict.out);
  assert.match(strict.out, /not pinned/);
  const allowed = captured(t, () => checkPin(root, true));
  assert.equal(allowed.code, 0, allowed.out);
  assert.match(allowed.out, /not pinned to a release/);
});

test('--check passes on a pinned copy', async (t) => {
  const root = await fixture();
  const pinned = runPin(t, root, '0.2.0');
  assert.equal(pinned.code, 0, pinned.out);
  const checked = captured(t, () => checkPin(root, false));
  assert.equal(checked.code, 0, checked.out);
});

/** Updates verify-gate from another build: one file changed, one added and one removed. */
function updateFromOtherBuild(root: string): void {
  const dir = extract(root, 'dist-v0.2.0');
  const tool = join(dir, 'skills', TOOLS['verify-gate'], 'assets', 'verify-gate');
  writeFileSync(join(tool, 'lib', 'report.mjs'), `${readFileSync(join(tool, 'lib', 'report.mjs'), 'utf8')}// other\n`);
  writeFileSync(join(tool, 'lib', 'extra.mjs'), 'export {};\n');
  rmSync(join(tool, 'handler.mjs'));
  const result = node(root, join(tool, 'cli.mjs'), 'update');
  assert.equal(result.code, 0, result.out);
  assertChecksPass(root);
}

test('--check names each file that differs, is missing or is extra after an update from another build', async (t) => {
  const root = await fixture();
  const pinned = runPin(t, root, '0.2.0');
  assert.equal(pinned.code, 0, pinned.out);
  updateFromOtherBuild(root);
  const checked = captured(t, () => checkPin(root, false));
  assert.equal(checked.code, 1, checked.out);
  assert.match(checked.out, /\.agents\/harness\/verify-gate\/lib\/report\.mjs differs/);
  assert.match(checked.out, /\.agents\/harness\/verify-gate\/handler\.mjs is missing/);
  assert.match(checked.out, /\.agents\/harness\/verify-gate\/lib\/extra\.mjs is extra/);
  assert.doesNotMatch(checked.out, /hook-runtime\//);
});

test('--check fails naming the tag and git fetch --tags when the recorded tag is absent', async (t) => {
  const root = await fixture();
  writeRecord(root, '0.9.9', 'a'.repeat(40));
  const checked = captured(t, () => checkPin(root, false));
  assert.equal(checked.code, 1, checked.out);
  assert.match(checked.out, /dist-v0\.9\.9/);
  assert.match(checked.out, /git fetch --tags/);
});

test('--check fails naming both commits when the built tag moved', async (t) => {
  const root = await fixture();
  const recorded = git(root, 'rev-parse', 'refs/tags/dist-v0.2.1^{commit}');
  const actual = git(root, 'rev-parse', 'refs/tags/dist-v0.2.0^{commit}');
  writeRecord(root, '0.2.0', recorded);
  const checked = captured(t, () => checkPin(root, false));
  assert.equal(checked.code, 1, checked.out);
  assert.match(checked.out, new RegExp(recorded));
  assert.match(checked.out, new RegExp(actual));
});

test('--status two releases behind names the pinned and newest versions and the distance', async (t) => {
  const root = await fixture();
  writeRecord(root, '0.2.0', git(root, 'rev-parse', 'refs/tags/dist-v0.2.0^{commit}'));
  const shown = captured(t, () => pinStatus(root));
  assert.equal(shown.code, 0, shown.out);
  assert.match(shown.out, /0\.2\.0/);
  assert.match(shown.out, /0\.2\.2/);
  assert.match(shown.out, /\b2 newer/);
});

test('--status without a record names the newest release, or that none has a built tag', async (t) => {
  const root = await fixture();
  const shown = captured(t, () => pinStatus(root));
  assert.equal(shown.code, 0, shown.out);
  assert.match(shown.out, /not pinned to a release/);
  assert.match(shown.out, /0\.2\.2/);

  git(root, 'tag', '-d', 'v0.2.0', 'v0.2.1', 'v0.2.2');
  const none = captured(t, () => pinStatus(root));
  assert.equal(none.code, 0, none.out);
  assert.match(none.out, /not pinned to a release/);
  assert.match(none.out, /no release has a built tag/);
});
