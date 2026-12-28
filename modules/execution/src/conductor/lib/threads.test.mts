import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { BRANCH, carePr, fakeThread, HEAD, type RunWorld } from '../../../tests/support/conductor/fake-driver.mts';
import { fakeItem, type FakePr } from '../../../tests/support/conductor/fake-github.mts';
import {
  addItem,
  addThread,
  drivePhase,
  notices,
  rename,
  tickCtx,
  tickWorld,
} from '../../../tests/support/conductor/tick-ctx.mts';
import type { TickCtx } from './conductor.types.mts';
import { stateKey } from './states.mts';
import { threads } from './threads.mts';

const STATE = stateKey('o/r', 7);
const LAUNCH = 'o/r#7 attempt 1';
const APPLY = `/openspec-apply-change greet within /task-run\n\nLaunch key: ${LAUNCH}\nPhase: implement`;
const RESTART = 'o/r#7 attempt 2';

const own = (w: RunWorld) => w.threads.get('mcp:1')!;
const fields = (w: RunWorld) => w.state.item.fields;
const messages = (w: RunWorld): string[] => w.sent.filter((s) => s.thread === 'mcp:1').map((s) => s.text);
const clock = (w: RunWorld, minute: number): void => {
  w.deps.now = () => new Date(Date.parse('2026-12-13T07:00:00Z') + minute * 60_000);
};
const switches = (w: RunWorld) => [...w.runs.values()].filter((run) => run.workflow === 'project-conductor-switch');

/** A task in `implement` whose thread has been idle since 05:00. */
function world(phase = 'implement'): RunWorld {
  const w = tickWorld();
  fields(w).runPhase = { name: phase };
  own(w).turns = [{ status: 'done', endedAt: '2026-12-13T05:00:00.000Z' }];
  w.state.branchProtection.main = ['test'];
  check(w, 'pass');
  return w;
}
function check(w: RunWorld, bucket: string): void {
  const state = bucket === 'pass' ? 'SUCCESS' : 'FAILURE';
  w.state.checks[9] = [{ name: 'test', state, bucket, link: 'https://ci/1', completedAt: '2026-12-13T05:00:00Z' }];
}
/** The task's open pull request: covered, green, armed, approved and linked. */
function open(w: RunWorld, over: Partial<FakePr> = {}): FakePr {
  const pull = carePr({ reviewDecision: 'APPROVED', reviewRequests: [{ login: 'o' }], ...over });
  w.state.prs.push(pull);
  return pull;
}
function without<T extends keyof RunWorld['state']['item']['fields']>(w: RunWorld, name: T): void {
  delete fields(w)[name];
}
async function tick(w: RunWorld, minute = 0, ctx?: TickCtx): Promise<{ notes: string; names: string[] }> {
  clock(w, minute);
  const driven = await drivePhase(w, threads, ctx);
  return { notes: (driven.ctx.notes ?? []).join('\n'), names: driven.names };
}
test('the facts of one task list the threads of its project once', async () => {
  const w = world();
  open(w);
  const ctx = await tickCtx(w);
  w.t3.calls.length = 0;
  await tick(w, 0, ctx);
  assert.equal(w.t3.calls.filter((call) => call.startsWith('thread list')).length, 1);
});
/** The next tick at the same facts, as often as given: none of them may send or write anything. */
async function assertSilent(w: RunWorld, ...minutes: number[]): Promise<void> {
  const before = [w.sent.length, w.gh.writes().length, w.runs.size];
  for (const minute of minutes) await tick(w, minute);
  assert.deepEqual([w.sent.length, w.gh.writes().length, w.runs.size], before);
}

describe('the rows about the thread', () => {
  for (const gone of ['archived', 'missing', 'hidden'] as const) {
    test(`Archived thread: a thread that is ${gone} gives one notice with the restart command`, async () => {
      const w = world();
      if (gone === 'archived') own(w).archived = true;
      if (gone === 'missing') w.threads.delete('mcp:1');
      if (gone === 'hidden') {
        fields(w).runThread = { text: 'workflow:1' };
        w.threads.set('workflow:1', fakeThread({ id: 'workflow:1', branch: BRANCH }));
      }
      await tick(w);
      assert.equal(notices(w).length, 1);
      assert.ok(notices(w)[0]!.includes(RESTART));
      assert.equal(w.t3.calls.filter((call) => call.startsWith('thread start')).length, 0);
      await assertSilent(w, 30, 90, 600);
    });
  }

  test('Thread cannot be read: nothing is sent and the result names the item', async () => {
    const w = world();
    own(w).archived = false;
    const { t3 } = w;
    w.deps.t3 = async (args, opts) =>
      args[1] === 'show' && args[2] === 'mcp:1'
        ? { code: 1, stdout: '', stderr: 'timeout', timedOut: true }
        : t3(args, opts);
    const { notes } = await tick(w);
    assert.match(notes, /o\/r#7: unknown/);
    assert.deepEqual(w.sent, []);
    assert.equal(w.store.values.has(STATE), false);
  });

  test("Run thread names another task's thread: no message, no link, no upkeep, one notice", async () => {
    const w = world('plan');
    own(w).title = 'o/r#9 attempt 1';
    open(w, { closes: false });
    await tick(w);
    assert.deepEqual([messages(w), w.gh.writes()], [[], []]);
    assert.equal(notices(w).length, 1);
    assert.match(notices(w)[0]!, /o\/r#9 attempt 1/);
    await assertSilent(w, 90);
  });

  for (const [what, busy] of [
    ['Waiting for the owner', { pendingRequestCount: 1 }],
    ['Long turn', { activeRunId: 'turn-1', status: 'running' }],
    ['Background work', { pendingBackgroundTasks: 1 }],
  ] as const) {
    test(`${what}: the tick does nothing for it`, async () => {
      const w = world('plan');
      Object.assign(own(w), busy);
      await tick(w);
      await tick(w, 3 * 24 * 60);
      assert.deepEqual([w.sent, w.gh.writes(), w.runs.size], [[], [], 0]);
      assert.equal(w.store.values.has(STATE), false);
    });
  }
});

describe('the switch', () => {
  test('Forgotten switch: the next tick starts the switch run, and no second one while it is unfinished', async () => {
    const w = world('plan');
    await tick(w);
    assert.deepEqual(
      switches(w).map((run) => run.key),
      [`${LAUNCH} switch ${HEAD}`],
    );
    await assertSilent(w, 30, 60);
  });

  test('an ended try is followed by the next one', async () => {
    const w = world('plan');
    for (const [minute, status] of [
      [0, 'stopped'],
      [30, 'skipped'],
      [60, 'completed'],
    ] as const) {
      await tick(w, minute);
      for (const run of switches(w)) run.status = status;
    }
    assert.deepEqual(
      switches(w).map((run) => run.key),
      ['', ' try 2', ' try 3'].map((suffix) => `${LAUNCH} switch ${HEAD}${suffix}`),
    );
  });

  test('a plan that is not complete is no switch', async () => {
    const w = world('plan');
    w.state.compare[BRANCH] = { aheadBy: 0, files: [] };
    await tick(w);
    assert.equal(w.runs.size, 0);
    assert.deepEqual(w.sent, []);
  });

  test('Apply instruction sent, phase not written: the switch run starts, whatever the plan and the pull request', async () => {
    const w = world('plan');
    own(w).messages.push({ role: 'user', text: APPLY });
    w.state.compare[BRANCH] = { aheadBy: 0, files: [] };
    await tick(w);
    assert.equal(switches(w).length, 1);
  });

  test('a whole-board gap skips only the switch', async () => {
    const w = world('plan');
    const ctx = await tickCtx(w);
    ctx.boardGaps.push('model.implement does not resolve');
    await tick(w, 0, ctx);
    assert.equal(w.runs.size, 0);
    own(w).archived = true;
    const gone = await tickCtx(w);
    gone.boardGaps.push('model.implement does not resolve');
    await tick(w, 30, gone);
    assert.equal(notices(w).length, 1);
  });

  test('Board renamed before a start: no switch run is started', async () => {
    const w = world('plan');
    const ctx = await tickCtx(w);
    rename(w);
    await tick(w, 0, ctx);
    assert.equal(w.runs.size, 0);
  });

  test('a planning item is never switched', async () => {
    const w = world('plan');
    fields(w).phase = { name: 'Planning' };
    await tick(w);
    assert.equal(w.runs.size, 0);
  });
});

describe('the pull request that needs its agent', () => {
  test('Lost watch: found, the wait later one message, the wait later one notice, then silence', async () => {
    const w = world('care');
    open(w);
    check(w, 'fail');
    await tick(w);
    await tick(w, 24);
    assert.deepEqual(w.sent, []);
    await tick(w, 25);
    assert.equal(messages(w).length, 1);
    assert.match(messages(w)[0]!, /required check test/);
    own(w).turns!.push({ status: 'done', endedAt: '2026-12-13T07:40:00.000Z' });
    await tick(w, 64);
    assert.deepEqual(notices(w), []);
    await tick(w, 65);
    assert.equal(notices(w).length, 1);
    assert.match(notices(w)[0]!, /required check test/);
    assert.match(notices(w)[0]!, /mcp:1/);
    await assertSilent(w, 180, 600);
  });

  test('a new head starts a new state', async () => {
    const w = world('care');
    open(w);
    check(w, 'fail');
    await tick(w);
    await tick(w, 25);
    const head = 'b'.repeat(40);
    w.state.heads[BRANCH] = head;
    Object.assign(w.state.prs[0]!, { headRefOid: head });
    await tick(w, 30);
    await tick(w, 54);
    assert.equal(messages(w).length, 1);
    await tick(w, 55);
    assert.equal(messages(w).length, 2);
  });

  test('Pull request waits for an approval: the tick does nothing, however long it takes', async () => {
    const w = world('care');
    open(w, { reviewDecision: 'REVIEW_REQUIRED', mergeStateStatus: 'BLOCKED' });
    await tick(w);
    await assertSilent(w, 90, 6000);
    assert.deepEqual(w.sent, []);
  });

  test('Review comment with a lost watch: the message names the comment', async () => {
    const w = world('care');
    open(w);
    const url = 'https://github.com/o/r/pull/9#issuecomment-5';
    w.state.permissions.o = 'admin';
    w.state.prComments[9] = [
      { id: 5, user: { login: 'o' }, body: 'Rename it.', created_at: '2026-12-13T04:00:00Z', html_url: url },
    ];
    await tick(w);
    await tick(w, 25);
    assert.equal(messages(w).length, 1);
    assert.ok(messages(w)[0]!.includes(url));
  });
});

describe('the other rows', () => {
  test('Turn fails again: one message at once, then one notice, then silence', async () => {
    const w = world();
    own(w).turns = [{ status: 'failed', endedAt: '2026-12-13T06:59:00.000Z' }];
    await tick(w);
    assert.equal(messages(w).length, 1);
    own(w).activeRunId = 'turn-2';
    await tick(w, 10);
    own(w).activeRunId = null;
    own(w).turns!.push({ status: 'failed', endedAt: '2026-12-13T07:20:00.000Z' });
    await tick(w, 30);
    assert.equal(messages(w).length, 1);
    assert.equal(notices(w).length, 1);
    await assertSilent(w, 60, 600);
  });

  test('Failed turn with a waiting pull request: the thread gets one message', async () => {
    const w = world('care');
    own(w).turns = [{ status: 'failed', endedAt: '2026-12-13T06:59:00.000Z' }];
    open(w, { reviewDecision: 'REVIEW_REQUIRED', mergeStateStatus: 'BLOCKED' });
    await tick(w);
    assert.equal(messages(w).length, 1);
  });

  test('Quiet planning thread, idle for a day and found just now: one notice after 60 minutes, no message', async () => {
    const w = world('plan');
    w.state.compare[BRANCH] = { aheadBy: 0, files: [] };
    own(w).turns = [{ status: 'done', endedAt: '2026-12-12T05:00:00.000Z' }];
    await tick(w);
    await tick(w, 30);
    assert.deepEqual(w.sent, []);
    await tick(w, 60);
    assert.equal(notices(w).length, 1);
    assert.match(notices(w)[0]!, /mcp:1/);
    assert.deepEqual(messages(w), []);
    await assertSilent(w, 180);
  });

  test('Store entry lost: at most one message and one notice are repeated', async () => {
    const w = world();
    own(w).turns = [{ status: 'failed', endedAt: '2026-12-13T06:59:00.000Z' }];
    await tick(w);
    await tick(w, 30);
    w.store.values.delete(STATE);
    await tick(w, 60);
    await tick(w, 90);
    await tick(w, 120);
    assert.ok(messages(w).length <= 2 && notices(w).length <= 2);
  });

  test('a notice that could not be sent for want of a board thread follows once there is one', async () => {
    const w = world();
    own(w).archived = true;
    const { readme } = w.state;
    w.state.readme = readme.replace(/boardThread: .*\n/, '');
    await tick(w);
    assert.deepEqual(w.sent, []);
    w.state.readme = readme;
    await tick(w, 30);
    assert.equal(notices(w).length, 1);
  });
});

test('a notice held back by an open question of the board thread follows once it is answered', async () => {
  const w = world();
  w.threads.delete('mcp:1');
  const board = [...w.threads.values()].find((thread) => thread.id !== 'mcp:1')!;
  board.pendingRequestCount = 1;
  await tick(w);
  assert.deepEqual(notices(w), []);
  board.pendingRequestCount = 0;
  await tick(w, 5);
  assert.equal(notices(w).length, 1);
});

const WT = '/w/7';
const mark = (w: RunWorld, over: object = {}): void => {
  w.marks.set(WT, JSON.stringify({ launchKey: LAUNCH, phase: 'implement', handoff: null, ...over }));
};
/** A task whose thread ended its turn in a worktree with a run mark, and no pull request. */
function halfway(over: object = {}, phase = 'implement'): RunWorld {
  const w = world(phase);
  own(w).worktreePath = WT;
  mark(w, over);
  return w;
}

describe('open work', () => {
  /** No message at any time, and one notice at the wait of a quiet thread. */
  async function assertOnlyQuiet(w: RunWorld): Promise<void> {
    await tick(w);
    await tick(w, 25);
    await tick(w, 59);
    assert.deepEqual(w.sent, []);
    await tick(w, 60);
    assert.deepEqual([messages(w).length, notices(w).length], [0, 1]);
  }

  test('Turn ended halfway: one message after the wait, one notice after another, then silence', async () => {
    const w = halfway();
    await tick(w);
    await tick(w, 24);
    assert.deepEqual(w.sent, []);
    await tick(w, 25);
    assert.equal(messages(w).length, 1);
    assert.match(messages(w)[0]!, /phase `implement`/);
    own(w).turns!.push({ status: 'done', endedAt: '2026-12-13T07:40:00.000Z' });
    await tick(w, 64);
    assert.deepEqual(notices(w), []);
    await tick(w, 65);
    assert.equal(notices(w).length, 1);
    assert.match(notices(w)[0]!, /mcp:1/);
    await assertSilent(w, 90, 600);
  });

  test('Stopped again after progress: a new commit starts a new state and earns a second message', async () => {
    const w = halfway();
    await tick(w);
    await tick(w, 25);
    w.commits.set(WT, 'd'.repeat(40));
    await tick(w, 30);
    await tick(w, 54);
    assert.equal(messages(w).length, 1);
    await tick(w, 55);
    assert.equal(messages(w).length, 2);
  });

  test('Plain-text question: a waiting hand-off gets no message, only the quiet notice', async () => {
    await assertOnlyQuiet(halfway({ handoff: 'waiting' }));
  });

  test('Turn interrupted: a stopped turn gets no message, only the quiet notice', async () => {
    const w = halfway();
    own(w).turns = [{ status: 'stopped', endedAt: '2026-12-13T05:00:00.000Z' }];
    await assertOnlyQuiet(w);
  });

  test('Item run stopped halfway: a planning item gets the message too', async () => {
    const w = halfway({ phase: 'plan' }, 'plan');
    fields(w).phase = { name: 'Planning' };
    await tick(w);
    await tick(w, 25);
    assert.equal(messages(w).length, 1);
    assert.match(messages(w)[0]!, /phase `plan`/);
  });
});

describe('where open work is not read or acted on', () => {
  test('Worktree removed: no message, the quiet notice, and another item is still judged', async () => {
    const w = halfway();
    w.marks.delete(WT);
    const issue = { repository: 'o/r', assignees: ['agent-bot'] };
    const status = { name: 'In progress', updatedAt: 'x' };
    addItem(w, fakeItem(8, { issue, fields: { status, runThread: { text: 'mcp:8' } } }));
    await tick(w);
    assert.equal(notices(w).length, 1);
    await tick(w, 60);
    assert.deepEqual([messages(w).length, notices(w).length], [0, 2]);
  });

  test('Owner writes in between: nothing is sent and no action is recorded', async () => {
    const w = halfway();
    await tick(w);
    const ctx = await tickCtx(w);
    const { update } = w.store;
    w.store.update = async (key, fn) => {
      const value = await update(key, fn);
      if (key === STATE) own(w).turns!.push({ status: 'done', endedAt: '2026-12-13T07:25:00.000Z' });
      return value;
    };
    await tick(w, 25, ctx);
    assert.deepEqual(w.sent, []);
    assert.deepEqual((w.store.values.get(STATE) as { done: object }).done, {});
  });

  test('An open pull request is read by its own rows: the mark is not read', async () => {
    const w = halfway({}, 'care');
    open(w, { reviewDecision: 'REVIEW_REQUIRED', mergeStateStatus: 'BLOCKED' });
    await tick(w);
    await assertSilent(w, 25, 90);
    assert.equal(w.git.calls.filter((call) => call.includes('--absolute-git-dir')).length, 0);
  });
});

describe('the guards of a message', () => {
  /** A failed thread, and a change another writer makes after the tick's own read. */
  async function meanwhile(change: (w: RunWorld) => void): Promise<RunWorld> {
    const w = world();
    own(w).turns = [{ status: 'failed', endedAt: '2026-12-13T06:59:00.000Z' }];
    const ctx = await tickCtx(w);
    const { update } = w.store;
    let done = false;
    w.store.update = async (key, fn) => {
      const value = await update(key, fn);
      if (!done) change(w);
      done = true;
      return value;
    };
    await tick(w, 0, ctx);
    return w;
  }

  for (const [what, change] of [
    ['Owner answers before a continue message', (w: RunWorld) => Object.assign(own(w), { activeRunId: 'turn-2' })],
    ['the thread asks a question', (w: RunWorld) => Object.assign(own(w), { pendingRequestCount: 1 })],
    ['the owner archives the thread', (w: RunWorld) => Object.assign(own(w), { archived: true })],
    ['a turn came and went', (w: RunWorld) => own(w).turns!.push({ status: 'done', endedAt: '2026-12-13T06:59:30Z' })],
    ['the owner takes the task', (w: RunWorld) => Object.assign(w.state.item.issue, { assignees: ['o'] })],
    ['the board names another server', rename],
    ['Run thread names another thread', (w: RunWorld) => Object.assign(fields(w), { runThread: { text: 'mcp:5' } })],
  ] as const) {
    test(`${what}: no message is sent, and none is recorded`, async () => {
      const w = await meanwhile(change);
      assert.deepEqual(messages(w), []);
      assert.deepEqual((w.store.values.get(STATE) as { done: object }).done, {});
    });
  }

  test('Attempt cleared by hand: it counts as 1, and the thread still gets its message', async () => {
    const w = world();
    own(w).turns = [{ status: 'failed', endedAt: '2026-12-13T06:59:00.000Z' }];
    without(w, 'attempt');
    await tick(w);
    assert.equal(messages(w).length, 1);
  });

  test('the message is recorded before it is sent', async () => {
    const w = world();
    own(w).turns = [{ status: 'failed', endedAt: '2026-12-13T06:59:00.000Z' }];
    const { t3 } = w;
    w.deps.t3 = async (args, opts) =>
      args[1] === 'send' ? { code: 1, stdout: '', stderr: 'off', timedOut: false } : t3(args, opts);
    const { notes } = await tick(w);
    assert.match(notes, /off/);
    w.deps.t3 = t3;
    await tick(w, 30);
    assert.deepEqual(messages(w), []);
    assert.equal(notices(w).length, 1);
  });
});

describe('the links', () => {
  test('Description without the issue: the line is added, whatever the thread does', async () => {
    for (const over of [{ activeRunId: 'turn-1' }, { archived: true }, null]) {
      const w = world('care');
      if (over === null) w.threads.delete('mcp:1');
      else Object.assign(own(w), over);
      open(w, { closes: false });
      await tick(w);
      assert.match(w.state.prs[0]!.body, /\nCloses #7$/);
    }
  });

  test('Second pull request of the thread: it is linked too, and only the one of the claimed branch is judged', async () => {
    const w = world('care');
    const url = 'https://github.com/o/r/pull/8';
    w.state.heads['feat/other'] = HEAD;
    w.state.prs.push(carePr({ number: 8, url, headRefName: 'feat/other', closes: false, body: 'x', isDraft: true }));
    own(w).pullRequests = [{ number: 8, url, state: 'open' }];
    await tick(w);
    assert.match(w.state.prs[0]!.body, /\nCloses #7$/);
    assert.match((w.store.values.get(STATE) as { state: string }).state, /\/quiet$/);
  });

  test('a pull request that cannot be read decides nothing', async () => {
    const w = world('care');
    own(w).turns = [{ status: 'failed', endedAt: '2026-12-13T06:59:00.000Z' }];
    open(w);
    const { gh } = w;
    w.deps.gh = async (args, opts) =>
      args[1] === 'checks' ? { code: 1, stdout: '', stderr: 'HTTP 500', timedOut: false } : gh(args, opts);
    assert.match((await tick(w)).notes, /unknown/);
    assert.deepEqual([w.sent, w.store.values.has(STATE)], [[], false]);
  });

  test('Link does not appear: one notice per pull request and head, and no second edit', async () => {
    const w = world('care');
    const pull = open(w, { closes: false, baseRefName: 'release' });
    pull.body += '\nCloses #7';
    await tick(w);
    assert.equal(notices(w).length, 1);
    assert.match(notices(w)[0]!, /pull\/9/);
    await assertSilent(w, 30);
  });
});

test('Link of a second pull request does not appear: its own head decides about a new notice', async () => {
  const w = world();
  open(w);
  const url = 'https://github.com/o/r/pull/8';
  const at = { number: 8, url, headRefName: 'fix/other', baseRefName: 'release', headRefOid: 'e'.repeat(40) };
  const second = carePr({ ...at, closes: false, body: 'Closes #7' });
  w.state.prs.push(second);
  own(w).pullRequests = [{ number: 8, url, state: 'open' }];
  const about = () => notices(w).filter((text) => text.includes('/pull/8')).length;
  await tick(w);
  assert.equal(about(), 1);
  w.state.heads[BRANCH] = 'd'.repeat(40);
  await tick(w, 1);
  assert.equal(about(), 1);
  second.headRefOid = 'f'.repeat(40);
  await tick(w, 2);
  assert.equal(about(), 2);
});

describe('the upkeep', () => {
  test('Pull request becomes ready: Run phase is care, also while the thread works', async () => {
    const w = world('implement');
    own(w).activeRunId = 'turn-1';
    open(w);
    await tick(w);
    assert.equal(fields(w).runPhase?.name, 'care');
  });

  test('a ready pull request in plan with the apply instruction needs no switch run: the phase is written', async () => {
    const w = world('plan');
    own(w).messages.push({ role: 'user', text: APPLY });
    open(w);
    await tick(w);
    assert.equal(fields(w).runPhase?.name, 'care');
    assert.equal(w.runs.size, 0);
  });

  test('Behind and ready: the branch of a task whose thread is archived is updated too', async () => {
    const w = world('care');
    own(w).archived = true;
    open(w);
    w.state.heads.main = 'c'.repeat(40);
    w.state.compare.main = { aheadBy: 1, files: [], commits: [{ sha: 'c'.repeat(40) }] };
    await tick(w);
    await tick(w, 30);
    assert.equal(w.gh.writes().filter((line) => line.includes('update-branch')).length, 1);
  });

  test('Behind and ready: the branch is updated once, and a thread that works is left alone', async () => {
    for (const busy of [false, true]) {
      const w = world('care');
      if (busy) own(w).activeRunId = 'turn-1';
      open(w);
      w.state.heads.main = 'c'.repeat(40);
      w.state.compare.main = { aheadBy: 1, files: [], commits: [{ sha: 'c'.repeat(40) }] };
      await tick(w);
      // The update moved the head, so nothing read before it is judged.
      assert.equal((w.store.values.get(STATE) as { state: string } | undefined)?.state ?? '', '');
      await tick(w, 30);
      assert.equal(w.gh.writes().filter((line) => line.includes('update-branch')).length, busy ? 0 : 1);
    }
  });

  test('a write that fails is reported', async () => {
    const w = world('care');
    open(w, { reviewRequests: [] });
    const { gh } = w;
    w.deps.gh = async (args, opts) =>
      args.includes('--add-reviewer') ? { code: 1, stdout: '', stderr: 'author', timedOut: false } : gh(args, opts);
    const { notes } = await tick(w);
    assert.match(notes, /o\/r#7: reviewer/);
  });

  test('auto-merge that stays on after its second try is one notice', async () => {
    const w = world('care');
    open(w, { body: 'no line' });
    const { gh } = w;
    w.deps.gh = async (args, opts) =>
      args.includes('--disable-auto') ? { code: 1, stdout: '', stderr: 'no', timedOut: false } : gh(args, opts);
    await tick(w);
    await tick(w, 30);
    assert.equal(notices(w).length, 1);
    assert.match(notices(w)[0]!, /auto-merge/);
  });
});

describe('an item in review', () => {
  const review = (): RunWorld => {
    const w = world('care');
    fields(w).status = { name: 'In review', updatedAt: 'x' };
    return w;
  };

  for (const isDraft of [false, true]) {
    test(`behind its base: the branch is ${isDraft ? 'not updated for a draft' : 'updated once'}`, async () => {
      const w = review();
      open(w, { isDraft });
      w.state.heads.main = 'c'.repeat(40);
      w.state.compare.main = { aheadBy: 1, files: [], commits: [{ sha: 'c'.repeat(40) }] };
      await tick(w);
      await tick(w, 30);
      assert.equal(w.gh.writes().filter((line) => line.includes('update-branch')).length, isDraft ? 0 : 1);
    });
  }

  for (const [what, line, due] of [
    ['the default wait', '', 25],
    ['the wait of nudgeMinutes: 90', 'nudgeMinutes: 90\n', 85],
  ] as const) {
    test(`auto-merge is off on a reviewed, green head: one message after ${what}`, async () => {
      const w = review();
      w.state.readme = w.state.readme.replace('model.plan:', `${line}model.plan:`);
      open(w, { autoMergeRequest: null });
      await tick(w);
      await tick(w, due - 1);
      assert.deepEqual(w.sent, []);
      await tick(w, due);
      assert.equal(messages(w).length, 1);
      assert.match(messages(w)[0]!, /auto-merge/);
    });
  }

  test('moved to Backlog: no message and no write', async () => {
    const w = review();
    open(w, { autoMergeRequest: null });
    await tick(w);
    fields(w).status = { name: 'Backlog', updatedAt: 'y' };
    await assertSilent(w, 60, 120);
  });
});

test('an item Settle handled, one in Backlog and one of the owner: nothing is read or written', async () => {
  const settled = world();
  const ctx = await tickCtx(settled);
  ctx.settled.add(settled.state.item.id);
  const calls = settled.gh.calls.length;
  await tick(settled, 0, ctx);
  assert.equal(settled.gh.calls.length, calls);
  for (const change of [
    (w: RunWorld) => Object.assign(fields(w), { status: { name: 'Backlog', updatedAt: 'x' } }),
    (w: RunWorld) => Object.assign(w.state.item.issue, { assignees: ['o'] }),
  ]) {
    const w = world();
    own(w).archived = true;
    change(w);
    const { names } = await tick(w);
    assert.deepEqual([names, w.sent, w.gh.writes()], [[], [], []]);
  }
});

test('a claim without a thread is Repair’s', async () => {
  const w = world();
  without(w, 'runThread');
  addThread(w, { id: 'mcp:2' });
  assert.deepEqual((await tick(w)).names, []);
});
