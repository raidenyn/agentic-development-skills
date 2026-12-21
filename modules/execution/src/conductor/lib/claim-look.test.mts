import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { boardState, fakeGitHub } from '../../../../../tests/support/conductor/fake-github.mts';
import { fakeCaller } from '../../../../../tests/support/conductor/fakes.mts';
import { admission, judgeLook, originMatches, readLook } from './claim.mts';
import type { BoardItem, ClaimFacts, Deps, FieldIds, LookRead, OrdinaryInput, Resolved } from './conductor.types.mts';

const READY = '2026-12-13T04:19:46Z';
const INPUT: OrdinaryInput = {
  board: 'https://github.com/orgs/o/projects/1',
  repo: 'o/r',
  issue: 7,
  attempt: 1,
  ready: READY,
  project: '/work/r',
};
const FIELDS: FieldIds = {
  status: 'F1',
  ready: 'O1',
  inProgress: 'O2',
  runPhase: 'F2',
  plan: 'P1',
  implement: 'P2',
  care: 'P3',
  attempt: 'F3',
  runThread: 'F4',
};
const RESOLVED = { ok: true, value: {} as Resolved } as const;
const list = <T,>(nodes: T[]) => ({ totalCount: nodes.length, nodes });

function item(over: Partial<BoardItem> = {}, content: Partial<BoardItem['content']> = {}): BoardItem {
  return {
    id: 'PVTI_1',
    type: 'ISSUE',
    isArchived: false,
    status: { name: 'Ready', updatedAt: READY },
    phase: { name: 'Feature' },
    runPhase: null,
    attempt: null,
    runThread: null,
    content: {
      id: 'I_1',
      number: 7,
      title: 'Add a greet function',
      state: 'OPEN',
      closedAt: null,
      body: '<!-- task: o/rfc/7 -->\nGoal: greet.',
      repository: { nameWithOwner: 'o/r', owner: { login: 'owner' } },
      milestone: null,
      author: { login: 'owner' },
      assignees: list([]),
      labels: list([]),
      blockedBy: list([]),
      linkedBranches: list([]),
      closedByPullRequestsReferences: list([]),
      userContentEdits: list([]),
      editIds: [],
      ...content,
    },
    ...over,
  };
}

function settings(over: Record<string, unknown> = {}) {
  return {
    settings: {
      conductor: 'server:env-1',
      boardThread: null,
      maxParallel: 2,
      reviewRounds: 5,
      reconcileMinutes: 30,
      maxAttempts: 2,
      model: { plan: 'a/b#c', review: 'a/b#c', implement: 'a/b#c', switch: 'a/b#c' },
    },
    gaps: [] as string[],
    ...over,
  };
}

function read(over: Partial<LookRead> = {}): LookRead {
  return {
    settings: settings(),
    environmentId: 'env-1',
    items: [item()],
    editIds: [],
    edits: [],
    editsComplete: true,
    repo: { nameWithOwner: 'o/r', defaultBranch: 'main', push: true, owner: 'owner' },
    agent: 'agent-bot',
    fields: FIELDS,
    projectId: 'PVT_1',
    originMatches: true,
    models: { plan: RESOLVED, implement: RESOLVED, switch: RESOLVED },
    threads: [],
    ...over,
  };
}

const withItem = (over: Partial<BoardItem> = {}, content: Partial<BoardItem['content']> = {}): LookRead =>
  read({ items: [item(over, content)] });

function reason(r: LookRead): string {
  const out = judgeLook(r, INPUT);
  assert.equal(out.ok, false);
  return out.ok ? '' : out.reason;
}

test('the passing read returns the facts and only the facts', () => {
  const out = judgeLook(read({ editIds: ['E2', 'E1'] }), INPUT);
  assert.deepEqual(Object.keys(out).sort(), ['facts', 'ok']);
  assert.ok(out.ok);
  const f = out.facts;
  assert.equal(f.repo, 'o/r');
  assert.equal(f.branch, 'feat/7-add-a-greet-function');
  assert.equal(f.owner, 'owner');
  assert.equal(f.agent, 'agent-bot');
  assert.equal(f.defaultBranch, 'main');
  assert.equal(f.launchKey, 'o/r#7 attempt 1');
  assert.equal(f.itemId, 'PVTI_1');
  assert.equal(f.issueId, 'I_1');
  assert.equal(f.projectId, 'PVT_1');
  assert.equal(f.project, '/work/r');
  assert.equal('item' in f, false);
  assert.deepEqual(f.fields, FIELDS);
  assert.deepEqual(f.revision, {
    bodySha256: createHash('sha256').update('<!-- task: o/rfc/7 -->\nGoal: greet.').digest('hex'),
    lastEditId: 'E2',
  });
  assert.deepEqual(f.before, {
    assignees: [],
    status: 'Ready',
    statusStamp: READY,
    attempt: null,
    runPhase: null,
    runThread: null,
    branches: [],
  });
});

test('the journaled value holds no issue body and no editor', () => {
  const r = withItem(
    {},
    {
      body: '<!-- task: o/rfc/7 -->\nBODY-MARKER',
      repository: { nameWithOwner: 'o/r', owner: { login: 'editor-x' } },
      author: { login: 'editor-x' },
      userContentEdits: list([{ editor: { login: 'editor-x' }, deletedAt: null }]),
    },
  );
  const result = judgeLook({ ...r, editIds: ['E1'] }, INPUT);
  assert.equal(result.ok, true);
  const out = JSON.stringify(result);
  assert.equal(out.includes('BODY-MARKER'), false);
  assert.equal(out.includes('editor-x'), false);
});

const failures: [string, LookRead, string | RegExp][] = [
  ['a settings gap', read({ settings: settings({ gaps: ['missing-marker'] }) }), /^settings gap: Add the line/],
  ['another conductor', read({ environmentId: 'env-2' }), 'the board names another conductor: server:env-1'],
  ['no item on the board', read({ items: [] }), /^item not on the board/],
  ['archived', withItem({ isArchived: true }), 'item archived'],
  ['closed', withItem({}, { state: 'CLOSED' }), 'issue is closed'],
  ['no task key', withItem({}, { body: 'Goal: greet.' }), 'no task key on the first line'],
  [
    'an open blocker',
    withItem({}, { blockedBy: list([{ number: 3, state: 'OPEN', stateReason: null }]) }),
    'blocker open: #3',
  ],
  ['status not Ready', withItem({ status: { name: 'Backlog', updatedAt: READY } }), 'Status is not Ready'],
  ['no status', withItem({ status: null }), 'Status is not Ready'],
  [
    'stamp mismatch',
    withItem({ status: { name: 'Ready', updatedAt: '2026-12-13T09:00:00Z' } }),
    /^ready stamp changed/,
  ],
  ['assignees overflow', withItem({}, { assignees: { totalCount: 11, nodes: [] } }), /^overflow: assignees/],
  ['labels overflow', withItem({}, { labels: { totalCount: 25, nodes: [] } }), /^overflow: labels/],
  ['blockedBy overflow', withItem({}, { blockedBy: { totalCount: 51, nodes: [] } }), /^overflow: blockedBy/],
  [
    'linkedBranches overflow',
    withItem({}, { linkedBranches: { totalCount: 11, nodes: [] } }),
    /^overflow: linkedBranches/,
  ],
  [
    'closing pull requests overflow',
    withItem({}, { closedByPullRequestsReferences: { totalCount: 11, nodes: [] } }),
    /^overflow: closedByPullRequestsReferences/,
  ],
  ['taken by assignee', withItem({}, { assignees: list([{ login: 'x' }]) }), 'taken: assignee'],
  ['taken by run thread', withItem({ runThread: { text: 'th' } }), 'taken: run-thread'],
  ['taken by attempt', withItem({ attempt: { number: 1 } }), 'taken: attempt'],
  ['taken by run phase', withItem({ runPhase: { name: 'plan' } }), 'taken: run-phase'],
  ['taken by branch', withItem({}, { linkedBranches: list([{ ref: { name: 'b' } }]) }), 'taken: branch'],
  [
    'taken by a pull request',
    withItem({}, { closedByPullRequestsReferences: list([pr({ isCrossRepository: false })]) }),
    'taken: pr',
  ],
  [
    'taken by a collaborator fork pull request',
    withItem(
      {},
      { closedByPullRequestsReferences: list([pr({ isCrossRepository: true, authorAssociation: 'COLLABORATOR' })]) },
    ),
    'taken: pr',
  ],
  ['taken by several', withItem({ runThread: { text: 'th' }, attempt: { number: 1 } }), 'taken: run-thread,attempt'],
  [
    'an untrusted editor',
    withItem({}, { userContentEdits: list([{ editor: { login: 'mallory' }, deletedAt: null }]) }),
    'untrusted: mallory',
  ],
  ['an untrusted author', withItem({}, { author: { login: 'mallory' } }), 'untrusted: mallory'],
  [
    'an incomplete edit history',
    withItem({}, { userContentEdits: { totalCount: 150, nodes: [] } }),
    'untrusted: edit history incomplete',
  ],
  [
    'a deleted edit',
    withItem({}, { userContentEdits: list([{ editor: { login: 'owner' }, deletedAt: '2026-12-01T00:00:00Z' }]) }),
    'untrusted: deleted edit',
  ],
  [
    'an edit by a deleted account',
    withItem({}, { userContentEdits: list([{ editor: null, deletedAt: null }]) }),
    'untrusted: edit by an unidentified account',
  ],
  ['an unreadable repository', read({ repo: { unreadable: true } }), 'repository unreadable: o/r'],
  [
    'no default branch',
    read({ repo: { nameWithOwner: 'o/r', defaultBranch: null, push: true, owner: 'owner' } }),
    'no default branch',
  ],
  [
    'no push permission',
    read({ repo: { nameWithOwner: 'o/r', defaultBranch: 'main', push: false, owner: 'owner' } }),
    'no push permission',
  ],
  [
    'a field gap',
    read({ fields: { gap: 'missing option Status / Ready' } }),
    'field gap: missing option Status / Ready',
  ],
  ['origin of another repository', read({ originMatches: false }), 'origin does not name github.com/o/r'],
  [
    'no plan model',
    read({ models: { plan: { ok: false, gap: 'plan gap' }, implement: RESOLVED, switch: RESOLVED } }),
    'plan model: plan gap',
  ],
  [
    'no implement model',
    read({ models: { plan: RESOLVED, implement: { ok: false, gap: 'impl gap' }, switch: RESOLVED } }),
    'implement model: impl gap',
  ],
  [
    'a failed thread search',
    read({ threads: { error: 't3 thread list: exit 1' } }),
    'thread search failed: t3 thread list: exit 1',
  ],
  ['a thread with the launch key', read({ threads: ['th-1'] }), 'taken: thread o/r#7 attempt 1'],
];

function pr(over: Record<string, unknown> = {}) {
  return {
    number: 9,
    isCrossRepository: false,
    headRefName: 'h',
    headRepository: { nameWithOwner: 'o/r' },
    authorAssociation: 'NONE',
    author: { login: 'x' },
    mergedAt: null,
    ...over,
  };
}

for (const [name, r, expected] of failures) {
  test(`judgeLook fails on ${name}`, () => {
    const got = reason(r);
    if (typeof expected === 'string') assert.equal(got, expected);
    else assert.match(got, expected);
  });
}

test('Planning item', () => {
  const out = judgeLook(withItem({ phase: { name: 'Planning' } }), INPUT);
  assert.ok(out.ok, out.ok ? '' : out.reason);
  assert.equal(out.facts.item, 'planning');
  assert.equal(out.facts.branch, 'chore/7-add-a-greet-function');
});

test('an Outline item is admitted as an outline run on a chore branch', () => {
  const out = judgeLook(withItem({ phase: { name: 'Outline' } }), INPUT);
  assert.ok(out.ok, out.ok ? '' : out.reason);
  assert.equal(out.facts.item, 'outline');
  assert.equal(out.facts.branch, 'chore/7-add-a-greet-function');
});

test('a plan marker in Phase Outline is a close item', () => {
  const out = judgeLook(withItem({ phase: { name: 'Outline' } }, { body: '<!-- plan: o/rfc -->\nPlan.' }), INPUT);
  assert.ok(out.ok, out.ok ? '' : out.reason);
  assert.equal(out.facts.item, 'close');
});

for (const phase of [{ name: 'Other' }, null]) {
  test(`a task in Phase ${phase?.name ?? 'unset'} is admitted as an ordinary task on a feat branch`, () => {
    const out = judgeLook(withItem({ phase }), INPUT);
    assert.ok(out.ok, out.ok ? '' : out.reason);
    assert.equal(out.facts.item, undefined);
    assert.equal(out.facts.branch, 'feat/7-add-a-greet-function');
  });
}

test('a plan item with no Phase is admitted with item close', () => {
  const out = judgeLook(withItem({ phase: null }, { body: '<!-- plan: o/rfc -->\nPlan.' }), INPUT);
  assert.ok(out.ok, out.ok ? '' : out.reason);
  assert.equal(out.facts.item, 'close');
  assert.equal(out.facts.branch, 'chore/7-add-a-greet-function');
});

test('a plan marker in Phase Planning is a close item', () => {
  const out = judgeLook(withItem({ phase: { name: 'Planning' } }, { body: '<!-- plan: o/rfc -->\nPlan.' }), INPUT);
  assert.ok(out.ok, out.ok ? '' : out.reason);
  assert.equal(out.facts.item, 'close');
});

test('Important 3: starting a task does not need model.switch', () => {
  const r = read({ models: { plan: RESOLVED, implement: RESOLVED, switch: { ok: false, gap: 'switch gap' } } });
  assert.equal(judgeLook(r, INPUT).ok, true);
});

test('a fork pull request by a stranger does not make the task taken', () => {
  const r = withItem({}, { closedByPullRequestsReferences: list([pr({ isCrossRepository: true })]) });
  assert.ok(judgeLook(r, INPUT).ok);
});

test('originMatches compares host and path without case', () => {
  for (const url of [
    'https://github.com/O/R.git',
    'git@github.com:o/r.git',
    'ssh://git@github.com/o/r',
    'https://user:secret@github.com/o/r.git',
    'https://GitHub.com/o/r/',
  ]) {
    assert.equal(originMatches(url, 'o/r'), true, url);
  }
  for (const url of [
    'https://github.com/o/r2',
    'https://gitlab.com/o/r',
    'https://github.com/x/o/r',
    '',
    'not a url',
  ]) {
    assert.equal(originMatches(url, 'o/r'), false, url);
  }
});

function base(over: Partial<LookRead> = {}) {
  const { threads: _t, models: _m, ...rest } = read(over);
  return rest;
}
const factsOf = (r: LookRead): ClaimFacts => (judgeLook(r, INPUT) as { facts: ClaimFacts }).facts;

test('admission passes on an unchanged read', () => {
  assert.equal(admission(base(), INPUT, factsOf(read())), null);
});

test('admission fails on a changed body', () => {
  const facts = factsOf(read());
  const changed = base({ items: [item({}, { body: '<!-- task: o/rfc/7 -->\nGoal: other.' })] });
  assert.equal(admission(changed, INPUT, facts), 'the issue body changed since the look');
});

test('admission fails on a new edit', () => {
  const facts = factsOf(read());
  assert.equal(admission(base({ editIds: ['E9'] }), INPUT, facts), 'the issue body changed since the look');
});

test('admission fails on a new blocker', () => {
  const facts = factsOf(read());
  const r = base({ items: [item({}, { blockedBy: list([{ number: 4, state: 'OPEN', stateReason: null }]) })] });
  assert.equal(admission(r, INPUT, facts), 'blocker open: #4');
});

test('admission fails on a new assignee', () => {
  const facts = factsOf(read());
  const r = base({ items: [item({}, { assignees: list([{ login: 'x' }]) })] });
  assert.equal(admission(r, INPUT, facts), 'taken: assignee');
});

const README = [
  '<!-- project-conductor -->',
  '```text',
  'conductor: server:env-1',
  'model.plan: p/m#high',
  'model.implement: p/m#high',
  'model.switch: p/m#high',
  '```',
].join('\n');

function deps(origin: string, threads: unknown[] | 'fail' = []): { deps: Deps; git: ReturnType<typeof fakeCaller> } {
  const state = boardState({ readme: README });
  const git = fakeCaller([[/remote get-url origin/, { stdout: `${origin}\n` }]]);
  const t3 = fakeCaller([
    [/^thread list/, threads === 'fail' ? { code: 1, stderr: 'boom' } : { stdout: JSON.stringify(threads) }],
  ]);
  const d: Deps = {
    gh: fakeGitHub(state),
    git,
    t3,
    readFile: async (path) => {
      if (path.endsWith('environment-id')) return 'env-1\n';
      return JSON.stringify({ providers: [] });
    },
    now: () => new Date('2026-12-13T05:00:00Z'),
    nonce: () => 'nonce-1',
    open: async () => {
      throw new Error('no secret file');
    },
    uid: 0,
    t3Home: '/t3',
    templatesDir: '/templates',
  };
  return { deps: d, git };
}

test('readLook keeps the origin match and never the URL', async () => {
  const state = boardState();
  const { deps: d, git } = deps('https://user:secret@github.com/raidenyn-shadow/conductor-workflow-scratch.git');
  const input = {
    ...INPUT,
    board: 'https://github.com/orgs/raidenyn-shadow/projects/1',
    repo: state.repo.nameWithOwner,
    issue: 1,
  };
  const out = await readLook(d, input);
  assert.equal(out.originMatches, true);
  assert.equal(out.environmentId, 'env-1');
  assert.equal(out.agent, 'agent-bot');
  assert.deepEqual(out.threads, []);
  assert.equal(JSON.stringify(out).includes('secret'), false);
  assert.ok(git.calls.some((c) => c === `-C ${input.project} remote get-url origin`));
});

test('judgeLook stops when the payload spells the repository other than GitHub does', () => {
  const upper = read({ repo: { nameWithOwner: 'O/R', defaultBranch: 'main', push: true, owner: 'owner' } });
  assert.equal(reason(upper), 'repository spelled o/r, not O/R as GitHub has it');
  const out = admission(upper, INPUT, {} as ClaimFacts);
  assert.equal(out, 'repository spelled o/r, not O/R as GitHub has it');
});

test('readLook reads a folder with no origin as no match', async () => {
  const { deps: d } = deps('x');
  const input = {
    ...INPUT,
    board: 'https://github.com/orgs/raidenyn-shadow/projects/1',
    repo: boardState().repo.nameWithOwner,
    issue: 1,
  };
  for (const stderr of ["error: No such remote 'origin'", "fatal: cannot change to '/p': No such file or directory"]) {
    const git = fakeCaller([[/./, { code: stderr.startsWith('error') ? 2 : 128, stderr }]]);
    assert.equal((await readLook({ ...d, git }, input)).originMatches, false, stderr);
  }
});

test('readLook throws on a timed-out or unknown failed git call', async () => {
  const { deps: d } = deps('x');
  const input = {
    ...INPUT,
    board: 'https://github.com/orgs/raidenyn-shadow/projects/1',
    repo: boardState().repo.nameWithOwner,
    issue: 1,
  };
  const timedOut = fakeCaller([[/./, { code: null, timedOut: true }]]);
  await assert.rejects(readLook({ ...d, git: timedOut }, input), /git remote get-url: exit null \(time limit\)/);
  const unknown = fakeCaller([[/./, { code: 129, stderr: 'error: unknown option' }]]);
  await assert.rejects(readLook({ ...d, git: unknown }, input), /git remote get-url: exit 129: error: unknown option/);
});

test('readLook turns a failed thread search into an error value and a failed git call into no match', async () => {
  const { deps: d } = deps('x', 'fail');
  const gitFail = fakeCaller([[/./, { code: 128, stderr: 'fatal: not a git repository' }]]);
  const input = {
    ...INPUT,
    board: 'https://github.com/orgs/raidenyn-shadow/projects/1',
    repo: boardState().repo.nameWithOwner,
    issue: 1,
  };
  const out = await readLook({ ...d, git: gitFail }, input);
  assert.equal(out.originMatches, false);
  assert.ok(!Array.isArray(out.threads) && out.threads.error.startsWith('t3 thread list'));
});
