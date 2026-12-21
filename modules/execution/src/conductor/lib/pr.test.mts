import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boardState,
  type FakeBoardState,
  type FakePr,
  fakeGitHub,
} from '../../../../../tests/support/conductor/fake-github.mts';
import { fakeCaller } from '../../../../../tests/support/conductor/fakes.mts';
import { mergedIdentity } from './advance.mts';
import type { ClaimFacts, Deps, PrRef, PrView } from './conductor.types.mts';
import { findPullRequest, readCare, selectClosing } from './pr.mts';

const REPO = 'o/r';
const BRANCH = 'task/7';
const FACTS = { repo: REPO, branch: BRANCH, issue: 7 };

function raw(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    number: 3,
    url: 'https://github.com/o/r/pull/3',
    state: 'OPEN',
    isCrossRepository: false,
    headRepository: { nameWithOwner: 'o/r' },
    headRefName: BRANCH,
    closingIssuesReferences: [{ number: 7, repository: { name: 'r', owner: { login: 'o' } } }],
    mergedAt: null,
    ...over,
  };
}

const ref = (over: Partial<PrRef> = {}): PrRef => ({
  number: 3,
  url: 'https://github.com/o/r/pull/3',
  state: 'OPEN',
  headRefName: BRANCH,
  headRepository: 'o/r',
  isCrossRepository: false,
  closes: [7],
  mergedAt: null,
  ...over,
});

const gh = (list: unknown[]) => fakeCaller([[/^pr list /, { stdout: JSON.stringify(list) }]]);

test('one matching open pull request is one, and the command line is exact', async () => {
  const caller = gh([raw()]);
  assert.deepEqual(await findPullRequest(caller, FACTS), { kind: 'one', pr: ref() });
  assert.deepEqual(caller.calls, [
    'pr list --repo o/r --head task/7 --state all --json number,url,state,isCrossRepository,headRepository,headRefName,closingIssuesReferences,mergedAt',
  ]);
});

test('no pull request is none', async () => {
  assert.deepEqual(await findPullRequest(gh([]), FACTS), { kind: 'none' });
});

test('two matching pull requests are many', async () => {
  const list = [raw(), raw({ number: 4, url: 'https://github.com/o/r/pull/4' })];
  assert.deepEqual(await findPullRequest(gh(list), FACTS), { kind: 'many', count: 2 });
});

test('a merged and a closed pull request are one with their state', async () => {
  const merged = raw({ state: 'MERGED', mergedAt: '2026-12-13T01:00:00Z' });
  assert.deepEqual(await findPullRequest(gh([merged]), FACTS), {
    kind: 'one',
    pr: ref({ state: 'MERGED', mergedAt: '2026-12-13T01:00:00Z' }),
  });
  assert.deepEqual(await findPullRequest(gh([raw({ state: 'CLOSED' })]), FACTS), {
    kind: 'one',
    pr: ref({ state: 'CLOSED' }),
  });
});

test('a failing gh call throws', async () => {
  const caller = fakeCaller([[/^pr list /, { code: 1, stderr: 'boom' }]]);
  await assert.rejects(findPullRequest(caller, FACTS), /pr list: exit 1: boom/);
});

test('a list that is not an array, or an entry without a number or a known state, throws', async () => {
  const notList = fakeCaller([[/^pr list /, { stdout: '{"number":3}' }]]);
  await assert.rejects(findPullRequest(notList, FACTS), /pr list: exit 0: unexpected answer/);
  await assert.rejects(findPullRequest(gh([raw({ number: '3' })]), FACTS), /pr list: exit 0: unexpected answer/);
  await assert.rejects(findPullRequest(gh([raw({ state: 'DRAFT' })]), FACTS), /pr list: exit 0: unexpected answer/);
});

const dropped: [string, Record<string, unknown>][] = [
  ['a fork', { isCrossRepository: true, headRepository: { nameWithOwner: 'x/r' } }],
  ['a cross-repository flag with the same head repository', { isCrossRepository: true }],
  ['another head repository', { headRepository: { nameWithOwner: 'x/r' } }],
  ['a url of another repository', { url: 'https://github.com/x/r/pull/3' }],
  ['a url of a longer repository name', { url: 'https://github.com/o/r2/pull/3' }],
  ['another branch', { headRefName: 'task/8' }],
  ['one that does not close the issue', { closingIssuesReferences: [] }],
  ['an upper-case url', { url: 'https://github.com/O/R/pull/3' }],
  ['an upper-case head repository', { headRepository: { nameWithOwner: 'O/R' } }],
  [
    'a closing reference of another repository',
    {
      closingIssuesReferences: [{ number: 7, repository: { name: 'repo', owner: { login: 'other' } } }],
    },
  ],
];

for (const [name, over] of dropped) {
  test(`${name} is dropped`, async () => {
    assert.deepEqual(await findPullRequest(gh([raw(over)]), FACTS), { kind: 'none' });
  });
}

test('a matching pull request among dropped ones is the one', async () => {
  const list = [raw({ number: 5, headRefName: 'x' }), raw(), raw({ number: 6, closingIssuesReferences: [] })];
  assert.deepEqual(await findPullRequest(gh(list), FACTS), { kind: 'one', pr: ref() });
});

test('closes keeps only references of the task repository, case-insensitively', async () => {
  const closing = [
    { number: 7, repository: { name: 'R', owner: { login: 'O' } } },
    { number: 9, repository: { name: 'repo', owner: { login: 'other' } } },
  ];
  const found = await findPullRequest(gh([raw({ closingIssuesReferences: closing })]), FACTS);
  assert.deepEqual(found, { kind: 'one', pr: ref({ closes: [7] }) });
});

test('selectClosing filters a list of references', () => {
  const list = [ref(), ref({ number: 4, closes: [8] }), ref({ number: 5, headRefName: 'z' })];
  assert.deepEqual(selectClosing(list, REPO, BRANCH, 7), [ref()]);
});

test('findPullRequest decodes what the GitHub fake prints', async () => {
  const repo = 'raidenyn-shadow/conductor-workflow-scratch';
  const make = (number: number, over: object) => ({
    number,
    state: 'OPEN' as const,
    headRefName: 'feat/1-x',
    headRepository: repo,
    isCrossRepository: false,
    body: '',
    url: `https://github.com/${repo}/pull/${number}`,
    author: { login: 'agent-bot' },
    authorAssociation: 'OWNER',
    mergedAt: null,
    closes: true,
    ...over,
  });
  const prs = [make(5, {}), make(6, { closes: false }), make(7, { headRefName: 'other' })];
  const found = await findPullRequest(fakeGitHub(boardState({ prs })), { repo, branch: 'feat/1-x', issue: 1 });
  assert.deepEqual(found, {
    kind: 'one',
    pr: {
      number: 5,
      url: `https://github.com/${repo}/pull/5`,
      state: 'OPEN',
      headRefName: 'feat/1-x',
      headRepository: repo,
      isCrossRepository: false,
      closes: [1],
      mergedAt: null,
    },
  });
});

// ---- the care read ----

const CARE_HEAD = 'a'.repeat(40);
const BASE_TIP = 'b'.repeat(40);
const PR_URL = 'https://github.com/o/r/pull/3';
const CUT = '2026-12-13T16:00:00Z';
const CARE_FACTS: ClaimFacts = {
  ...FACTS,
  defaultBranch: 'main',
  project: '/work/r',
  agent: 'agent-bot',
} as ClaimFacts;

function carePr(over: Partial<FakePr> = {}): FakePr {
  return {
    number: 3,
    state: 'OPEN',
    headRefName: BRANCH,
    headRepository: REPO,
    isCrossRepository: false,
    body: `Head review: reviewer, clean, head ${CARE_HEAD}\n`,
    url: PR_URL,
    author: { login: 'agent-bot' },
    authorAssociation: 'MEMBER',
    mergedAt: null,
    closes: true,
    headRefOid: CARE_HEAD,
    baseRefName: 'main',
    isDraft: false,
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'CLEAN',
    reviewDecision: 'APPROVED',
    autoMergeRequest: null,
    reviewRequests: [],
    ...over,
  };
}

type CareWorld = {
  state: FakeBoardState;
  gh: ReturnType<typeof fakeGitHub>;
  git: ReturnType<typeof fakeCaller>;
  deps: Deps;
};

function careWorld(over: Partial<FakePr> = {}, setup: (s: FakeBoardState) => void = () => {}): CareWorld {
  const state = boardState({
    repo: { nameWithOwner: REPO, owner: 'o', defaultBranch: 'main', push: true, admin: false },
    heads: { main: BASE_TIP, [BRANCH]: CARE_HEAD },
    prs: [carePr(over)],
    branchProtection: { main: ['protect-check'] },
    branchRules: {
      main: [
        {
          type: 'required_status_checks',
          parameters: {
            required_status_checks: [{ context: 'rules-check' }, { context: 'protect-check' }],
          },
        },
        { type: 'pull_request', parameters: {} },
      ],
    },
  });
  state.checks[3] = [
    {
      name: 'protect-check',
      state: 'SUCCESS',
      bucket: 'pass',
      link: 'https://checks.example/protect',
      completedAt: '2026-12-13T15:00:00Z',
    },
  ];
  state.compare.main = { aheadBy: 0, files: [], commits: [] };
  setup(state);
  const gh = fakeGitHub(state);
  const git = fakeCaller([[/ fetch /, { stdout: '' }]]);
  const deps: Deps = {
    gh,
    git,
    t3: fakeCaller([]),
    readFile: async () => '',
    open: async () => {
      throw new Error('no secret file');
    },
    now: () => new Date('2026-12-13T16:30:00Z'),
    nonce: () => 'nonce-1',
    t3Home: '/t3',
    templatesDir: '',
    uid: 0,
  };
  return { state, gh, git, deps };
}

const read = (w: CareWorld, url = PR_URL) => readCare(w.deps, { facts: CARE_FACTS, url, cutoff: CUT, runId: 'run-1' });

test('an open pull request is read in full', async () => {
  const w = careWorld({ reviewRequests: [{ login: 'owner' }] }, (s) => {
    s.compare.main = { aheadBy: 2, files: [], commits: [{ sha: 'c1' }, { sha: BASE_TIP }] };
  });
  assert.deepEqual(await read(w), {
    state: 'open',
    number: 3,
    url: PR_URL,
    head: CARE_HEAD,
    baseTip: BASE_TIP,
    behindBy: 2,
    draft: false,
    mergeable: 'MERGEABLE',
    mergeState: 'CLEAN',
    review: 'APPROVED',
    autoMerge: false,
    covered: true,
    reviewerAsked: true,
    required: ['protect-check', 'rules-check'],
    checks: [
      {
        name: 'protect-check',
        bucket: 'pass',
        link: 'https://checks.example/protect',
        completedAt: '2026-12-13T15:00:00Z',
      },
    ],
    remarks: [],
  });
});

test('merged and closed decide before any other call', async () => {
  for (const [state, want] of [
    ['MERGED', 'merged'],
    ['CLOSED', 'closed'],
  ] as const) {
    const w = careWorld({ state });
    assert.deepEqual(await read(w), { state: want });
    assert.equal(w.gh.calls.length, 1);
    assert.match(w.gh.calls[0]!, /^pr view /);
  }
});

test('a required name from protection and one from a ruleset are both listed', async () => {
  const w = careWorld({}, (s) => {
    s.restPageSize = 1;
    s.branchProtection = { main: ['protect-check'] };
    s.branchRules = {
      main: [
        {
          type: 'required_status_checks',
          parameters: { required_status_checks: [{ context: 'protect-check' }] },
        },
        {
          type: 'required_status_checks',
          parameters: { required_status_checks: [{ context: 'rules-check' }] },
        },
        { type: 'pull_request', parameters: {} },
      ],
    };
  });
  const got = await read(w);
  assert.ok(got.state === 'open');
  assert.deepEqual(got.required, ['protect-check', 'rules-check']);
});

test('no required checks reported gives an empty checks', async () => {
  const w = careWorld({}, (s) => {
    s.checksDiagnostic = { 3: { code: 1, stderr: "no required checks reported on the 'main' branch\n" } };
  });
  const got = await read(w);
  assert.ok(got.state === 'open');
  assert.deepEqual(got.checks, []);
});

test('a comment on page 2 is found', async () => {
  const w = careWorld({}, (s) => {
    s.restPageSize = 1;
    s.prComments[3] = [
      {
        id: 101,
        user: { login: 'older' },
        body: 'old',
        created_at: '2026-12-13T15:00:00Z',
        html_url: 'https://github.com/o/r/pull/3#issuecomment-101',
      },
      {
        id: 102,
        user: { login: 'alice' },
        body: 'new',
        created_at: '2026-12-13T17:00:00Z',
        html_url: 'https://github.com/o/r/pull/3#issuecomment-102',
      },
    ];
    s.permissions.alice = 'write';
  });
  const got = await read(w);
  assert.ok(got.state === 'open');
  assert.deepEqual(got.remarks, [{ key: 'comment/102', url: 'https://github.com/o/r/pull/3#issuecomment-102' }]);
});

test("the agent's own comment, one before the cut-off, one without write access and an approval with an empty body are left out, an approval with text is kept", async () => {
  const w = careWorld({}, (s) => {
    s.prComments[3] = [
      {
        id: 1,
        user: { login: 'agent-bot' },
        body: 'mine',
        created_at: '2026-12-13T17:00:00Z',
        html_url: 'u1',
      },
      {
        id: 2,
        user: { login: 'alice' },
        body: 'early',
        created_at: '2026-12-13T15:00:00Z',
        html_url: 'u2',
      },
      {
        id: 3,
        user: { login: 'bob' },
        body: 'reader',
        created_at: '2026-12-13T17:00:00Z',
        html_url: 'u3',
      },
      {
        id: 4,
        user: { login: 'alice' },
        body: 'kept',
        created_at: '2026-12-13T17:00:00Z',
        html_url: 'u4',
      },
    ];
    s.reviews[3] = [
      {
        id: 20,
        user: { login: 'carol' },
        state: 'APPROVED',
        body: '',
        submitted_at: '2026-12-13T17:00:00Z',
        html_url: 'r20',
      },
      {
        id: 21,
        user: { login: 'dave' },
        state: 'APPROVED',
        body: 'Looks good',
        submitted_at: '2026-12-13T17:00:00Z',
        html_url: 'r21',
      },
    ];
    s.comments[3] = [
      {
        id: 30,
        user: { login: 'erin' },
        body: 'inline',
        created_at: '2026-12-13T17:00:00Z',
        html_url: 'i30',
      },
    ];
    s.permissions = { alice: 'write', bob: 'read', carol: 'admin', dave: 'write', erin: 'maintain' };
  });
  const got = await read(w);
  assert.ok(got.state === 'open');
  assert.deepEqual(got.remarks, [
    { key: 'comment/4', url: 'u4' },
    { key: 'review/21', url: 'r21' },
    { key: 'inline/30', url: 'i30' },
  ]);
});

test('a failed permission read throws', async () => {
  const w = careWorld({}, (s) => {
    s.prComments[3] = [
      {
        id: 1,
        user: { login: 'alice' },
        body: 'hi',
        created_at: '2026-12-13T17:00:00Z',
        html_url: 'u',
      },
    ];
    s.permissionBroken = ['alice'];
  });
  await assert.rejects(read(w), /gh api permission: exit 1: gh: Server Error \(HTTP 500\)/);
});

test('a failed read other than no required checks throws', async () => {
  const w = careWorld({}, (s) => {
    s.checksDiagnostic = { 3: { code: 1, stderr: 'gh: Bad Gateway (HTTP 502)\n' } };
  });
  await assert.rejects(read(w), /gh pr checks: exit 1: gh: Bad Gateway \(HTTP 502\)/);
});

test('reviewerAsked is false with no request and only the agent review, true with another account review', async () => {
  const mine = careWorld({}, (s) => {
    s.reviews[3] = [
      {
        id: 1,
        user: { login: 'Agent-Bot' },
        state: 'COMMENTED',
        body: 'x',
        submitted_at: '2026-12-13T15:00:00Z',
        html_url: 'r1',
      },
    ];
  });
  const agent = await read(mine);
  assert.ok(agent.state === 'open');
  assert.equal(agent.reviewerAsked, false);
  const other = careWorld({}, (s) => {
    s.reviews[3] = [
      {
        id: 1,
        user: { login: 'someone' },
        state: 'COMMENTED',
        body: 'x',
        submitted_at: '2026-12-13T15:00:00Z',
        html_url: 'r1',
      },
    ];
  });
  const theirs = await read(other);
  assert.ok(theirs.state === 'open');
  assert.equal(theirs.reviewerAsked, true);
});

test('a repository name and a branch name that GitHub returns in another letter case than the board still match, also in mergedIdentity', async () => {
  const upper = 'https://github.com/O/R/pull/3';
  const named = 'c'.repeat(40);
  const side = 'd'.repeat(40);
  const tree = 'e'.repeat(40);
  const w = careWorld(
    {
      url: upper,
      baseRefName: 'Main',
      headRefName: 'Task/7',
      body: `Head review: reviewer, clean, head ${named}\n`,
    },
    (s) => {
      s.repo = { ...s.repo, nameWithOwner: 'O/R', owner: 'O' };
      s.heads = { Main: BASE_TIP, 'Task/7': CARE_HEAD };
      s.branchProtection = { Main: ['protect-check'] };
      s.branchRules = {
        Main: [
          {
            type: 'required_status_checks',
            parameters: { required_status_checks: [{ context: 'rules-check' }] },
          },
        ],
      };
      s.compare = { Main: { aheadBy: 1, files: [], commits: [{ sha: BASE_TIP }] } };
      s.prs[0]!.headRepository = 'O/R';
      s.checks[3] = [{ name: 'protect-check', state: 'SUCCESS', bucket: 'pass', link: 'l', completedAt: null }];
    },
  );
  const git = fakeCaller([
    [/ rev-list --parents -n 1 /, { stdout: `${CARE_HEAD} ${named} ${side}\n` }],
    [/ merge-base --is-ancestor /, { code: 0 }],
    [/ merge-tree --write-tree /, { stdout: `${tree}\n` }],
    [/ rev-parse \S+\^\{tree\}$/, { stdout: `${tree}\n` }],
  ]);
  w.deps.git = git;
  const got = await read(w, upper);
  assert.ok(got.state === 'open');
  assert.equal(got.baseTip, BASE_TIP);
  assert.equal(got.behindBy, 1);
  assert.deepEqual(got.required, ['protect-check', 'rules-check']);
  assert.equal(got.covered, true);
  const fetch = git.calls.find((c) => c.includes(' fetch '))!;
  assert.ok(fetch.includes('+refs/heads/Main:refs/project-conductor/run-1/base'), fetch);
  assert.ok(fetch.includes('+refs/heads/Task/7:refs/project-conductor/run-1/head'), fetch);
  assert.ok(!fetch.includes('+refs/heads/main:'), fetch);
  assert.ok(!fetch.includes('+refs/heads/task/7:'), fetch);
  const wrongBranch = await w.gh(['api', `repos/${REPO}/branches/main`]);
  assert.equal(wrongBranch.code, 1);
  assert.match(wrongBranch.stderr, /HTTP 404/);
  const wrongRules = await w.gh(['api', '--paginate', `repos/${REPO}/rules/branches/main`]);
  assert.deepEqual(JSON.parse(wrongRules.stdout), []);
  const wrongCompare = await w.gh(['api', `repos/${REPO}/compare/${CARE_HEAD}...main`]);
  assert.equal(wrongCompare.code, 1);
  const view: PrView = {
    url: upper,
    number: 3,
    state: 'OPEN',
    headRefOid: CARE_HEAD,
    headRefName: 'Task/7',
    headRepository: 'O/R',
    isCrossRepository: false,
    mergedAt: null,
    closes: [7],
  };
  assert.equal(mergedIdentity(view, CARE_FACTS, CARE_HEAD, 3), null);
  assert.equal(mergedIdentity(view, CARE_FACTS, null, null), null);
});
