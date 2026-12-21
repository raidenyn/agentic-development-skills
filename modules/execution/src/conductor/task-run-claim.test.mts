import assert from 'node:assert/strict';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { test } from 'node:test';
import {
  BRANCH,
  type Driven,
  driveWorld,
  HEAD,
  planDone,
  type RunWorld,
  runWorld,
  type Script,
  THREAD,
} from '../../../../tests/support/conductor/fake-driver.mts';
import type { AgentOutcome, Op } from './lib/conductor.types.mts';

const CLAIM = [
  'record',
  'look',
  'claim-facts',
  'claim-assign',
  'claim-status',
  'claim-attempt',
  'claim-phase',
  'claim-branch',
];
const PLAN_TURN = [...CLAIM, 'guard-1-1', 'turn-1'];
const STARTED = [...PLAN_TURN, 'run-thread'];
const HAPPY: Script = { agent: { 'turn-1': planDone(HEAD) }, until: 'check-1' };
/** A plan done for the cases that stop at `run-thread`, before any route. */
const PLANNED: Script = { agent: { 'turn-1': planDone(HEAD) } };
/** The five claim writes: the assignment, Status, Attempt, Run phase, then the branch. */
const CLAIM_WRITES = 5;

const turn = (value: unknown, over: Partial<AgentOutcome<unknown>> = {}): Script => ({
  agent: { 'turn-1': { outcome: 'done', value, thread: { id: THREAD }, threadId: THREAD, ...over } },
});
const opNamed = (d: Driven, name: string): Op | undefined => d.ops.find((o) => 'name' in o && o.name === name);
const stopped = (reason: string) => ({ outcome: 'stopped', reason });
const runThreadWrites = (w: RunWorld): string[] => {
  const field = w.state.fields.find((f) => f.name === 'Run thread')!.id;
  return w.gh.writes().filter((l) => l.includes(field));
};

test('the run is named by its launch key, the issue URL and the board', async () => {
  const d = await driveWorld(runWorld(), { agent: {}, until: 'look' });
  assert.deepEqual(
    d.ops.find((o) => o.op === 'name'),
    {
      op: 'name',
      title: 'o/r#7 attempt 1',
      subject: 'https://github.com/o/r/issues/7',
      tags: ['https://github.com/orgs/o/projects/1'],
    },
  );
  assert.deepEqual(d.names, ['record']);
});

test('a board that names another server stops at the look and writes nothing', async () => {
  const w = runWorld();
  w.state.readme = w.state.readme.replace('server:env-1', 'server:env-2');
  const d = await driveWorld(w, { agent: {} });
  assert.deepEqual(d.names, ['record', 'look', 'stop-record']);
  assert.equal(d.end?.outcome, 'stopped');
  assert.deepEqual(w.gh.writes(), []);
});

test('a happy start claims, gives the plan turn in a worktree on the branch, and records the Run thread', async () => {
  const w = runWorld();
  const d = await driveWorld(w, HAPPY);
  assert.deepEqual(d.names, STARTED);
  const t1 = opNamed(d, 'turn-1');
  assert.ok(t1?.op === 'agent');
  assert.deepEqual(t1.workspace, {
    type: 'worktree',
    baseRef: `origin/${BRANCH}`,
    startFromOrigin: true,
    branch: BRANCH,
  });
  assert.equal(t1.timeout, '12 hours');
  assert.equal(t1.kind, 'task');
  assert.equal(t1.project, '/work/r');
  assert.equal(t1.title, 'o/r#7 attempt 1');
  assert.equal(t1.model?.model, 'claude-opus-5-5');
  assert.ok(t1.brief.includes(`Branch: ${BRANCH}`));
  assert.deepEqual(w.state.item.fields.runThread, { text: THREAD });
});

test('replay walks the same path, and a journal runs no step again', async () => {
  const first = await driveWorld(runWorld(), HAPPY);
  const again = await driveWorld(runWorld(), HAPPY);
  assert.deepEqual(again.names, first.names);
  const w = runWorld();
  const replayed = await driveWorld(w, HAPPY, first.journal);
  assert.deepEqual(replayed.names, first.names);
  assert.deepEqual(w.gh.calls, []);
  assert.deepEqual(w.t3.calls, []);
  assert.deepEqual(w.git.calls, []);
  assert.equal(await w.store.read(), null);
});

test('a stopped plan turn with an empty reason stops without the Run thread', async () => {
  const w = runWorld();
  const d = await driveWorld(w, turn({ kind: 'stopped', reason: '' }));
  assert.deepEqual(d.names, [...PLAN_TURN, 'stop-record']);
  assert.deepEqual(d.end, stopped(`no reason given (thread ${THREAD})`));
});

test('a failed plan turn without a thread stops without the Run thread', async () => {
  const d = await driveWorld(runWorld(), { agent: { 'turn-1': { outcome: 'failed', reason: 'crashed' } } });
  assert.deepEqual(d.names, [...PLAN_TURN, 'stop-record']);
  assert.deepEqual(d.end, stopped('the plan turn failed: crashed'));
});

test('a plan done without a thread stops as returning no thread, without the Run thread', async () => {
  const w = runWorld();
  const d = await driveWorld(w, {
    agent: { 'turn-1': { outcome: 'done', value: { kind: 'done', phase: 'plan', head: HEAD } } },
  });
  assert.deepEqual(d.names, [...PLAN_TURN, 'stop-record']);
  assert.deepEqual(d.end, stopped('the plan turn returned no thread'));
  assert.equal(w.state.item.fields.runThread, null);
});

test('a stopped plan turn without a thread names the thread unknown', async () => {
  const d = await driveWorld(runWorld(), {
    agent: { 'turn-1': { outcome: 'done', value: { kind: 'stopped', reason: 'no' } } },
  });
  assert.deepEqual(d.names, [...PLAN_TURN, 'stop-record']);
  assert.deepEqual(d.end, stopped('no (thread unknown)'));
});

test('a long stop or failure reason is cut to 500 characters', async () => {
  const long = 'x'.repeat(600);
  const halted = await driveWorld(runWorld(), turn({ kind: 'stopped', reason: long }));
  assert.deepEqual(halted.end, stopped(`${'x'.repeat(500)} (thread ${THREAD})`));
  const crashed = await driveWorld(runWorld(), { agent: { 'turn-1': { outcome: 'failed', reason: long } } });
  assert.deepEqual(crashed.end, stopped(`the plan turn failed: ${'x'.repeat(500)}`));
});

test('a failed plan turn with a thread records the Run thread, then stops', async () => {
  const w = runWorld();
  const d = await driveWorld(w, turn(undefined, { outcome: 'failed', reason: 'crashed' }));
  assert.deepEqual(d.names, [...STARTED, 'stop-record']);
  assert.deepEqual(d.end, stopped(`the plan turn failed: crashed (thread ${THREAD})`));
  assert.deepEqual(w.state.item.fields.runThread, { text: THREAD });
});

test('a plan done without a head records the Run thread, then stops', async () => {
  const d = await driveWorld(runWorld(), turn({ kind: 'done', phase: 'plan' }));
  assert.deepEqual(d.names, [...STARTED, 'stop-record']);
  assert.deepEqual(d.end, stopped(`a plan done needs a 40-character head (thread ${THREAD})`));
});

test('a plan thread on another branch stops without the Run thread write', async () => {
  const w = runWorld();
  w.thread.branch = 'feat/other';
  const d = await driveWorld(w, PLANNED);
  assert.deepEqual(d.names, [...STARTED, 'stop-record']);
  assert.deepEqual(d.end, stopped(`thread ${THREAD} is on branch "feat/other", not "${BRANCH}"`));
  assert.deepEqual(runThreadWrites(w), []);
  assert.equal(w.state.item.fields.runThread, null);
});

test('a Run thread set by someone else during planning stops the run', async () => {
  const w = runWorld();
  const shown = () => w.t3.calls.some((c) => c.startsWith('thread show'));
  w.state.hooks = {
    reread: (s) => {
      if (shown()) s.item.fields.runThread = { text: 'other' };
    },
  };
  const d = await driveWorld(w, PLANNED);
  assert.deepEqual(d.names, [...STARTED, 'stop-record']);
  assert.deepEqual(d.end, stopped(`Run thread is "other", expected null or "${THREAD}"`));
  assert.deepEqual(runThreadWrites(w), []);
});

test('a stopped plan turn ends with its reason and writes nothing after the branch', async () => {
  const w = runWorld();
  const d = await driveWorld(w, turn({ kind: 'stopped', reason: 'wrong branch' }));
  assert.deepEqual(d.names, [...PLAN_TURN, 'stop-record']);
  assert.deepEqual(d.end, stopped(`wrong branch (thread ${THREAD})`));
  const writes = w.gh.writes();
  assert.equal(writes.length, CLAIM_WRITES);
  assert.match(writes.at(-1)!, /createLinkedBranch/);
});

test('a title edited after the claim keeps the claimed branch everywhere', async () => {
  const w = runWorld();
  w.state.hooks = {
    reread: (s) => {
      if (s.item.issue.linkedBranches.length > 0) s.item.issue.title = 'Rename everything';
    },
  };
  const d = await driveWorld(w, HAPPY);
  assert.deepEqual(d.names, STARTED);
  assert.equal(w.state.item.issue.title, 'Rename everything');
  const t1 = opNamed(d, 'turn-1');
  assert.ok(t1?.op === 'agent' && t1.workspace?.type === 'worktree');
  assert.equal(t1.workspace.branch, BRANCH);
  assert.equal(t1.workspace.baseRef, `origin/${BRANCH}`);
  assert.ok(t1.brief.includes(`Branch: ${BRANCH}`));
  assert.deepEqual(w.state.item.issue.linkedBranches, [BRANCH]);
  assert.deepEqual(w.state.item.fields.runThread, { text: THREAD });
});

const SPAWNERS = ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync', 'fork'] as const;

test('the unit preload stays in force and the run starts no outside program', async (t) => {
  const cp = createRequire(import.meta.url)('node:child_process') as Record<string, (...a: unknown[]) => unknown>;
  const saved = SPAWNERS.map((name) => [name, cp[name]!] as const);
  const calls: string[] = [];
  for (const [name, original] of saved) {
    cp[name] = (...a: unknown[]) => {
      calls.push(name);
      return original(...a);
    };
  }
  syncBuiltinESMExports();
  t.after(() => {
    for (const [name, original] of saved) cp[name] = original;
    syncBuiltinESMExports();
  });
  assert.throws(() => cp.execFile!('gh', ['--version']), /unit test started an outside program/);
  calls.length = 0;
  const d = await driveWorld(runWorld(), HAPPY);
  assert.deepEqual(d.names, STARTED);
  assert.deepEqual(calls, []);
});
