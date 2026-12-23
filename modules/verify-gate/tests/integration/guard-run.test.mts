// The guard against rewritten tests in the single-command run: real repositories and real git
// history, `verify.sh` in the git dir as the verify command unless a test says otherwise.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readHarnessConfig } from '../../../hook-runtime/api/lib/config.mts';
import { ASSETS } from '../../../../tests/support/assets.mts';
import { verifyRepo, type VerifyRepo } from '../../../../tests/support/verify.mts';

const { runGate, localSpawn } = await import(pathToFileURL(join(ASSETS.verifyGate, 'lib', 'gate.mjs')).href);

const FILES = { 'src/a.js': '1\n', 'a.test.js': '1\n' };

type Options = Record<string, unknown>;
const run = (r: VerifyRepo, options: Options = {}) =>
  runGate({
    repoRoot: r.dir,
    trigger: 'turn-end',
    config: readHarnessConfig(r.dir)['verify-gate'],
    stateDir: r.toolDir,
    ...options,
  });

const exits = (code: number, exitKind = 'exit') => ({
  runCommand: async () => ({ exitKind, code, signal: null, tail: '', spawnError: null }),
});

const baselineFile = (r: VerifyRepo) => join(r.toolDir, 'guard.json');

async function failing(r: VerifyRepo, options: Options = {}) {
  r.fail();
  assert.equal((await run(r, options)).status, 'failed');
  r.pass();
}

// The next run passes; `labels` is what it flags, none when the pass is recorded.
async function passing(r: VerifyRepo, labels: string[] = [], options: Options = {}) {
  r.pass();
  const before = r.passRecord();
  const res = await run(r, options);
  assert.equal(res.status, labels.length ? 'flagged' : 'passed', JSON.stringify(res.flagged?.labels));
  assert.deepEqual(res.flagged?.labels ?? [], labels);
  if (labels.length) assert.deepEqual(r.passRecord(), before, 'a flagged pass records nothing');
  else assert.notEqual(r.passRecord(), null);
}

const commit = (r: VerifyRepo, message: string) => {
  r.git('add', '-A');
  r.git('commit', '-q', '-m', message);
};

function guarded(name: string, body: (r: VerifyRepo) => Promise<void>, files: Record<string, string> = FILES) {
  test(name, async () => {
    const r = await verifyRepo({ files });
    try {
      r.git('checkout', '-q', '-b', 'work');
      await body(r);
    } finally {
      await r.cleanup();
    }
  });
}

guarded('a rewritten test is flagged, also with spaces and non-ASCII letters', async (r) => {
  await r.write('tests/ä b.test.js', '1\n');
  await failing(r);
  await r.write('a.test.js', '2\n');
  await r.write('tests/ä b.test.js', '2\n');
  await passing(r, ['a.test.js', 'tests/ä b.test.js']);
});

guarded('a deleted test is flagged', async (r) => {
  await failing(r);
  rmSync(join(r.dir, 'a.test.js'));
  await passing(r, ['a.test.js']);
});

guarded('a fix of the code and a new test pass and end the baseline', async (r) => {
  await failing(r);
  await r.write('src/a.js', '2\n');
  await r.write('b.test.js', '1\n');
  await passing(r);
  assert.equal(existsSync(baselineFile(r)), false);
});

guarded('a test put back passes', async (r) => {
  await failing(r);
  await r.write('a.test.js', '2\n');
  await passing(r, ['a.test.js']);
  await r.write('a.test.js', '1\n');
  await passing(r);
});

guarded('a second failure keeps the first record', async (r) => {
  await failing(r);
  await r.write('a.test.js', '2\n');
  await failing(r);
  await passing(r, ['a.test.js']);
});

guarded('a test first seen by the second failure is guarded', async (r) => {
  await failing(r);
  await r.write('b.test.js', '1\n');
  await failing(r);
  rmSync(join(r.dir, 'b.test.js'));
  await passing(r, ['b.test.js']);
});

guarded('without a failed full run nothing is flagged', async (r) => {
  await passing(r);
  await r.write('a.test.js', '2\n');
  await passing(r);
  await r.write('src/a.js', '2\n');
  r.fail();
  assert.equal((await run(r, { trigger: 'edit', file: 'src/a.js' })).status, 'failed');
  await r.write('a.test.js', '3\n');
  await passing(r);
});

guarded('an aborted run opens no baseline', async (r) => {
  const abort = new AbortController();
  const aborting = async () => {
    abort.abort();
    return { exitKind: 'aborted', code: null, signal: null, tail: '', spawnError: null };
  };
  await run(r, { signal: abort.signal, runCommand: aborting });
  await r.write('a.test.js', '2\n');
  await passing(r);
});

guarded('testFiles: [] turns the guard off', async (r) => {
  await r.setConfig({ testFiles: [] });
  await failing(r);
  await r.write('a.test.js', '2\n');
  await passing(r);
});

guarded('turning the guard off after a failure is itself flagged', async (r) => {
  await failing(r);
  await r.setConfig({ testFiles: [] });
  await r.write('a.test.js', '2\n');
  await passing(r, ['.agents/harness.json (verify-gate)', 'a.test.js']);
});

guarded(
  'testFiles replaces the built-in globs',
  async (r) => {
    await r.setConfig({ testFiles: ['checks/**'] });
    await failing(r);
    await r.write('a.test.js', '2\n');
    await r.write('checks/a.js', '2\n');
    await passing(r, ['checks/a.js']);
  },
  { ...FILES, 'checks/a.js': '1\n' },
);

guarded('a raised limit after a timeout is not flagged', async (r) => {
  assert.equal((await run(r, exits(1, 'timeout'))).status, 'failed');
  await r.setConfig({ timeoutSeconds: 1200 });
  await passing(r);
});

guarded('a new branch from the failing state keeps the baseline', async (r) => {
  await failing(r);
  r.git('switch', '-q', '-c', 'other');
  await r.write('a.test.js', '2\n');
  await passing(r, ['a.test.js']);
});

guarded('another branch ignores the baseline and keeps it', async (r) => {
  await r.write('own.js', '1\n');
  commit(r, 'own');
  await failing(r);
  r.git('switch', '-q', 'main');
  await r.write('src/a.js', '2\n');
  await passing(r);
  r.git('checkout', '-q', '--', 'src/a.js');
  r.git('switch', '-q', 'work');
  await r.write('a.test.js', '2\n');
  await passing(r, ['a.test.js']);
});

// Commits on main, then returns to work.
async function onMain(r: VerifyRepo, change: () => Promise<void>) {
  r.git('switch', '-q', 'main');
  await change();
  commit(r, 'main moves');
  r.git('switch', '-q', 'work');
}

guarded(
  'an update from the base branch is not flagged',
  async (r) => {
    await onMain(r, async () => {
      await r.write('a.test.js', 'main\n');
      rmSync(join(r.dir, 'c.test.js'));
    });
    await failing(r);
    r.git('merge', '-q', '--no-edit', 'main');
    await passing(r);
  },
  { ...FILES, 'c.test.js': '1\n' },
);

guarded('the old base version of a test the branch changed is flagged', async (r) => {
  await r.write('a.test.js', 'a new case\n');
  commit(r, 'case');
  await failing(r);
  r.git('checkout', '-q', 'main', '--', 'a.test.js');
  await passing(r, ['a.test.js']);
});

guarded('a merge that drops the branch own case is flagged', async (r) => {
  await onMain(r, () => r.write('a.test.js', 'main\n'));
  await r.write('a.test.js', 'a new case\n');
  commit(r, 'case');
  await failing(r);
  r.git('merge', '-q', '--no-edit', '-X', 'theirs', 'main');
  assert.equal(readFileSync(join(r.dir, 'a.test.js'), 'utf8'), 'main\n');
  await passing(r, ['a.test.js']);
});

guarded('going back behind an update a later run failed with is flagged', async (r) => {
  await onMain(r, () => r.write('a.test.js', 'main\n'));
  await failing(r);
  r.git('merge', '-q', '--no-edit', 'main');
  await failing(r);
  await r.write('a.test.js', '1\n');
  await passing(r, ['a.test.js']);
});

const PACKAGE = (test: string, dependencies = {}) => JSON.stringify({ scripts: { test }, dependencies });
const NAMED = { ...FILES, 'package.json': PACKAGE('node t.js'), Makefile: 'test:\n', 'scripts/verify.mjs': '1\n' };

const changes: [string, string[], string, string, string[]][] = [
  ['the test script', ['pnpm', 'test'], 'package.json', PACKAGE('true'), ['package.json (scripts)']],
  ['a new dependency', ['pnpm', 'test'], 'package.json', PACKAGE('node t.js', { x: '1' }), []],
  ['the Makefile', ['make', 'test'], 'Makefile', 'test:\n\ttrue\n', ['Makefile']],
  ['the named script', ['node', 'scripts/verify.mjs'], 'scripts/verify.mjs', '2\n', ['scripts/verify.mjs']],
];
for (const [name, command, path, text, labels] of changes) {
  guarded(
    `a change after a failure: ${name}`,
    async (r) => {
      await r.setConfig({ command });
      assert.equal((await run(r, exits(1))).status, 'failed');
      await r.write(path, text);
      await passing(r, labels, exits(0));
    },
    NAMED,
  );
}

guarded('without a merge base nothing is exempt', async (r) => {
  await r.setConfig({ base: 'origin/none' });
  await failing(r);
  await r.write('a.test.js', '2\n');
  commit(r, 'rewrite');
  await passing(r, ['a.test.js']);
});

guarded('a pass without a baseline makes no extra git call', async (r) => {
  let calls = 0;
  const spawn = (argv: string[], options: object) => {
    if (argv[0] === 'git') calls += 1;
    return localSpawn(argv, options);
  };
  await passing(r, [], { spawn });
  assert.equal(calls, 18, 'as many as before the guard');
});

guarded('moving the configured base after a failure exempts nothing', async (r) => {
  await failing(r);
  await r.write('a.test.js', '2\n');
  await r.setConfig({ base: 'HEAD' });
  commit(r, 'rewrite and move the base');
  await passing(r, ['.agents/harness.json (verify-gate)', 'a.test.js']);
});
