import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { runNode } from '../../support/process.mts';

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

test('a missing PyYAML fails with the install hint', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'repo-verify-'));
  try {
    await mkdir(join(dir, 'bin'));
    await writeFile(join(dir, 'bin', 'python3'), '#!/bin/sh\nexit 1\n');
    await chmod(join(dir, 'bin', 'python3'), 0o755);
    const env = {
      VERIFY_TRIGGER: 'turn-end',
      VERIFY_CHANGED_FILES: '',
      PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
    };
    const out = await runNode(script, [], { cwd: dir, env });
    assert.notEqual(out.code, 0);
    assert.match(out.stderr, /PyYAML is missing: pip install -r requirements-dev\.txt/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a docs-only turn end starts no check', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'repo-verify-'));
  try {
    await mkdir(join(dir, 'bin'));
    await writeFile(join(dir, 'bin', 'python3'), '#!/bin/sh\nexit 1\n');
    await chmod(join(dir, 'bin', 'python3'), 0o755);
    const changed = join(dir, 'changed.txt');
    await writeFile(changed, 'README.md\n');
    const out = await runNode(script, [], {
      cwd: repoRoot,
      env: {
        VERIFY_TRIGGER: 'turn-end',
        VERIFY_CHANGED_FILES: changed,
        VERIFY_FILE: '',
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
      'node --disable-warning=ExperimentalWarning --import ./tests/support/unit-preload.mts --test src/tool/a.test.mts',
      'node --disable-warning=ExperimentalWarning --test tests/integrations/tool/a.test.mts',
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
