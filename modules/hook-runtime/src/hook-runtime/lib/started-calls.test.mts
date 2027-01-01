import assert from 'node:assert/strict';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fakeRepo, tempDir } from '../../../../../tests/support/temp.mts';
import type { EventPayload, ToolKind } from '../../../api/lib/handler.types.mts';
import { commonArea, sessionFolderName } from './session-folder.mts';
import {
  CALLS_MAX_AGE_MS,
  closeTurn,
  noteResult,
  noteStart,
  openCalls,
  pruneCalls,
  startedCall,
  takeCalls,
} from './started-calls.mts';
import type { StartedCall } from './started-calls.types.mts';

const S = { host: 'claude-code', session: 'S' };
const DAY = 24 * 3600 * 1000;
const NOW = Date.UTC(2026, 11, 30);

const event = (kind: ToolKind, extra: Partial<EventPayload> = {}, callId: unknown = 't1'): EventPayload => ({
  type: 'tool.before',
  host: 'claude-code',
  tool: { name: 'Bash', kind, input: {}, callId },
  ...extra,
});

const call = (id: string, extra: Partial<StartedCall> = {}): StartedCall => ({
  v: 1,
  id,
  agent: 'main',
  tool: 'Bash',
  kind: 'shell',
  input: 'make',
  at: 1,
  ...extra,
});

const inputOf = (e: EventPayload) => startedCall(e, { agent: 'main', at: 1 })!.input;
const folderOf = (repo: string, name = S) => join(commonArea(repo, 'calls'), sessionFolderName(name));
const ids = (calls: readonly StartedCall[]) => calls.map((c) => c.id);

test('recorded kinds', () => {
  for (const kind of ['shell', 'edit', 'other'] as const) {
    assert.equal(startedCall(event(kind), { agent: 'main', at: 1 })?.kind, kind);
  }
  for (const kind of ['read', 'skill'] as const) {
    assert.equal(startedCall(event(kind), { agent: 'main', at: 1 }), null);
  }
  const noId = event('shell');
  delete noId.tool!.callId;
  assert.equal(startedCall(noId, { agent: 'main', at: 1 }), null);
  assert.equal(startedCall(event('shell', {}, ''), { agent: 'main', at: 1 }), null);
  const owned = startedCall(event('shell'), { agent: 'a1', at: 7, owner: 'o' });
  assert.deepEqual(owned, { v: 1, id: 't1', agent: 'a1', tool: 'Bash', kind: 'shell', input: '{}', at: 7, owner: 'o' });
});

test('input', () => {
  assert.equal(inputOf(event('shell', { command: 'a\n  b' })), 'a b');
  const long = inputOf(event('shell', { command: 'x'.repeat(5000) }));
  assert.equal([...long].length, 200);
  assert.ok(long.endsWith('…'));
  const big = event('other');
  big.tool!.input = { blob: 'y'.repeat(1024 * 1024) };
  assert.ok([...inputOf(big)].length <= 200);
  assert.ok([...inputOf(event('shell', { command: `\ud800${'z'.repeat(300)}` }))].length <= 200);
  assert.equal(inputOf(event('edit', { files: ['a.ts', 'b.ts'] })), 'a.ts, b.ts');
  assert.equal(inputOf(event('edit', { files: [] })), 'a file outside the repository');
  const mcp = event('other');
  mcp.tool!.input = { to: 'team' };
  assert.equal(inputOf(mcp), '{"to":"team"}');
});

test('write, read, remove', async () => {
  const { dir } = await fakeRepo();
  noteStart(dir, S, call('b', { at: 2 }));
  noteStart(dir, S, call('a', { at: 1 }));
  assert.deepEqual(ids(openCalls(dir, S)), ['a', 'b']);
  const folder = folderOf(dir);
  assert.equal(statSync(join(folder, readdirSync(folder)[0]!)).mode & 0o777, 0o600);
  noteResult(dir, S, { agent: 'main', id: 'a' });
  assert.deepEqual(ids(openCalls(dir, S)), ['b']);
});

test('ids that clean to the same name', async () => {
  const { dir } = await fakeRepo();
  noteStart(dir, S, call('a/b'));
  noteStart(dir, S, call('a_b'));
  noteStart(dir, S, call('t', { agent: 'a/b' }));
  noteStart(dir, S, call('t', { agent: 'a_b' }));
  assert.equal(readdirSync(folderOf(dir)).length, 4);
  const odd = { host: 'claude-code', session: '../../x' };
  noteStart(dir, odd, call('a'));
  assert.equal(dirname(folderOf(dir, odd)), commonArea(dir, 'calls'));
  assert.equal(openCalls(dir, odd).length, 1);
});

test('closeTurn', async () => {
  const { dir } = await fakeRepo();
  noteStart(dir, S, call('old', { at: 99 }));
  noteStart(dir, S, call('new', { at: 100 }));
  noteStart(dir, S, call('child', { agent: 'a1', at: 50 }));
  closeTurn(dir, S, { agent: 'main', before: 100 });
  assert.deepEqual(ids(openCalls(dir, S)), ['child', 'new']);
  noteStart(dir, S, call('mine', { at: 50, owner: 'p2' }));
  noteStart(dir, S, call('theirs', { at: 50, owner: 'p1' }));
  closeTurn(dir, S, { agent: 'main', before: 100, owner: 'p2' });
  assert.deepEqual(ids(openCalls(dir, S)).sort(), ['child', 'new', 'theirs']);
});

test('broken files are ignored', async () => {
  const { dir } = await fakeRepo();
  noteStart(dir, S, call('a'));
  writeFileSync(join(folderOf(dir), 'broken.json'), '{"v":1,"id":');
  writeFileSync(join(folderOf(dir), 'empty.json'), '{}');
  assert.deepEqual(ids(openCalls(dir, S)), ['a']);
});

test('takeCalls counts once', async () => {
  const { dir } = await fakeRepo();
  noteStart(dir, S, call('a'));
  noteStart(dir, S, call('b'));
  const first = openCalls(dir, S);
  const second = openCalls(dir, S);
  assert.equal(takeCalls(dir, S, first).length, 2);
  assert.deepEqual(takeCalls(dir, S, second), []);
});

test('pruneCalls', async () => {
  const { dir } = await fakeRepo();
  const sessions = ['old', 'young', 'own'].map((session) => ({ host: 'codex', session }));
  for (const name of sessions) noteStart(dir, name, call('a'));
  const [old, young, own] = sessions.map((name) => folderOf(dir, name));
  const age = (path: string, days: number) => {
    const at = new Date(NOW - days * DAY);
    utimesSync(path, at, at);
  };
  age(old!, 91);
  age(young!, 89);
  age(own!, 91);
  const target = await tempDir();
  const link = join(commonArea(dir, 'calls'), 'link');
  symlinkSync(target.dir, link);
  pruneCalls(dir, sessions[2]!, NOW);
  assert.equal(CALLS_MAX_AGE_MS, 90 * DAY);
  assert.equal(existsSync(old!), false);
  assert.equal(existsSync(young!), true);
  assert.equal(existsSync(own!), true);
  assert.ok(lstatSync(link).isSymbolicLink());
  assert.equal(existsSync(target.dir), true);
});

test('nothing throws', async () => {
  const { dir } = await fakeRepo();
  const area = commonArea(dir, 'calls');
  mkdirSync(dirname(area), { recursive: true });
  writeFileSync(area, 'not a folder');
  noteStart(dir, S, call('a'));
  noteResult(dir, S, { agent: 'main', id: 'a' });
  closeTurn(dir, S, { agent: 'main', before: 10 });
  pruneCalls(dir, S, NOW);
  assert.deepEqual(openCalls(dir, S), []);
  assert.deepEqual(takeCalls(dir, S, [call('a')]), []);
});
