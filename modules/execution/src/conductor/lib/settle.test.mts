import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BRANCH, carePr, type RunWorld } from '../../../tests/support/conductor/fake-driver.mts';
import type { FakePr } from '../../../tests/support/conductor/fake-github.mts';
import {
  actionsOf,
  addThread,
  drivePhase,
  KEY,
  notices,
  rename,
  settledOnes,
  tickCtx,
  tickWorld,
} from '../../../tests/support/conductor/tick-ctx.mts';
import { settle } from './settle.mts';

const TEN_MINUTES_AGO = '2026-12-13T06:50:00.000Z';
const TWO_MINUTES_AGO = '2026-12-13T06:58:00.000Z';
const EIGHT_DAYS_AGO = '2026-12-05T07:00:00.000Z';

const own = (w: RunWorld) => w.threads.get('mcp:1')!;
function close(w: RunWorld, stateReason = 'COMPLETED', closedAt = TEN_MINUTES_AGO): RunWorld {
  Object.assign(w.state.item.issue, { state: 'CLOSED', stateReason, closedAt });
  return w;
}
function merge(w: RunWorld, over: Partial<FakePr> = {}): RunWorld {
  w.state.prs.push(carePr({ state: 'MERGED', mergedAt: TEN_MINUTES_AGO, ...over }));
  return w;
}
const lines = async (w: RunWorld): Promise<string[]> => actionsOf((await drivePhase(w, settle)).value);

test('Trusted merge: the thread is settled, the report says done and no Status is written', async () => {
  const w = close(merge(tickWorld()));
  const { value, ctx, names } = await drivePhase(w, settle);
  assert.deepEqual(actionsOf(value), ['done: a trusted merge closed the issue']);
  assert.deepEqual(settledOnes(w), ['mcp:1']);
  assert.deepEqual(w.gh.writes(), []);
  assert.deepEqual([...ctx.settled], [w.state.item.id]);
  assert.equal(names.filter((name) => name.startsWith('organize')).length > 0, true);
});

test('Finished item: Settle takes no step and asks GitHub nothing', async () => {
  const w = close(merge(tickWorld()));
  own(w).settled = true;
  const ctx = await tickCtx(w);
  w.gh.calls.length = 0;
  const { value, names } = await drivePhase(w, settle, ctx);
  assert.deepEqual([value, names, w.gh.calls], [[], [], []]);
});

test('Listing failed while the claims were read: Settle covers the item, and settles its settled thread not again', async () => {
  const w = close(merge(tickWorld()));
  own(w).settled = true;
  const { t3 } = w.deps;
  w.deps.t3 = async (args, opts) =>
    args[1] === 'list' ? { code: 1, stdout: '', stderr: 'locked', timedOut: false } : t3(args, opts);
  const ctx = await tickCtx(w);
  w.deps.t3 = t3;
  const { value, names } = await drivePhase(w, settle, ctx);
  assert.deepEqual(actionsOf(value), ['already-settled: a trusted merge closed the issue']);
  assert.deepEqual(
    names.filter((name) => name.startsWith('organize')),
    [],
  );
});

test('Open issue with a settled thread: the owner still gets the notice, and the thread is not settled again', async () => {
  const w = merge(tickWorld());
  own(w).settled = true;
  const { value, names } = await drivePhase(w, settle);
  assert.deepEqual(actionsOf(value), ['already-settled: merged without closing its issue']);
  assert.equal(notices(w).length, 1);
  assert.deepEqual(
    names.filter((name) => name.startsWith('organize')),
    [],
  );
});

test('Merge that leaves the issue open: one notice names the issue and the pull request, and the thread is settled', async () => {
  const w = merge(tickWorld());
  assert.deepEqual(await lines(w), ['done: merged without closing its issue']);
  assert.deepEqual(settledOnes(w), ['mcp:1']);
  const { ctx } = await drivePhase(w, settle);
  assert.deepEqual([...ctx.settled], [w.state.item.id]);
  assert.equal(notices(w).length, 1);
  assert.match(notices(w)[0]!, /o\/r#7/);
  assert.match(notices(w)[0]!, /pull\/9/);
  assert.deepEqual(w.store.values.get('project-conductor/notice/o/r#7'), ['merged 9']);
  assert.deepEqual(w.gh.writes(), []);
});

test('the age of a merge is judged inside a recorded step, so a replay decides the same', async () => {
  const w = merge(tickWorld(), { mergedAt: TWO_MINUTES_AGO });
  const { now } = w.deps;
  let outside = 0;
  const { value } = await drivePhase(w, function* (ctx) {
    const phase = settle(ctx);
    let sent: unknown;
    for (;;) {
      w.deps.now = () => {
        outside++;
        return now();
      };
      const next = phase.next(sent);
      w.deps.now = now;
      if (next.done) return next.value;
      sent = yield next.value;
    }
  });
  assert.equal(value[0]?.action, 'wait');
  assert.equal(outside, 0);
});

test('merged less than five minutes ago and still open: the item is left to the next tick', async () => {
  const w = merge(tickWorld(), { mergedAt: TWO_MINUTES_AGO });
  const { value, ctx } = await drivePhase(w, settle);
  assert.equal(value[0]?.action, 'wait');
  assert.deepEqual([settledOnes(w), notices(w)], [[], []]);
  assert.deepEqual([...ctx.settled], [w.state.item.id]);
});

test('an open item without a merge is left to the thread table', async () => {
  const w = tickWorld();
  const { value, ctx } = await drivePhase(w, settle);
  assert.equal(value[0]?.action, 'none');
  assert.equal(ctx.settled.size, 0);
});

for (const [body, phase, reason] of [
  ['<!-- task: o/rfc/7 -->', 'Feature', 'NOT_PLANNED'],
  ['<!-- task: o/rfc/7 -->', 'Planning', 'COMPLETED'],
  ['<!-- task: o/rfc/7 -->', 'Outline', 'NOT_PLANNED'],
  ['<!-- plan: o/rfc -->', 'Feature', 'COMPLETED'],
] as const) {
  test(`Closed without a merge (${reason}): ${phase}, ${body}`, async () => {
    const w = close(tickWorld(), reason);
    w.state.item.issue.body = body;
    w.state.item.fields.phase = { name: phase };
    const { value, ctx } = await drivePhase(w, settle);
    assert.deepEqual(actionsOf(value), [`cancelled: closed without a merged pull request (${reason})`]);
    assert.deepEqual([...ctx.settled], [w.state.item.id]);
    assert.deepEqual(settledOnes(w), ['mcp:1']);
    assert.deepEqual(w.gh.writes(), []);
  });
}

test('Issue read fails: unknown, and nothing is settled', async () => {
  const w = close(tickWorld());
  const { gh } = w;
  w.deps.gh = async (args, opts) =>
    args[0] === 'issue' ? { code: 1, stdout: '', stderr: 'HTTP 500', timedOut: false } : gh(args, opts);
  assert.match((await lines(w))[0]!, /^unknown/);
  assert.deepEqual(settledOnes(w), []);
});

test('Lookup error of the merged pull request: unknown, and nothing is settled', async () => {
  const w = close(tickWorld());
  const { gh } = w;
  w.deps.gh = async (args, opts) =>
    args[1]?.includes('/pulls?') ? { code: 1, stdout: '', stderr: 'HTTP 500', timedOut: false } : gh(args, opts);
  assert.match((await lines(w))[0]!, /^unknown/);
  assert.deepEqual(settledOnes(w), []);
});

for (const [what, busy] of [
  ['runs a turn', { activeRunId: 'turn-1', status: 'running' }],
  ['waits for an answer', { pendingRequestCount: 1 }],
  ['has background work', { pendingBackgroundTasks: 1 }],
] as const) {
  test(`Owner still talks in the thread: one that ${what} is not settled`, async () => {
    const w = close(merge(tickWorld()));
    Object.assign(own(w), busy);
    assert.match((await lines(w))[0]!, /^wait/);
    assert.deepEqual(settledOnes(w), []);
  });
}

test('Thread without a branch: skipped and reported', async () => {
  const w = close(tickWorld());
  own(w).branch = null;
  w.state.item.issue.linkedBranches = [];
  const { value, ctx } = await drivePhase(w, settle);
  assert.deepEqual(actionsOf(value), ['skip: the thread has no branch']);
  assert.ok(ctx.notes!.some((note) => note.includes('the thread has no branch')));
  assert.deepEqual(settledOnes(w), []);
});

test('Closed before the thread was recorded: it is found by its launch key and settled', async () => {
  const w = close(tickWorld());
  w.state.item.fields.runThread = null;
  assert.match((await lines(w))[0]!, /^cancelled/);
  assert.deepEqual(settledOnes(w), ['mcp:1']);
});

test('Issue closed during a restart: the thread of the current attempt is settled', async () => {
  const w = close(tickWorld());
  w.state.item.fields.attempt = { number: 2 };
  own(w).archived = true;
  addThread(w, { id: 'mcp:2', title: 'o/r#7 attempt 2' });
  assert.match((await lines(w))[0]!, /^cancelled/);
  assert.deepEqual(settledOnes(w), ['mcp:2']);
});

test('Run thread names a foreign thread: it is not settled and the item is reported', async () => {
  const w = close(tickWorld());
  own(w).title = 'o/r#9 attempt 1';
  assert.match((await lines(w))[0]!, /^skip: .*o\/r#9 attempt 1/);
  assert.deepEqual(settledOnes(w), []);
});

test('Two threads with the launch key: nothing is settled and the item is reported', async () => {
  const w = close(tickWorld());
  w.state.item.fields.runThread = null;
  addThread(w, { id: 'mcp:2' });
  assert.match((await lines(w))[0]!, /^skip: .*mcp:1.*mcp:2/);
  assert.deepEqual(settledOnes(w), []);
});

test('a closed item whose thread is gone is reported without a helper turn, its merge still found', async () => {
  const w = close(merge(tickWorld()));
  own(w).archived = true;
  const { value, names } = await drivePhase(w, settle);
  assert.deepEqual(actionsOf(value), ['done: a trusted merge closed the issue']);
  assert.deepEqual(
    names.filter((name) => name.startsWith('organize')),
    [],
  );
});

test('a closed item without a thread and a branch has nothing to settle', async () => {
  const w = close(tickWorld());
  w.threads.delete('mcp:1');
  w.state.item.fields.runThread = null;
  assert.match((await lines(w))[0]!, /^cancelled/);
});

test('a thread that cannot be read is unknown', async () => {
  const w = close(tickWorld());
  const { t3 } = w;
  w.deps.t3 = async (args, opts) =>
    args[1] === 'show' ? { code: 1, stdout: '', stderr: 'timeout', timedOut: true } : t3(args, opts);
  assert.match((await lines(w))[0]!, /^unknown/);
});

test('an item is outside Settle when it closed long ago, is the owner’s, or never had a thread or an attempt', async () => {
  const old = close(tickWorld(), 'COMPLETED', EIGHT_DAYS_AGO);
  const theirs = merge(tickWorld());
  theirs.state.item.issue.assignees = ['someone'];
  const moved = merge(tickWorld());
  moved.state.item.fields.status = { name: 'Backlog', updatedAt: 'x' };
  const never = close(tickWorld());
  Object.assign(never.state.item.fields, { runThread: null, attempt: null });
  const bare = merge(tickWorld());
  Object.assign(bare.state.item.fields, { runThread: null, attempt: null });
  for (const w of [old, theirs, moved, never, bare]) {
    assert.deepEqual(await lines(w), []);
    assert.deepEqual(settledOnes(w), []);
  }
});

test('a merged pull request that only the thread names, on its branch, is found', async () => {
  const w = close(merge(tickWorld()));
  own(w).pullRequests = [{ number: 9, url: 'https://github.com/o/r/pull/9', state: 'merged' }];
  const { gh } = w;
  w.deps.gh = async (args, opts) =>
    args[1]?.includes('/pulls?') ? { code: 0, stdout: '[]', stderr: '', timedOut: false } : gh(args, opts);
  assert.match((await lines(w))[0]!, /^done/);
});

test('a merge that does not count: another branch, a fork, a stranger', async () => {
  for (const over of [
    { headRefName: 'feat/other' },
    { headRepository: 'x/r', isCrossRepository: true },
    { author: { login: 'stranger' }, authorAssociation: 'NONE' },
  ]) {
    const w = merge(tickWorld(), over);
    own(w).pullRequests = [{ number: 9, url: 'https://github.com/o/r/pull/9', state: 'merged' }];
    assert.equal((await drivePhase(w, settle)).value[0]?.action, 'none', JSON.stringify(over));
  }
});

test('Helper turn fails, or claims success without effect: the thread is reported as not settled', async () => {
  for (const outcome of [
    { outcome: 'failed', reason: 'off' },
    { outcome: 'done', value: { done: true } },
  ] as const) {
    const w = close(tickWorld());
    w.answers.agent = new Proxy({}, { get: () => outcome, has: () => true });
    const { value, ctx } = await drivePhase(w, settle);
    assert.deepEqual(actionsOf(value), ['skip: thread not settled']);
    assert.ok(ctx.notes!.some((note) => note.includes('thread not settled')));
  }
});

test('no keeper folder: the thread is reported as not settled', async () => {
  const w = close(tickWorld());
  w.store.values.delete('project-conductor/keeper');
  assert.deepEqual(await lines(w), ['skip: thread not settled']);
});

test('Board renamed between read and write: no helper turn runs and no notice is sent', async () => {
  const w = merge(tickWorld());
  const ctx = await tickCtx(w);
  rename(w);
  const { names } = await drivePhase(w, settle, ctx);
  assert.deepEqual(
    names.filter((name) => name.startsWith('organize')),
    [],
  );
  assert.deepEqual([w.sent, settledOnes(w)], [[], []]);
  assert.equal(own(w).title, KEY);
  assert.equal(own(w).branch, BRANCH);
});

const WT = '/work/wt';
/** The item's thread has a worktree whose repository holds no usage ledger. */
function inWorktree(w: RunWorld): RunWorld {
  own(w).worktreePath = WT;
  w.marks.set(WT, '');
  return w;
}
const noneRecorded = 'usage o/r#7: none recorded';
const usageNotesOf = (notes: string[] = []): string[] => notes.filter((note) => note.startsWith('usage '));
const usageSteps = (names: string[]): string[] =>
  names.filter((name) => name.startsWith('settle o/r#7') && name.endsWith(' usage'));

for (const [what, world, line] of [
  ['A trusted merge', () => close(merge(tickWorld())), 'settle o/r#7: done: '],
  ['A closed issue', () => close(tickWorld()), 'settle o/r#7: cancelled: '],
] as const) {
  test(`${what}: the usage is read before the thread is settled and noted after the item's line`, async () => {
    const { ctx, names } = await drivePhase(inWorktree(world()), settle);
    const at = ctx.notes!.findIndex((note) => note.startsWith(line));
    assert.equal(at >= 0, true);
    assert.equal(ctx.notes![at + 1], noneRecorded);
    const step = usageSteps(names);
    assert.equal(step.length, 1);
    assert.equal(names.indexOf(step[0]!) < names.findIndex((name) => name.startsWith('organize')), true);
  });
}

test('Helper turn does not settle: no usage note; the next tick, which settles, adds it once', async () => {
  const w = inWorktree(close(tickWorld()));
  const settling = w.answers.agent;
  w.answers.agent = new Proxy({}, { get: () => ({ outcome: 'failed', reason: 'off' }), has: () => true });
  assert.deepEqual(usageNotesOf((await drivePhase(w, settle)).ctx.notes), []);
  w.answers.agent = settling;
  assert.deepEqual(usageNotesOf((await drivePhase(w, settle)).ctx.notes), [noneRecorded]);
});

test('Usage cannot be read: the note says why and the thread is settled all the same', async () => {
  const w = close(tickWorld());
  own(w).worktreePath = '/work/gone';
  const { value, ctx } = await drivePhase(w, settle);
  assert.match(actionsOf(value)[0]!, /^cancelled/);
  assert.deepEqual(settledOnes(w), ['mcp:1']);
  const [note = ''] = usageNotesOf(ctx.notes);
  assert.match(note, /^usage o\/r#7: not read: git rev-parse: exit 128: fatal/);
});

test('Thread without a worktree: the note says so', async () => {
  const { ctx } = await drivePhase(close(tickWorld()), settle);
  assert.deepEqual(usageNotesOf(ctx.notes), ['usage o/r#7: not read: the thread has no worktree']);
});

test('A settled thread or one that works: no usage step', async () => {
  for (const over of [{ settled: true }, { activeRunId: 'turn-1', status: 'running' }]) {
    const w = inWorktree(close(tickWorld()));
    Object.assign(own(w), over);
    const { ctx, names } = await drivePhase(w, settle);
    assert.deepEqual([usageSteps(names), usageNotesOf(ctx.notes)], [[], []]);
  }
});
