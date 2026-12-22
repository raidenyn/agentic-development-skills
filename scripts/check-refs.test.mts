import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';

import { checkRefs, missingRefs } from './check-refs.mts';

const market = (...refs: string[]) => ({
  plugins: refs.map((ref, i) => ({ name: `p${i}`, source: { source: 'git-subdir', ref } })),
});

test('missingRefs returns [] when every plugin ref is a remote tag', () => {
  assert.deepEqual(missingRefs(market('dist-v0.2.0', 'dist-v0.2.0'), ['v0.2.0', 'dist-v0.2.0']), []);
});

test('missingRefs names a ref the remote lacks, once', () => {
  assert.deepEqual(missingRefs(market('dist-v0.3.0', 'dist-v0.3.0'), ['v0.3.0']), ['dist-v0.3.0']);
});

test('missingRefs accepts a marketplace whose refs are v1.5.0', () => {
  assert.deepEqual(missingRefs(market('v1.5.0'), ['v1.5.0']), []);
});

test('missingRefs ignores sources without a ref and malformed input', () => {
  assert.deepEqual(missingRefs({ plugins: [{ name: 'a', source: './x' }, { name: 'b' }] }, []), []);
  assert.deepEqual(missingRefs(null, []), []);
});

test('check-refs.mts has no relative import, so it runs from any folder', async () => {
  const text = await readFile(new URL('./check-refs.mts', import.meta.url), 'utf8');
  assert.doesNotMatch(text, /from\s+['"]\.{1,2}\//);
  assert.doesNotMatch(text, /import\(\s*['"]\.{1,2}\//);
});

const LS_REMOTE = ['aaa\trefs/tags/v0.2.0', 'bbb\trefs/tags/dist-v0.2.0', 'ccc\trefs/tags/dist-v0.2.0^{}', ''].join(
  '\n',
);
const ok = (stdout: string) => ({ status: 0, stdout, stderr: '' });

test('checkRefs reads tags from ls-remote output with peeled lines and passes', () => {
  const calls: string[][] = [];
  const result = checkRefs(['m.json', '--remote', 'upstream'], {
    run: (cmd, args) => {
      calls.push([cmd, ...args]);
      return ok(LS_REMOTE);
    },
    read: () => JSON.stringify(market('dist-v0.2.0')),
  });
  assert.deepEqual(result, { code: 0, messages: [] });
  assert.deepEqual(calls, [['git', 'ls-remote', '--tags', 'upstream']]);
});

test('checkRefs exits 1 and names each missing ref', () => {
  const result = checkRefs(['m.json'], { run: () => ok(LS_REMOTE), read: () => JSON.stringify(market('dist-v9.0.0')) });
  assert.deepEqual(result, { code: 1, messages: ['ref dist-v9.0.0 is not on the remote'] });
});

test('checkRefs exits 2 with one line when the runner fails', () => {
  const failed = checkRefs(['m.json'], {
    run: () => ({ status: 128, stdout: '', stderr: 'fatal: no remote\n' }),
    read: () => '{"plugins":[]}',
  });
  assert.equal(failed.code, 2);
  assert.equal(failed.messages.length, 1);
  assert.match(failed.messages[0]!, /git ls-remote --tags origin failed: fatal: no remote/);
  const broke = checkRefs(['m.json'], {
    run: () => ({ status: null, stdout: '', stderr: '', error: new Error('spawn git ENOENT') }),
    read: () => '{"plugins":[]}',
  });
  assert.equal(broke.code, 2);
  assert.match(broke.messages[0]!, /spawn git ENOENT/);
});

test('checkRefs exits 2 for a missing file, bad JSON, no plugins array and no file argument', () => {
  const run = () => ok(LS_REMOTE);
  const missing = checkRefs(['m.json'], {
    run,
    read: () => {
      throw new Error('ENOENT: no such file');
    },
  });
  const bad = checkRefs(['m.json'], { run, read: () => '{' });
  const none = checkRefs(['m.json'], { run, read: () => '{"name":"x"}' });
  const usage = checkRefs([], { run, read: () => '{}' });
  for (const result of [missing, bad, none, usage]) {
    assert.equal(result.code, 2);
    assert.equal(result.messages.length, 1);
    assert.doesNotMatch(result.messages[0]!, /\n/);
  }
  assert.match(missing.messages[0]!, /m\.json/);
});
