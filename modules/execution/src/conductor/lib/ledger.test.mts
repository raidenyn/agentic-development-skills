import assert from 'node:assert/strict';
import { test } from 'node:test';
import type {
  BoardItem,
  ClaimFacts,
  FieldIds,
  Intent,
  Ledger,
  ReleaseBaseline,
  ReleaseEntry,
  ReleaseRead,
  ReleaseWrite,
} from './conductor.types.mts';
import {
  acquired,
  decodeLedger,
  emptyLedger,
  ledgerKey,
  releaseDecision,
  releaseGuard,
  releaseWrites,
  resumeState,
  stampIsOurs,
  writeDone,
} from './ledger.mts';

const READY = '2026-12-13T04:19:46Z';
const CLAIMED_AT = '2026-12-13T05:00:00Z';
const NEW_READY = '2026-12-13T06:00:12Z';
const BRANCH = 'feat/7-add-a-greet-function';
const AGENT = 'agent-bot';
const ALL: Intent[] = ['facts', 'assign', 'status', 'attempt', 'phase', 'branch'];
const WRITES: ReleaseWrite[] = ['r1', 'r2', 'r3', 'r4a', 'r4b', 'r6'];
const FIELDS: FieldIds = {
  status: 'F_S',
  ready: 'O_R',
  inProgress: 'O_P',
  runPhase: 'F_RP',
  plan: 'O_PL',
  implement: 'O_IM',
  care: 'O_CA',
  attempt: 'F_A',
  runThread: 'F_RT',
};
const list = <T,>(nodes: T[], totalCount = nodes.length) => ({ totalCount, nodes });

function facts(): ClaimFacts {
  return {
    itemId: 'PVTI_1',
    issueId: 'I_1',
    projectId: 'PVT_1',
    repo: 'o/r',
    owner: 'o',
    issue: 7,
    attempt: 1,
    agent: AGENT,
    defaultBranch: 'main',
    branch: BRANCH,
    launchKey: 'o/r#7 attempt 1',
    project: '/work/r',
    fields: FIELDS,
    revision: { bodySha256: 'abc', lastEditId: null },
    before: {
      assignees: [],
      status: 'Ready',
      statusStamp: READY,
      attempt: null,
      runPhase: null,
      runThread: null,
      branches: [],
    },
  };
}

/** The item as the claim left it with all five transitions made; `over` replaces parts of it. */
function claimed(over: Partial<BoardItem> = {}, content: Partial<BoardItem['content']> = {}): BoardItem {
  return {
    id: 'PVTI_1',
    type: 'ISSUE',
    isArchived: false,
    status: { name: 'In progress', updatedAt: CLAIMED_AT },
    phase: { name: 'Feature' },
    runPhase: { name: 'plan' },
    attempt: { number: 1 },
    runThread: null,
    content: {
      id: 'I_1',
      number: 7,
      title: 'Add a greet function',
      state: 'OPEN',
      closedAt: null,
      body: '<!-- task: o/rfc/7 -->',
      repository: { nameWithOwner: 'o/r', owner: { login: 'o' } },
      milestone: null,
      author: { login: 'o' },
      assignees: list([{ login: AGENT }]),
      labels: list([]),
      blockedBy: list([]),
      linkedBranches: list([{ ref: { name: BRANCH } }]),
      closedByPullRequestsReferences: list([]),
      userContentEdits: list([]),
      editIds: [],
      ...content,
    },
    ...over,
  };
}

/** The item before any claim write. */
const unclaimed = (): BoardItem =>
  claimed(
    { status: { name: 'Ready', updatedAt: READY }, runPhase: null, attempt: null },
    { assignees: list([]), linkedBranches: list([]) },
  );

function read(item: BoardItem | null, over: Partial<ReleaseRead> = {}): ReleaseRead {
  return {
    item,
    environmentId: 'env-1',
    settings: {
      settings: {
        conductor: 'server:env-1',
        boardThread: null,
        maxParallel: null,
        reviewRounds: null,
        reconcileMinutes: null,
        maxAttempts: null,
        model: { plan: null, review: null, implement: null, switch: null },
      },
      gaps: [],
    },
    threads: [],
    branchPrs: 0,
    closing: [],
    closingOverflow: false,
    aheadBy: 0,
    branchHead: 'sha-main',
    ...over,
  };
}

function ledger(intents: Intent[], release: Partial<Ledger['release']> = {}): Ledger {
  const base = emptyLedger();
  return { ...base, facts: facts(), intents, release: { ...base.release, ...release } };
}

const keep = (reason: string, keepLedger = false) => ({ kind: 'keep', reason, keepLedger });

// ---- key and decoding ----

test('the ledger key names the run under project-conductor/claim', () => {
  assert.equal(ledgerKey('run-42'), 'project-conductor/claim/run-42');
});

test('decodeLedger returns an empty and a full ledger as they are', () => {
  assert.deepEqual(decodeLedger(emptyLedger()), emptyLedger());
  const baseline: ReleaseBaseline = { snapshot: facts().before, acquired: ['assign', 'branch'] };
  const entries: ReleaseEntry[] = [{ write: 'r4b', state: 'started', at: NEW_READY }];
  const full = ledger(ALL, { baseline, entries, stamp: NEW_READY });
  assert.deepEqual(decodeLedger(JSON.parse(JSON.stringify(full))), full);
});

test('decodeLedger keeps a question and refuses one that is not a question record', () => {
  const asked = {
    ...ledger(ALL),
    question: { text: 'Which name?', parked: 'no device', label: 'own', addingAt: READY, commentId: 7 },
  };
  assert.deepEqual(decodeLedger(JSON.parse(JSON.stringify(asked))), asked);
  const bad: unknown[] = [
    { ...ledger(ALL), question: { label: 'own' } },
    { ...ledger(ALL), question: { text: 'q', label: 'taken' } },
    { ...ledger(ALL), question: { text: 'q', label: 'own', addingAt: 3 } },
    { ...ledger(ALL), question: { text: 'q', label: 'own', commentId: '7' } },
  ];
  for (const value of bad) assert.throws(() => decodeLedger(value), /ledger/, JSON.stringify(value));
});

test('decodeLedger throws on any other shape', () => {
  const bad: unknown[] = [
    null,
    'x',
    { facts: 'x' },
    { ...emptyLedger(), facts: 'x' },
    { ...emptyLedger(), intents: ['facts', 'steal'] },
    {
      ...emptyLedger(),
      release: { baseline: null, entries: [{ write: 'r5', state: 'done', at: READY }], stamp: null },
    },
    { ...emptyLedger(), release: { baseline: null, entries: [], stamp: 3 } },
    { ...ledger(ALL), facts: { ...facts(), attempt: '1' } },
    { ...ledger(ALL), facts: { ...facts(), before: { ...facts().before, assignees: 'a' } } },
    {
      ...emptyLedger(),
      release: { baseline: { snapshot: facts().before, acquired: ['nap'] }, entries: [], stamp: null },
    },
  ];
  for (const value of bad) assert.throws(() => decodeLedger(value), /ledger/, JSON.stringify(value));
});

// ---- acquisition ----

test('nothing is acquired without a ledger, without facts, or with every field at its before-state', () => {
  assert.deepEqual(releaseDecision(null, read(unclaimed())), { kind: 'nothing' });
  assert.deepEqual(releaseDecision(emptyLedger(), read(unclaimed())), { kind: 'nothing' });
  assert.deepEqual(releaseDecision(ledger(ALL), read(unclaimed())), { kind: 'nothing' });
  assert.deepEqual(acquired(facts(), ledger(ALL), unclaimed()), []);
});

test('a field at its target without its intent is not acquired', () => {
  assert.deepEqual(acquired(facts(), ledger(['facts', 'assign']), claimed()), ['assign']);
});

test('cancel right after the assignee write releases Status and the assignee', () => {
  const item = claimed(
    { status: { name: 'Ready', updatedAt: READY }, runPhase: null, attempt: null },
    { linkedBranches: list([]) },
  );
  const plan = releaseDecision(ledger(['facts', 'assign']), read(item, { aheadBy: null, branchHead: null }));
  assert.deepEqual(plan, {
    kind: 'release',
    baseline: { snapshot: { ...facts().before, assignees: [AGENT] }, acquired: ['assign'] },
    writes: ['r4a', 'r4b', 'r6'],
  });
});

test('all five acquired release with all six writes in order', () => {
  const plan = releaseDecision(ledger(ALL), read(claimed()));
  assert.deepEqual(plan, {
    kind: 'release',
    baseline: {
      snapshot: {
        assignees: [AGENT],
        status: 'In progress',
        statusStamp: READY,
        attempt: 1,
        runPhase: 'plan',
        runThread: null,
        branches: [BRANCH],
      },
      acquired: ['assign', 'status', 'attempt', 'phase', 'branch'],
    },
    writes: WRITES,
  });
  assert.deepEqual(releaseWrites(['branch', 'assign']), ['r1', 'r4a', 'r4b', 'r6']);
});

test('a cross-repository closing pull request does not keep the claim', () => {
  const closing = [{ number: 9, isCrossRepository: true }];
  assert.equal(releaseDecision(ledger(ALL), read(claimed(), { closing })).kind, 'release');
});

// ---- kept before a baseline ----

const KEPT_BEFORE: [string, ReleaseRead, string][] = [
  ['commits on the branch', read(claimed(), { aheadBy: 1 }), `the branch ${BRANCH} has 1 commit beyond main`],
  ['a Run thread', read(claimed({ runThread: { text: 'thread-1' } })), 'Run thread is set: thread-1'],
  ['a launch-key thread', read(claimed(), { threads: ['thread-9'] }), 'a thread is titled o/r#7 attempt 1'],
  [
    'Status Backlog',
    read(claimed({ status: { name: 'Backlog', updatedAt: CLAIMED_AT } })),
    'Status is "Backlog", expected "Ready" or "In progress"',
  ],
  ['a pull request from the branch', read(claimed(), { branchPrs: 1 }), `a pull request from ${BRANCH}`],
  [
    'a closing pull request with no branch',
    read(claimed({}, { linkedBranches: list([]) }), { closing: [{ number: 12, isCrossRepository: false }] }),
    'closing pull request #12 is not cross-repository',
  ],
  ['a closing list that overflows', read(claimed(), { closingOverflow: true }), 'the closing pull requests overflow'],
  ['another server', read(claimed(), { environmentId: 'env-2' }), 'the board names another conductor: server:env-1'],
  ['another item', read(claimed({ id: 'PVTI_2' })), 'not the claimed item'],
];

test('before a baseline, a vanished item is nothing to release', () => {
  assert.deepEqual(releaseDecision(ledger(ALL), read(null)), { kind: 'nothing' });
});

test('before a baseline, a board naming another server with no field acquired is nothing to release', () => {
  assert.deepEqual(releaseDecision(ledger(['facts']), read(claimed(), { environmentId: 'env-2' })), {
    kind: 'nothing',
  });
});

for (const [name, r, reason] of KEPT_BEFORE) {
  test(`before a baseline, ${name} keeps the claim and drops the ledger`, () => {
    assert.deepEqual(releaseDecision(ledger(ALL), r), keep(reason));
  });
}

test('commits on an unlinked branch with the branch intent recorded keep the claim', () => {
  const item = claimed({}, { linkedBranches: list([]) });
  assert.deepEqual(
    releaseDecision(ledger(ALL), read(item, { aheadBy: 2 })),
    keep(`the branch ${BRANCH} has 2 commits beyond main`),
  );
});

test('commits on a branch without the branch intent do not keep the claim', () => {
  const item = claimed({}, { linkedBranches: list([]) });
  const plan = releaseDecision(ledger(['facts', 'assign', 'status', 'attempt', 'phase']), read(item, { aheadBy: 2 }));
  assert.deepEqual(plan.kind === 'release' && plan.writes, ['r2', 'r3', 'r4a', 'r4b', 'r6']);
});

// ---- after a baseline ----

const BASELINE = (): ReleaseBaseline => {
  const plan = releaseDecision(ledger(ALL), read(claimed()));
  assert.equal(plan.kind, 'release');
  return (plan as { baseline: ReleaseBaseline }).baseline;
};
const doneEntries = (...ws: ReleaseWrite[]): ReleaseEntry[] =>
  ws.map((write) => ({ write, state: 'done', at: CLAIMED_AT }));

test('with a stored baseline the decision releases from it and judges nothing again', () => {
  const baseline = BASELINE();
  const l = ledger(ALL, { baseline, entries: doneEntries('r1', 'r2') });
  const backlog = claimed(
    { status: { name: 'Backlog', updatedAt: NEW_READY }, runPhase: null },
    { linkedBranches: list([]) },
  );
  const r = read(backlog, { aheadBy: null, branchHead: null });
  assert.deepEqual(releaseDecision(l, r), { kind: 'release', baseline, writes: WRITES });
  assert.equal(releaseGuard('r3', l, r), 'Status is "Backlog", expected "In progress"');
  const started = { ...l, release: { ...l.release, entries: [...doneEntries('r1', 'r2', 'r3'), started4a()] } };
  assert.equal(resumeState(started4a(), started, r), 'keep');
});

function started4a(): ReleaseEntry {
  return { write: 'r4a', state: 'started', at: NEW_READY };
}

// ---- the six release writes: before-state, target, another value ----

type Board = (item: BoardItem, value: unknown) => BoardItem;
const setBranches: Board = (it, v) => ({
  ...it,
  content: { ...it.content, linkedBranches: list((v as string[]).map((name) => ({ ref: { name } }))) },
});
const setRunPhase: Board = (it, v) => ({ ...it, runPhase: v === null ? null : { name: v as string } });
const setAttempt: Board = (it, v) => ({ ...it, attempt: v === null ? null : { number: v as number } });
const setStatus: Board = (it, v) => ({ ...it, status: v as BoardItem['status'] });
const setAssignees: Board = (it, v) => ({
  ...it,
  content: { ...it.content, assignees: list((v as string[]).map((login) => ({ login }))) },
});

const ROWS: Record<ReleaseWrite, { set: Board; before: unknown; target: unknown; other: unknown; reason: string }> = {
  r1: {
    set: setBranches,
    before: [BRANCH],
    target: [],
    other: ['other'],
    reason: `branch is ["other"], expected ["${BRANCH}"]`,
  },
  r2: {
    set: setRunPhase,
    before: 'plan',
    target: null,
    other: 'implement',
    reason: 'Run phase is "implement", expected "plan"',
  },
  r3: { set: setAttempt, before: 1, target: null, other: 2, reason: 'Attempt is 2, expected 1' },
  r4a: {
    set: setStatus,
    before: { name: 'In progress', updatedAt: CLAIMED_AT },
    target: null,
    other: { name: 'Backlog', updatedAt: CLAIMED_AT },
    reason: 'Status is "Backlog", expected "In progress"',
  },
  r4b: {
    set: setStatus,
    before: null,
    target: { name: 'Ready', updatedAt: NEW_READY },
    other: { name: 'Done', updatedAt: CLAIMED_AT },
    reason: 'Status is "Done", expected null',
  },
  r6: {
    set: setAssignees,
    before: [AGENT],
    target: [],
    other: [AGENT, 'amy'],
    reason: 'assignees is ["agent-bot","amy"], expected ["agent-bot"]',
  },
};

/** The board and ledger with the writes before `w` done, and `w`'s field at `value`; `own` also marks `w` done. */
function stage(w: ReleaseWrite, value: unknown, own: boolean): { l: Ledger; r: ReleaseRead } {
  const i = WRITES.indexOf(w);
  const prior = WRITES.slice(0, own ? i + 1 : i);
  let item = claimed();
  for (const p of WRITES.slice(0, i)) item = ROWS[p].set(item, ROWS[p].target);
  item = ROWS[w].set(item, value);
  const stamp = prior.includes('r4b') ? NEW_READY : null;
  const l = ledger(ALL, { baseline: BASELINE(), entries: doneEntries(...prior), stamp });
  const gone = prior.includes('r1') || (w === 'r1' && JSON.stringify(value) !== JSON.stringify([BRANCH]));
  return { l, r: read(item, gone ? { aheadBy: null, branchHead: null } : {}) };
}

for (const w of WRITES) {
  test(`${w} at its before-state may write`, () => {
    const { l, r } = stage(w, ROWS[w].before, false);
    assert.equal(writeDone(l, w), false);
    assert.equal(releaseGuard(w, l, r), null);
  });

  test(`${w} at its target is done: skipped, made by the write, and explained`, () => {
    const { l, r } = stage(w, ROWS[w].target, true);
    assert.equal(writeDone(l, w), true);
    assert.equal(resumeState({ write: w, state: 'started', at: NEW_READY }, l, r), 'done');
    const next = WRITES[WRITES.indexOf(w) + 1];
    if (next !== undefined) {
      const after = ROWS[next].set(r.item!, ROWS[next].before);
      assert.equal(releaseGuard(next, l, { ...r, item: after }), null);
    }
  });

  test(`${w} at another value is refused`, () => {
    const { l, r } = stage(w, ROWS[w].other, false);
    assert.equal(releaseGuard(w, l, r), ROWS[w].reason);
  });
}

test('a target not made by a done write is refused', () => {
  const { l, r } = stage('r3', null, false);
  assert.equal(releaseGuard('r3', l, r), 'Attempt is null, expected 1');
});

test('the release guard refuses commits on the branch, a thread and a closing overflow', () => {
  const { l, r } = stage('r1', [BRANCH], false);
  assert.equal(releaseGuard('r1', l, { ...r, aheadBy: 3 }), `the branch ${BRANCH} has 3 commits beyond main`);
  assert.equal(releaseGuard('r1', l, { ...r, threads: ['t'] }), 'a thread is titled o/r#7 attempt 1');
  assert.equal(releaseGuard('r1', l, { ...r, closingOverflow: true }), 'the closing pull requests overflow');
});

test('the release guard refuses without a baseline', () => {
  assert.equal(releaseGuard('r1', ledger(ALL), read(claimed())), 'no release baseline');
});

// ---- resuming a started write ----

const startedAt = '2026-12-13T06:00:15.100Z';
function resumeAt(w: ReleaseWrite, value: unknown, over: Partial<ReleaseRead> = {}) {
  const { l, r } = stage(w, value, false);
  const entry: ReleaseEntry = { write: w, state: 'started', at: startedAt };
  const withEntry = { ...l, release: { ...l.release, entries: [...l.release.entries, entry] } };
  return resumeState(entry, withEntry, { ...r, ...over });
}
const ready = (updatedAt: string) => ({ name: 'Ready', updatedAt });

test('r4b started with Status empty is retried', () => {
  assert.equal(resumeAt('r4b', null), 'retry');
});

test('r4b started with a new Ready stamp 3 s before the start is done', () => {
  assert.equal(resumeAt('r4b', ready('2026-12-13T06:00:12Z')), 'done');
});

test('r4b started with Ready at the facts stamp keeps the claim', () => {
  assert.equal(resumeAt('r4b', ready(READY)), 'keep');
});

test('r4b started with Ready 6 s before the start keeps the claim', () => {
  assert.equal(resumeAt('r4b', ready('2026-12-13T06:00:09Z')), 'keep');
});

test('r1 started with the branch 404 and unlinked is done', () => {
  assert.equal(resumeAt('r1', [], { aheadBy: null, branchHead: null }), 'done');
  assert.equal(resumeAt('r1', [], { branchHead: 'sha-1' }), 'keep');
  assert.equal(resumeAt('r1', [BRANCH]), 'retry');
});

test('r6 started with the agent gone and the rest equal is done', () => {
  assert.equal(resumeAt('r6', []), 'done');
  assert.equal(resumeAt('r6', ['amy']), 'keep');
  assert.equal(resumeAt('r6', [AGENT]), 'retry');
});

test('r2, r3 and r4a started with the field empty are done', () => {
  assert.equal(resumeAt('r2', null), 'done');
  assert.equal(resumeAt('r3', null), 'done');
  assert.equal(resumeAt('r4a', null), 'done');
  assert.equal(resumeAt('r3', 1), 'retry');
});

test('a started Status write with Status Backlog keeps the claim', () => {
  assert.equal(resumeAt('r4a', { name: 'Backlog', updatedAt: CLAIMED_AT }), 'keep');
  assert.equal(resumeAt('r4b', { name: 'Backlog', updatedAt: CLAIMED_AT }), 'keep');
});

test('a started write on a vanished item keeps the claim', () => {
  assert.equal(resumeAt('r2', null, { item: null }), 'keep');
});

// ---- the Ready stamp ----

test('stampIsOurs compares whole seconds with 5 s of skew', () => {
  assert.equal(stampIsOurs('2026-12-13T06:00:10.900Z', READY, '2026-12-13T06:00:15.100Z'), true);
  assert.equal(stampIsOurs('2026-12-13T06:00:09.999Z', READY, '2026-12-13T06:00:15.100Z'), false);
  assert.equal(stampIsOurs(READY, READY, '2026-12-13T04:19:40Z'), false);
});
