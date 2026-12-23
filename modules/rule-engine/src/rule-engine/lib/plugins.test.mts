// Finding plug-ins (spec `rule-plugin-contract`): the tools of the lock that have the `plugin` key and
// whose files equal it, in name order; a broken one is left out with an issue and the others load.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { tempDir, type TempDir } from '../../../../../tests/support/temp.mts';
import { loadPlugins } from './plugins.mts';

const cleanups: (() => Promise<void>)[] = [];
after(async () => {
  for (const cleanup of cleanups) await cleanup();
});

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
type Files = Record<string, string>;

// A harness folder with the tools and a lock that records their files.
async function harness(tools: Record<string, Files>): Promise<{ repo: TempDir; dir: string }> {
  const repo = await tempDir();
  cleanups.push(repo.cleanup);
  const lock: Record<string, unknown> = {};
  for (const [name, files] of Object.entries(tools)) {
    for (const [rel, text] of Object.entries(files)) await repo.write(`.agents/harness/${name}/${rel}`, text);
    const hashes = Object.fromEntries(Object.entries(files).map(([rel, text]) => [rel, sha(text)]));
    lock[name] = { version: '1.0.0', files: hashes };
  }
  await repo.write('.agents/harness/lock.json', JSON.stringify({ version: 1, tools: lock }));
  return { repo, dir: join(repo.dir, '.agents', 'harness') };
}

const meta = (name: string, plugin: unknown = 1) => JSON.stringify({ name, version: '1.0.0', plugin });
const MODULE = 'export default { stops: {} };\n';
const load = ({ repo, dir }: { repo: TempDir; dir: string }) => loadPlugins(dir, repo.dir);

test('plug-ins load in name order, a content-only one without an import', async () => {
  const at = await harness({
    zeta: { 'tool.json': meta('zeta'), 'plugin.mjs': MODULE },
    alpha: { 'tool.json': meta('alpha'), 'rules/a-rule.md': 'text\n' },
    plain: { 'tool.json': JSON.stringify({ name: 'plain', version: '1.0.0' }) },
  });
  const set = await load(at);
  assert.deepEqual(set.issues, []);
  assert.deepEqual(
    set.plugins.map((entry) => [entry.tool, entry.plugin !== null, entry.rules]),
    [
      ['alpha', false, [{ name: 'a-rule', text: 'text\n' }]],
      ['zeta', true, []],
    ],
  );
});

test('an edited plug-in is left out and the other loads', async () => {
  const at = await harness({
    good: { 'tool.json': meta('good'), 'plugin.mjs': MODULE },
    bad: { 'tool.json': meta('bad'), 'plugin.mjs': MODULE },
  });
  await at.repo.write('.agents/harness/bad/plugin.mjs', 'export default 1;\n');
  const set = await load(at);
  assert.deepEqual(
    set.plugins.map((entry) => entry.tool),
    ['good'],
  );
  assert.equal(set.issues.length, 1);
  assert.equal(set.issues[0]!.path, 'bad');
  assert.match(set.issues[0]!.message, /plugin\.mjs differs from the lock/);
});

test('a newer contract version is not loaded and the issue names it', async () => {
  const set = await load(await harness({ next: { 'tool.json': meta('next', 2) } }));
  assert.deepEqual(set.plugins, []);
  assert.match(set.issues[0]!.message, /version 2/);
});

test('an import that fails leaves the plug-in out', async () => {
  const set = await load(
    await harness({ broken: { 'tool.json': meta('broken'), 'plugin.mjs': 'export default (;\n' } }),
  );
  assert.deepEqual(set.plugins, []);
  assert.equal(set.issues[0]!.path, 'broken');
});

test('a tool without its tool.json is an issue', async () => {
  const at = await harness({ gone: { 'tool.json': meta('gone') } });
  rmSync(join(at.dir, 'gone', 'tool.json'));
  const set = await load(at);
  assert.equal(set.issues[0]!.path, 'gone');
});

test('no lock is an empty set; a broken lock is one issue', async () => {
  const empty = await tempDir();
  cleanups.push(empty.cleanup);
  assert.deepEqual(await loadPlugins(join(empty.dir, '.agents', 'harness'), empty.dir), { plugins: [], issues: [] });
  await empty.write('.agents/harness/lock.json', '{');
  const set = await loadPlugins(join(empty.dir, '.agents', 'harness'), empty.dir);
  assert.equal(set.issues.length, 1);
});
