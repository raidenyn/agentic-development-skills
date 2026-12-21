import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  boardState,
  type FakeBoardState,
  type FakePr,
  fakeGitHub,
  issueKey,
} from '../../../tests/support/conductor/fake-github.mts';
import { fakeCaller, fakeClock, fakeKeyStore } from '../../../tests/support/conductor/fakes.mts';
import { careWrite } from './care-writes.mts';
import { recordKey } from './run-record.mts';
import type {
  CallResult,
  CareRead,
  CareWrite,
  ClaimFacts,
  Deps,
  Done,
  FieldIds,
  Io,
  RunRecord,
  Transition,
} from './conductor.types.mts';

const READY = '2026-12-13T04:19:46Z';
const CLOCK = '2026-12-13T07:00:00.000Z';
const AGENT = 'agent-bot';
const REPO = 'o/r';
const BRANCH = 'feat/7-add-a-greet-function';
const HEAD = 'a'.repeat(40);
const OTHER_HEAD = 'b'.repeat(40);
const BASE_TIP = 'c'.repeat(40);
const PR_URL = `https://github.com/${REPO}/pull/9`;
const RUN_ID = 'run-1';
const BODY = '<!-- task: o/rfc/7 -->\nGoal: greet.';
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
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

const done = (...ts: Transition[]): Done[] => ts.map((t) => (t === 'run-thread' ? { t, value: 'thread-1' } : { t }));
const CARING = done('assign', 'status', 'attempt', 'phase', 'branch', 'run-thread', 'phase-implement', 'phase-care');
const CARE_RESTART = done('assign', 'status', 'attempt', 'phase', 'branch', 'run-thread', 'phase-care');

const WRITES: CareWrite[] = ['update', 'arm', 'auto-off', 'reviewer'];
const LINES: Record<CareWrite, string> = {
  update: `api -X PUT repos/${REPO}/pulls/9/update-branch -f expected_head_sha=${HEAD}`,
  arm: `pr merge 9 --repo ${REPO} --auto --squash --match-head-commit ${HEAD}`,
  'auto-off': `pr merge 9 --repo ${REPO} --disable-auto`,
  reviewer: `pr edit 9 --repo ${REPO} --add-reviewer o`,
};

function pr(over: Partial<FakePr> = {}): FakePr {
  return {
    number: 9,
    state: 'OPEN',
    headRefName: BRANCH,
    headRepository: REPO,
    isCrossRepository: false,
    body: '',
    url: PR_URL,
    author: { login: AGENT },
    authorAssociation: 'MEMBER',
    mergedAt: null,
    closes: true,
    headRefOid: HEAD,
    autoMergeRequest: null,
    ...over,
  };
}

function board(): FakeBoardState {
  const s = boardState({ readme: README });
  s.repo = { ...s.repo, nameWithOwner: REPO, owner: 'o' };
  s.item.issue.number = 7;
  s.item.issue.body = BODY;
  s.item.fields.status = { name: 'In progress', updatedAt: '2026-12-13T05:00:00Z' };
  s.item.fields.attempt = { number: 1 };
  s.item.fields.runPhase = { name: 'care', updatedAt: '2026-12-13T05:00:00Z' };
  s.item.fields.runThread = { text: 'thread-1' };
  s.item.issue.assignees = [AGENT];
  s.item.issue.linkedBranches = [BRANCH];
  s.heads[BRANCH] = HEAD;
  s.prs = [pr()];
  return s;
}

function factsOf(s: FakeBoardState): ClaimFacts {
  return {
    itemId: s.item.id,
    issueId: s.item.issue.id,
    projectId: s.projectId,
    repo: s.repo.nameWithOwner,
    owner: s.repo.owner,
    issue: s.item.issue.number,
    attempt: 1,
    agent: AGENT,
    defaultBranch: 'main',
    branch: BRANCH,
    launchKey: 'o/r#7 attempt 1',
    project: '/work/r',
    fields: {} as FieldIds,
    revision: { bodySha256: sha256(s.item.issue.body), lastEditId: null },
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

function read(over: Partial<CareRead> = {}): CareRead {
  return {
    state: 'open',
    number: 9,
    url: PR_URL,
    head: HEAD,
    baseTip: BASE_TIP,
    behindBy: 0,
    draft: false,
    mergeable: 'MERGEABLE',
    mergeState: 'CLEAN',
    review: 'APPROVED',
    autoMerge: false,
    covered: true,
    reviewerAsked: true,
    required: ['test'],
    checks: [],
    remarks: [],
    ...over,
  };
}

const BASE_RECORD: RunRecord = {
  board: 'https://github.com/orgs/o/projects/1',
  repo: REPO,
  issue: 7,
  attempt: 1,
  launchKey: 'o/r#7 attempt 1',
  acquired: [],
  isRestart: false,
  claim: 'complete',
};

function depsOn(s: FakeBoardState): Deps {
  return {
    gh: fakeGitHub(s),
    git: fakeCaller([]),
    t3: fakeCaller([]),
    readFile: async (path) => {
      if (path === '/t3/userdata/environment-id') return 'env-1\n';
      return '';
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

async function ioWith(record?: Partial<RunRecord>): Promise<Io> {
  const store = fakeKeyStore();
  if (record !== undefined) await store.put(recordKey(RUN_ID), { ...BASE_RECORD, ...record });
  return { store, runs: async () => [] };
}

/** The read and state each write's condition needs. */
function setUp(s: FakeBoardState, write: CareWrite): CareRead {
  switch (write) {
    case 'update':
      s.compare.main = { aheadBy: 1, files: [] };
      s.prs[0]!.reviewDecision = 'APPROVED';
      return read({ behindBy: 1 });
    case 'arm':
      s.prs[0]!.autoMergeRequest = null;
      return read({ autoMerge: false });
    case 'auto-off':
      s.prs[0]!.autoMergeRequest = { enabledAt: '2026-12-13T08:00:00Z' };
      return read({ autoMerge: true, covered: false });
    case 'reviewer':
      return read({ reviewerAsked: false });
  }
}

async function runWrite(
  write: CareWrite,
  input: {
    record?: Partial<RunRecord>;
    change?: (s: FakeBoardState) => void;
    read?: Partial<CareRead>;
    done?: Done[];
    gh?: (state: FakeBoardState, base: Deps['gh']) => Deps['gh'];
  } = {},
): Promise<{
  outcome: Awaited<ReturnType<typeof careWrite>>;
  gh: ReturnType<typeof fakeGitHub>;
  state: FakeBoardState;
}> {
  const s = board();
  const needed = setUp(s, write);
  input.change?.(s);
  const base = depsOn(s);
  const gh = input.gh === undefined ? base.gh : input.gh(s, base.gh);
  const deps: Deps = { ...base, gh };
  const io = await ioWith(input.record);
  const outcome = await careWrite(deps, io, {
    write,
    facts: factsOf(s),
    done: input.done ?? CARING,
    runId: RUN_ID,
    seen: null,
    read: { ...needed, ...input.read },
  });
  return { outcome, gh: gh as ReturnType<typeof fakeGitHub>, state: s };
}

const fail422 = (stderr = 'gh: Head branch was modified. (HTTP 422)'): CallResult => ({
  code: 1,
  stdout: '',
  stderr,
  timedOut: false,
});

for (const write of WRITES) {
  test(`${write}: the write is made with the exact arguments`, async () => {
    const { outcome, gh } = await runWrite(write);
    assert.deepEqual(outcome, { kind: 'done' });
    assert.deepEqual(gh.writes(), [LINES[write]]);
  });

  test(`${write}: a moved head gives changed and no write`, async () => {
    const { outcome, gh } = await runWrite(write, { change: (s) => (s.prs[0]!.headRefOid = OTHER_HEAD) });
    assert.deepEqual(outcome, { kind: 'changed' });
    assert.deepEqual(gh.writes(), []);
  });

  test(`${write}: an unassigned agent gives fail and no write`, async () => {
    const { outcome, gh } = await runWrite(write, { change: (s) => (s.item.issue.assignees = []) });
    assert.deepEqual(outcome, { kind: 'fail', reason: `assignees is [], expected ["${AGENT}"]` });
    assert.deepEqual(gh.writes(), []);
  });

  test(`${write}: blocked gives hold and no write`, async () => {
    const { outcome, gh } = await runWrite(write, { change: (s) => (s.item.issue.labels = ['blocked']) });
    assert.deepEqual(outcome, { kind: 'hold' });
    assert.deepEqual(gh.writes(), []);
  });

  test(`${write}: a takeover gives taken-over and no write`, async () => {
    const { outcome, gh } = await runWrite(write, { record: { takeover: true } });
    assert.deepEqual(outcome, { kind: 'taken-over' });
    assert.deepEqual(gh.writes(), []);
  });

  test(`${write}: a renamed board gives fail and no write`, async () => {
    const { outcome, gh } = await runWrite(write, {
      change: (s) => (s.readme = README.replace('server:env-1', 'server:env-2')),
    });
    assert.deepEqual(outcome, { kind: 'fail', reason: 'the board names another conductor: server:env-2' });
    assert.deepEqual(gh.writes(), []);
  });
}

test('a takeover comment stops a care write with taken-over and no write', async () => {
  const { outcome, gh } = await runWrite('update', {
    change: (s) => {
      s.issueComments[issueKey(REPO, 7)] = [
        {
          id: 501,
          author: AGENT,
          body: `Taken over by the owner.\nAttempt: 1.\nRun: ${RUN_ID}.`,
          createdAt: CLOCK,
        },
      ];
    },
  });
  assert.deepEqual(outcome, { kind: 'taken-over' });
  assert.deepEqual(gh.writes(), []);
});

test('an update whose fresh read changes the review decision or merge state is changed with no write', async () => {
  for (const change of [
    (s: FakeBoardState) => {
      s.prs[0]!.reviewDecision = 'CHANGES_REQUESTED';
    },
    (s: FakeBoardState) => {
      s.prs[0]!.mergeStateStatus = 'DIRTY';
    },
  ]) {
    const { outcome, gh } = await runWrite('update', { change });
    assert.deepEqual(outcome, { kind: 'changed' });
    assert.deepEqual(gh.writes(), []);
  }
});

test('update answered 422 with a moved head is changed', async () => {
  const { outcome } = await runWrite('update', {
    gh: (s, base) => async (args, opts) => {
      if (args[0] === 'api' && args[1] === '-X' && args[2] === 'PUT' && args[3]?.includes('/update-branch')) {
        s.prs[0]!.headRefOid = OTHER_HEAD;
        return fail422();
      }
      return base(args, opts);
    },
  });
  assert.deepEqual(outcome, { kind: 'changed' });
});

test('update answered 422 with the same head is refused', async () => {
  const { outcome } = await runWrite('update', {
    gh: (_s, base) => async (args, opts) =>
      args[0] === 'api' && args[1] === '-X' && args[2] === 'PUT' && args[3]?.includes('/update-branch')
        ? fail422()
        : base(args, opts),
  });
  assert.equal(outcome.kind, 'refused');
  assert.match(outcome.kind === 'refused' ? outcome.reason : '', /HTTP 422/);
});

test('a refused write redacts a secret from the reason', async () => {
  const { outcome } = await runWrite('update', {
    gh: (_s, base) => async (args, opts) =>
      args[0] === 'api' && args[1] === '-X' && args[2] === 'PUT' && args[3]?.includes('/update-branch')
        ? fail422('gh: Server Error Authorization: Bearer ghp_supersecret123 (HTTP 500)')
        : base(args, opts),
  });
  assert.equal(outcome.kind, 'refused');
  const reason = outcome.kind === 'refused' ? outcome.reason : '';
  assert.ok(reason.includes('[redacted]'), reason);
  assert.ok(!reason.includes('ghp_supersecret123'), reason);
});

test('arming that exits 0 and reads back off is refused', async () => {
  let views = 0;
  const { outcome } = await runWrite('arm', {
    change: (s) => {
      s.hooks = {
        'pr-view': (st) => {
          if (++views === 2) st.prs[0]!.autoMergeRequest = null;
        },
      };
    },
  });
  assert.equal(outcome.kind, 'refused');
});

test('a merged read back of arm is done', async () => {
  let views = 0;
  const { outcome } = await runWrite('arm', {
    change: (s) => {
      s.hooks = {
        'pr-view': (st) => {
          if (++views !== 2) return;
          st.prs[0]!.state = 'MERGED';
          st.prs[0]!.mergedAt = CLOCK;
          st.prs[0]!.autoMergeRequest = null;
        },
      };
    },
  });
  assert.deepEqual(outcome, { kind: 'done' });
});

test('arming whose call fails but reads back on is done', async () => {
  const { outcome } = await runWrite('arm', {
    change: (s) => {
      let views = 0;
      s.hooks = {
        'pr-view': (st) => {
          if (++views === 2) st.prs[0]!.autoMergeRequest = { enabledAt: CLOCK };
        },
      };
    },
    gh: (_s, base) => async (args, opts) =>
      args[0] === 'pr' && args[1] === 'merge'
        ? { code: 1, stdout: '', stderr: 'gh: refused once', timedOut: false }
        : base(args, opts),
  });
  assert.deepEqual(outcome, { kind: 'done' });
});

test('Owner cannot be requested', async () => {
  const { outcome } = await runWrite('reviewer', {
    change: (s) => {
      s.prs[0]!.author = { login: 'o' };
    },
  });
  assert.equal(outcome.kind, 'refused');
});

test('Auto-merge stays on after exactly two calls', async () => {
  const { outcome, gh } = await runWrite('auto-off', {
    change: (s) => {
      s.hooks = {
        'pr-view': (st) => {
          st.prs[0]!.autoMergeRequest = { enabledAt: CLOCK };
        },
      };
    },
  });
  assert.equal(outcome.kind, 'refused');
  assert.equal(gh.writes().filter((line) => line === LINES['auto-off']).length, 2);
});

test('the merge method falls back from squash to merge to rebase by what the repository allows', async () => {
  for (const [allows, method] of [
    [{ allowSquashMerge: false, allowMergeCommit: true, allowRebaseMerge: true }, 'merge'],
    [{ allowSquashMerge: false, allowMergeCommit: false, allowRebaseMerge: true }, 'rebase'],
  ] as const) {
    const { outcome, gh } = await runWrite('arm', {
      change: (s) => {
        Object.assign(s.repo, allows);
      },
    });
    assert.deepEqual(outcome, { kind: 'done' });
    assert.deepEqual(gh.writes(), [`pr merge 9 --repo ${REPO} --auto --${method} --match-head-commit ${HEAD}`]);
  }
});

test('a care write whose guard finds the pull request merged takes the merged route', async () => {
  const { outcome, gh } = await runWrite('update', {
    change: (s) => {
      s.item.issue.state = 'CLOSED';
      s.item.issue.closedAt = CLOCK;
      s.prs[0]!.state = 'MERGED';
      s.prs[0]!.mergedAt = CLOCK;
    },
  });
  assert.deepEqual(outcome, { kind: 'merged', url: PR_URL, number: 9 });
  assert.deepEqual(gh.writes(), []);
});

test('a care write of a run restarted in care whose pull request merged and closed the issue gives merged', async () => {
  const { outcome, gh } = await runWrite('update', {
    done: CARE_RESTART,
    change: (s) => {
      s.item.issue.state = 'CLOSED';
      s.item.issue.closedAt = CLOCK;
      s.prs[0]!.state = 'MERGED';
      s.prs[0]!.mergedAt = CLOCK;
    },
  });
  assert.deepEqual(outcome, { kind: 'merged', url: PR_URL, number: 9 });
  assert.deepEqual(gh.writes(), []);
});

test('a reviewer write whose fresh read shows the reviewer already asked is changed with no write', async () => {
  const { outcome, gh } = await runWrite('reviewer', {
    change: (s) => {
      s.prs[0]!.reviewRequests = [{ login: 'o' }];
    },
  });
  assert.deepEqual(outcome, { kind: 'changed' });
  assert.deepEqual(gh.writes(), []);
});
