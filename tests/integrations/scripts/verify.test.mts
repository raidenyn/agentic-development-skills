import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { BIOME, TYPECHECK } from '../../../scripts/affected.mts';
import { PassStore, takeSnapshot } from '../../../scripts/verify-cache.mts';
import { FULL_CHECKS } from '../../../scripts/verify.mts';
import { runNode } from '../../support/process.mts';
import type { RunResult } from '../../support/process.mts';
import { linkedWorktree, tempDir, tempRepo, type TempRepo } from '../../support/temp.mts';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const script = resolve(repoRoot, 'scripts', 'verify.mts');

test('an invalid .json file fails the edit run', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'repo-verify-'));
  try {
    await writeFile(join(dir, 'bad.json'), '{ nope');
    await writeFile(join(dir, 'good.json'), '{"a": 1}');
    const env = { VERIFY_TRIGGER: 'edit', VERIFY_CHANGED_FILES: '', VERIFY_PHASES_FILE: undefined };
    const bad = await runNode(script, [], { cwd: dir, env: { ...env, VERIFY_FILE: 'bad.json' } });
    assert.notEqual(bad.code, 0);
    assert.match(bad.stderr, /bad\.json/);
    const good = await runNode(script, [], { cwd: dir, env: { ...env, VERIFY_FILE: 'good.json' } });
    assert.equal(good.code, 0, good.stderr);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a docs-only turn end runs no check', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'repo-verify-'));
  try {
    const log = join(dir, 'commands.log');
    await mkdir(join(dir, 'bin'));
    await writeFile(join(dir, 'bin', 'node'), `#!/bin/sh\nprintf 'node %s\\n' "$*" >> "${log}"\nexit 0\n`);
    await chmod(join(dir, 'bin', 'node'), 0o755);
    await writeFile(join(dir, 'bin', 'pnpm'), '#!/bin/sh\nexit 1\n');
    await chmod(join(dir, 'bin', 'pnpm'), 0o755);
    const changed = join(dir, 'changed.txt');
    await writeFile(changed, 'README.md\n');
    const out = await runNode(script, [], {
      cwd: repoRoot,
      env: {
        VERIFY_TRIGGER: 'turn-end',
        VERIFY_CHANGED_FILES: changed,
        VERIFY_FILE: '',
        VERIFY_PHASES_FILE: undefined,
        // The real repo is a git work tree: keep its pass record out of this test.
        VERIFY_CACHE_DIR: join(dir, 'cache'),
        PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
      },
    });
    assert.equal(out.code, 0, out.stderr);
    assert.equal(out.stdout + out.stderr, '');
    assert.equal(existsSync(log), false, 'no check may run for a docs-only change');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

const STUB = (label: string) => `#!/bin/sh\nprintf '${label} %s\\n' "$*" >> "$VERIFY_LOG"\nexit 0\n`;

async function put(dir: string, relPath: string, text: string): Promise<void> {
  await mkdir(dirname(join(dir, relPath)), { recursive: true });
  await writeFile(join(dir, relPath), text);
}

async function stub(dir: string, relPath: string, text: string): Promise<void> {
  await put(dir, relPath, text);
  await chmod(join(dir, relPath), 0o755);
}

async function syntheticRepo(): Promise<{ dir: string; changed: string; log: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'repo-verify-'));
  const generated = (source: string) => `// Generated from ${source} by scripts/build.mts. Do not edit.\n`;
  const files: Record<string, string> = {
    'src/tool/a.mts': 'export const a = 1;\n',
    'src/tool/a.test.mts': "import { a } from './a.mts';\nexport const x = a;\n",
    'src/tool/b.mts': 'export const b = 1;\n',
    'src/tool/b.test.mts': "import { b } from './b.mts';\nexport const y = b;\n",
    'skills/s/assets/tool/a.mjs': generated('src/tool/a.mts'),
    'skills/s/assets/tool/b.mjs': generated('src/tool/b.mts'),
    'tests/integrations/tool/a.test.mts': "join(ASSETS.tool, 'a.mjs');\n",
  };
  for (const [relPath, text] of Object.entries(files)) await put(dir, relPath, text);
  await stub(dir, 'bin/node', STUB('node'));
  await stub(dir, 'bin/pnpm', STUB('pnpm'));
  await stub(dir, 'node_modules/.bin/biome', STUB('biome'));
  const changed = join(dir, 'changed.txt');
  await writeFile(changed, 'src/tool/a.mts\n');
  return { dir, changed, log: join(dir, 'commands.log') };
}

test('a one-file code turn end runs only the checks that depend on it', async () => {
  const repo = await syntheticRepo();
  try {
    const out = await runNode(script, [], {
      cwd: repo.dir,
      env: {
        VERIFY_TRIGGER: 'turn-end',
        VERIFY_CHANGED_FILES: repo.changed,
        VERIFY_FILE: '',
        VERIFY_PHASES_FILE: undefined,
        VERIFY_LOG: repo.log,
        PATH: `${join(repo.dir, 'bin')}:${process.env.PATH}`,
      },
    });
    assert.equal(out.code, 0, out.stderr);
    const log = (await readFile(repo.log, 'utf8')).trim().split('\n');
    assert.deepEqual(log, [
      'biome check src/tool/a.mts',
      'node scripts/build.mts --check',
      'pnpm run typecheck',
      'node scripts/unit-tests.mts src/tool/a.test.mts',
    ]);
    assert.ok(!log.some((line) => line.includes('b.test.mts')));
  } finally {
    await rm(repo.dir, { recursive: true, force: true });
  }
});

async function editRun(stub: string | null) {
  const dir = await mkdtemp(join(tmpdir(), 'repo-verify-'));
  try {
    await mkdir(join(dir, 'scripts'));
    await writeFile(join(dir, 'scripts', 'x.mts'), 'export {};\n');
    // The edit check also runs `pnpm run test:unit`; a passing stub keeps these tests focused on the
    // biome check's output handling.
    await mkdir(join(dir, 'bin'));
    await writeFile(join(dir, 'bin', 'pnpm'), '#!/bin/sh\nexit 0\n');
    await chmod(join(dir, 'bin', 'pnpm'), 0o755);
    if (stub !== null) {
      await mkdir(join(dir, 'node_modules', '.bin'), { recursive: true });
      await writeFile(join(dir, 'node_modules', '.bin', 'biome'), `#!/bin/sh\n${stub}\n`);
      await chmod(join(dir, 'node_modules', '.bin', 'biome'), 0o755);
    }
    return await runNode(script, [], {
      cwd: dir,
      env: {
        VERIFY_TRIGGER: 'edit',
        VERIFY_FILE: 'scripts/x.mts',
        VERIFY_CHANGED_FILES: '',
        VERIFY_PHASES_FILE: undefined,
        PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
      },
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('a passing edit check prints nothing', async () => {
  const out = await editRun("echo 'Checked 1 file in 3ms. No fixes applied.' >&2; echo ok; exit 0");
  assert.equal(out.code, 0);
  assert.equal(out.stdout, '');
  assert.equal(out.stderr, '');
});

test('a passing edit check with large output prints nothing', async () => {
  const out = await editRun("head -c 2000000 /dev/zero | tr '\\0' a; exit 0");
  assert.equal(out.code, 0);
  assert.equal(out.stdout, '');
  assert.equal(out.stderr, '');
});

test('a failing edit check prints its output on stderr', async () => {
  const out = await editRun("echo 'x.mts:1 lint/bad'; exit 1");
  assert.equal(out.code, 1);
  assert.equal(out.stdout, '');
  assert.match(out.stderr, /x\.mts:1 lint\/bad/);
  assert.match(out.stderr, /verify: failed \(exit 1\): node_modules\/\.bin\/biome check scripts\/x\.mts/);
});

const HINT =
  'verify: split the function by responsibility; do not raise an override in biome.json, add biome-ignore or split the file to pass\n';
const FAILED = 'verify: failed (exit 1): node_modules/.bin/biome check scripts/x.mts\n';

test('a complexity failure adds the fix hint before the failed line', async () => {
  const out = await editRun("echo 'x.mts:1:1 lint/complexity/noExcessiveCognitiveComplexity'; exit 1");
  assert.equal(out.stderr, `x.mts:1:1 lint/complexity/noExcessiveCognitiveComplexity\n${HINT}${FAILED}`);
});

test('a function length failure adds the fix hint', async () => {
  const out = await editRun("echo 'x.mts:1:1 lint/complexity/noExcessiveLinesPerFunction' >&2; exit 1");
  assert.equal(out.stderr, `x.mts:1:1 lint/complexity/noExcessiveLinesPerFunction\n${HINT}${FAILED}`);
});

test('both rules in one output add the hint once', async () => {
  const out = await editRun(
    "echo 'lint/complexity/noExcessiveCognitiveComplexity'; echo 'lint/complexity/noExcessiveLinesPerFunction' >&2; exit 1",
  );
  assert.equal(out.stderr.split(HINT).length, 2);
});

test('another failure adds no hint', async () => {
  const out = await editRun("echo 'x.mts:1 lint/bad'; exit 1");
  assert.doesNotMatch(out.stderr, /split the function/);
});

test('a failing edit check keeps stdout and stderr apart', async () => {
  const out = await editRun("printf 'stdout-fragment'; printf 'stderr-diagnostic\\n' >&2; exit 1");
  assert.equal(out.code, 1);
  assert.equal(
    out.stderr,
    'stdout-fragment\nstderr-diagnostic\nverify: failed (exit 1): node_modules/.bin/biome check scripts/x.mts\n',
  );
});

test('a stdout-only unterminated failure starts the failed line on a new line', async () => {
  const out = await editRun("printf 'stdout-fragment'; exit 1");
  assert.equal(out.code, 1);
  assert.equal(out.stderr, 'stdout-fragment\nverify: failed (exit 1): node_modules/.bin/biome check scripts/x.mts\n');
});

test('an edit check that cannot start reports it', async () => {
  const out = await editRun(null);
  assert.equal(out.code, 1);
  assert.match(out.stderr, /verify: failed \(spawnSync node_modules\/\.bin\/biome ENOENT\)/);
});

// A stub `node` for the pass-record tests: logs its argv, and for a test run writes a pass line
// per test file to the results file the verify command asked for, as the real reporter does. A file
// named in STUB_FAIL is reported as failed and makes the run exit 1.
const RECORDING_NODE = `#!${process.execPath}
const { appendFileSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
const args = process.argv.slice(2);
appendFileSync(process.env.VERIFY_LOG, 'node ' + args.filter((a) => !a.startsWith('--test-reporter') && !a.startsWith('--results=')).join(' ') + '\\n');
const dest = args.find((a) => a.startsWith('--results=')) || args.filter((a) => a.startsWith('--test-reporter-destination=')).pop();
if (dest) {
  const files = args.filter((a) => a.endsWith('.test.mts'));
  const fail = (f) => (process.env.STUB_FAIL || '').split(' ').includes(f);
  writeFileSync(dest.slice(dest.indexOf('=') + 1), files.map((f) => (fail(f) ? 'fail' : 'pass') + '\\t' + resolve(f) + '\\t1').join('\\n'));
  if (files.some(fail)) process.exit(1);
}
`;

// The three tools the verify command starts, stubbed into a repo folder. They are gitignored, so a
// linked worktree does not get the main checkout's copies.
async function stubTools(dir: string): Promise<void> {
  await stub(dir, 'bin/node', RECORDING_NODE);
  await stub(dir, 'bin/pnpm', STUB('pnpm'));
  await stub(dir, 'node_modules/.bin/biome', STUB('biome'));
}

// The changed list the gate writes, one repo-relative path per line. `changedPath` names another file
// verbatim (a missing path or ''), and `changed: null` leaves the variable unset.
interface TurnEndOptions {
  fail?: string;
  code?: number;
  phases?: string;
  cwd?: string;
  cache?: string | null;
  changed?: string[] | null;
  changedPath?: string;
}

// Writes the list into `cwd` and returns its path.
async function writeChangedList(changed: string[], cwd: string): Promise<string> {
  const path = join(cwd, 'changed.txt');
  await writeFile(path, changed.map((p) => `${p}\n`).join(''));
  return path;
}

async function recordedRepo() {
  const generated = (source: string) => `// Generated from ${source} by scripts/build.mts. Do not edit.\n`;
  const r = await tempRepo({
    files: {
      '.gitignore': 'bin/\nnode_modules/\ncache/\ncommands.log\nchanged.txt\n',
      'src/tool/a.mts': 'export const a = 1;\n',
      'src/tool/a.test.mts': "import { a } from './a.mts';\nexport const x = a;\n",
      'src/tool/b.mts': 'export const b = 1;\n',
      'src/tool/b.test.mts': "import { b } from './b.mts';\nexport const y = b;\n",
      'skills/s/assets/tool/a.mjs': generated('src/tool/a.mts'),
      'skills/s/assets/tool/b.mjs': generated('src/tool/b.mts'),
      'tests/integrations/tool/a.test.mts': "join(ASSETS.tool, 'a.mjs');\n",
    },
  });
  await stubTools(r.dir);
  const log = join(r.dir, 'commands.log');
  const turnEndRun = async (
    paths: string[],
    {
      fail = '',
      code = 0,
      phases,
      cwd = r.dir,
      cache = join(r.dir, 'cache'),
      changed = paths,
      changedPath,
    }: TurnEndOptions = {},
  ): Promise<{ out: RunResult; log: string[] }> => {
    await writeFile(log, '');
    // runNode merges this process's environment, and the gate runs these tests with its own values
    // set: every unset variable must be passed as `undefined` (Node drops such entries).
    const changedFile = changedPath ?? (changed === null ? undefined : await writeChangedList(changed, cwd));
    const out = await runNode(script, [], {
      cwd,
      env: {
        VERIFY_TRIGGER: 'turn-end',
        VERIFY_CHANGED_FILES: changedFile,
        VERIFY_FILE: '',
        VERIFY_PHASES_FILE: phases,
        VERIFY_LOG: log,
        VERIFY_CACHE_DIR: cache ?? undefined,
        VERIFY_NO_CACHE: undefined,
        STUB_FAIL: fail,
        PATH: `${join(cwd, 'bin')}:${process.env.PATH}`,
      },
    });
    assert.equal(out.code, code, out.stderr);
    return { out, log: (await readFile(log, 'utf8')).split('\n').filter(Boolean) };
  };
  const turnEnd = async (paths: string[], opts: TurnEndOptions = {}) => (await turnEndRun(paths, opts)).log;
  return { ...r, turnEnd, turnEndRun };
}

test('a turn end skips every check that passed on content that would not select it again', async () => {
  const r = await recordedRepo();
  try {
    assert.deepEqual(await r.turnEnd(['src/tool/a.mts']), [
      'biome check --error-on-warnings src scripts tests',
      'pnpm run typecheck',
      'node scripts/build.mts --check',
      'node scripts/unit-tests.mts src/tool/a.test.mts',
    ]);
    assert.deepEqual(
      await r.turnEnd(['src/tool/a.mts']),
      [],
      'every selected check passed on this content, and the guard is not selected',
    );
    await r.write('src/tool/b.mts', 'export const b = 2;\n');
    assert.deepEqual(await r.turnEnd(['src/tool/a.mts', 'src/tool/b.mts']), [
      'biome check --error-on-warnings src scripts tests',
      'pnpm run typecheck',
      'node scripts/build.mts --check',
      'node scripts/unit-tests.mts src/tool/b.test.mts',
    ]);
  } finally {
    await r.cleanup();
  }
});

test('a failing test file is not recorded and runs again', async () => {
  const r = await recordedRepo();
  try {
    await r.write('src/tool/b.mts', 'export const b = 2;\n');
    const changed = ['src/tool/a.mts', 'src/tool/b.mts'];
    const first = await r.turnEnd(changed, { fail: 'src/tool/b.test.mts', code: 1 });
    assert.equal(first.at(-1), 'node scripts/unit-tests.mts src/tool/a.test.mts src/tool/b.test.mts');
    const again = await r.turnEnd(changed);
    assert.ok(again.includes('node scripts/unit-tests.mts src/tool/b.test.mts'), again.join('\n'));
    assert.ok(!again.some((line) => line.includes('src/tool/a.test.mts')), 'the file that passed is not run again');
  } finally {
    await r.cleanup();
  }
});

test('a recorded pass is reused only while the paths changed since it would not select it', async () => {
  const r = await recordedRepo();
  try {
    await r.turnEnd(['src/tool/a.mts']);
    await r.write('README.md', '# changed\n');
    assert.deepEqual(
      await r.turnEnd(['src/tool/a.mts', 'README.md']),
      [],
      'a docs change selects nothing and the guard is not selected',
    );
    await r.write('package.json', '{}\n');
    const all = await r.turnEnd(['src/tool/a.mts', 'package.json']);
    assert.ok(all.includes('node scripts/unit-tests.mts src/tool/a.test.mts src/tool/b.test.mts'), all.join('\n'));
  } finally {
    await r.cleanup();
  }
});

test('a contract change runs the guard, and a repeated full run re-runs it', async () => {
  const r = await recordedRepo();
  try {
    const changed = ['src/shared/lib/harness-contract.test.mts'];
    const first = await r.turnEnd(changed);
    assert.ok(first.includes('node scripts/harness-contract.mts check'), first.join('\n'));
    const again = await r.turnEnd(changed);
    assert.deepEqual(again, ['node scripts/harness-contract.mts check'], 'the guard is never recorded');
  } finally {
    await r.cleanup();
  }
});

// The git dir of a linked worktree, as git reports it.
function gitDirOf(wt: { git(...args: string[]): string }): string {
  return wt.git('rev-parse', '--path-format=absolute', '--git-dir').trim();
}

test('each worktree keeps its own pass record under its git dir', async () => {
  const r = await recordedRepo();
  let wt: TempRepo | undefined;
  try {
    wt = await linkedWorktree(r);
    await stubTools(wt.dir);
    // The worktree was made before this commit, so the two trees differ and so do their records.
    await r.write('src/tool/a.mts', 'export const a = 2;\n');
    r.git('commit', '-q', '-am', 'change a');
    await r.turnEndRun(['src/tool/a.mts'], { cache: null });
    await r.turnEndRun(['src/tool/a.mts'], { cwd: wt.dir, cache: null });
    const mainRecord = join(r.dir, '.git', 'verify-cache', 'passes.json');
    const wtRecord = join(gitDirOf(wt), 'verify-cache', 'passes.json');
    assert.ok(existsSync(mainRecord), 'the main checkout records under its own .git');
    assert.ok(existsSync(wtRecord), 'the linked worktree records under its own git dir');
    assert.notEqual(await readFile(mainRecord, 'utf8'), await readFile(wtRecord, 'utf8'));
  } finally {
    await wt?.cleanup();
    await r.cleanup();
  }
});

test('a pass in one worktree does not change what another worktree runs', async () => {
  const r = await recordedRepo();
  let wt: TempRepo | undefined;
  try {
    wt = await linkedWorktree(r);
    await stubTools(wt.dir);
    await r.turnEndRun(['src/tool/a.mts'], { cwd: wt.dir, cache: null });
    // A repo-global path: a shared record would make the worktree's next run redo every unit.
    await r.write('package.json', '{}\n');
    r.git('add', 'package.json');
    r.git('commit', '-q', '-m', 'add package.json');
    await r.turnEndRun(['package.json'], { cache: null });
    assert.deepEqual(await r.turnEnd(['src/tool/a.mts'], { cwd: wt.dir, cache: null }), []);
  } finally {
    await wt?.cleanup();
    await r.cleanup();
  }
});

test('a removed worktree takes its pass record with it', async () => {
  const r = await recordedRepo();
  let wt: TempRepo | undefined;
  try {
    wt = await linkedWorktree(r);
    await stubTools(wt.dir);
    await r.turnEndRun(['src/tool/a.mts'], { cwd: wt.dir, cache: null });
    const record = join(gitDirOf(wt), 'verify-cache', 'passes.json');
    assert.ok(existsSync(record), 'the worktree recorded its pass under its own git dir');
    r.git('worktree', 'remove', '--force', wt.dir);
    assert.equal(existsSync(record), false);
  } finally {
    await wt?.cleanup();
    await r.cleanup();
  }
});

test('an empty changed list from the gate runs no check in a new worktree', async () => {
  const r = await recordedRepo();
  let wt: TempRepo | undefined;
  try {
    await r.turnEndRun(['src/tool/a.mts'], { cache: null });
    // A repo-global path: a shared record would make the worktree's next run redo every unit.
    await r.write('package.json', '{}\n');
    r.git('add', 'package.json');
    r.git('commit', '-q', '-m', 'add package.json');
    wt = await linkedWorktree(r);
    await stubTools(wt.dir);
    assert.deepEqual(await r.turnEnd([], { cwd: wt.dir, cache: null }), []);
  } finally {
    await wt?.cleanup();
    await r.cleanup();
  }
});

test('a changed list with one file and a fresh record runs only what it selects', async () => {
  const r = await recordedRepo();
  try {
    assert.deepEqual(await r.turnEnd(['src/tool/a.mts']), [
      'biome check --error-on-warnings src scripts tests',
      'pnpm run typecheck',
      'node scripts/build.mts --check',
      'node scripts/unit-tests.mts src/tool/a.test.mts',
    ]);
  } finally {
    await r.cleanup();
  }
});

test('an empty changed list still runs a recorded unit its own diff selects', async () => {
  const r = await recordedRepo();
  try {
    await r.turnEnd(['src/tool/a.mts']);
    await r.write('src/tool/a.mts', 'export const a = 2;\n');
    const log = await r.turnEnd([]);
    assert.ok(log.includes('node scripts/unit-tests.mts src/tool/a.test.mts'), log.join('\n'));
    assert.ok(!log.some((line) => line.includes('src/tool/b.test.mts')), log.join('\n'));
  } finally {
    await r.cleanup();
  }
});

test('a turn end without a changed list runs every unit', async () => {
  const r = await recordedRepo();
  try {
    const log = await r.turnEnd([], { changed: null });
    assert.ok(log.includes('node scripts/unit-tests.mts src/tool/a.test.mts src/tool/b.test.mts'), log.join('\n'));
    assert.ok(log.includes('pnpm run typecheck'), log.join('\n'));
  } finally {
    await r.cleanup();
  }
});

test('a changed list path that does not exist runs every unit', async () => {
  const r = await recordedRepo();
  try {
    const log = await r.turnEnd([], { changedPath: join(r.dir, 'missing-changed.txt') });
    assert.ok(log.includes('node scripts/unit-tests.mts src/tool/a.test.mts src/tool/b.test.mts'), log.join('\n'));
    assert.ok(log.includes('pnpm run typecheck'), log.join('\n'));
  } finally {
    await r.cleanup();
  }
});

test('a changed list variable set to an empty string runs every unit', async () => {
  const r = await recordedRepo();
  try {
    const log = await r.turnEnd([], { changedPath: '' });
    assert.ok(log.includes('node scripts/unit-tests.mts src/tool/a.test.mts src/tool/b.test.mts'), log.join('\n'));
    assert.ok(log.includes('pnpm run typecheck'), log.join('\n'));
  } finally {
    await r.cleanup();
  }
});

// CI runs the integration tests; the verify command runs none, not even the one just changed.
test('a changed integration test is checked but not run', async () => {
  const r = await recordedRepo();
  try {
    await r.write('tests/integrations/tool/a.test.mts', '// changed\n');
    assert.deepEqual(await r.turnEnd(['tests/integrations/tool/a.test.mts']), [
      'biome check --error-on-warnings src scripts tests',
      'pnpm run typecheck',
    ]);
  } finally {
    await r.cleanup();
  }
});

test('the full checks run no integration test', () => {
  const full = FULL_CHECKS.map((argv) => argv.join(' '));
  assert.ok(full.includes('pnpm run test:unit'), full.join('\n'));
  assert.ok(!full.some((line) => /^pnpm (run )?(check|test|test:integration)$/.test(line)), full.join('\n'));
});

// A folder outside any git work tree, with stubs for the only two programs FULL_CHECKS starts.
// 'empty' leaves an empty changed.txt so the gate reports that nothing changed; 'none' leaves
// VERIFY_CHANGED_FILES unset, as a hand run does.
async function plainRun(changed: 'empty' | 'none'): Promise<string[]> {
  const t = await tempDir();
  try {
    await stub(t.dir, 'bin/node', STUB('node'));
    await stub(t.dir, 'bin/pnpm', STUB('pnpm'));
    const log = join(t.dir, 'commands.log');
    const changedPath = changed === 'empty' ? join(t.dir, 'changed.txt') : undefined;
    if (changedPath) await writeFile(changedPath, '');
    const out = await runNode(script, [], {
      cwd: t.dir,
      env: {
        VERIFY_TRIGGER: 'turn-end',
        VERIFY_CHANGED_FILES: changedPath,
        VERIFY_FILE: '',
        VERIFY_PHASES_FILE: undefined,
        VERIFY_CACHE_DIR: undefined,
        VERIFY_NO_CACHE: undefined,
        VERIFY_LOG: log,
        PATH: `${join(t.dir, 'bin')}:${process.env.PATH}`,
      },
    });
    assert.equal(out.code, 0, out.stderr);
    if (!existsSync(log)) return [];
    return (await readFile(log, 'utf8')).split('\n').filter(Boolean);
  } finally {
    await t.cleanup();
  }
}

test('an empty changed list outside a git work tree runs nothing', async () => {
  assert.deepEqual(await plainRun('empty'), []);
});

test('no changed list outside a git work tree runs the full checks', async () => {
  assert.deepEqual(
    await plainRun('none'),
    FULL_CHECKS.map((argv) => argv.join(' ')),
  );
});

interface PhaseLine {
  phase: string;
  ms: number;
  ok: boolean;
  cached?: boolean;
}

async function phaseLines(path: string): Promise<PhaseLine[]> {
  return (await readFile(path, 'utf8'))
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as PhaseLine);
}

test('a turn end writes an executed line per check and one cached line per skipped phase', async () => {
  const r = await recordedRepo();
  const phases = join(r.dir, 'phases.jsonl');
  try {
    await r.write('src/tool/b.mts', 'export const b = 2;\n');
    const snapshot = takeSnapshot(r.dir);
    assert.ok(snapshot, 'the temp repo is a git work tree');
    new PassStore(join(r.dir, 'cache')).record(
      [
        `check:${[BIOME, 'check', '--error-on-warnings', 'src', 'scripts', 'tests'].join(' ')}`,
        `check:${TYPECHECK.join(' ')}`,
        'test:src/tool/a.test.mts',
      ],
      snapshot,
    );
    await r.turnEnd(['src/tool/b.mts'], { phases });
    const lines = await phaseLines(phases);
    assert.deepEqual(
      lines.filter((line) => line.cached === true),
      [
        { phase: 'lint', ms: 0, ok: true, cached: true },
        { phase: 'typecheck', ms: 0, ok: true, cached: true },
        { phase: 'test', ms: 0, ok: true, cached: true },
      ],
      'one cached line per phase the record skipped',
    );
    const executed = lines.filter((line) => line.cached !== true);
    assert.deepEqual(
      executed.map((line) => [line.phase, line.ok]),
      [
        ['build', true],
        ['test', true],
      ],
      'the build check and test file B ran, and the guard is not selected',
    );
    assert.ok(executed.every((line) => line.ms >= 0));
    assert.equal(lines.filter((line) => line.phase === 'other').length, 0, 'no always-run check is reported as other');
  } finally {
    await r.cleanup();
  }
});

// A `node` stub for the nested-run test: the one check the outer run selects runs
// scripts/verify.mts again with a changed list that selects several checks. NESTED stops the
// inner run's checks from recursing.
const nestedNode = (node: string): string => `#!/bin/sh
echo "node $*" >> "$VERIFY_LOG"
if [ "$1" = "scripts/skills.mts" ] && [ "$NESTED" != "1" ]; then
  NESTED=1 VERIFY_CHANGED_FILES="$NESTED_CHANGED_FILES" "${node}" "${script}"
fi
exit 0
`;

test('a check that runs the verify command again leaves the outer phase file alone', async () => {
  const r = await tempRepo({
    files: {
      '.gitignore': 'bin/\ncache/\ncommands.log\nchanged.txt\nnested-changed.txt\nphases.jsonl\n',
      'skills/s/SKILL.md': '# s\n',
      'src/tool/a.mts': 'export const a = 1;\n',
      'src/tool/a.test.mts': "import { a } from './a.mts';\nexport const x = a;\n",
    },
  });
  const phases = join(r.dir, 'phases.jsonl');
  try {
    await stub(r.dir, 'bin/node', nestedNode(process.execPath));
    await stub(r.dir, 'bin/pnpm', STUB('pnpm'));
    await stub(r.dir, 'node_modules/.bin/biome', STUB('biome'));
    await r.write('changed.txt', 'skills/s/SKILL.md\n');
    await r.write('nested-changed.txt', 'src/tool/a.mts\n');
    const out = await runNode(script, [], {
      cwd: r.dir,
      env: {
        VERIFY_TRIGGER: 'turn-end',
        VERIFY_CHANGED_FILES: join(r.dir, 'changed.txt'),
        VERIFY_FILE: '',
        VERIFY_PHASES_FILE: phases,
        VERIFY_LOG: join(r.dir, 'commands.log'),
        VERIFY_CACHE_DIR: join(r.dir, 'cache'),
        NESTED_CHANGED_FILES: join(r.dir, 'nested-changed.txt'),
        PATH: `${join(r.dir, 'bin')}:${process.env.PATH}`,
      },
    });
    assert.equal(out.code, 0, out.stderr);
    assert.equal(out.stdout + out.stderr, '');
    const commands = (await readFile(join(r.dir, 'commands.log'), 'utf8')).split('\n').filter(Boolean);
    assert.ok(commands.includes('node scripts/build.mts --check'), 'the check ran the verify command again');
    assert.ok(
      !commands.includes('node scripts/harness-contract.mts check'),
      'neither run selected the guard, so it did not run',
    );
    const lines = await phaseLines(phases);
    assert.deepEqual(
      lines.map((line) => line.phase),
      ['other'],
      'only the outer validate check wrote a line; the inner run wrote nothing',
    );
    assert.ok(lines.every((line) => line.ok === true && line.cached !== true));
  } finally {
    await r.cleanup();
  }
});

test('a run without VERIFY_PHASES_FILE writes no phase file', async () => {
  const r = await recordedRepo();
  const phases = join(r.dir, 'phases.jsonl');
  const saved = process.env.VERIFY_PHASES_FILE;
  try {
    // A value in this test process's environment must not reach the command or its checks.
    process.env.VERIFY_PHASES_FILE = phases;
    let commands: string[];
    try {
      commands = await r.turnEnd(['src/tool/a.mts'], { phases: undefined });
    } finally {
      if (saved === undefined) delete process.env.VERIFY_PHASES_FILE;
      else process.env.VERIFY_PHASES_FILE = saved;
    }
    assert.ok(commands.length > 0, 'the run still started its checks');
    assert.equal(existsSync(phases), false);
  } finally {
    if (saved === undefined) delete process.env.VERIFY_PHASES_FILE;
    else process.env.VERIFY_PHASES_FILE = saved;
    await r.cleanup();
  }
});

test('an unwritable phase path leaves the exit code and output unchanged', async () => {
  const r = await recordedRepo();
  try {
    // The first check fails, so neither run records a pass and both plan the same way.
    await r.write('node_modules/.bin/biome', '#!/bin/sh\nexit 1\n');
    await chmod(join(r.dir, 'node_modules/.bin/biome'), 0o755);
    const changed = ['src/tool/a.mts'];
    const unwritable = await r.turnEndRun(changed, {
      code: 1,
      phases: join(r.dir, 'missing', 'phases.jsonl'),
    });
    const without = await r.turnEndRun(changed, { code: 1, phases: undefined });
    assert.equal(unwritable.out.code, without.out.code);
    assert.equal(
      unwritable.out.stdout + unwritable.out.stderr,
      without.out.stdout + without.out.stderr,
      'the failed append changes no output',
    );
    assert.equal(existsSync(join(r.dir, 'missing')), false);
  } finally {
    await r.cleanup();
  }
});
