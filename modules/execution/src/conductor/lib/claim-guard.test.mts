import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
  boardState,
  type FakeBoardState,
  type FakePr,
  fakeGitHub,
  issueKey,
} from '../../../tests/support/conductor/fake-github.mts';
import { fakeCaller, fakeClock, fakeKeyStore, fakeStore } from '../../../tests/support/conductor/fakes.mts';
import {
  claimedBranches,
  expectedSnapshot,
  guard,
  heldByLabel,
  judgeGuard,
  ownedOp,
  runOwned,
  takenOver,
  transitionSpec,
  turnGuard,
} from './claim.mts';
import { recordKey } from './run-record.mts';
import { emptyLedger } from './ledger.mts';
import type {
  BoardItem,
  BriefBase,
  ClaimFacts,
  Current,
  Deps,
  Done,
  FieldIds,
  GuardRead,
  Io,
  Ledger,
  Resolved,
  RunRecord,
  Transition,
} from './conductor.types.mts';

const READY = '2026-12-13T04:19:46Z';
const BRANCH = 'feat/7-add-a-greet-function';
const AGENT = 'agent-bot';
const BODY = '<!-- task: o/rfc/7 -->\nGoal: greet.';
const FIELDS = {} as FieldIds;
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const list = <T,>(nodes: T[], totalCount = nodes.length) => ({ totalCount, nodes });

const done = (...ts: Transition[]): Done[] => ts.map((t) => (t === 'run-thread' ? { t, value: 'thread-1' } : { t }));
const CLAIMED = done('assign', 'status', 'attempt', 'phase');
const BRANCHED = done('assign', 'status', 'attempt', 'phase', 'branch');
const PLANNED = done('assign', 'status', 'attempt', 'phase', 'branch', 'run-thread');
const IMPLEMENTING = done('assign', 'status', 'attempt', 'phase', 'branch', 'run-thread', 'phase-implement');
const CARING = done('assign', 'status', 'attempt', 'phase', 'branch', 'run-thread', 'phase-care');

function facts(over: Partial<ClaimFacts> = {}): ClaimFacts {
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
    revision: { bodySha256: sha256(BODY), lastEditId: null },
    before: {
      assignees: [],
      status: 'Ready',
      statusStamp: READY,
      attempt: null,
      runPhase: null,
      runThread: null,
      branches: [],
    },
    ...over,
  };
}

type Pr = BoardItem['content']['closedByPullRequestsReferences']['nodes'][number];
function closingPr(over: Partial<Pr> = {}): Pr {
  return {
    number: 12,
    isCrossRepository: false,
    headRefName: BRANCH,
    headRepository: { nameWithOwner: 'o/r' },
    authorAssociation: 'MEMBER',
    author: { login: AGENT },
    mergedAt: null,
    ...over,
  };
}

/** The item as the implement phase leaves it; `over` and `content` replace parts of it. */
function item(over: Partial<BoardItem> = {}, content: Partial<BoardItem['content']> = {}): BoardItem {
  return {
    id: 'PVTI_1',
    type: 'ISSUE',
    isArchived: false,
    status: { name: 'In progress', updatedAt: '2026-12-13T05:00:00Z' },
    phase: { name: 'Feature' },
    runPhase: { name: 'implement' },
    attempt: { number: 1 },
    runThread: { text: 'thread-1' },
    content: {
      id: 'I_1',
      number: 7,
      title: 'Add a greet function',
      state: 'OPEN',
      closedAt: null,
      body: BODY,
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

type GuardEdits = Partial<Pick<GuardRead, 'editIds' | 'edits' | 'editsComplete'>>;

function guardRead(it: BoardItem | null = item(), over: GuardEdits = {}): GuardRead {
  return {
    settings: {
      settings: {
        conductor: 'server:env-1',
        boardThread: null,
        maxParallel: null,
        reviewRounds: null,
        reconcileMinutes: null,
        maxAttempts: null,
        model: { plan: 'a/b#high', review: null, implement: 'a/b#high', switch: 'a/b#high' },
      },
      gaps: [],
    },
    environmentId: 'env-1',
    items: it === null ? [] : [it],
    editIds: [],
    edits: [],
    editsComplete: true,
    ...over,
  };
}

const bodyEdit = (id: string, editor: string | null = AGENT, deleted = false) => ({ id, editor, deleted });
const PLAN_BODY = '<!-- plan: o/rfc/m1 -->\nPlan.';
const EDITED_PLAN_BODY = `${PLAN_BODY}\n\nClosing entry.`;
const CHANGED = { ok: false, reason: 'the issue body changed since the look', closedOrGone: false } as const;
const closeFacts = (lastEditId: string | null): ClaimFacts =>
  facts({ item: 'close', revision: { bodySha256: sha256(PLAN_BODY), lastEditId } });

const unlinked = (prs: Pr[], totalCount = prs.length): BoardItem =>
  item({}, { linkedBranches: list([]), closedByPullRequestsReferences: list(prs, totalCount) });

// ---- expected snapshot ----

test('the latest transition of Run phase wins in the expected snapshot', () => {
  assert.equal(expectedSnapshot(facts(), CLAIMED).runPhase, 'plan');
  const snap = expectedSnapshot(facts(), IMPLEMENTING);
  assert.equal(snap.runPhase, 'implement');
  assert.deepEqual(snap.assignees, [AGENT]);
  assert.equal(snap.status, 'In progress');
  assert.equal(snap.attempt, 1);
  assert.equal(snap.runThread, 'thread-1');
  assert.deepEqual(snap.branches, [BRANCH]);
});

test('the D6 table gives each transition its field, before-state and target', () => {
  const f = facts({ before: { ...facts().before, assignees: ['zed', 'amy'] } });
  assert.deepEqual(transitionSpec('assign', f), {
    t: 'assign',
    field: 'assignees',
    before: ['amy', 'zed'],
    target: [AGENT, 'amy', 'zed'],
  });
  assert.deepEqual(transitionSpec('status', f), {
    t: 'status',
    field: 'status',
    before: 'Ready',
    target: 'In progress',
  });
  assert.deepEqual(transitionSpec('attempt', f), { t: 'attempt', field: 'attempt', before: null, target: 1 });
  assert.deepEqual(transitionSpec('phase', f), { t: 'phase', field: 'runPhase', before: null, target: 'plan' });
  assert.deepEqual(transitionSpec('branch', f), { t: 'branch', field: 'branches', before: [], target: [BRANCH] });
  assert.deepEqual(transitionSpec('run-thread', f, 'th'), {
    t: 'run-thread',
    field: 'runThread',
    before: null,
    target: 'th',
  });
  assert.deepEqual(transitionSpec('phase-implement', f), {
    t: 'phase-implement',
    field: 'runPhase',
    before: 'plan',
    target: 'implement',
  });
  assert.deepEqual(transitionSpec('phase-care', f), {
    t: 'phase-care',
    field: 'runPhase',
    before: 'implement',
    target: 'care',
  });
});

test('after phase-implement the guard expects Run phase implement, not plan', () => {
  assert.deepEqual(judgeGuard(guardRead(), facts(), IMPLEMENTING, null), { ok: true, item: item() });
  assert.deepEqual(judgeGuard(guardRead(item({ runPhase: { name: 'plan' } })), facts(), IMPLEMENTING, null), {
    ok: false,
    reason: 'Run phase is "plan", expected "implement"',
    closedOrGone: false,
  });
});

// ---- the current transition ----

const statusNow = (intentRecorded: boolean): Current => ({ spec: transitionSpec('status', facts()), intentRecorded });
const assigned = (status: BoardItem['status']): GuardRead =>
  guardRead(item({ status, runPhase: null, attempt: null, runThread: null }, { linkedBranches: list([]) }));

test('the status write passes at Ready with the facts stamp', () => {
  const r = judgeGuard(assigned({ name: 'Ready', updatedAt: READY }), facts(), done('assign'), statusNow(false));
  assert.equal(r.ok, true);
});

test('the status write fails at Ready with another stamp', () => {
  const r = judgeGuard(assigned({ name: 'Ready', updatedAt: 'x' }), facts(), done('assign'), statusNow(true));
  assert.deepEqual(r, {
    ok: false,
    reason: 'Status is "Ready", expected "Ready" or "In progress"',
    closedOrGone: false,
  });
});

test('the status write passes at In progress only with its intent recorded', () => {
  const read = assigned({ name: 'In progress', updatedAt: 'x' });
  assert.equal(judgeGuard(read, facts(), done('assign'), statusNow(true)).ok, true);
  assert.deepEqual(judgeGuard(read, facts(), done('assign'), statusNow(false)), {
    ok: false,
    reason: 'Status is "In progress", expected "Ready"',
    closedOrGone: false,
  });
});

test('the status write fails at Backlog', () => {
  const r = judgeGuard(assigned({ name: 'Backlog', updatedAt: READY }), facts(), done('assign'), statusNow(true));
  assert.deepEqual(r, {
    ok: false,
    reason: 'Status is "Backlog", expected "Ready" or "In progress"',
    closedOrGone: false,
  });
});

// ---- a close run's body edit ----

test('Close run edited its own plan item', () => {
  const read = guardRead(item({}, { body: EDITED_PLAN_BODY }), {
    editIds: ['E2', 'E1'],
    edits: [bodyEdit('E2'), bodyEdit('E1')],
  });
  assert.equal(judgeGuard(read, closeFacts('E1'), IMPLEMENTING, null).ok, true);
});

test('Close run edited its own plan item when the body had no edit at the look', () => {
  const read = guardRead(item({}, { body: EDITED_PLAN_BODY }), {
    editIds: ['E2', 'E1'],
    edits: [bodyEdit('E2'), bodyEdit('E1', 'o')],
  });
  assert.equal(judgeGuard(read, closeFacts(null), IMPLEMENTING, null).ok, true);
});

test('Someone else edited the plan item', () => {
  const read = guardRead(item({}, { body: EDITED_PLAN_BODY }), {
    editIds: ['E2', 'E3', 'E1'],
    edits: [bodyEdit('E2'), bodyEdit('E3', 'mallory'), bodyEdit('E1')],
  });
  assert.deepEqual(judgeGuard(read, closeFacts('E1'), IMPLEMENTING, null), CHANGED);
});

test('a deleted edit on a close run fails the guard', () => {
  const read = guardRead(item({}, { body: EDITED_PLAN_BODY }), {
    editIds: ['E2', 'E1'],
    edits: [bodyEdit('E2', AGENT, true), bodyEdit('E1')],
  });
  assert.deepEqual(judgeGuard(read, closeFacts('E1'), IMPLEMENTING, null), CHANGED);
});

test('an incomplete edit history on a close run fails the guard', () => {
  const read = guardRead(item({}, { body: EDITED_PLAN_BODY }), {
    editIds: ['E2', 'E1'],
    edits: [bodyEdit('E2'), bodyEdit('E1')],
    editsComplete: false,
  });
  assert.deepEqual(judgeGuard(read, closeFacts('E1'), IMPLEMENTING, null), CHANGED);
});

test('Task body edited by the agent fails the guard', () => {
  const read = guardRead(item({}, { body: EDITED_PLAN_BODY }), {
    editIds: ['E2', 'E1'],
    edits: [bodyEdit('E2'), bodyEdit('E1')],
  });
  const task = facts({ revision: { bodySha256: sha256(PLAN_BODY), lastEditId: 'E1' } });
  assert.deepEqual(judgeGuard(read, task, IMPLEMENTING, null), CHANGED);
  const planning = facts({ item: 'planning', revision: { bodySha256: sha256(PLAN_BODY), lastEditId: 'E1' } });
  assert.deepEqual(judgeGuard(read, planning, IMPLEMENTING, null), CHANGED);
});

// ---- closed issue and gone branch ----

test('a closed issue with Status Done is closedOrGone, not a Status mismatch', () => {
  const closed = item({ status: { name: 'Done', updatedAt: 'x' } }, { state: 'CLOSED' });
  assert.deepEqual(judgeGuard(guardRead(closed), facts(), IMPLEMENTING, null), {
    ok: false,
    reason: 'issue is closed',
    closedOrGone: true,
  });
});

test('closedOk accepts a closed issue and skips Status only while it is closed', () => {
  const closed = item({ status: { name: 'Done', updatedAt: 'x' } }, { state: 'CLOSED' });
  const itemFacts = facts({ item: 'planning' });
  assert.equal(judgeGuard(guardRead(closed), itemFacts, IMPLEMENTING, null, { closedOk: true }).ok, true);
  const open = item({ status: { name: 'Done', updatedAt: 'x' } }, { state: 'OPEN' });
  assert.deepEqual(judgeGuard(guardRead(open), itemFacts, IMPLEMENTING, null, { closedOk: true }), {
    ok: false,
    reason: 'Status is "Done", expected "In progress"',
    closedOrGone: false,
  });
});

test('the facts branch unlinked after the branch write with no closing pull request is gone', () => {
  assert.deepEqual(judgeGuard(guardRead(unlinked([])), facts(), IMPLEMENTING, null), {
    ok: false,
    reason: `the branch ${BRANCH} is gone`,
    closedOrGone: true,
  });
});

test('before the branch write an unlinked branch is the expected state', () => {
  const read = guardRead(item({ runPhase: { name: 'plan' }, runThread: null }, { linkedBranches: list([]) }));
  assert.equal(judgeGuard(read, facts(), CLAIMED, null).ok, true);
});

// ---- the claimed branch ----

test('a branch unlinked by its own open closing pull request passes', () => {
  assert.deepEqual(claimedBranches(unlinked([closingPr()]), 'o/r', true), [BRANCH]);
  assert.equal(judgeGuard(guardRead(unlinked([closingPr()])), facts(), IMPLEMENTING, null).ok, true);
});

test('a closing pull request from another branch fails without closedOrGone', () => {
  const read = guardRead(unlinked([closingPr({ headRefName: 'feat/8-other' })]));
  assert.deepEqual(judgeGuard(read, facts(), IMPLEMENTING, null), {
    ok: false,
    reason: `branch is ["feat/8-other"], expected ["${BRANCH}"]`,
    closedOrGone: false,
  });
});

const AMBIGUOUS = { ok: false, reason: 'the claimed branch is ambiguous', closedOrGone: false };

test('closing pull requests on two branches fail', () => {
  const two = unlinked([closingPr(), closingPr({ number: 13, headRefName: 'feat/8-other' })]);
  assert.equal(claimedBranches(two, 'o/r', true), 'ambiguous');
  assert.deepEqual(judgeGuard(guardRead(two), facts(), IMPLEMENTING, null), AMBIGUOUS);
});

test('a closing list that overflows its page fails', () => {
  const over = unlinked([closingPr()], 11);
  assert.equal(claimedBranches(over, 'o/r', true), 'ambiguous');
  assert.deepEqual(judgeGuard(guardRead(over), facts(), IMPLEMENTING, null), AMBIGUOUS);
});

test('a cross-repository closing pull request alone counts as none', () => {
  const fork = closingPr({ isCrossRepository: true, headRepository: { nameWithOwner: 'x/r' } });
  assert.deepEqual(claimedBranches(unlinked([fork]), 'o/r', true), []);
  assert.deepEqual(judgeGuard(guardRead(unlinked([fork])), facts(), IMPLEMENTING, null), {
    ok: false,
    reason: `the branch ${BRANCH} is gone`,
    closedOrGone: true,
  });
});

test('without the branch write the closing pull requests are not read', () => {
  assert.deepEqual(claimedBranches(unlinked([closingPr()]), 'o/r', false), []);
});

test('an incomplete label read holds the run rather than reading no blocked', () => {
  const names = Array.from({ length: 20 }, (_, i) => ({ name: `label-${i}` }));
  const overflowed = item({}, { labels: { totalCount: 21, nodes: names } });
  assert.equal(heldByLabel(overflowed, emptyLedger()), true);
  assert.equal(
    heldByLabel(item({}, { labels: { totalCount: 21, nodes: [...names, { name: 'blocked' }] } }), emptyLedger()),
    true,
  );
});

// ---- guard and turnGuard on the fake GitHub ----

const README = [
  '<!-- project-conductor -->',
  '```text',
  'conductor: server:env-1',
  'model.plan: a/b#high',
  'model.review: a/b#high',
  'model.implement: a/b#high',
  'model.switch: a/b#high',
  '```',
].join('\n');
const CACHE = JSON.stringify({
  models: [
    {
      slug: 'b',
      capabilities: { optionDescriptors: [{ type: 'select', id: 'effort', options: [{ id: 'low' }, { id: 'high' }] }] },
    },
  ],
});
const CLOCK = '2026-12-13T07:00:00.000Z';

/** The fake board after the plan turn and the implement write. */
function implementing(over: Partial<FakeBoardState> = {}): FakeBoardState {
  const s = boardState({ readme: README, ...over });
  s.item.fields.status = { name: 'In progress', updatedAt: s.now };
  s.item.fields.attempt = { number: 1 };
  s.item.fields.runPhase = { name: 'implement', updatedAt: s.now };
  s.item.fields.runThread = { text: 'thread-1' };
  s.item.issue.assignees = [AGENT];
  s.item.issue.linkedBranches = [BRANCH];
  s.heads[BRANCH] = 'sha-1';
  return s;
}

function factsOn(s: FakeBoardState): ClaimFacts {
  return facts({
    itemId: s.item.id,
    issueId: s.item.issue.id,
    projectId: s.projectId,
    repo: s.repo.nameWithOwner,
    owner: s.repo.owner,
    issue: s.item.issue.number,
    revision: { bodySha256: sha256(s.item.issue.body), lastEditId: null },
  });
}

function depsOn(s: FakeBoardState): Deps {
  return {
    gh: fakeGitHub(s),
    git: fakeCaller([]),
    t3: fakeCaller([]),
    readFile: async (path) => {
      if (path === '/t3/userdata/environment-id') return 'env-1\n';
      if (path === '/t3/caches/a.json') return CACHE;
      return readFile(path, 'utf8');
    },
    now: fakeClock(CLOCK),
    nonce: () => 'nonce-1',
    open: async () => {
      throw new Error('no secret file');
    },
    uid: 0,
    t3Home: '/t3',
    templatesDir: 'modules/execution/skills/project-conductor/templates',
  };
}

function pr(s: FakeBoardState, over: Partial<FakePr> = {}): FakePr {
  return {
    number: 12,
    state: 'OPEN',
    headRefName: BRANCH,
    headRepository: s.repo.nameWithOwner,
    isCrossRepository: false,
    body: 'Closes #1',
    url: `https://github.com/${s.repo.nameWithOwner}/pull/12`,
    author: { login: AGENT },
    authorAssociation: 'MEMBER',
    mergedAt: null,
    closes: true,
    ...over,
  };
}

const BASE: BriefBase = {
  repo: 'o/r',
  issue: 7,
  attempt: 1,
  branch: BRANCH,
  boardUrl: 'https://github.com/orgs/o/projects/1',
  runId: 'r1',
  turn: 1,
};
const CONTINUE = { brief: 'continue', phase: 'implement', waitedFor: 'the test run' } as const;

async function turnFails(change: (s: FakeBoardState) => void, reason: string): Promise<void> {
  const s = implementing();
  const f = factsOn(s);
  change(s);
  const deps = depsOn(s);
  assert.deepEqual(await turnGuard(deps, f, IMPLEMENTING, BASE, CONTINUE), { kind: 'fail', reason });
  assert.deepEqual((deps.gh as ReturnType<typeof fakeGitHub>).writes(), []);
}

test('a turn guard on the unchanged board passes', async () => {
  const s = implementing();
  const out = await turnGuard(depsOn(s), factsOn(s), IMPLEMENTING, BASE, CONTINUE);
  assert.equal(out.kind, 'turn');
});

test('a turn guard fails when the agent is no longer assigned', async () => {
  await turnFails((s) => {
    s.item.issue.assignees = [];
  }, `assignees is [], expected ["${AGENT}"]`);
});

test('a turn guard fails when the board names another server', async () => {
  await turnFails((s) => {
    s.readme = README.replace('server:env-1', 'server:env-2');
  }, 'the board names another conductor: server:env-2');
});

test('a turn guard fails when the body SHA differs', async () => {
  await turnFails((s) => {
    s.item.issue.body = `${s.item.issue.body}\nMore.`;
  }, 'the issue body changed since the look');
});

test('a turn guard fails when the item left the board', async () => {
  await turnFails((s) => {
    s.projectId = 'PVT_other';
  }, 'item not on the board');
});

/** The fake board after auto-merge: issue closed, Status Done, with the given pull request. */
function merged(prState: FakePr['state'] | null): { s: FakeBoardState; deps: Deps; f: ClaimFacts } {
  const s = implementing();
  const f = factsOn(s);
  s.item.issue.state = 'CLOSED';
  s.item.fields.status = { name: 'Done', updatedAt: s.now };
  if (prState !== null) s.prs = [pr(s, { state: prState, mergedAt: prState === 'MERGED' ? s.now : null })];
  return { s, deps: depsOn(s), f };
}

test('after phase-implement a closed issue with a merged pull request is merged', async () => {
  const { s, deps, f } = merged('MERGED');
  assert.deepEqual(await guard(deps, f, IMPLEMENTING, null), {
    kind: 'merged',
    url: `https://github.com/${s.repo.nameWithOwner}/pull/12`,
    number: 12,
  });
});

test('after phase-care a closed issue with a merged pull request is merged', async () => {
  const { s, deps, f } = merged('MERGED');
  assert.deepEqual(await guard(deps, f, CARING, null), {
    kind: 'merged',
    url: `https://github.com/${s.repo.nameWithOwner}/pull/12`,
    number: 12,
  });
});

test('an answer turn after auto-merge takes the merged route', async () => {
  const { deps, f } = merged('MERGED');
  const answer = {
    brief: 'answer',
    phase: 'implement',
    question: 'q',
    answer: 'a',
    answeredBy: 'o',
    takeover: false,
    page: false,
  } as const;
  assert.equal((await turnGuard(deps, f, IMPLEMENTING, BASE, answer)).kind, 'merged');
});

test('before phase-implement the same closed board fails', async () => {
  const { deps, f } = merged('MERGED');
  assert.deepEqual(await guard(deps, f, PLANNED, null), { kind: 'fail', reason: 'issue is closed' });
  assert.equal(
    (deps.gh as ReturnType<typeof fakeGitHub>).calls.some((c) => c.startsWith('pr list')),
    false,
  );
});

test('a closed issue with an open pull request fails', async () => {
  const { deps, f } = merged('OPEN');
  assert.deepEqual(await guard(deps, f, IMPLEMENTING, null), { kind: 'fail', reason: 'issue is closed' });
});

test('a closed issue with no pull request fails', async () => {
  const { deps, f } = merged(null);
  assert.deepEqual(await guard(deps, f, IMPLEMENTING, null), { kind: 'fail', reason: 'issue is closed' });
});

test('after phase-implement a gone branch on an open issue whose pull request merged is merged', async () => {
  const s = implementing();
  const f = factsOn(s);
  s.item.issue.linkedBranches = [];
  s.prs = [pr(s, { state: 'MERGED', mergedAt: s.now })];
  s.hooks = {
    reread: (st) => {
      st.prs[0]!.closes = false;
    },
    'pr-list': (st) => {
      st.prs[0]!.closes = true;
    },
  };
  const deps = depsOn(s);
  assert.deepEqual(await guard(deps, f, IMPLEMENTING, null), {
    kind: 'merged',
    url: `https://github.com/${s.repo.nameWithOwner}/pull/12`,
    number: 12,
  });
  assert.deepEqual((deps.gh as ReturnType<typeof fakeGitHub>).writes(), []);
});

test('a closed issue with two closing pull requests of the branch, one merged, fails rather than take the merged route', async () => {
  const { s, deps, f } = merged('MERGED');
  s.prs.push(pr(s, { number: 13, url: `https://github.com/${s.repo.nameWithOwner}/pull/13` }));
  assert.deepEqual(await guard(deps, f, IMPLEMENTING, null), { kind: 'fail', reason: 'issue is closed' });
});

test('a closed issue on a board now naming another server still takes the merged route, and writes nothing', async () => {
  const { s, deps, f } = merged('MERGED');
  s.readme = README.replace('server:env-1', 'server:env-2');
  assert.equal((await guard(deps, f, IMPLEMENTING, null)).kind, 'merged');
  assert.deepEqual((deps.gh as ReturnType<typeof fakeGitHub>).writes(), []);
});

test('the guard of the care write passes on a branch its open pull request unlinked', async () => {
  const s = implementing();
  s.prs = [pr(s)];
  const current: Current = { spec: transitionSpec('phase-care', factsOn(s)), intentRecorded: false };
  const out = await guard(depsOn(s), factsOn(s), IMPLEMENTING, current);
  assert.equal(out.kind, 'pass');
});

// ---- close run body edits read through the fake GitHub ----

test('a close run guard reads its own edit from the issue and passes', async () => {
  const s = implementing();
  s.item.issue.body = EDITED_PLAN_BODY;
  s.item.issue.edits = [
    { id: 'E2', editor: AGENT, deletedAt: null },
    { id: 'E1', editor: 'o', deletedAt: null },
  ];
  const f = facts({ ...factsOn(s), item: 'close', revision: { bodySha256: sha256(PLAN_BODY), lastEditId: null } });
  assert.equal((await guard(depsOn(s), f, IMPLEMENTING, null)).kind, 'pass');
});

test('a close run guard fails when the issue read shows a deleted edit', async () => {
  const s = implementing();
  s.item.issue.body = EDITED_PLAN_BODY;
  s.item.issue.edits = [
    { id: 'E2', editor: AGENT, deletedAt: '2026-12-13T06:00:00Z' },
    { id: 'E1', editor: 'o', deletedAt: null },
  ];
  const f = facts({ ...factsOn(s), item: 'close', revision: { bodySha256: sha256(PLAN_BODY), lastEditId: null } });
  assert.deepEqual(await guard(depsOn(s), f, IMPLEMENTING, null), {
    kind: 'fail',
    reason: 'the issue body changed since the look',
  });
});

test('a close run guard reads each edit from its own node and fails on another account', async () => {
  const s = implementing();
  s.item.issue.body = EDITED_PLAN_BODY;
  s.item.issue.edits = [
    { id: 'E2', editor: AGENT, deletedAt: null },
    { id: 'E3', editor: 'mallory', deletedAt: null },
    { id: 'E1', editor: 'o', deletedAt: null },
  ];
  const f = facts({ ...factsOn(s), item: 'close', revision: { bodySha256: sha256(PLAN_BODY), lastEditId: 'E1' } });
  assert.deepEqual(await guard(depsOn(s), f, IMPLEMENTING, null), {
    kind: 'fail',
    reason: 'the issue body changed since the look',
  });
});

test('a close run guard fails when the issue read shows an incomplete edit history', async () => {
  const s = implementing();
  s.item.issue.body = EDITED_PLAN_BODY;
  s.item.issue.edits = Array.from({ length: 101 }, (_, i) => ({
    id: `E${i}`,
    editor: AGENT,
    deletedAt: null,
  }));
  const f = facts({ ...factsOn(s), item: 'close', revision: { bodySha256: sha256(PLAN_BODY), lastEditId: 'E1' } });
  assert.deepEqual(await guard(depsOn(s), f, IMPLEMENTING, null), {
    kind: 'fail',
    reason: 'the issue body changed since the look',
  });
});

// ---- an item run and a closed issue ----

function threadDeps(s: FakeBoardState): Deps {
  const show = {
    stdout: JSON.stringify({
      thread: {
        threadId: 'thread-1',
        title: 'o/r#7 attempt 1',
        branch: BRANCH,
        archived: false,
        providerInstanceId: 'claudeAgent',
        model: 'm',
      },
      messages: [],
    }),
  };
  return { ...depsOn(s), t3: fakeCaller([[/^thread show/, show]]) };
}

function closedFirstTurn(kind: 'planning' | 'close' | null = 'planning') {
  const s = planned();
  s.item.issue.state = 'CLOSED';
  s.item.fields.status = { name: 'Done', updatedAt: '2026-12-13T05:05:00Z' };
  const runThread = s.fields.find((f) => f.name === 'Run thread')!.id;
  const base = { ...factsOn(s), fields: { ...factsOn(s).fields, runThread } };
  return { s, deps: threadDeps(s), facts: kind === null ? base : { ...base, item: kind } };
}

function itemLedger(f: ClaimFacts): Ledger {
  return { ...emptyLedger(), facts: f, intents: ['facts', ...BRANCHED.map((d) => d.t)] };
}

test('Issue closed in the first turn: the Run thread write passes with Status Done', async () => {
  for (const kind of ['planning', 'close'] as const) {
    const { s, deps, facts: f } = closedFirstTurn(kind);
    const store = fakeStore(itemLedger(f));
    const op = ownedOp('run-thread', 'run-thread', f, BRANCHED, deps, 'thread-1');
    const r = await runOwned(store, op.guard, op.check, op.intent, op.write, op.record);
    assert.equal(r.action, 'write', kind);
    assert.equal(s.item.fields.runThread?.text, 'thread-1', kind);
  }
});

test('Issue closed in the first turn: the Run thread write fails with the agent unassigned', async () => {
  const { s, deps, facts: f } = closedFirstTurn();
  s.item.issue.assignees = [];
  const store = fakeStore(itemLedger(f));
  const op = ownedOp('run-thread', 'run-thread', f, BRANCHED, deps, 'thread-1');
  const r = await runOwned(store, op.guard, op.check, op.intent, op.write, op.record);
  assert.deepEqual(r, { action: 'stop', detail: `assignees is [], expected ["${AGENT}"]` });
  assert.equal(s.item.fields.runThread, null);
});

test('Issue closed in the first turn: an ordinary task still fails the Run thread write', async () => {
  const { s, deps, facts: f } = closedFirstTurn(null);
  const store = fakeStore(itemLedger(f));
  const op = ownedOp('run-thread', 'run-thread', f, BRANCHED, deps, 'thread-1');
  const r = await runOwned(store, op.guard, op.check, op.intent, op.write, op.record);
  assert.deepEqual(r, { action: 'stop', detail: 'issue is closed' });
  assert.equal(s.item.fields.runThread, null);
});

// ---- the brief and the model ----

function planned(): FakeBoardState {
  const s = implementing();
  s.item.fields.runPhase = { name: 'plan', updatedAt: s.now };
  s.item.fields.runThread = null;
  return s;
}

test('a start turn guard renders the brief with the review cell and the wait channel', async () => {
  const s = planned();
  const out = await turnGuard(depsOn(s), factsOn(s), BRANCHED, BASE, { brief: 'start' });
  assert.equal(out.kind, 'turn');
  if (out.kind !== 'turn') return;
  assert.ok(out.brief.split('\n')[0]!.endsWith(' Use a/b#high for review.'));
  assert.ok(out.brief.includes('--channel r1/turn-1'));
  assert.equal(out.model.cell, 'a/b#high');
  assert.equal(out.cutoff, null);
});

const LOW: Resolved = {
  cell: 'a/b#low',
  effort: 'low',
  c: '/',
  engine: { instanceId: 'a', model: 'b', options: [{ id: 'effort', value: 'low' }] },
  configure: { instanceId: 'a', model: 'b', options: { effort: 'low' } },
};
const HIGH: Resolved = {
  ...LOW,
  cell: 'a/b#high',
  effort: 'high',
  engine: { ...LOW.engine, options: [{ id: 'effort', value: 'high' }] },
  configure: { ...LOW.configure, options: { effort: 'high' } },
};
const apply = (confirmed: Resolved, first: boolean) =>
  ({ brief: 'apply', head: 'a'.repeat(40), change: 'add-greet', confirmed, first }) as const;

test('an apply turn guard with a changed implement effort reswitches', async () => {
  const s = implementing();
  assert.deepEqual(await turnGuard(depsOn(s), factsOn(s), IMPLEMENTING, BASE, apply(LOW, false)), {
    kind: 'reswitch',
    model: HIGH,
    cutoff: null,
  });
});

test('an apply turn guard with first: true and a changed effort reswitches at the clock time', async () => {
  const s = implementing();
  assert.deepEqual(await turnGuard(depsOn(s), factsOn(s), IMPLEMENTING, BASE, apply(LOW, true)), {
    kind: 'reswitch',
    model: HIGH,
    cutoff: CLOCK,
  });
});

test('an apply turn guard records the cutoff only for the first apply turn', async () => {
  const s = implementing();
  const first = await turnGuard(depsOn(s), factsOn(s), IMPLEMENTING, BASE, apply(HIGH, true));
  const later = await turnGuard(depsOn(s), factsOn(s), IMPLEMENTING, BASE, apply(HIGH, false));
  assert.equal(first.kind, 'turn');
  assert.equal(first.kind === 'turn' ? first.cutoff : '', CLOCK);
  assert.equal(later.kind === 'turn' ? later.cutoff : '', null);
  assert.ok(first.kind === 'turn' && first.brief.includes('openspec/changes/add-greet/'));
});

// ---- takeover in the guard ----

const RUN_RECORD: RunRecord = {
  board: 'https://github.com/orgs/o/projects/1',
  repo: 'o/r',
  issue: 7,
  attempt: 1,
  launchKey: 'o/r#7 attempt 1',
  acquired: [],
  isRestart: false,
  claim: 'complete',
};

const takeoverText = (attempt: number, run: string): string =>
  `Taken over by the owner.\nAttempt: ${attempt}.\nRun: ${run}.`;

function commentOn(
  s: FakeBoardState,
  over: { id?: number; author?: string; attempt?: number; run?: string } = {},
): void {
  const key = issueKey(s.repo.nameWithOwner, s.item.issue.number);
  const list = s.issueComments[key] ?? [];
  list.push({
    id: over.id ?? 501,
    author: over.author ?? AGENT,
    body: takeoverText(over.attempt ?? 1, over.run ?? BASE.runId),
    createdAt: CLOCK,
  });
  s.issueComments[key] = list;
}

async function ioWith(over: Partial<RunRecord> = {}): Promise<Io> {
  const store = fakeKeyStore();
  await store.put(recordKey(BASE.runId), { ...RUN_RECORD, ...over });
  return { store, runs: async () => [] };
}

const takeover = (io: Io, seen: readonly number[] | null = null) => ({
  io,
  runId: BASE.runId,
  seen,
});

const answer = (takeoverTurn: boolean) =>
  ({
    brief: 'answer',
    phase: 'implement',
    question: 'q',
    answer: 'a',
    answeredBy: 'o',
    takeover: takeoverTurn,
    page: false,
  }) as const;

test('Takeover found by a guard', async () => {
  const recordWorld = implementing();
  const recordIo = await ioWith({ takeover: true });
  assert.deepEqual(
    await turnGuard(
      depsOn(recordWorld),
      factsOn(recordWorld),
      IMPLEMENTING,
      BASE,
      CONTINUE,
      undefined,
      null,
      takeover(recordIo),
    ),
    { kind: 'taken-over' },
  );
  const cancelIo = await ioWith({ ownerCancel: true });
  assert.deepEqual(
    await turnGuard(
      depsOn(recordWorld),
      factsOn(recordWorld),
      IMPLEMENTING,
      BASE,
      CONTINUE,
      undefined,
      null,
      takeover(cancelIo),
    ),
    { kind: 'taken-over' },
  );
  const s = implementing();
  commentOn(s, { run: BASE.runId });
  const deps = depsOn(s);
  assert.deepEqual(
    await turnGuard(deps, factsOn(s), IMPLEMENTING, BASE, CONTINUE, undefined, null, takeover(await ioWith())),
    { kind: 'taken-over' },
  );
  assert.deepEqual((deps.gh as ReturnType<typeof fakeGitHub>).writes(), []);
});

test('Takeover comment of an earlier run', async () => {
  const s = implementing();
  commentOn(s, { run: 'earlier-run' });
  const out = await turnGuard(
    depsOn(s),
    factsOn(s),
    IMPLEMENTING,
    BASE,
    CONTINUE,
    undefined,
    null,
    takeover(await ioWith()),
  );
  assert.equal(out.kind, 'turn');
});

test('a run paused between two care rounds, taken over and then resumed gives no turn and no write', async () => {
  const s = implementing();
  s.item.fields.runPhase = { name: 'care', updatedAt: s.now };
  const deps = depsOn(s);
  const io = await ioWith({ takeover: true });
  const care = {
    brief: 'care',
    head: 'a'.repeat(40),
    pullRequest: `https://github.com/${s.repo.nameWithOwner}/pull/12`,
    reasons: 'a check failed',
  } as const;
  const out = await turnGuard(deps, factsOn(s), CARING, BASE, care, undefined, null, takeover(io));
  assert.deepEqual(out, { kind: 'taken-over' });
  assert.deepEqual((deps.gh as ReturnType<typeof fakeGitHub>).writes(), []);
});

test('a comment in takeoversSeen, one of another attempt and one by another account do not count', async () => {
  const seenWorld = implementing();
  commentOn(seenWorld, { id: 501, run: BASE.runId });
  const seenIo = await ioWith();
  assert.equal(await takenOver(depsOn(seenWorld), seenIo, factsOn(seenWorld), BASE.runId, [501]), false);
  assert.equal(await takenOver(depsOn(seenWorld), seenIo, factsOn(seenWorld), BASE.runId, []), true);
  const otherAttempt = implementing();
  commentOn(otherAttempt, { id: 502, attempt: 2, run: BASE.runId });
  assert.equal(await takenOver(depsOn(otherAttempt), await ioWith(), factsOn(otherAttempt), BASE.runId, []), false);
  const otherAccount = implementing();
  commentOn(otherAccount, { id: 503, author: 'owner', run: BASE.runId });
  assert.equal(await takenOver(depsOn(otherAccount), await ioWith(), factsOn(otherAccount), BASE.runId, null), false);
});

test('Takeover comment after the recorded choice', async () => {
  const s = implementing();
  commentOn(s, { run: BASE.runId });
  const io = await ioWith({ takeover: true });
  assert.equal(
    (await turnGuard(depsOn(s), factsOn(s), IMPLEMENTING, BASE, answer(true), undefined, null, takeover(io))).kind,
    'turn',
  );
  assert.deepEqual(
    await turnGuard(depsOn(s), factsOn(s), IMPLEMENTING, BASE, answer(false), undefined, null, takeover(io)),
    { kind: 'taken-over' },
  );
});

test('the record-only turn passes', async () => {
  const s = implementing();
  const io = await ioWith({ takeover: true });
  assert.equal(
    (await turnGuard(depsOn(s), factsOn(s), IMPLEMENTING, BASE, answer(true), undefined, null, takeover(io))).kind,
    'turn',
  );
});

test('a failed comments read throws', async () => {
  const s = implementing();
  const base = depsOn(s);
  const gh = base.gh;
  const deps: Deps = {
    ...base,
    gh: async (args, opts) => {
      const line = args.join(' ');
      if (line.startsWith('api repos/') && line.includes('/issues/') && line.includes('/comments'))
        return { code: 1, stdout: '', stderr: 'gh: Server Error (HTTP 500)', timedOut: false };
      return gh(args, opts);
    },
  };
  await assert.rejects(
    turnGuard(deps, factsOn(s), IMPLEMENTING, BASE, CONTINUE, undefined, null, takeover(await ioWith())),
    /issue comments cannot be read/,
  );
});
