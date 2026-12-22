import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BRANCH,
  CHANGE_FOLDER,
  driveBoard,
  driveScript,
  fakeThread,
  HEAD,
  planWorld,
  RUN_ID,
  type RunWorld,
} from '../../tests/support/conductor/fake-driver.mts';
import type { Caller, RunEnd } from './lib/conductor.types.mts';
import { skip, within } from './lib/ops.mts';
import { boardPool } from './lib/run-key.mts';
import { switchRun } from './switch-run.mts';

const KEY = 'o/r#7 attempt 1';
const BOARD_THREAD = 'board-1';
const IMPLEMENT = 'claude-haiku-5-5';
const APPLY = `/openspec-apply-change greet within /task-run\n\nLaunch key: ${KEY}\nPhase: implement\nBranch: ${BRANCH}`;

/** A planned task whose board names a board thread and another model for the implement phase. */
function world(): RunWorld {
  const w = planWorld();
  w.state.readme = w.state.readme
    .replace('model.plan:', `boardThread: ${BOARD_THREAD}\nmodel.plan:`)
    .replace(/model\.implement: .*/, `model.implement: claudeAgent/${IMPLEMENT}#low`);
  w.threads.set(BOARD_THREAD, fakeThread({ id: BOARD_THREAD }));
  return w;
}
const inputOf = (w: RunWorld, over: object = {}) => ({
  board: w.input.board,
  repo: 'o/r',
  issue: 7,
  attempt: 1,
  head: HEAD,
  ...over,
});
const run = (w: RunWorld, over: object = {}) => driveScript(w, switchRun(inputOf(w, over), RUN_ID, w.deps));
const own = (w: RunWorld) => w.threads.get('mcp:1')!;
const phase = (w: RunWorld) => w.state.item.fields.runPhase?.name;
const sentTo = (w: RunWorld, id: string) => w.sent.filter((s) => s.thread === id).map((s) => s.text);
const reasonOf = (end: RunEnd): string => ('reason' in end ? end.reason : '');
const configured = (w: RunWorld) => w.t3.calls.filter((c) => c.startsWith('thread configure'));

/** Runs `change` before (or after) each `t3` call that matches; a result it returns replaces the call's. */
function around(w: RunWorld, match: RegExp, change: () => unknown, when: 'before' | 'after' = 'before'): void {
  const inner = w.deps.t3;
  const wrapped: Caller = async (args, opts) => {
    if (!match.test(args.join(' '))) return inner(args, opts);
    if (when === 'before') {
      const instead = change();
      if (typeof instead === 'object') return { code: 0, stdout: '', stderr: '', timedOut: false, ...instead };
      return inner(args, opts);
    }
    const result = await inner(args, opts);
    change();
    return result;
  };
  w.deps.t3 = wrapped;
}

/** No model was set, nothing was sent to the task's thread and the board was not written. */
function assertUntouched(w: RunWorld): void {
  assert.deepEqual(configured(w), []);
  assert.deepEqual(sentTo(w, 'mcp:1'), []);
  assert.deepEqual(w.gh.writes(), []);
}

test('Plan complete: the same thread gets the implement model, then the instruction, then the Run phase', async () => {
  const w = world();
  const order: string[] = [];
  around(w, /^thread configure/, () => void order.push('configure'));
  around(w, /^thread send mcp:1/, () => void order.push(`send in ${phase(w)}`));
  const d = await run(w);
  assert.deepEqual(d.value, { outcome: 'completed', thread: 'mcp:1' });
  assert.deepEqual(d.names, ['look', 'thread 1', 'switch']);
  assert.deepEqual(order, ['configure', 'send in plan']);
  assert.deepEqual(configured(w), [
    `thread configure mcp:1 --provider claudeAgent --model ${IMPLEMENT} --option effort=low`,
  ]);
  assert.equal(own(w).model, IMPLEMENT);
  const [text, ...more] = sentTo(w, 'mcp:1');
  assert.deepEqual(more, []);
  assert.match(text!, /^\/openspec-apply-change greet within \/task-run/);
  for (const line of [`Launch key: ${KEY}`, `Head: ${HEAD}`, `Change folder: ${CHANGE_FOLDER}`, `Run: ${RUN_ID}`]) {
    assert.ok(text!.split('\n').includes(line), line);
  }
  assert.equal(phase(w), 'implement');
  assert.equal(w.gh.writes().length, 1);
});

test('the run is named by its launch key, the issue and the board', async () => {
  const w = world();
  assert.deepEqual((await run(w)).ops[0], {
    op: 'name',
    title: `${KEY} switch`,
    subject: 'https://github.com/o/r/issues/7',
    tags: [w.input.board],
  });
});

test('Agent requests the switch: the run looks every 30 seconds until the turn ends', async () => {
  const w = world();
  Object.assign(own(w), { status: 'running', activeRunId: 'turn-1' });
  let looks = 0;
  around(w, /^thread show mcp:1/, () => {
    looks += 1;
    if (looks === 3) Object.assign(own(w), { status: 'idle', activeRunId: null });
  });
  const d = await run(w);
  assert.deepEqual(d.names, ['look', 'thread 1', 'sleep 1', 'thread 2', 'sleep 2', 'thread 3', 'switch']);
  assert.deepEqual(
    d.ops.find((op) => op.op === 'sleep'),
    { op: 'sleep', name: 'sleep 1', duration: '30 seconds' },
  );
  assert.equal(d.value.outcome, 'completed');
});

for (const [what, busy] of [
  ['an active turn', { activeRunId: 'turn-1', status: 'running' }],
  ['a pending request', { pendingRequestCount: 1 }],
  ['background work', { pendingBackgroundTasks: 1 }],
] as const) {
  test(`Thread stays busy with ${what}: the run ends after 20 minutes with nothing written`, async () => {
    const w = world();
    Object.assign(own(w), busy);
    const d = await run(w);
    assert.deepEqual(d.value, { outcome: 'skipped', reason: 'the thread stayed busy for 20 minutes' });
    assert.equal(d.names.filter((n) => n.startsWith('thread ')).length, 40);
    assert.equal(d.names.at(-1), 'sleep 40');
    assertUntouched(w);
  });
}

test('the lock is free while the run waits and is taken for the switch alone', async () => {
  const w = world();
  const pool = boardPool(w.input.board);
  const d = await run(w);
  const kinds = d.ops.map((op) => ('name' in op ? op.name : op.op));
  assert.deepEqual(
    d.ops.filter((op) => op.op === 'within').map((op) => 'pool' in op && op.pool),
    [pool],
  );
  assert.equal(kinds.indexOf('within'), kinds.indexOf('switch') - 1);
  const w2 = world();
  const seen: string[] = [];
  const holder = () =>
    within(pool, function* () {
      seen.push(`held, ${sentTo(w2, 'mcp:1').length} sent`);
      return yield* skip('held');
    });
  await driveBoard(w2, [holder, () => switchRun(inputOf(w2), RUN_ID, w2.deps)]);
  assert.deepEqual(seen, ['held, 0 sent']);
  assert.equal(phase(w2), 'implement');
});

const REFUSED: [string, (w: RunWorld) => void, RegExp][] = [
  [
    'another conductor',
    (w) => {
      w.state.readme = w.state.readme.replace('env-1', 'env-2');
    },
    /another conductor/,
  ],
  [
    'a closed issue',
    (w) => {
      w.state.item.issue.state = 'CLOSED';
    },
    /issue is closed/,
  ],
  [
    'another assignee',
    (w) => {
      w.state.item.issue.assignees = ['someone'];
    },
    /not assigned/,
  ],
  [
    'another Status',
    (w) => {
      w.state.item.fields.status!.name = 'Done';
    },
    /not In progress/,
  ],
  [
    'another attempt',
    (w) => {
      w.state.item.fields.attempt = { number: 2 };
    },
    /Attempt is not 1/,
  ],
  [
    'no thread',
    (w) => {
      w.state.item.fields.runThread = null;
    },
    /Run thread is empty/,
  ],
  [
    'no branch',
    (w) => {
      w.state.item.issue.linkedBranches = [];
    },
    /no single claimed branch/,
  ],
  [
    'another Run phase',
    (w) => {
      w.state.item.fields.runPhase = null;
    },
    /Run phase is empty/,
  ],
  [
    'another project',
    (w) => {
      own(w).projectId = 'project-2';
    },
    /another T3 project/,
  ],
  [
    'another branch',
    (w) => {
      own(w).branch = 'main';
    },
    /is on main/,
  ],
  [
    'an archived thread',
    (w) => {
      own(w).archived = true;
    },
    /is archived/,
  ],
  ['a missing thread', (w) => void w.threads.delete('mcp:1'), /t3 thread show/],
  ['no project folder', (w) => void w.store.values.clear(), /no T3 project/],
];
for (const [what, change, reason] of REFUSED) {
  test(`the switch refuses ${what}`, async () => {
    const w = world();
    change(w);
    const d = await run(w);
    assert.equal(d.value.outcome, 'stopped');
    assert.match(reasonOf(d.value), reason);
    assertUntouched(w);
  });
}

test('a hidden thread of an earlier version is not switched', async () => {
  const w = world();
  w.threads.set('workflow:1', fakeThread({ id: 'workflow:1', title: KEY, branch: BRANCH }));
  w.state.item.fields.runThread = { text: 'workflow:1' };
  assert.match(reasonOf((await run(w)).value), /hidden thread/);
  assertUntouched(w);
});

test('Thread of an earlier attempt', async () => {
  const w = world();
  w.state.item.fields.attempt = { number: 2 };
  assert.match(reasonOf((await run(w, { attempt: 2 })).value), /is titled o\/r#7 attempt 1, not o\/r#7 attempt 2/);
  assertUntouched(w);
});

test('Thread renamed by the owner', async () => {
  const w = world();
  own(w).title = 'The greeting';
  assert.equal((await run(w)).value.outcome, 'completed');
  assert.equal(phase(w), 'implement');
});

for (const name of ['Planning', 'Outline']) {
  test(`an item run is never switched: ${name}`, async () => {
    const w = world();
    w.state.item.fields.phase = { name };
    const d = await run(w);
    assert.equal(d.value.outcome, 'stopped');
    assert.match(reasonOf(d.value), /item run/);
    assertUntouched(w);
  });
}

test('a plan item is never switched', async () => {
  const w = world();
  w.state.item.issue.body = '<!-- plan: o/rfc -->\nPlan.';
  assert.match(reasonOf((await run(w)).value), /item run/);
  assertUntouched(w);
});

for (const name of ['implement', 'care']) {
  test(`already switched: Run phase is ${name}`, async () => {
    const w = world();
    w.state.item.fields.runPhase = { name };
    assert.deepEqual((await run(w)).value, { outcome: 'skipped', reason: 'already switched' });
    assertUntouched(w);
  });
}

test('Run died after the apply instruction: the Run phase is written and nothing is sent', async () => {
  const w = world();
  own(w).messages.push({ role: 'user', text: APPLY }, { role: 'assistant', text: 'Working on it.' });
  assert.equal((await run(w)).value.outcome, 'completed');
  assert.equal(phase(w), 'implement');
  assert.deepEqual(sentTo(w, 'mcp:1'), []);
  assert.deepEqual(configured(w), []);
  assert.ok(w.t3.calls.includes('thread show mcp:1 --json --messages 100'));
});

test('an instruction in a thread that is not the own one writes nothing', async () => {
  const w = world();
  own(w).messages.push({ role: 'user', text: APPLY });
  own(w).branch = 'main';
  assert.match(reasonOf((await run(w)).value), /is on main/);
  assertUntouched(w);
});

test('Owner quotes the instruction: it does not count, and the switch is made', async () => {
  const w = world();
  own(w).messages.push({ role: 'user', text: `Is this right?\n${APPLY}` });
  await run(w);
  assert.equal(sentTo(w, 'mcp:1').length, 1);
});

test('Two change folders: the thread is told once for the head and keeps its model', async () => {
  const w = world();
  w.state.compare[BRANCH]!.files.push({ filename: 'openspec/changes/other/tasks.md', status: 'added' });
  const d = await run(w);
  assert.equal(d.value.outcome, 'stopped');
  const [text] = sentTo(w, 'mcp:1');
  assert.match(text!, /openspec\/changes\/greet\/, openspec\/changes\/other\//);
  assert.ok(text!.includes(HEAD));
  assert.deepEqual([phase(w), configured(w)], ['plan', []]);
  await run(w);
  assert.equal(sentTo(w, 'mcp:1').length, 1);
  assert.equal(own(w).model, 'claude-opus-5-5');
});

test('Plan file missing: told once for this head, and again for the next', async () => {
  const w = world();
  w.state.compare[BRANCH]!.files.pop();
  await run(w);
  await run(w);
  assert.deepEqual(sentTo(w, 'mcp:1').length, 1);
  assert.match(sentTo(w, 'mcp:1')[0]!, /has no plan\.md/);
  w.state.heads[BRANCH] = 'b'.repeat(40);
  await run(w, { head: 'b'.repeat(40) });
  assert.equal(sentTo(w, 'mcp:1').length, 2);
  assert.equal(phase(w), 'plan');
});

test('a question asked during the plan check gets no message as its answer', async () => {
  const w = world();
  w.state.compare[BRANCH]!.files.pop();
  let shows = 0;
  around(w, /^thread show mcp:1/, () => {
    shows += 1;
    if (shows === 3) own(w).pendingRequestCount = 1;
  });
  await run(w);
  assert.deepEqual(sentTo(w, 'mcp:1'), []);
  own(w).pendingRequestCount = 0;
  await run(w);
  assert.equal(sentTo(w, 'mcp:1').length, 1);
});

test('a store that fails sends nothing', async () => {
  const w = world();
  w.failures.add('store');
  assert.equal((await run(w)).value.outcome, 'stopped');
  assertUntouched(w);
});

test('Implement model does not resolve: one notice for the board thread', async () => {
  const w = world();
  w.state.readme = w.state.readme.replace(IMPLEMENT, 'claude-nothing');
  const d = await run(w);
  await run(w);
  assert.equal(d.value.outcome, 'stopped');
  const notices = sentTo(w, BOARD_THREAD);
  assert.equal(notices.length, 1);
  assert.match(notices[0]!, /model\.implement/);
  assert.match(notices[0]!, /mcp:1/);
  assertUntouched(w);
});

test('a second, different model failure on the same head is a second notice', async () => {
  const w = world();
  const failing = { code: 1, stderr: 'the provider is off' };
  around(w, /^thread configure/, () => failing);
  await run(w);
  await run(w);
  assert.equal(sentTo(w, BOARD_THREAD).length, 1);
  assert.match(sentTo(w, BOARD_THREAD)[0]!, /the provider is off/);
  failing.stderr = 'the model is gone';
  await run(w);
  assert.equal(sentTo(w, BOARD_THREAD).length, 2);
  assert.deepEqual([phase(w), sentTo(w, 'mcp:1')], ['plan', []]);
});

test('a model that does not read back is one notice and no instruction', async () => {
  const w = world();
  around(w, /^thread configure/, () => ({}));
  const d = await run(w);
  assert.match(reasonOf(d.value), /claudeAgent\/claude-opus-5-5, not claudeAgent\/claude-haiku-5-5/);
  assert.equal(sentTo(w, BOARD_THREAD).length, 1);
  assert.deepEqual([phase(w), sentTo(w, 'mcp:1')], ['plan', []]);
});

test('Question asked while the model is set', async () => {
  const w = world();
  around(
    w,
    /^thread configure/,
    () => {
      own(w).pendingRequestCount = 1;
    },
    'after',
  );
  const d = await run(w);
  assert.equal(d.value.outcome, 'skipped');
  assert.match(reasonOf(d.value), /no longer idle/);
  assert.deepEqual([phase(w), sentTo(w, 'mcp:1'), sentTo(w, BOARD_THREAD)], ['plan', [], []]);
});

test('Owner writes between the wait and the switch: no model is set', async () => {
  const w = world();
  let shows = 0;
  around(w, /^thread show mcp:1/, () => {
    shows += 1;
    if (shows === 2) own(w).activeRunId = 'turn-2';
  });
  assert.equal((await run(w)).value.outcome, 'skipped');
  assertUntouched(w);
});

test('a thread that moved to another branch while the model was set gets no instruction', async () => {
  const w = world();
  around(
    w,
    /^thread configure/,
    () => {
      own(w).branch = 'main';
    },
    'after',
  );
  const d = await run(w);
  assert.equal(d.value.outcome, 'stopped');
  assert.deepEqual([phase(w), sentTo(w, 'mcp:1')], ['plan', []]);
});

test('a send that fails leaves plan', async () => {
  const w = world();
  around(w, /^thread send mcp:1/, () => ({ code: 1, stderr: 'no route' }));
  const d = await run(w);
  assert.match(reasonOf(d.value), /t3 thread send: exit 1: no route/);
  assert.equal(phase(w), 'plan');
});
