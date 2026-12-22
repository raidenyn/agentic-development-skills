import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeCaller } from '../../../tests/support/conductor/fakes.mts';
import { readChange } from './change-folder.mts';
import type { Deps } from './conductor.types.mts';

const FACTS = { repo: 'o/r', defaultBranch: 'main' };
const dirs = (...names: string[]) => ({ stdout: JSON.stringify(names.map((name) => ({ name, type: 'dir' }))) });
const NONE = { code: 1, stderr: 'gh: Not Found (HTTP 404)' };

interface Trees {
  head?: object;
  headArchive?: object;
  base?: object;
  baseArchive?: object;
  files?: number;
}

function world(t: Trees) {
  const gh = fakeCaller([
    [
      /compare\/main\.\.\.h1/,
      {
        stdout: JSON.stringify({
          merge_base_commit: { sha: 'b1' },
          files: Array(t.files ?? 1).fill({ filename: 'x' }),
        }),
      },
    ],
    [/contents\/openspec\/changes\?ref=h1$/, t.head ?? NONE],
    [/contents\/openspec\/changes\/archive\?ref=h1$/, t.headArchive ?? NONE],
    [/contents\/openspec\/changes\?ref=b1$/, t.base ?? NONE],
    [/contents\/openspec\/changes\/archive\?ref=b1$/, t.baseArchive ?? NONE],
  ]);
  return { gh, read: () => readChange({ gh } as unknown as Deps, FACTS, 'h1') };
}

test('the one folder only the head has is the change, also with 300 compared files', async () => {
  for (const files of [1, 300]) {
    const w = world({ head: dirs('archive', 'greet', 'old'), base: dirs('archive', 'old'), files });
    assert.deepEqual(await w.read(), { ok: true, change: 'greet', folder: 'openspec/changes/greet/' });
  }
});

test('a missing changes folder at the merge base is an empty list', async () => {
  const w = world({ head: dirs('greet') });
  assert.deepEqual(await w.read(), { ok: true, change: 'greet', folder: 'openspec/changes/greet/' });
});

test('an archived change is named without its date prefix', async () => {
  const w = world({
    head: dirs('archive'),
    headArchive: dirs('2026-12-01-old', '2026-12-06-add-widget'),
    base: dirs('archive'),
    baseArchive: dirs('2026-12-01-old'),
  });
  assert.deepEqual(await w.read(), {
    ok: true,
    change: 'add-widget',
    folder: 'openspec/changes/archive/2026-12-06-add-widget/',
  });
});

test('a file beside the change folders is no folder, and none added is a reason', async () => {
  const w = world({ head: { stdout: '[{"name":"README.md","type":"file"}]' } });
  assert.deepEqual(await w.read(), { ok: false, reason: 'the branch adds no change folder' });
});

test('several folders are named', async () => {
  const w = world({ head: dirs('a', 'b') });
  assert.deepEqual(await w.read(), {
    ok: false,
    reason: 'the branch adds 2 change folders: openspec/changes/a/, openspec/changes/b/',
  });
});

test('a list at the limit of the API and a failed read throw', async () => {
  const full = world({ head: dirs(...Array.from({ length: 1000 }, (_, i) => `c${i}`)) });
  await assert.rejects(full.read(), /openspec\/changes holds 1000 entries or more/);
  const broken = world({ head: dirs('a'), base: { code: 1, stderr: 'HTTP 500' } });
  await assert.rejects(broken.read(), /gh api contents: exit 1: HTTP 500/);
});
