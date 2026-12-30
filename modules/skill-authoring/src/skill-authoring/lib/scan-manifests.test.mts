// Dependencies and install hooks of a bundled package.json or requirements file.
import assert from 'node:assert/strict';
import test from 'node:test';

import { scanManifest } from './scan-manifests.mts';

const scan = (name: string, text: string, siblings: string[] = []) => scanManifest(name, text, new Set(siblings));
const rules = (name: string, text: string, siblings?: string[]) => scan(name, text, siblings).map((f) => f.rule);

test('dependencies need a lock file beside them', () => {
  const deps = JSON.stringify({ dependencies: { a: '^1' } });
  const optional = JSON.stringify({ optionalDependencies: { a: '^1' } });
  assert.deepEqual(rules('package.json', deps), ['unlocked-dependencies']);
  assert.deepEqual(rules('package.json', optional), ['unlocked-dependencies']);
  for (const lock of ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock']) {
    assert.deepEqual(rules('package.json', deps, [lock]), [], lock);
  }
  assert.deepEqual(rules('package.json', JSON.stringify({ devDependencies: { a: '1' } })), []);
  assert.deepEqual(rules('package.json', JSON.stringify({ dependencies: {} })), []);
});

test('each install hook is an error at its line', () => {
  for (const hook of ['preinstall', 'install', 'postinstall', 'prepare']) {
    const found = scan('package.json', `{\n  "scripts": {\n    "${hook}": "x"\n  }\n}`);
    assert.deepEqual(
      found.map((f) => [f.rule, f.level, f.line]),
      [['install-hook', 'error', 3]],
      hook,
    );
  }
});

test('a manifest that does not parse is an error', () => {
  assert.deepEqual(rules('package.json', '{'), ['program-not-inspected']);
  assert.deepEqual(rules('package.json', '\ufeff{"scripts":{"postinstall":"x"}}'), ['install-hook']);
});

test('a requirement without an exact version is an error', () => {
  const found = scan('requirements-dev.txt', '# c\na==1.0\nb>=2\n    --hash=sha256:00\n-r other.txt\n');
  assert.deepEqual(
    found.map((f) => [f.rule, f.line]),
    [['unlocked-dependencies', 3]],
  );
});

test('another file name is no manifest', () => {
  assert.deepEqual(rules('notes.txt', 'b>=2'), []);
  assert.deepEqual(rules('other.json', '{"scripts":{"install":"x"}}'), []);
});

test('an environment marker is no pin', () => {
  assert.deepEqual(rules('requirements.txt', 'foo>=1 ; python_version == "3.8"'), ['unlocked-dependencies']);
  assert.deepEqual(rules('requirements.txt', 'foo==1.0 ; python_version >= "3.8"'), []);
});
