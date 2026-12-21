import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeItem } from '../../../../tests/support/conductor/fake-github.mts';
import {
  boardWorld,
  CLOCK,
  driveBoard,
  driveWorld,
  README,
  type BoardWorld,
  type RunWorld,
  runWorld,
} from '../../../../tests/support/conductor/fake-driver.mts';
import type { Op, OrdinaryInput, RunEnd, RunInfo } from './lib/conductor.types.mts';
import { startRun, within } from './lib/ops.mts';
import { boardPool, runKey } from './lib/run-key.mts';
import { taskRun } from './task-run.mts';

const READY2 = '2026-12-13T04:20:00Z';

/** A run of another task, unfinished, so it holds a slot. */
function otherRun(issue: number): RunInfo {
  return {
    id: `run-${issue}`,
    key: `o/r#${issue} attempt 1 ready 2026-12-13T04:19:46Z`,
    title: `o/r#${issue} attempt 1`,
    status: 'running',
    tags: ['https://github.com/orgs/o/projects/1'],
    startedAt: CLOCK,
  };
}

/** The world's readme with `maxParallel: n` beside its conductor line. */
function withParallel(w: RunWorld, n: number): RunWorld {
  w.state.readme = w.state.readme.replace('conductor: server:env-1', `conductor: server:env-1\nmaxParallel: ${n}`);
  return w;
}

test('Raw start with no free slot', async () => {
  const w = withParallel(runWorld(), 1);
  w.runs.push(otherRun(8));
  const d = await driveWorld(w, { agent: {} });
  assert.deepEqual(d.end, { outcome: 'skipped', reason: 'no free slot' });
  assert.deepEqual(d.names, ['record', 'look']);
  assert.deepEqual(w.gh.writes(), []);
});

test('Paused run resumed past the limit', async () => {
  const w = withParallel(runWorld(), 1);
  const first = await driveWorld(w, { agent: {}, until: 'look' });
  assert.deepEqual(first.names, ['record']);
  w.runs.push(otherRun(8));
  const d = await driveWorld(w, { agent: {} }, first.journal);
  assert.deepEqual(d.end, { outcome: 'skipped', reason: 'no free slot' });
  assert.deepEqual(w.gh.writes(), []);
});

test('a run paused after the look recounts before its first claim write', async () => {
  const w = withParallel(runWorld(), 1);
  const first = await driveWorld(w, { agent: {}, until: 'claim-facts' });
  assert.deepEqual(first.names, ['record', 'look']);
  w.runs.push(otherRun(8));
  const d = await driveWorld(w, { agent: {} }, first.journal);
  assert.deepEqual(d.end, { outcome: 'skipped', reason: 'no free slot' });
  assert.deepEqual(d.names, ['record', 'look', 'claim-facts', 'claim-assign']);
  assert.deepEqual(w.gh.writes(), []);
});

test('an assignment intent alone does not keep a retried run from the recount', async () => {
  const w = withParallel(runWorld(), 1);
  const first = await driveWorld(w, { agent: {}, until: 'claim-assign' });
  assert.deepEqual(first.names, ['record', 'look', 'claim-facts']);
  // The intent was recorded before a failed assignment; the agent is not assigned.
  await w.store.update((l) => ({ ...l, intents: [...l.intents, 'assign'] }));
  w.runs.push(otherRun(8));
  const d = await driveWorld(w, { agent: {} }, first.journal);
  assert.deepEqual(d.end, { outcome: 'skipped', reason: 'no free slot' });
  assert.deepEqual(d.names, ['record', 'look', 'claim-facts', 'claim-assign']);
  assert.deepEqual(w.gh.writes(), []);
});

/** The board of a tick: issue 1 of the fixture and issue 2, both Ready, with this server's settings. */
function tickWorld(): BoardWorld {
  const w = boardWorld();
  w.state.readme = README;
  w.state.item.fields.status = { name: 'Ready', updatedAt: '2026-12-13T04:19:46Z' };
  w.state.item.issue.body = '<!-- task: o/rfc/1 -->\nGoal: greet.';
  w.state.boards[0]!.items.push(
    fakeItem(2, {
      fields: { status: { name: 'Ready', updatedAt: READY2 }, phase: { name: 'Feature' } },
      issue: {
        title: 'Add a second function',
        author: 'raidenyn-shadow',
        body: '<!-- task: o/rfc/2 -->\nGoal: two.',
      },
    }),
  );
  return w;
}

function inputOf(w: BoardWorld, issue: number, ready: string): OrdinaryInput {
  return {
    board: `https://github.com/users/${w.state.repo.owner}/projects/1`,
    repo: w.state.repo.nameWithOwner,
    issue,
    attempt: 1,
    ready,
    project: '/work/r',
  };
}

/**
 * Runs `taskRun` and ends it right after its last claim write; a `within` body is wrapped too, so the ops it yields
 * carry the trace and the stop.
 */
function* claimOnly<T>(
  run: Generator<Op, T, unknown>,
  trace: string[],
  runId: string,
): Generator<Op, T | RunEnd, unknown> {
  let last: unknown;
  for (;;) {
    const next = run.next(last);
    if (next.done) return next.value;
    const op = next.value;
    if (op.op === 'within') {
      last = yield { ...op, body: () => claimOnly(op.body(), trace, runId) };
      continue;
    }
    if ('name' in op && op.name === 'look') trace.push(`look:${runId}`);
    last = yield op;
    if ('name' in op && op.name === 'claim-branch') return { outcome: 'stopped', reason: 'claim only' };
  }
}

test('Run started by a tick claims after the tick', async () => {
  const w = tickWorld();
  const trace: string[] = [];
  const inputs = [inputOf(w, 1, '2026-12-13T04:19:46Z'), inputOf(w, 2, READY2)];
  const keys = inputs.map((i) => runKey(i));
  w.starting.set(keys[0]!, (runId) => claimOnly(taskRun(inputs[0]!, runId, w.deps), trace, runId));
  w.starting.set(keys[1]!, (runId) => claimOnly(taskRun(inputs[1]!, runId, w.deps), trace, runId));
  const pool = boardPool(inputs[0]!.board);
  const tick = function* (): Generator<Op, RunEnd, unknown> {
    yield* within(pool, function* () {
      yield* startRun('start-1', {
        workflow: 'project-conductor-task',
        payload: inputs[0],
        key: keys[0]!,
        subject: 'https://github.com/o/r/issues/1',
      });
      yield* startRun('start-2', {
        workflow: 'project-conductor-task',
        payload: inputs[1],
        key: keys[1]!,
        subject: 'https://github.com/o/r/issues/2',
      });
    });
    trace.push('out');
    return { outcome: 'skipped', reason: 'tick done' };
  };
  await driveBoard(w, [tick]);
  assert.deepEqual(w.cos.get('run-1')?.end, { outcome: 'stopped', reason: 'claim only' });
  assert.equal(w.cos.get('run-2')?.done, true);
  assert.ok(trace.includes('look:run-1'), JSON.stringify(trace));
  assert.ok(trace.includes('look:run-2'), JSON.stringify(trace));
  assert.ok(trace.indexOf('out') < trace.indexOf('look:run-1'), JSON.stringify(trace));
  assert.ok(trace.indexOf('look:run-1') < trace.indexOf('look:run-2'), JSON.stringify(trace));
  for (const id of ['run-1', 'run-2']) {
    const names = w.cos.get(id)!.names;
    assert.ok(names.includes('claim-branch'), `${id}: ${names.join(', ')}`);
    assert.equal(w.runs.get(id)?.status, 'stopped');
  }
  assert.equal(w.state.item.fields.attempt?.number, 1);
  assert.equal(w.state.boards[0]!.items[1]!.fields.attempt?.number, 1);
});
