import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardWorld, driveBoard, type FakeRun } from '../../../../../tests/support/conductor/fake-driver.mts';
import type { Op, RunEnd } from './conductor.types.mts';
import { cancelKey, cancelReason, cancelWith, purposeOf } from './cancel.mts';

const STAMP = '2026-12-13T07:00:00.000Z';
const RUN = 'run-1';

test('a cancel entry is stored under its run and its reason names the purpose and nonce', () => {
  assert.equal(cancelKey(RUN), 'project-conductor/cancel/run-1');
  assert.equal(cancelReason('released', 'n1'), 'project-conductor released n1');
  assert.equal(cancelReason('restart', 'abc'), 'project-conductor restart abc');
});

test('purposeOf reads the purpose only from the reason that names the stored entry', () => {
  const entry = { purpose: 'released', nonce: 'n1' } as const;
  assert.equal(purposeOf(entry, 'project-conductor released n1'), 'released');
  assert.equal(purposeOf({ purpose: 'stopped', nonce: 'n2' }, 'project-conductor stopped n2'), 'stopped');
});

test('purposeOf gives null for a missing entry, a wrong nonce and a left-over entry with another reason', () => {
  const entry = { purpose: 'released', nonce: 'n1' } as const;
  assert.equal(purposeOf(null, 'project-conductor released n1'), null);
  assert.equal(purposeOf(null, undefined), null);
  assert.equal(purposeOf(entry, 'project-conductor released n2'), null);
  assert.equal(purposeOf(entry, undefined), null);
  assert.equal(purposeOf({ purpose: 'restart', nonce: 'n1' }, 'project-conductor released n1'), null);
  assert.equal(purposeOf(entry, 'the owner cancelled the run'), null);
});

function fakeRun(id = RUN): FakeRun {
  return {
    id,
    workflow: 'project-conductor-task',
    key: 'o/r#7 attempt 1 ready 2026-12-13T04:19:46Z',
    title: 'o/r#7 attempt 1',
    status: 'running',
    tags: [],
    startedAt: STAMP,
    end: null,
  };
}

/** A script that cancels `RUN` with `cancelWith` and ends skipped with its answer. */
function cancelScript() {
  return function* (): Generator<Op, RunEnd, unknown> {
    const cancelled = yield* cancelWith('cancel-1', RUN, 'released', () => 'n1');
    return { outcome: 'skipped', reason: cancelled ? 'cancelled' : 'not cancelled' };
  };
}

test('cancelWith writes the entry, cancels with the purpose and nonce, and deletes the entry', async () => {
  const w = boardWorld();
  w.runs.set(RUN, fakeRun());
  const { scripts } = await driveBoard(w, [cancelScript()]);
  assert.deepEqual(scripts[0]?.end, { outcome: 'skipped', reason: 'cancelled' });
  assert.deepEqual(w.runs.get(RUN)?.end, { outcome: 'cancelled', reason: 'project-conductor released n1' });
  // The entry stays for the run's cleanup, which deletes it with the ledger.
  assert.deepEqual(await w.store.get(cancelKey(RUN)), { purpose: 'released', nonce: 'n1' });
});

test('a cancel the engine does not confirm gives false and removes the entry', async () => {
  const w = boardWorld();
  w.runs.set(RUN, fakeRun());
  w.failures.add('cancel-false');
  const { scripts } = await driveBoard(w, [cancelScript()]);
  assert.deepEqual(scripts[0]?.end, { outcome: 'skipped', reason: 'not cancelled' });
  assert.equal(w.runs.get(RUN)?.end, null);
  assert.equal(await w.store.get(cancelKey(RUN)), null);
});

test('a failed cancel call gives false and removes the entry', async () => {
  const w = boardWorld();
  w.runs.set(RUN, fakeRun());
  w.failures.add('cancel');
  const { scripts } = await driveBoard(w, [cancelScript()]);
  assert.deepEqual(scripts[0]?.end, { outcome: 'skipped', reason: 'not cancelled' });
  assert.equal(w.runs.get(RUN)?.end, null);
  assert.equal(await w.store.get(cancelKey(RUN)), null);
});

test('an entry that cannot be written cancels nothing', async () => {
  const w = boardWorld();
  w.runs.set(RUN, fakeRun());
  w.failures.add('store');
  const { scripts } = await driveBoard(w, [cancelScript()]);
  assert.deepEqual(scripts[0]?.end, { outcome: 'skipped', reason: 'not cancelled' });
  assert.equal(w.runs.get(RUN)?.end, null);
  assert.ok(!scripts[0]?.names.includes('cancel-1-cancel'));
});

/** A script that cancels `RUN` with `cancelWith` and a recheck answering `recheck`. */
function recheckedScript(recheck: () => Promise<boolean>) {
  return function* (): Generator<Op, RunEnd, unknown> {
    const cancelled = yield* cancelWith(
      'cancel-1',
      RUN,
      'released',
      () => 'n1',
      () => recheck(),
    );
    return { outcome: 'skipped', reason: cancelled ? 'cancelled' : 'not cancelled' };
  };
}

test('a recheck that answers false cancels nothing and drops the entry', async () => {
  const w = boardWorld();
  w.runs.set(RUN, fakeRun());
  const { scripts } = await driveBoard(w, [recheckedScript(async () => false)]);
  assert.deepEqual(scripts[0]?.end, { outcome: 'skipped', reason: 'not cancelled' });
  assert.equal(w.runs.get(RUN)?.end, null);
  assert.equal(await w.store.get(cancelKey(RUN)), null);
});

test('New Important: a recheck that throws is a value: the entry is dropped and the tick does not pause', async () => {
  const w = boardWorld();
  w.runs.set(RUN, fakeRun());
  const { scripts } = await driveBoard(w, [
    recheckedScript(async () => {
      throw new Error('the issue read failed');
    }),
  ]);
  assert.deepEqual(scripts[0]?.end, { outcome: 'skipped', reason: 'not cancelled' });
  assert.equal(await w.store.get(cancelKey(RUN)), null);
});

test('Important 1: a replay after the entry was written cancels with the recorded nonce', async () => {
  const w = boardWorld();
  w.runs.set(RUN, fakeRun());
  const io = { store: w.store, runs: async () => [] };
  let made = 0;
  const first = cancelWith('cancel-1', RUN, 'released', () => `n${++made}`);
  const stepOp = first.next().value as Extract<Op, { op: 'step' }>;
  const recorded = await stepOp.run(io);
  assert.equal(recorded, 'n1');
  // The engine restarts after the step: the fresh generator replays the journaled value, not a new nonce.
  const replay = cancelWith('cancel-1', RUN, 'released', () => `new-${++made}`);
  replay.next();
  const cancelOp = replay.next(recorded).value as Extract<Op, { op: 'cancel' }>;
  assert.equal(cancelOp.op, 'cancel');
  assert.equal(cancelOp.reason, 'project-conductor released n1');
  assert.deepEqual(await w.store.get(cancelKey(RUN)), { purpose: 'released', nonce: 'n1' });
});
