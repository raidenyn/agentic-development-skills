import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BRANCH,
  driveBoard,
  driveWorld,
  fakeThread,
  ITEM_BRANCH,
  itemWorld,
  runWorld,
  type RunWorld,
} from '../../tests/support/conductor/fake-driver.mts';
import { competing, fakeItem } from '../../tests/support/conductor/fake-github.mts';
import type { Op, RunEnd } from './lib/conductor.types.mts';
import { noticeKey } from './lib/notices.mts';
import { within } from './lib/ops.mts';
import { boardPool } from './lib/run-key.mts';
import { startItem } from './start-run.mts';

const KEY = 'o/r#7 attempt 1';
const STEPS = ['claim', 'open-thread', 'record-thread'];
const BOARD_THREAD = 'board-1';

/** What each GitHub write of the world changed, in order, by the field ids of its board. */
function writes(w: RunWorld): string[] {
  const fields = new Map(w.state.fields.map((f) => [f.id, f.name]));
  return w.gh.writes().map((line) => {
    if (line.startsWith('issue edit') && line.includes('--add-assignee')) return 'assign';
    if (line.includes('createLinkedBranch')) return 'branch';
    for (const [id, name] of fields) if (line.includes(id)) return name;
    return line;
  });
}
const CLAIM = ['assign', 'Attempt', 'Status', 'Run phase', 'branch'];

function withBoardThread(w: RunWorld): RunWorld {
  w.state.readme = w.state.readme.replace('model.plan:', `boardThread: ${BOARD_THREAD}\nmodel.plan:`);
  w.threads.set(BOARD_THREAD, fakeThread({ id: BOARD_THREAD }));
  return w;
}
const withoutLine = (w: RunWorld, line: string): void => {
  w.state.readme = w.state.readme
    .split('\n')
    .filter((l) => !l.startsWith(line))
    .join('\n');
};
const reasonOf = (end: RunEnd | null): string => (end !== null && 'reason' in end ? end.reason : '');
const starts = (w: RunWorld): string[] => w.t3.calls.filter((c) => c.startsWith('thread start'));

/** The run stopped or was skipped with no GitHub write and no thread. */
function assertNothing(w: RunWorld): void {
  assert.deepEqual(w.gh.writes(), []);
  assert.deepEqual(starts(w), []);
}

test('One task from Ready to a working thread', async () => {
  const w = runWorld();
  const d = await driveWorld(w);
  assert.deepEqual(d.names, STEPS);
  assert.deepEqual(d.end, { outcome: 'completed', thread: 'mcp:1' });
  assert.deepEqual(writes(w), [...CLAIM, 'Run thread']);
  const { fields, issue } = w.state.item;
  assert.deepEqual(issue.assignees, ['agent-bot']);
  assert.equal(fields.status?.name, 'In progress');
  assert.equal(fields.attempt?.number, 1);
  assert.equal(fields.runPhase?.name, 'plan');
  assert.deepEqual(issue.linkedBranches, [BRANCH]);
  assert.equal(fields.runThread?.text, 'mcp:1');
  const thread = w.threads.get('mcp:1')!;
  assert.equal(thread.title, KEY);
  assert.equal(thread.branch, BRANCH);
  assert.equal(thread.status, 'running');
  assert.match(thread.messages[0]!.text, /^\/openspec-ff-change .*task-run/);
  assert.ok(thread.messages[0]!.text.includes(`Launch key: ${KEY}`));
  assert.ok(starts(w)[0]!.startsWith('thread start --provider claudeAgent --model claude-opus-5-5 '));
});

test('the run is named by its launch key, the issue and the board', async () => {
  const w = runWorld();
  assert.deepEqual((await driveWorld(w)).ops[0], {
    op: 'name',
    title: KEY,
    subject: 'https://github.com/o/r/issues/7',
    tags: [w.input.board],
  });
});

test('a replay runs no recorded step again', async () => {
  const first = await driveWorld(runWorld());
  const w = runWorld();
  const again = await driveWorld(w, first.journal);
  assert.deepEqual(again.end, first.end);
  assert.deepEqual([w.gh.calls, w.t3.calls, w.git.calls], [[], [], []]);
});

for (const [i, call] of (['issue-edit', 'item-edit', 'item-edit', 'item-edit', 'linked-branch'] as const).entries()) {
  test(`Step fails, and a run that dies: claim write ${i + 1} is the last one made`, async () => {
    const w = runWorld();
    let dies = true;
    const nth = call === 'item-edit' ? i : 1;
    let seen = 0;
    let made = false;
    // The write goes through; the next read after it never comes back.
    competing(w.state, call, () => {
      seen += 1;
      if (seen === nth) made = true;
    });
    competing(w.state, 'reread', () => {
      if (dies && made) throw new Error('the server stopped');
    });
    const first = await driveWorld(w);
    assert.equal(first.end?.outcome, 'stopped');
    assert.deepEqual(writes(w), CLAIM.slice(0, i + 1));
    // Whatever broke off shows its claim, or is only assigned and still Ready: Repair tells it from work by hand.
    const left = w.state.item.fields;
    if (i === 0) assert.equal(left.status?.name, 'Ready');
    else assert.equal(left.attempt?.number, 1);
    dies = false;
    const again = await driveWorld(w);
    assert.equal(again.end?.outcome, 'stopped');
    assert.deepEqual(writes(w), CLAIM.slice(0, i + 1));
    assert.deepEqual(starts(w), []);
  });
}

// ---- Open a task thread ----

test('Step repeated after a crash: the thread is found by its title and no second one is opened', async () => {
  const w = runWorld();
  const first = await driveWorld(w);
  w.state.item.fields.runThread = null;
  const journal = new Map([['claim', first.journal.get('claim')]]);
  const again = await driveWorld(w, journal);
  assert.deepEqual(again.end, first.end);
  assert.equal(starts(w).length, 1);
  assert.deepEqual(w.state.item.fields.runThread as unknown, { text: 'mcp:1' });
});

test('Branch left on this machine: no claim is written and one notice names the branch and the worktree', async () => {
  const w = withBoardThread(runWorld());
  w.localBranches.set(BRANCH, '/w/old');
  const d = await driveWorld(w);
  assert.deepEqual(d.names, ['claim', 'notice']);
  assert.equal(d.end?.outcome, 'stopped');
  assertNothing(w);
  assert.equal(w.sent.length, 1);
  assert.equal(w.sent[0]!.thread, BOARD_THREAD);
  assert.ok(w.sent[0]!.text.includes(BRANCH) && w.sent[0]!.text.includes('/w/old'));
  assert.deepEqual(w.store.values.get(noticeKey('o/r', 7)), [`left branch ${BRANCH}`]);
  await driveWorld(w);
  assert.equal(w.sent.length, 1);
});

test('Plan thread on another branch: Run thread is not written and a notice names the thread', async () => {
  const w = withBoardThread(runWorld());
  // Another thread with the launch key appears between the look and the launch.
  competing(w.state, 'linked-branch', () => {
    w.threads.set('mcp:9', fakeThread({ id: 'mcp:9', title: KEY, branch: 'main' }));
  });
  const d = await driveWorld(w);
  assert.deepEqual(d.names, ['claim', 'open-thread', 'notice']);
  assert.equal(d.end?.outcome, 'stopped');
  assert.deepEqual(writes(w), CLAIM);
  assert.deepEqual(starts(w), []);
  assert.equal(w.sent.length, 1);
  assert.ok(w.sent[0]!.text.includes('mcp:9'));
});

test('a launch that throws ends stopped with one notice, never paused', async () => {
  const w = withBoardThread(runWorld());
  const readFile = w.deps.readFile;
  w.deps.readFile = async (path) => {
    if (path.endsWith('/start.md') && w.gh.writes().length > 0) throw new Error('no templates');
    return readFile(path);
  };
  const d = await driveWorld(w);
  assert.deepEqual(d.end, { outcome: 'stopped', reason: 'no templates' });
  assert.deepEqual(d.names, ['claim', 'open-thread', 'notice']);
});

test('T3 opens no thread: the notice says what the next tick does', async () => {
  const w = withBoardThread(runWorld());
  const { t3 } = w;
  w.deps.t3 = async (args, opts) =>
    args[1] === 'start' ? { code: 1, stdout: '', stderr: 'no such provider', timedOut: false } : t3(args, opts);
  const d = await driveWorld(w);
  assert.equal(d.end?.outcome, 'stopped');
  assert.equal(w.sent.length, 1);
  assert.match(w.sent[0]!.text, /no such provider/);
  assert.match(w.sent[0]!.text, /else it makes the task Ready again and tries again/);
});

test('a failed notice changes nothing about how the run ends', async () => {
  const w = withBoardThread(runWorld());
  w.localBranches.set(BRANCH, null);
  w.failures.add('store');
  const d = await driveWorld(w);
  assert.equal(reasonOf(d.end), `the branch ${BRANCH} exists on this machine already`);
});

// ---- Look before claiming ----

test('Untrusted edit', async () => {
  const w = runWorld();
  w.state.item.issue.edits = [{ id: 'E1', editor: 'mallory', deletedAt: null }];
  const d = await driveWorld(w);
  assert.deepEqual(d.end, { outcome: 'stopped', reason: 'untrusted: mallory' });
  assertNothing(w);
});

test('a board that names another server is not claimed', async () => {
  const w = runWorld();
  w.state.readme = w.state.readme.replace('server:env-1', 'server:env-2');
  assert.equal((await driveWorld(w)).end?.outcome, 'stopped');
  assertNothing(w);
});

test('Thread with the launch key exists', async () => {
  const w = runWorld();
  w.threads.set('mcp:1', fakeThread({ id: 'mcp:1', title: KEY }));
  assert.deepEqual((await driveWorld(w)).end, { outcome: 'stopped', reason: `taken: thread ${KEY}` });
  assertNothing(w);
});

for (const kind of ['planning', 'outline', 'close'] as const) {
  test(`an item run of kind ${kind} is claimed on a chore branch and gets its own instruction`, async () => {
    const w = itemWorld(kind);
    const d = await driveWorld(w);
    assert.equal(d.end?.outcome, 'completed');
    assert.equal((d.journal.get('claim') as { facts: { item?: string } }).facts.item, kind);
    const thread = w.threads.get('mcp:1')!;
    assert.equal(thread.branch, ITEM_BRANCH);
    assert.match(thread.messages[0]!.text, new RegExp(`^.my-${kind} within .task-run: run the board item`));
  });
}

test('a run line in the body names nothing: the skill is the one of the settings', async () => {
  const w = itemWorld('planning');
  w.state.item.issue.body = '<!-- task: o/rfc/7 -->\n<!-- run: other -->\nText.';
  assert.equal((await driveWorld(w)).end?.outcome, 'completed');
  assert.match(w.threads.get('mcp:1')!.messages[0]!.text, /^.my-planning within .task-run/);
});

test('an issue with an empty body is claimed as a task', async () => {
  const w = runWorld();
  w.state.item.issue.body = '';
  assert.equal((await driveWorld(w)).end?.outcome, 'completed');
  assert.deepEqual(writes(w), [...CLAIM, 'Run thread']);
});

test('a skill line removed between the tick and the claim starts nothing', async () => {
  const w = itemWorld('planning');
  withoutLine(w, 'skill.Planning');
  const d = await driveWorld(w);
  assert.equal(d.end?.outcome, 'stopped');
  assert.equal(reasonOf(d.end), 'the board names no skill for the item');
  assertNothing(w);
});

test('Switch model missing: the item is claimed', async () => {
  const w = runWorld();
  withoutLine(w, 'model.switch');
  assert.equal((await driveWorld(w)).end?.outcome, 'completed');
});

test('Implement model missing: no write and no thread', async () => {
  const w = runWorld();
  withoutLine(w, 'model.implement');
  const d = await driveWorld(w);
  assert.equal(d.end?.outcome, 'stopped');
  assert.match(reasonOf(d.end), /model\.implement/);
  assertNothing(w);
});

test('a failed read counts as not passing and never pauses the run', async () => {
  const w = runWorld();
  competing(w.state, 'reread', () => {
    throw new Error('GitHub is down');
  });
  assert.deepEqual((await driveWorld(w)).end, { outcome: 'stopped', reason: 'GitHub is down' });
  assertNothing(w);
});

// ---- Claim writes ----

/** Makes `change` at the `nth` issue read of the run: 1 is the look, 2 the read before the first write. */
function atRead(w: RunWorld, nth: number, change: () => void): void {
  let reads = 0;
  competing(w.state, 'reread', () => {
    reads += 1;
    if (reads === nth) change();
  });
}

test('Body edited after look', async () => {
  const w = runWorld();
  atRead(w, 2, () => {
    w.state.item.issue.body += '\nMore.';
  });
  assert.deepEqual((await driveWorld(w)).end, {
    outcome: 'stopped',
    reason: 'the issue body changed since the look',
  });
  assertNothing(w);
});

test('a write that does not read back stops the run', async () => {
  const w = runWorld();
  const gh = w.deps.gh;
  w.deps.gh = async (args, opts) =>
    args[0] === 'project' && args[1] === 'item-edit'
      ? { code: 0, stdout: '{}', stderr: '', timedOut: false }
      : gh(args, opts);
  assert.equal((await driveWorld(w)).end?.outcome, 'stopped');
  assert.deepEqual(writes(w), ['assign']);
});

test('Owner changes the Status during the claim', async () => {
  const w = runWorld();
  let edits = 0;
  // The owner's move lands before the write after "In progress" is due.
  competing(w.state, 'readme-node', () => {
    edits += 1;
    if (edits === 4) w.state.item.fields.status = { name: 'Backlog', updatedAt: '2026-12-13T08:00:00Z' };
  });
  const d = await driveWorld(w);
  assert.equal(d.end?.outcome, 'stopped');
  assert.match(reasonOf(d.end), /Status is "Backlog"/);
  assert.deepEqual(writes(w), ['assign', 'Attempt', 'Status']);
});

test('the board changes its server during the claim: nothing more is written', async () => {
  const w = runWorld();
  competing(w.state, 'issue-edit', () => {
    w.state.readme = w.state.readme.replace('server:env-1', 'server:env-2');
  });
  assert.equal((await driveWorld(w)).end?.outcome, 'stopped');
  assert.deepEqual(writes(w), ['assign']);
});

test('Run thread set by someone else during planning: it is not overwritten', async () => {
  const w = runWorld();
  competing(w.state, 'linked-branch', () => {
    w.state.item.fields.runThread = { text: 'other' };
  });
  const d = await driveWorld(w);
  assert.equal(d.end?.outcome, 'stopped');
  assert.equal(w.state.item.fields.runThread?.text, 'other');
  assert.deepEqual(writes(w), CLAIM);
});

test('an item run that already closed its issue still gets its Run thread; a task does not', async () => {
  const ends: (string | undefined)[] = [];
  for (const w of [itemWorld('close'), runWorld()]) {
    const t3 = w.deps.t3;
    w.deps.t3 = async (args, opts) => {
      const answer = await t3(args, opts);
      if (args[1] === 'start') {
        w.state.item.issue.state = 'CLOSED';
        w.state.item.fields.status = { name: 'Done', updatedAt: '2026-12-13T08:00:00Z' };
      }
      return answer;
    };
    ends.push((await driveWorld(w)).end?.outcome);
  }
  assert.deepEqual(ends, ['completed', 'stopped']);
});

// ---- Admission inside the board's lock ----

function fill(w: RunWorld, count: number, repository = 'o/r'): void {
  for (let i = 0; i < count; i += 1) {
    const fields = { status: { name: 'In progress', updatedAt: '2026-12-13T03:00:00Z' } };
    w.state.boards[0]!.items.push(fakeItem(20 + i, { fields, issue: { repository } }));
  }
}

test('Raw start with no free slot: two items in progress are the default limit', async () => {
  const w = runWorld();
  fill(w, 2);
  assert.deepEqual((await driveWorld(w)).end, { outcome: 'skipped', reason: 'no free slot' });
  assertNothing(w);
  const free = runWorld();
  fill(free, 1);
  assert.equal((await driveWorld(free)).end?.outcome, 'completed');
});

test('the whole run holds the board lock', async () => {
  const w = runWorld();
  const d = await driveWorld(w);
  assert.deepEqual(
    d.ops.slice(0, 2).map((op) => op.op),
    ['name', 'within'],
  );
  assert.equal((d.ops[1] as Extract<Op, { op: 'within' }>).pool, boardPool(w.input.board));
});

test('Run started by a tick claims after the tick', async () => {
  const w = runWorld();
  const order: string[] = [];
  function* tick(): Generator<Op, RunEnd, unknown> {
    return yield* within(boardPool(w.input.board), function* () {
      for (const name of ['a', 'b', 'c']) {
        yield {
          op: 'step',
          name,
          run: async () => {
            order.push(`tick ${w.gh.writes().length}`);
            return null;
          },
        };
      }
      return { outcome: 'stopped', reason: 'tick' } as const;
    });
  }
  const { scripts } = await driveBoard(w, [tick, () => startItem(w.input, 'run-1', w.deps)]);
  assert.deepEqual(order, ['tick 0', 'tick 0', 'tick 0']);
  assert.equal(scripts[1]!.end?.outcome, 'completed');
});
