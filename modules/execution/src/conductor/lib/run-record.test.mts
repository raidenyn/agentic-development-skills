import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BRANCH,
  driveWorld,
  HEAD,
  planDone,
  RUN_ID,
  type RunWorld,
  runWorld,
  type Script,
  THREAD,
} from '../../../../../tests/support/conductor/fake-driver.mts';
import { fakeKeyStore } from '../../../../../tests/support/conductor/fakes.mts';
import type { ClaimFacts, ReleaseProgress, RunRecord, StopCode, Store } from './conductor.types.mts';
import {
  clearSending,
  markSent,
  patchRecord,
  readRecord,
  recordDeletable,
  recordKey,
  STOP_CODES,
  swapTold,
  takeTold,
  unmarkWaitRequired,
} from './run-record.mts';

const PR_URL = 'https://github.com/o/r/pull/9';
const CHECKS = { kind: 'waiting', for: 'checks' };
const HAPPY: Script = { agent: { 'turn-1': planDone(HEAD) }, until: 'check-1' };
const CLOSED: Script = {
  agent: { 'turn-1': { outcome: 'done', value: CHECKS, thread: { id: THREAD }, threadId: THREAD } },
  prWait: { 'turn-checks-1-1': { state: 'closed', checks: 'none', url: PR_URL } },
};

/** The run record the world's store holds, or null. */
async function recordOf(w: RunWorld): Promise<RunRecord | null> {
  return readRecord(w.keys, RUN_ID);
}

const record: RunRecord = {
  board: 'b',
  repo: 'o/r',
  issue: 7,
  attempt: 1,
  ready: 'r',
  launchKey: 'o/r#7 attempt 1',
  acquired: [],
  isRestart: false,
  claim: 'none',
};

const facts: ClaimFacts = {
  itemId: 'i',
  issueId: 'is',
  projectId: 'p',
  repo: 'o/r',
  owner: 'o',
  issue: 7,
  attempt: 1,
  agent: 'a',
  defaultBranch: 'main',
  branch: 'task/7',
  launchKey: 'o/r#7 attempt 1',
  project: '/p',
  fields: {
    status: 'f',
    ready: 'o',
    inProgress: 'i',
    runPhase: 'rp',
    plan: 'p',
    implement: 'i',
    care: 'c',
    attempt: 'a',
    runThread: 'rt',
  },
  revision: { bodySha256: 'x', lastEditId: null },
  before: {
    assignees: [],
    status: 'Ready',
    statusStamp: 'r',
    attempt: null,
    runPhase: null,
    runThread: null,
    branches: [],
  },
};

const release: ReleaseProgress = {
  baseline: { snapshot: facts.before, acquired: ['assign'] },
  writes: ['r1', 'r6'],
  entries: [],
  stamp: null,
};

/** An item no claim of `record` holds any more: unassigned, no Run thread, another Ready stamp. */
const freeItem = { closed: false, assigned: false, runThread: '', readyStamp: 'other', settled: false };

test('the record lives under project-conductor/run/<run id>', () => {
  assert.equal(recordKey('run-1'), 'project-conductor/run/run-1');
  assert.deepEqual([...STOP_CODES], [
    'takeover',
    'owner-stop',
    'guard',
    'before-claim',
    'turn-failed',
    'thread-stopped',
    'question-withdrawn',
    'pr-closed',
    'switch-failed',
    'check-failed',
  ] satisfies StopCode[]);
});

test('reading a key with no record gives null, and a patch adds nothing', async () => {
  const store = fakeKeyStore();
  assert.equal(await readRecord(store, 'run-1'), null);
  assert.equal(await patchRecord(store, 'run-1', { claim: 'partial' }), null);
  assert.equal(store.values.size, 0);
});

test('a failed store read reads as no record', async () => {
  const failed: Store = {
    get: async () => ({ failed: 'store down' }),
    put: async () => ({ failed: 'store down' }),
    delete: async () => ({ failed: 'store down' }),
    update: async () => ({ failed: 'store down' }),
    entries: async () => ({ failed: 'store down' }),
  };
  assert.equal(await readRecord(failed, 'run-1'), null);
  assert.equal(await patchRecord(failed, 'run-1', { claim: 'partial' }), null);
});

test('a patch merges into the stored record and leaves the other fields', async () => {
  const store = fakeKeyStore({ [recordKey('run-1')]: record });
  const patched = await patchRecord(store, 'run-1', { claim: 'complete', outcome: 'stopped', stopCode: 'pr-closed' });
  assert.deepEqual(patched, { ...record, claim: 'complete', outcome: 'stopped', stopCode: 'pr-closed' });
  assert.deepEqual(await readRecord(store, 'run-1'), patched);
});

test('a record keeps its wait mark, the told cell and the refresh state', async () => {
  const marked: RunRecord = {
    ...record,
    told: 'openai/gpt',
    refreshing: 'sent',
    waiting: { kind: 'care', pr: 9, wait: 'care-1', before: { kind: 'hold' } },
  };
  const store = fakeKeyStore({ [recordKey('run-1')]: marked });
  assert.deepEqual(await readRecord(store, 'run-1'), marked);
});

test('swapTold changes told and refreshing atomically only while told is present', async () => {
  const store = fakeKeyStore({ [recordKey('run-1')]: { ...record, told: 'a/b#high' } });
  assert.equal(await swapTold(store, 'run-1', { refreshing: 'sending' }), true);
  assert.deepEqual(await readRecord(store, 'run-1'), {
    ...record,
    told: 'a/b#high',
    refreshing: 'sending',
  });
  assert.equal(await swapTold(store, 'run-1', { told: 'c/d#low' }), true);
  assert.deepEqual(await readRecord(store, 'run-1'), {
    ...record,
    told: 'c/d#low',
    refreshing: 'sending',
  });
});

test('swapTold keeps an earlier sent mark while preparing a later refresh', async () => {
  const store = fakeKeyStore({ [recordKey('run-1')]: { ...record, told: 'a/b#high', refreshing: 'sent' } });
  assert.equal(await swapTold(store, 'run-1', { refreshing: 'sending' }), true);
  assert.deepEqual(await readRecord(store, 'run-1'), {
    ...record,
    told: 'a/b#high',
    refreshing: 'sending',
    refreshPrior: 'sent',
  });
  await clearSending(store, 'run-1');
  assert.deepEqual(await readRecord(store, 'run-1'), { ...record, told: 'a/b#high', refreshing: 'sent' });
});

test('swapTold answers false and changes nothing when told is gone', async () => {
  const store = fakeKeyStore({ [recordKey('run-1')]: { ...record, refreshing: 'sent' } });
  assert.equal(await swapTold(store, 'run-1', { refreshing: 'sending', told: 'x' }), false);
  assert.deepEqual(await readRecord(store, 'run-1'), { ...record, refreshing: 'sent' });
  assert.equal(await swapTold(store, 'run-missing', { refreshing: 'sending' }), false);
  assert.equal(store.values.get(recordKey('run-missing')), undefined);
});

test('markSent sets sent only when the record holds sending', async () => {
  const sending = fakeKeyStore({ [recordKey('run-1')]: { ...record, refreshing: 'sending' } });
  await markSent(sending, 'run-1');
  assert.equal((await readRecord(sending, 'run-1'))?.refreshing, 'sent');
  const withoutTold = fakeKeyStore({ [recordKey('run-1')]: { ...record, refreshing: 'sending' } });
  await markSent(withoutTold, 'run-1');
  assert.equal((await readRecord(withoutTold, 'run-1'))?.refreshing, 'sent');
  const sent = fakeKeyStore({ [recordKey('run-1')]: { ...record, refreshing: 'sent' } });
  await markSent(sent, 'run-1');
  assert.equal((await readRecord(sent, 'run-1'))?.refreshing, 'sent');
  const none = fakeKeyStore({ [recordKey('run-1')]: record });
  await markSent(none, 'run-1');
  assert.equal((await readRecord(none, 'run-1'))?.refreshing, undefined);
});

test('clearSending removes only sending', async () => {
  const sending = fakeKeyStore({ [recordKey('run-1')]: { ...record, refreshing: 'sending' } });
  await clearSending(sending, 'run-1');
  const cleared = await readRecord(sending, 'run-1');
  assert.equal(cleared?.refreshing, undefined);
  assert.equal('refreshing' in cleared!, false);
  const sent = fakeKeyStore({ [recordKey('run-1')]: { ...record, refreshing: 'sent' } });
  await clearSending(sent, 'run-1');
  assert.equal((await readRecord(sent, 'run-1'))?.refreshing, 'sent');
});

test('takeTold removes told and answers refreshing in one update', async () => {
  const sending = fakeKeyStore({
    [recordKey('run-1')]: { ...record, told: 'a/b#high', refreshing: 'sending' },
  });
  assert.equal(await takeTold(sending, 'run-1'), 'sending');
  const after = await readRecord(sending, 'run-1');
  assert.equal(after?.told, undefined);
  assert.equal('told' in after!, false);
  assert.equal(after?.refreshing, 'sending');

  const sent = fakeKeyStore({ [recordKey('run-1')]: { ...record, told: 'a/b#high', refreshing: 'sent' } });
  assert.equal(await takeTold(sent, 'run-1'), 'sent');
  assert.equal((await readRecord(sent, 'run-1'))?.told, undefined);

  const none = fakeKeyStore({ [recordKey('run-1')]: { ...record, told: 'a/b#high' } });
  assert.equal(await takeTold(none, 'run-1'), null);
  assert.equal((await readRecord(none, 'run-1'))?.told, undefined);
});

test('unmarkWaitRequired clears a matching wait with a predicate, restoring its before or deleting it', async () => {
  const before = { kind: 'hold', wait: 'hold-1-1' } as const;
  const marked: RunRecord = { ...record, waiting: { kind: 'care', pr: 9, wait: 'care-1', before } };
  const store = fakeKeyStore({ [recordKey('run-1')]: marked });
  await unmarkWaitRequired(store, 'run-1', (wait) => wait === 'other');
  assert.deepEqual((await readRecord(store, 'run-1'))?.waiting, marked.waiting);
  await unmarkWaitRequired(store, 'run-1', (wait) => wait === 'care-1');
  assert.deepEqual((await readRecord(store, 'run-1'))?.waiting, before);
  await unmarkWaitRequired(store, 'run-1', (wait, mark) => wait === 'hold-1-1' && mark.kind === 'hold');
  assert.equal((await readRecord(store, 'run-1'))?.waiting, undefined);
  const noBefore: RunRecord = { ...record, waiting: { kind: 'care', pr: 9, wait: 'care-2' } };
  await unmarkWaitRequired(fakeKeyStore({ [recordKey('run-1')]: noBefore }), 'run-1', () => true);
});

test('unmarkWaitRequired throws on a missing record and on a store failure', async () => {
  await assert.rejects(
    unmarkWaitRequired(fakeKeyStore(), 'run-1', () => true),
    /the run record run-1 is missing/,
  );
  const failed: Store = {
    get: async () => null,
    put: async () => null,
    delete: async () => null,
    update: async () => ({ failed: 'store down' }),
    entries: async () => [],
  };
  await assert.rejects(
    unmarkWaitRequired(failed, 'run-1', () => true),
    /store down/,
  );
});

test('the run creates its record in its first step, before the look', async () => {
  const w = runWorld();
  const d = await driveWorld(w, { agent: {}, until: 'look' });
  assert.deepEqual(d.names, ['record']);
  assert.deepEqual(await recordOf(w), {
    board: w.input.board,
    repo: 'o/r',
    issue: 7,
    attempt: 1,
    ready: '2026-12-13T04:19:46Z',
    launchKey: 'o/r#7 attempt 1',
    acquired: [],
    isRestart: false,
    claim: 'none',
  });
});

test('the claim state is written with the ledger change it follows', async () => {
  const partial = runWorld();
  await driveWorld(partial, { agent: {}, until: 'claim-status' });
  const afterOne = await recordOf(partial);
  assert.equal(afterOne?.claim, 'partial');
  assert.deepEqual(afterOne?.acquired, ['assign']);
  assert.equal(afterOne?.facts?.branch, BRANCH);

  const complete = runWorld();
  await driveWorld(complete, { agent: {}, until: 'guard-1-1' });
  const afterAll = await recordOf(complete);
  assert.equal(afterAll?.claim, 'complete');
  assert.deepEqual(afterAll?.acquired, ['assign', 'status', 'attempt', 'phase', 'branch']);
});

test('the record names the task thread once the Run thread write recorded it', async () => {
  const w = runWorld();
  await driveWorld(w, HAPPY);
  assert.equal((await recordOf(w))?.threadId, THREAD);
});

test('Stopped run, ledger gone: the record keeps the attempt, the claim state, the outcome and the code', async () => {
  const w = runWorld();
  w.state.hooks = {
    'pr-list': (s) => {
      if (s.prs.length === 0) {
        s.prs.push({
          number: 9,
          state: 'OPEN',
          headRefName: BRANCH,
          headRepository: 'o/r',
          isCrossRepository: false,
          body: '',
          url: PR_URL,
          author: { login: 'agent-bot' },
          authorAssociation: 'MEMBER',
          mergedAt: null,
          closes: true,
        });
      }
    },
  };
  const d = await driveWorld(w, CLOSED);
  assert.equal(d.end?.outcome, 'stopped');
  assert.equal(await w.store.read(), null);
  const r = await recordOf(w);
  assert.equal(r?.attempt, 1);
  assert.equal(r?.claim, 'complete');
  assert.equal(r?.outcome, 'stopped');
  assert.equal(r?.stopCode, 'pr-closed');
});

test('Record during a leftover release: the record is kept until the release has finished or kept the claim', () => {
  const ended: RunRecord = { ...record, outcome: 'cancelled' };
  assert.equal(recordDeletable(ended, freeItem, false), true);
  assert.equal(recordDeletable({ ...ended, release }, freeItem, false), false);
  assert.equal(recordDeletable({ ...ended, release }, freeItem, true), false);
  assert.equal(recordDeletable({ ...ended, release: { ...release, done: 'kept' } }, freeItem, false), true);
  assert.equal(recordDeletable({ ...ended, release: { ...release, done: 'released' } }, freeItem, false), true);
});

test('a record that says the owner cancelled the run is kept while the agent is assigned', () => {
  const cancelled: RunRecord = { ...record, outcome: 'cancelled', ownerCancel: true };
  assert.equal(recordDeletable(cancelled, { ...freeItem, assigned: true }, false), false);
  assert.equal(recordDeletable(cancelled, { ...freeItem, assigned: true }, true), false);
  assert.equal(recordDeletable(cancelled, { ...freeItem, assigned: true, closed: true, settled: true }, false), false);
  assert.equal(recordDeletable(cancelled, freeItem, true), true);
  assert.equal(recordDeletable(cancelled, { ...freeItem, closed: true, settled: true }, false), true);
});

test('a record is deletable only once its run ended, by one of the three conditions', () => {
  const running: RunRecord = { ...record, claim: 'complete' };
  assert.equal(recordDeletable(running, { ...freeItem, closed: true, settled: true }, true), false);
  const ended: RunRecord = { ...running, outcome: 'stopped', stopCode: 'pr-closed' };
  assert.equal(recordDeletable(ended, freeItem, true), true);
  assert.equal(recordDeletable(ended, freeItem, false), true);
  assert.equal(recordDeletable(ended, { ...freeItem, closed: true, settled: true }, false), true);
  assert.equal(recordDeletable(ended, { ...freeItem, closed: true, settled: false }, false), true);
  assert.equal(recordDeletable(ended, { ...freeItem, readyStamp: record.ready ?? null }, false), false);
  assert.equal(recordDeletable(ended, { ...freeItem, assigned: true }, false), false);
  assert.equal(recordDeletable(ended, { ...freeItem, runThread: THREAD }, false), false);
});
