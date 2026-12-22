// Proves the published form end to end: scripts/publish-built.mts run against a fixture repository and a
// bare file:// remote pushes a parentless built tag that a shallow clone can install from, never moves it,
// and writes nothing to the fixture's index, working tree or tags. Integration only: it runs git, the
// real build (Biome) and the built hook-runtime cli.mjs. gh is answered by the injected runner.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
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

import { publishBuilt } from '../../../scripts/publish-built.mts';
import { realRun } from '../../../scripts/skills/git.mts';
import type { Run } from '../../../scripts/skills/git.types.mts';
import { runNode } from '../../support/process.mts';
import { stubOnboarding } from '../../support/stub-onboarding.mts';
import { tempRepo } from '../../support/temp.mts';

const REPO = fileURLToPath(new URL('../../..', import.meta.url));
const TOOL_SKILL = 'harness-setup';
const TEXT_SKILL = 'agent-harness-telemetry';
const TOOL_CLI = `skills/${TOOL_SKILL}/assets/hook-runtime/cli.mjs`;
// A data file in the tool whose bytes hold multi-byte UTF-8 characters, copied by the build unchanged.
const GLYPH_REL = 'modules/hook-runtime/src/hook-runtime/glyph.json';
const GROUP_REL = 'groups/demo-group/.claude-plugin/plugin.json';
const GLYPH = Buffer.from('{"glyph": "é → ✓ 日本"}\n', 'utf8');

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

type Fixture = { root: string; bare: string; url: string; main: string };
type Answer = 'published' | 'not found';

function tempFolder(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/** Exit status of a git command whose failure is the point. */
function gitStatus(cwd: string, ...args: string[]): number | null {
  return spawnSync('git', args, { cwd, stdio: 'ignore' }).status;
}

/** A Run that answers `gh release view` with the given answer and hands every other command to realRun. */
function ghRun(answer: Answer): Run {
  return (cmd, args, opts) => {
    if (cmd !== 'gh') return realRun(cmd, args, opts);
    assert.deepEqual(args.slice(0, 2), ['release', 'view']);
    if (answer === 'not found') return { status: 1, stdout: '', stderr: 'release not found' };
    return { status: 0, stdout: '{"isDraft":false,"isPrerelease":false}\n' };
  };
}

/** Copies the real hook-runtime (tool skill) and telemetry (text skill) modules, tests left out. */
function copyModules(root: string): void {
  for (const module of ['hook-runtime', 'telemetry']) {
    for (const part of ['module.json', 'api', 'src', 'skills']) {
      const from = join(REPO, 'modules', module, part);
      if (!existsSync(from)) continue;
      cpSync(from, join(root, 'modules', module, part), {
        recursive: true,
        filter: (path) => !path.endsWith('.test.mts'),
      });
    }
  }
  stubOnboarding(root, ['hook-runtime', 'telemetry']);
}

function writeFixtureFiles(root: string): void {
  copyModules(root);
  writeFileSync(join(root, 'modules', 'repo.json'), '{"specs": []}\n');
  writeFileSync(join(root, '.gitignore'), 'dist/\n');
  writeFileSync(join(root, GLYPH_REL), GLYPH);
  mkdirSync(dirname(join(root, GROUP_REL)), { recursive: true });
  writeFileSync(join(root, GROUP_REL), '{"name":"demo-group","dependencies":[]}\n');
}

/** A fixture repository with one commit on main, pushed to a bare file:// remote, and a staged file. */
async function fixture(): Promise<Fixture> {
  const bare = join(tempFolder('publish-built-remote-'), 'remote.git');
  git(dirname(bare), 'init', '-q', '--bare', '-b', 'main', bare);
  const repo = await tempRepo({ commit: false });
  dirs.push(repo.dir);
  const root = realpathSync(repo.dir);
  writeFixtureFiles(root);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'feat: skills');
  const url = `file://${bare}`;
  git(root, 'remote', 'add', 'origin', url);
  git(root, 'push', '-q', 'origin', 'main');
  writeFileSync(join(root, 'staged.txt'), 'staged\n');
  git(root, 'add', 'staged.txt');
  return { root, bare, url, main: git(root, 'rev-parse', 'HEAD') };
}

function tagAndPush(f: Fixture, tag: string): void {
  git(f.root, 'tag', tag);
  git(f.root, 'push', '-q', 'origin', tag);
}

/** Commits a change to a file of the text skill (a source change for the build). */
function commitSourceChange(f: Fixture, text: string): void {
  const file = join(f.root, 'modules', 'telemetry', 'skills', TEXT_SKILL, 'SKILL.md');
  writeFileSync(file, `${readFileSync(file, 'utf8')}\n${text}\n`);
  git(f.root, 'commit', '-q', '-m', 'docs: change the text skill', '--', file);
}

/** Every ref on the remote with the object it names. */
function remoteRefs(f: Fixture): string {
  return git(f.bare, 'for-each-ref', '--format=%(refname) %(objectname)');
}

function remoteTag(f: Fixture, tag: string): string | null {
  const out = git(f.bare, 'tag', '--list', tag);
  return out === '' ? null : git(f.bare, 'rev-parse', `refs/tags/${tag}^{commit}`);
}

/** Runs publishBuilt with console output captured, returning the exit code and the printed lines. */
function publish(t: TestContext, f: Fixture, answer: Answer): { code: number; out: string } {
  const log = t.mock.method(console, 'log', () => {});
  const err = t.mock.method(console, 'error', () => {});
  try {
    const code = publishBuilt(f.root, { run: ghRun(answer) });
    const lines = [...log.mock.calls, ...err.mock.calls].map((call) => call.arguments.join(' '));
    return { code, out: lines.join('\n') };
  } finally {
    log.mock.restore();
    err.mock.restore();
  }
}

/** Every file under dir, relative to dir, sorted; .git left out. */
function filesUnder(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .filter((path) => !path.startsWith('.git/'))
    .sort();
}

function assertSameFiles(actual: string, expected: string): void {
  const files = filesUnder(expected);
  assert.deepEqual(filesUnder(actual), files);
  for (const file of files) {
    assert.ok(readFileSync(join(actual, file)).equals(readFileSync(join(expected, file))), `${file} differs`);
  }
}

/** The built tag's tree lists only skills/ paths, its commit has no parent and is on no branch. */
function assertBuiltTag(f: Fixture, sha: string): void {
  const paths = git(f.bare, 'ls-tree', '-r', '--name-only', 'dist-v0.3.0').split('\n');
  assert.ok(
    paths.every((path) => path.startsWith('skills/') || path.startsWith('groups/')),
    paths.join('\n'),
  );
  assert.equal(git(f.bare, 'show', `dist-v0.3.0:${GROUP_REL}`), readFileSync(join(f.root, GROUP_REL), 'utf8').trim());
  for (const path of [TOOL_CLI, `skills/${TOOL_SKILL}/SKILL.md`, `skills/${TEXT_SKILL}/SKILL.md`, GROUP_REL]) {
    assert.ok(paths.includes(path), `${path} in the built tag`);
  }
  assert.equal(git(f.bare, 'rev-list', '--parents', '-n', '1', sha), sha, 'the built commit has no parent');
  assert.equal(git(f.bare, 'branch', '-a', '--contains', sha), '');
  assert.equal(git(f.root, 'branch', '-a', '--contains', sha), '');
}

/** A shallow clone of the built tag holds dist/skills/ byte for byte and none of the main history. */
function cloneBuiltTag(f: Fixture): string {
  const clone = join(tempFolder('publish-built-clone-'), 'clone');
  git(dirname(clone), 'clone', '-q', '--depth', '1', '--branch', 'dist-v0.3.0', f.url, clone);
  assert.notEqual(gitStatus(clone, 'cat-file', '-e', f.main), 0, 'the clone has no main commit');
  assertSameFiles(join(clone, 'skills'), join(f.root, 'dist', 'skills'));
  const glyph = join(clone, 'skills', TOOL_SKILL, 'assets', 'hook-runtime', 'glyph.json');
  assert.ok(readFileSync(glyph).equals(GLYPH), 'the non-ASCII file is unchanged');
  return clone;
}

/** The cloned tool's install into a second fixture, then its installed copy's check, exit 0. */
async function assertInstalls(clone: string): Promise<void> {
  const target = await tempRepo();
  dirs.push(target.dir);
  const install = await runNode(join(clone, TOOL_CLI), ['install', '--repo', target.dir], { cwd: target.dir });
  assert.equal(install.code, 0, install.stdout + install.stderr);
  const cli = join(target.dir, '.agents', 'harness', 'hook-runtime', 'cli.mjs');
  const check = await runNode(cli, ['check'], { cwd: target.dir });
  assert.equal(check.code, 0, check.stdout + check.stderr);
}

test('the built tag installs, is never moved and leaves the fixture as it was', async (t) => {
  const f = await fixture();
  tagAndPush(f, 'v0.3.0');
  const status = git(f.root, 'status', '--porcelain');
  const tags = git(f.root, 'tag');
  const first = publish(t, f, 'published');
  assert.equal(first.code, 0, first.out);
  assert.equal(git(f.root, 'status', '--porcelain'), status);
  assert.equal(git(f.root, 'tag'), tags);
  const sha = remoteTag(f, 'dist-v0.3.0');
  assert.ok(sha !== null, 'dist-v0.3.0 on the remote');
  assertBuiltTag(f, sha);
  await assertInstalls(cloneBuiltTag(f));

  const second = publish(t, f, 'published');
  assert.equal(second.code, 0, second.out);
  assert.equal(remoteTag(f, 'dist-v0.3.0'), sha, 'the built tag is unchanged');

  commitSourceChange(f, 'A change tagged nowhere.');
  const refs = remoteRefs(f);
  const untagged = publish(t, f, 'published');
  assert.equal(untagged.code, 0, untagged.out);
  assert.match(untagged.out, /nothing to publish/);
  assert.equal(remoteRefs(f), refs);
});

test('a commit without a release tag pushes nothing', async (t) => {
  const f = await fixture();
  const refs = remoteRefs(f);
  const result = publish(t, f, 'published');
  assert.equal(result.code, 0, result.out);
  assert.equal(remoteRefs(f), refs);
});

/** Pushes a parentless commit of a different tree to the remote's dist-v0.3.0 and returns its sha. */
function pushOtherBuiltTag(f: Fixture): string {
  const other = join(tempFolder('publish-built-other-'), 'other');
  mkdirSync(join(other, 'skills', 'other'), { recursive: true });
  git(other, 'init', '-q', '-b', 'main');
  writeFileSync(join(other, 'skills', 'other', 'SKILL.md'), '# other\n');
  git(other, 'add', '-A');
  git(other, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', 'build: other');
  git(other, 'push', '-q', f.url, 'HEAD:refs/tags/dist-v0.3.0');
  return git(other, 'rev-parse', 'HEAD');
}

test('a remote built tag with a different tree fails and stays', async (t) => {
  const f = await fixture();
  const other = pushOtherBuiltTag(f);
  tagAndPush(f, 'v0.3.0');
  const result = publish(t, f, 'published');
  assert.equal(result.code, 1, result.out);
  assert.equal(remoteTag(f, 'dist-v0.3.0'), other);
});

test('a release tag without a published release fails, and its replacement publishes', async (t) => {
  const f = await fixture();
  tagAndPush(f, 'v0.4.0');
  const orphan = publish(t, f, 'not found');
  assert.equal(orphan.code, 1, orphan.out);
  assert.equal(remoteTag(f, 'dist-v0.4.0'), null);

  git(f.root, 'push', '-q', 'origin', ':refs/tags/v0.4.0');
  git(f.root, 'tag', '-d', 'v0.4.0');
  commitSourceChange(f, 'The replacement release.');
  tagAndPush(f, 'v0.4.0');
  const result = publish(t, f, 'published');
  assert.equal(result.code, 0, result.out);
  assert.ok(remoteTag(f, 'dist-v0.4.0') !== null, 'dist-v0.4.0 on the remote');
  const skill = git(f.bare, 'show', `dist-v0.4.0:skills/${TEXT_SKILL}/SKILL.md`);
  assert.match(skill, /The replacement release\./);
  const built = readFileSync(join(f.root, 'dist', 'skills', TEXT_SKILL, 'SKILL.md'), 'utf8');
  assert.equal(skill, built.trim());
});
