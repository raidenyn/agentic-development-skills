import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BRANCH,
  carePr,
  fakeThread,
  HEAD,
  ITEM_BRANCH,
  type RunWorld,
} from '../../../tests/support/conductor/fake-driver.mts';
import { competing, fakeItem } from '../../../tests/support/conductor/fake-github.mts';
import {
  addItem,
  addThread,
  drivePhase,
  KEY,
  notices,
  rename,
  tickCtx,
  tickWorld,
} from '../../../tests/support/conductor/tick-ctx.mts';
import { repair } from './repair.mts';

const TASK = '<!-- task: o/rfc/8 -->';

/** A claim whose thread was never recorded: no thread, an empty branch that is not on this machine. */
function halfMade(): RunWorld {
  const w = tickWorld();
  w.threads.delete('mcp:1');
  w.localBranches.clear();
  w.state.item.fields.runThread = null;
  w.state.compare[BRANCH] = { aheadBy: 0, files: [] };
  return w;
}
const fields = (w: RunWorld) => w.state.item.fields;
const lineOf = async (w: RunWorld) => {
  const { value } = await drivePhase(w, repair);
  return value.map((r) => `${r.action}: ${r.detail ?? ''}`);
};
/** Nothing of the claim was written, on GitHub or in a thread. */
function assertKept(w: RunWorld): void {
  assert.deepEqual(w.gh.writes(), []);
  assert.deepEqual(w.state.item.issue.assignees, ['agent-bot']);
}

test('an item with its own live thread is not repaired, nor one with another title', async () => {
  const w = tickWorld();
  w.threads.get('mcp:1')!.title = 'something else';
  assert.deepEqual(await lineOf(w), []);
  assertKept(w);
});

test('Half-made claim: it is released in the release order and is Ready again', async () => {
  const w = halfMade();
  assert.deepEqual(await lineOf(w), ['released: released']);
  const order = w.gh.writes().map((line) => {
    if (line.includes('git/refs/heads')) return 'delete branch';
    if (line.includes('--remove-assignee')) return 'unassign';
    return w.state.fields.find((f) => line.includes(f.id))?.name;
  });
  assert.deepEqual(order, ['delete branch', 'Status', 'Run phase', 'Attempt', 'unassign']);
  assert.equal(fields(w).status?.name, 'Ready');
  assert.deepEqual(notices(w), []);
});

/** An issue assigned to the agent that shows no claim: no Attempt, no Run phase, no Run thread and no branch. */
function onlyAssigned(status: string): RunWorld {
  const w = halfMade();
  w.state.item.issue.body = 'Written by hand.';
  w.state.item.issue.linkedBranches = [];
  Object.assign(fields(w), { status: { name: status, updatedAt: 'x' }, attempt: null, runPhase: null });
  return w;
}
const NO_TRACE = ['report-only: the item shows no claim'];
const TAKEN_OFF = ['released: the agent was taken off the assignees'];

test('Work by hand on an issue assigned to the agent: reported, with no write, no notice and no thread search', async () => {
  for (const status of ['In progress', 'In review', 'Backlog', 'Blocked']) {
    const w = onlyAssigned(status);
    const calls = w.t3.calls.length;
    assert.deepEqual(await lineOf(w), NO_TRACE, status);
    assertKept(w);
    assert.deepEqual(notices(w), []);
    assert.equal(w.t3.calls.length, calls, status);
  }
});

test('A Ready issue that is only assigned loses the agent, and nobody else', async () => {
  const w = onlyAssigned('Ready');
  w.state.item.issue.assignees = ['agent-bot', 'someone'];
  assert.deepEqual(await lineOf(w), TAKEN_OFF);
  assert.deepEqual(w.state.item.issue.assignees, ['someone']);
  assert.equal(w.gh.writes().length, 1);
});

test('A Ready issue with a branch, a pull request or a cut list is only reported', async () => {
  const cases: ((w: RunWorld) => void)[] = [
    (w) => {
      w.state.item.issue.linkedBranches = [BRANCH];
    },
    (w) => {
      w.state.prs.push(carePr({ headRefName: 'fix/by-hand' }));
    },
    // More pull requests than the read's page holds: one of the hidden ones may be the repository's own.
    (w) => {
      for (let n = 0; n < 101; n += 1) {
        w.state.prs.push(carePr({ number: 100 + n, isCrossRepository: true, headRepository: 'x/r' }));
      }
    },
  ];
  for (const change of cases) {
    const w = onlyAssigned('Ready');
    change(w);
    assert.deepEqual(await lineOf(w), NO_TRACE);
    assertKept(w);
  }
});

test('An issue that gets a claim between the read and the write keeps its assignee', async () => {
  const w = onlyAssigned('Ready');
  competing(w.state, 'reread', () => {
    fields(w).attempt = { number: 1 };
  });
  assert.match((await lineOf(w))[0]!, /^failed: .*no longer needed/);
  assertKept(w);
});

test('Run dies during a release: the next tick finishes it, whatever the last write was', async () => {
  for (let made = 1; made <= 4; made += 1) {
    const w = halfMade();
    const gh = w.deps.gh;
    let writes = 0;
    let dies = true;
    w.deps.gh = async (args, opts) => {
      const before = w.gh.writes().length;
      if (dies && writes >= made) throw new Error('the server stopped');
      const answer = await gh(args, opts);
      writes += w.gh.writes().length - before;
      return answer;
    };
    await lineOf(w);
    assert.equal(w.gh.writes().length, made);
    assert.deepEqual(w.state.item.issue.assignees, ['agent-bot'], String(made));
    dies = false;
    assert.match((await lineOf(w))[0]!, /^released: /, String(made));
    assert.deepEqual(w.state.item.issue.assignees, []);
    assert.equal(fields(w).status?.name, 'Ready');
    assert.equal(fields(w).attempt, null);
  }
});

test('Labelled issue: a half-made claim is judged like any other', async () => {
  const w = halfMade();
  w.state.item.issue.labels = ['blocked'];
  assert.deepEqual(await lineOf(w), ['released: released']);
});

test('Claimed plan item: it is judged, and an issue without a claim or of another account is not touched', async () => {
  const w = halfMade();
  w.state.item.issue.body = '<!-- plan: o/rfc -->\nPlan.';
  w.state.item.issue.linkedBranches = [ITEM_BRANCH];
  w.state.heads[ITEM_BRANCH] = HEAD;
  addItem(w, fakeItem(8, { issue: { assignees: ['agent-bot'], body: 'By hand.' } }));
  addItem(w, fakeItem(9, { issue: { assignees: ['someone'], body: TASK } }));
  addItem(w, fakeItem(10, { issue: { assignees: ['agent-bot'], body: TASK, state: 'CLOSED' } }));
  assert.deepEqual(await lineOf(w), ['released: released', ...NO_TRACE]);
});

test('Thread launched, Run thread empty: its id is written and no thread is started', async () => {
  const w = halfMade();
  addThread(w, { id: 'mcp:2' });
  assert.deepEqual(await lineOf(w), ['recorded: mcp:2']);
  assert.equal(fields(w).runThread?.text, 'mcp:2');
  assert.equal(w.gh.writes().length, 1);
});

test('one match while the item is Ready is only reported', async () => {
  const w = halfMade();
  addThread(w, { id: 'mcp:2' });
  fields(w).status = { name: 'Ready', updatedAt: 'x' };
  assert.match((await lineOf(w))[0]!, /^report-only: .*mcp:2/);
  assertKept(w);
});

test('Thread on another branch: nothing is written, and one notice names the thread and both branches', async () => {
  const w = halfMade();
  addThread(w, { id: 'mcp:2', branch: 'feat/other' });
  await lineOf(w);
  await lineOf(w);
  assertKept(w);
  assert.equal(notices(w).length, 1);
  for (const part of ['mcp:2', 'feat/other', BRANCH]) assert.ok(notices(w)[0]!.includes(part), part);
});

test('Two threads with the launch key: nothing is recorded and one notice names both', async () => {
  const w = halfMade();
  addThread(w, { id: 'mcp:2' });
  addThread(w, { id: 'mcp:3' });
  await lineOf(w);
  assertKept(w);
  assert.equal(notices(w).length, 1);
  assert.match(notices(w)[0]!, /mcp:2.*mcp:3/);
});

test('two linked branches: one notice names them, whatever the search would find', async () => {
  const w = halfMade();
  w.state.item.issue.linkedBranches = [BRANCH, 'feat/7-second'];
  addThread(w, { id: 'mcp:2' });
  await lineOf(w);
  assertKept(w);
  assert.match(notices(w)[0]!, /feat\/7-second/);
});

for (const gone of ['archived', 'missing', 'hidden'] as const) {
  test(`Restart broke off before it recorded its thread: the old one is ${gone}`, async () => {
    const w = tickWorld();
    fields(w).attempt = { number: 2 };
    if (gone === 'archived') w.threads.get('mcp:1')!.archived = true;
    if (gone === 'missing') w.threads.delete('mcp:1');
    if (gone === 'hidden') {
      fields(w).runThread = { text: 'workflow:1' };
      addThread(w, { id: 'workflow:1' });
    }
    addThread(w, { id: 'mcp:2', title: 'o/r#7 attempt 2' });
    assert.deepEqual(await lineOf(w), ['recorded: mcp:2']);
    assert.equal(fields(w).runThread?.text, 'mcp:2');
  });
}

test('an item whose thread is gone and has no other one is never released', async () => {
  const w = halfMade();
  fields(w).runThread = { text: 'mcp:1' };
  assert.deepEqual(await lineOf(w), []);
  assertKept(w);
  assert.deepEqual(notices(w), []);
});

test('Search fails: the claim is neither released nor recorded, and the result names the item', async () => {
  const w = halfMade();
  const { t3 } = w;
  w.deps.t3 = async (args, opts) =>
    args[1] === 'list' && !args.includes('/keeper') && w.store.values.has('fail')
      ? { code: 1, stdout: '', stderr: 'off', timedOut: false }
      : t3(args, opts);
  w.store.values.set('fail', true);
  const { value, ctx } = await drivePhase(w, repair);
  assert.equal(value[0]?.action, 'unknown');
  assert.ok(ctx.notes!.some((note) => note.includes('o/r#7')));
  assertKept(w);
});

test('a thread that cannot be read decides nothing', async () => {
  const w = tickWorld();
  w.threads.get('mcp:1')!.unreadable = true;
  const { t3 } = w;
  w.deps.t3 = async (args, opts) =>
    args[1] === 'show' ? { code: 1, stdout: '', stderr: 'timeout', timedOut: true } : t3(args, opts);
  assert.match((await lineOf(w))[0]!, /^unknown/);
  assertKept(w);
});

test('Thread renamed before it was recorded: the claim stays, and one notice names the worktree', async () => {
  const w = halfMade();
  addThread(w, { id: 'mcp:2', title: 'My greeting' });
  w.localBranches.set(BRANCH, '/t3/w/mcp:2');
  await lineOf(w);
  await lineOf(w);
  assertKept(w);
  assert.equal(notices(w).length, 1);
  assert.match(notices(w)[0]!, /\/t3\/w\/mcp:2/);
  assert.match(notices(w)[0]!, /Run thread/);
  assert.deepEqual(w.store.values.get('project-conductor/notice/o/r#7'), [`unrecorded ${BRANCH}`]);
});

test('a failed look for the local branch releases nothing', async () => {
  const w = halfMade();
  const { git } = w;
  w.deps.git = async (args, opts) =>
    args.includes('show-ref') ? { code: 128, stdout: '', stderr: 'broken', timedOut: false } : git(args, opts);
  assert.match((await lineOf(w))[0]!, /^unknown: git show-ref/);
  assertKept(w);
});

test('Repository without a T3 project: reported, and no write', async () => {
  const w = halfMade();
  w.store.values.delete('project-conductor/project/o/r');
  assert.match((await lineOf(w))[0]!, /^report-only: .*no .*T3 project/);
  assertKept(w);
});

test('Branch with commits and no thread: one notice with the restart command of the next attempt', async () => {
  const w = halfMade();
  w.state.compare[BRANCH] = { aheadBy: 1, files: [] };
  await lineOf(w);
  await lineOf(w);
  assertKept(w);
  assert.equal(notices(w).length, 1);
  assert.match(notices(w)[0]!, /work without a thread/);
  assert.ok(notices(w)[0]!.includes(`cli.mjs restart --board ${w.input.board} o/r#7 attempt 2`));
});

test('work without a thread of an item that is not In progress is only reported', async () => {
  const w = halfMade();
  w.state.compare[BRANCH] = { aheadBy: 1, files: [] };
  fields(w).status = { name: 'Backlog', updatedAt: 'x' };
  assert.match((await lineOf(w))[0]!, /^report-only: work without a thread/);
  assertKept(w);
  assert.deepEqual(notices(w), []);
});

test('a pull request of the branch, or a closing one without a linked branch, is work', async () => {
  const branch = halfMade();
  branch.state.prs.push(carePr({ closes: false }));
  await lineOf(branch);
  assertKept(branch);
  const closing = halfMade();
  closing.state.item.issue.linkedBranches = [];
  closing.state.prs.push(carePr({ headRefName: 'fix/by-hand' }));
  await lineOf(closing);
  assertKept(closing);
  assert.match(notices(closing)[0]!, /work without a thread/);
});

test('a deleted branch with a pull request is work', async () => {
  const w = halfMade();
  delete w.state.heads[BRANCH];
  w.state.prs.push(carePr({ closes: false }));
  await lineOf(w);
  assertKept(w);
  assert.match(notices(w)[0]!, /work without a thread/);
});

test('a pull request of a fork is no work', async () => {
  const w = halfMade();
  w.state.item.issue.linkedBranches = [];
  w.state.prs.push(carePr({ isCrossRepository: true, headRepository: 'x/r' }));
  assert.deepEqual(await lineOf(w), ['released: released']);
});

test('Board renamed between read and write: nothing is recorded, released or sent', async () => {
  for (const change of [
    (_w: RunWorld) => {},
    (w: RunWorld) => addThread(w, { id: 'mcp:2' }),
    (w: RunWorld) => {
      w.state.compare[BRANCH] = { aheadBy: 1, files: [] };
    },
  ]) {
    const w = halfMade();
    change(w);
    const ctx = await tickCtx(w);
    rename(w);
    await drivePhase(w, repair, ctx);
    assertKept(w);
    assert.deepEqual(w.sent, []);
  }
});

test('a thread someone else recorded is not overwritten, and its claim is not released', async () => {
  for (const found of [true, false]) {
    const w = halfMade();
    if (found) addThread(w, { id: 'mcp:2' });
    const ctx = await tickCtx(w);
    fields(w).runThread = { text: 'theirs' };
    await drivePhase(w, repair, ctx);
    assertKept(w);
    assert.equal(fields(w).runThread?.text, 'theirs');
  }
});

test('a claim that changed after the board read is not released', async () => {
  const w = halfMade();
  const ctx = await tickCtx(w);
  fields(w).attempt = { number: 3 };
  await drivePhase(w, repair, ctx);
  assert.equal(fields(w).attempt?.number, 3);
  assert.equal(fields(w).status?.name, 'In progress');
});

test('a push after the decision keeps the branch and stops the release', async () => {
  const w = halfMade();
  let reads = 0;
  competing(w.state, 'reread', () => {
    reads += 1;
    if (reads === 1) w.state.heads[BRANCH] = 'b'.repeat(40);
  });
  assert.match((await lineOf(w))[0]!, /^failed/);
  assertKept(w);
  assert.ok(BRANCH in w.state.heads);
});

test('a failed write stops that item, not the next one', async () => {
  const w = halfMade();
  addItem(
    w,
    fakeItem(8, {
      issue: { assignees: ['agent-bot'], body: TASK },
      fields: { status: { name: 'In progress', updatedAt: 'x' }, attempt: { number: 1 } },
    }),
  );
  const { gh } = w;
  let failed = false;
  w.deps.gh = async (args, opts) => {
    if (!failed && args.includes('DELETE')) {
      failed = true;
      return { code: 1, stdout: '', stderr: 'HTTP 500', timedOut: false };
    }
    return gh(args, opts);
  };
  const { value } = await drivePhase(w, repair);
  assert.deepEqual(
    value.map((r) => `${r.issue} ${r.action}`),
    ['o/r#7 failed', 'o/r#8 released'],
  );
});

test('a title that only starts with the launch key is no match', async () => {
  const w = halfMade();
  w.threads.set('x', fakeThread({ id: 'x', title: `${KEY}2`, branch: BRANCH }));
  assert.deepEqual(await lineOf(w), ['released: released']);
});
