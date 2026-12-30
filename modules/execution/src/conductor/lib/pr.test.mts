import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boardState,
  type FakeBoardState,
  type FakePr,
  fakeGitHub,
} from '../../../tests/support/conductor/fake-github.mts';
import { fakeCaller } from '../../../tests/support/conductor/fakes.mts';
import type { ClaimFacts, Deps } from './conductor.types.mts';
import { readCare } from './pr.mts';

const REPO = 'o/r';
const BRANCH = 'task/7';
const FACTS = { repo: REPO, branch: BRANCH, issue: 7 };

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
    readDir: async () => [],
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
