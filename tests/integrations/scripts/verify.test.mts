import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { runNode } from '../../support/process.mts';
import { tempRepo } from '../../support/temp.mts';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const script = resolve(repoRoot, 'scripts', 'verify.mts');

test('an invalid .json file fails the edit run', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'repo-verify-'));
  try {
    await writeFile(join(dir, 'bad.json'), '{ nope');
    await writeFile(join(dir, 'good.json'), '{"a": 1}');
    const env = { VERIFY_TRIGGER: 'edit', VERIFY_CHANGED_FILES: '' };
    const bad = await runNode(script, [], { cwd: dir, env: { ...env, VERIFY_FILE: 'bad.json' } });
    assert.notEqual(bad.code, 0);
    assert.match(bad.stderr, /bad\.json/);
    const good = await runNode(script, [], { cwd: dir, env: { ...env, VERIFY_FILE: 'good.json' } });
    assert.equal(good.code, 0, good.stderr);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a docs-only turn end starts no check', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'repo-verify-'));
  try {
    await mkdir(join(dir, 'bin'));
    await writeFile(join(dir, 'bin', 'node'), '#!/bin/sh\nexit 1\n');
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
        // The real repo is a git work tree: keep its pass record out of this test.
        VERIFY_CACHE_DIR: join(dir, 'cache'),
        PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
      },
    });
    assert.equal(out.code, 0, out.stderr);
    assert.equal(out.stdout + out.stderr, '');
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
      'node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/tool/a.test.mts',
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
  await stub(r.dir, 'bin/node', RECORDING_NODE);
  await stub(r.dir, 'bin/pnpm', STUB('pnpm'));
  await stub(r.dir, 'node_modules/.bin/biome', STUB('biome'));
  const log = join(r.dir, 'commands.log');
  const changed = join(r.dir, 'changed.txt');
  const turnEnd = async (paths: string[], { fail = '', code = 0 } = {}): Promise<string[]> => {
    await writeFile(log, '');
    await writeFile(changed, paths.map((path) => `${path}\n`).join(''));
    const out = await runNode(script, [], {
      cwd: r.dir,
      env: {
        VERIFY_TRIGGER: 'turn-end',
        VERIFY_CHANGED_FILES: changed,
        VERIFY_FILE: '',
        VERIFY_LOG: log,
        VERIFY_CACHE_DIR: join(r.dir, 'cache'),
        STUB_FAIL: fail,
        PATH: `${join(r.dir, 'bin')}:${process.env.PATH}`,
      },
    });
    assert.equal(out.code, code, out.stderr);
    return (await readFile(log, 'utf8')).split('\n').filter(Boolean);
  };
  return { ...r, turnEnd };
}

test('a turn end skips every check that passed on content that would not select it again', async () => {
  const r = await recordedRepo();
  try {
    assert.deepEqual(await r.turnEnd(['src/tool/a.mts']), [
      'biome check --error-on-warnings src scripts tests',
      'pnpm run typecheck',
      'node scripts/build.mts --check',
      'node scripts/unit-tests.mts src/tool/a.test.mts',
      'node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/tool/a.test.mts',
    ]);
    assert.deepEqual(await r.turnEnd(['src/tool/a.mts']), [], 'nothing changed since every check passed');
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
    assert.deepEqual(await r.turnEnd(['src/tool/a.mts', 'README.md']), [], 'a docs change selects nothing');
    await r.write('package.json', '{}\n');
    const all = await r.turnEnd(['src/tool/a.mts', 'package.json']);
    assert.ok(all.includes('node scripts/unit-tests.mts src/tool/a.test.mts src/tool/b.test.mts'), all.join('\n'));
  } finally {
    await r.cleanup();
  }
});
