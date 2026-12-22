import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type BoardWorld,
  README,
  boardWorld,
  driveScript,
  fakeThread,
} from '../../tests/support/conductor/fake-driver.mts';
import { fakeCaller } from '../../tests/support/conductor/fakes.mts';
import type { AgentOutcome, Deps, Op, SmokeResult } from './lib/conductor.types.mts';
import { SMOKE_PREFIX, smoke } from './smoke.mts';

const KEEPER_KEY = 'project-conductor/keeper';
const THREAD = 'smoke-thread';
/** The first nonce of a world: the smoke run's word. */
const WORD = 'nonce-1';
const HELD = README.replace('conductor: server:env-1', 'conductor: held');
const boardUrl = (w: BoardWorld): string => `https://github.com/users/${w.state.repo.owner}/projects/1`;

/** A held board, a keeper folder and a settled thread. */
function world(): BoardWorld {
  const w = boardWorld();
  w.state.readme = HELD;
  w.store.values.set(KEEPER_KEY, { folder: '/keeper' });
  w.threads.set(THREAD, fakeThread({ id: THREAD, settled: true }));
  return w;
}

const done = (word: string): AgentOutcome<unknown> => ({
  outcome: 'done',
  value: { word },
  thread: { id: THREAD },
  threadId: THREAD,
});

/** One smoke run in `w`, its turns answering `first` then `second`. */
async function run(
  w: BoardWorld,
  first: AgentOutcome<unknown> = done(WORD),
  second: AgentOutcome<unknown> = done(WORD),
  deps: Deps = w.deps,
): Promise<{ value: SmokeResult; ops: Op[] }> {
  const script = { agent: { 'smoke turn': first, 'smoke again': second } };
  const driven = await driveScript(w, smoke({ board: boardUrl(w) }, 'run-9', deps), script);
  return { value: driven.value, ops: driven.ops };
}

const agents = (ops: Op[]) => ops.filter((op) => op.op === 'agent') as Extract<Op, { op: 'agent' }>[];
const failedCheck = (r: SmokeResult) => r.checks.find((c) => !c.ok);
const smokeKeys = (w: BoardWorld) => [...w.store.values.keys()].filter((k) => k.startsWith(SMOKE_PREFIX));

test('all checks pass on a held board and leave nothing behind', async () => {
  const w = world();
  const { value, ops } = await run(w);
  assert.equal(value.ok, true);
  assert.deepEqual(
    value.checks.map((c) => [c.name, c.ok]),
    [
      ['settings', true],
      ['store', true],
      ['turn', true],
      ['same thread', true],
    ],
  );
  assert.deepEqual(smokeKeys(w), []);
  assert.deepEqual(w.gh.writes(), []);
  const [first, second] = agents(ops);
  assert.equal(first?.kind, 'smoke');
  assert.equal(first?.project, '/keeper');
  assert.match(first?.brief ?? '', new RegExp(WORD));
  assert.deepEqual(second?.thread, { id: THREAD });
  assert.equal(second?.model, undefined);
  assert.doesNotMatch(second?.brief ?? '', new RegExp(WORD));
});

test('a switch model that does not resolve passes settings with a note, and the turns run on the implement model', async () => {
  const w = world();
  w.state.readme = HELD.replace('claude-haiku-5-5#low', 'no-such-model#low');
  const { value, ops } = await run(w);
  assert.equal(value.ok, true);
  assert.match(value.checks[0]?.detail ?? '', /model\.switch/);
  assert.equal(agents(ops)[0]?.model?.model, 'claude-opus-5-5');
});

test('a board without a switch model passes settings without a note', async () => {
  const w = world();
  w.state.readme = HELD.replace(/model\.switch:.*\n/, '');
  const { value } = await run(w);
  assert.deepEqual([value.ok, value.checks[0]?.detail], [true, '']);
});

for (const role of ['plan', 'implement']) {
  test(`a ${role} model that does not resolve fails settings and starts no turn`, async () => {
    const w = world();
    w.state.readme = HELD.replace(new RegExp(`model\\.${role}:.*\\n`), `model.${role}: claudeAgent/nope#high\n`);
    const { value, ops } = await run(w);
    assert.deepEqual(
      value.checks.map((c) => [c.name, c.ok]),
      [['settings', false]],
    );
    assert.match(failedCheck(value)?.detail ?? '', new RegExp(`model\\.${role}`));
    assert.deepEqual(agents(ops), []);
  });
}

test('a board without the run options and fields fails settings with the preflight gaps and starts no turn', async () => {
  const w = world();
  w.state.fields = w.state.fields
    .filter((f) => f.name !== 'Attempt')
    .map((f) => (f.name === 'Status' ? { ...f, options: f.options?.filter((o) => o.name !== 'Ready') } : f));
  const { value, ops } = await run(w);
  assert.deepEqual(
    value.checks.map((c) => [c.name, c.ok]),
    [['settings', false]],
  );
  const detail = failedCheck(value)?.detail ?? '';
  assert.ok(
    detail.includes(
      "Add the option `Ready` to the board's Status field, spelled exactly so. (missing option Status / Ready)",
    ),
  );
  assert.ok(detail.includes('(missing field Attempt)'));
  assert.deepEqual(agents(ops), []);
});

test('a board without a Phase field passes settings', async () => {
  const w = world();
  w.state.fields = w.state.fields.filter((f) => f.name !== 'Phase');
  assert.equal((await run(w)).value.ok, true);
});

test('no keeper folder fails settings', async () => {
  const w = world();
  w.store.values.delete(KEEPER_KEY);
  const { value } = await run(w);
  assert.equal(failedCheck(value)?.name, 'settings');
  assert.equal(failedCheck(value)?.detail, 'no keeper project');
});

test('a readme that cannot be read fails settings with the reason, without throwing', async () => {
  const w = world();
  const gh = fakeCaller([[/./, { code: 1, stderr: 'gh: Server Error (HTTP 500)' }]]);
  const { value } = await run(w, done(WORD), done(WORD), { ...w.deps, gh });
  assert.equal(failedCheck(value)?.name, 'settings');
  assert.match(failedCheck(value)?.detail ?? '', /HTTP 500/);
});

test('a missing review model is no failure', async () => {
  const w = world();
  w.state.readme = HELD.replace(/model\.review:.*\n/, '');
  assert.equal((await run(w)).value.ok, true);
});

test('a store value that differs fails store, and the key is deleted', async () => {
  const w = world();
  const get = w.store.get.bind(w.store);
  w.store.get = async (key) => (key.startsWith(SMOKE_PREFIX) ? { word: 'other' } : get(key));
  const { value, ops } = await run(w);
  assert.equal(failedCheck(value)?.name, 'store');
  assert.deepEqual(smokeKeys(w), []);
  assert.deepEqual(agents(ops), []);
});

test('a store put that fails fails store', async () => {
  const w = world();
  w.store.put = async () => ({ failed: 'put refused' });
  const { value, ops } = await run(w);
  assert.equal(failedCheck(value)?.name, 'store');
  assert.match(failedCheck(value)?.detail ?? '', /put refused/);
  assert.deepEqual(agents(ops), []);
});

test('a store delete that fails fails store and names the key', async () => {
  const w = world();
  w.store.delete = async () => ({ failed: 'delete refused' });
  const { value, ops } = await run(w);
  assert.equal(failedCheck(value)?.name, 'store');
  assert.ok((failedCheck(value)?.detail ?? '').includes(`${SMOKE_PREFIX}run-9`));
  assert.deepEqual(agents(ops), []);
});

test('a first turn that times out fails turn and sends no second message', async () => {
  const { value, ops } = await run(world(), { outcome: 'failed', reason: 'timeout' });
  assert.equal(failedCheck(value)?.name, 'turn');
  assert.match(failedCheck(value)?.detail ?? '', /timeout/);
  assert.equal(agents(ops).length, 1);
});

test('a first turn that returns another word fails turn', async () => {
  const { value, ops } = await run(world(), done('other'));
  assert.equal(failedCheck(value)?.name, 'turn');
  assert.equal(agents(ops).length, 1);
});

test('a first turn without a thread handle fails turn', async () => {
  const { value, ops } = await run(world(), { outcome: 'done', value: { word: WORD } });
  assert.equal(failedCheck(value)?.name, 'turn');
  assert.equal(agents(ops).length, 1);
});

test('a second turn that lost the session fails same thread', async () => {
  for (const second of [done(''), done('other')]) {
    const { value } = await run(world(), done(WORD), second);
    assert.equal(value.ok, false);
    assert.equal(failedCheck(value)?.name, 'same thread');
  }
});

test('a thread left unsettled passes and names the thread', async () => {
  const w = world();
  w.threads.get(THREAD)!.settled = false;
  const { value } = await run(w);
  assert.equal(value.ok, true);
  assert.ok((value.checks[3]?.detail ?? '').includes(THREAD));
});

test('a settled state that cannot be read passes and says so', async () => {
  const w = world();
  w.threads.get(THREAD)!.unreadable = true;
  const { value } = await run(w);
  assert.equal(value.ok, true);
  assert.match(value.checks[3]?.detail ?? '', /cannot be read/);
});
