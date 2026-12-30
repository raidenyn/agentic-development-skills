import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boardState,
  competing,
  type FakeBoardState,
  type FakePr,
  fakeGitHub,
} from '../../../tests/support/conductor/fake-github.mts';
import { fakeCaller, fakeKeyStore } from '../../../tests/support/conductor/fakes.mts';
import { readBoard } from './board.mts';
import type {
  CallResult,
  CareRead,
  Deps,
  PrRef,
  PullFacts,
  ThreadPullRequest,
  ThreadShow,
} from './conductor.types.mts';
import { readCare } from './pr.mts';
import { linkPull, taskPulls, upkeep, withCloses } from './pulls.mts';
import { stateKey } from './states.mts';

const BOARD = 'https://github.com/users/raidenyn-shadow/projects/1';
const REPO = 'o/r';
const BRANCH = 'feat/7-add-a-greet-function';
const HEAD = 'a'.repeat(40);
const OTHER_HEAD = 'b'.repeat(40);
const BASE_TIP = 'c'.repeat(40);
const PR_URL = `https://github.com/${REPO}/pull/9`;
const AGENT = 'agent-bot';
const README = ['<!-- project-conductor -->', '```text', 'conductor: server:env-1', '```'].join('\n');
const COVERED = `Head review: reviewer, clean, head ${HEAD}`;
const KEY = stateKey(REPO, 7);

const UPDATE = `api -X PUT repos/${REPO}/pulls/9/update-branch -f expected_head_sha=${HEAD}`;
const AUTO_OFF = `pr merge 9 --repo ${REPO} --disable-auto`;
const REVIEWER = `pr edit 9 --repo ${REPO} --add-reviewer o`;
const EDIT = `pr edit ${PR_URL} --body-file -`;

function pr(over: Partial<FakePr> = {}): FakePr {
  return {
    number: 9,
    state: 'OPEN',
    headRefName: BRANCH,
    headRepository: REPO,
    isCrossRepository: false,
    body: COVERED,
    url: PR_URL,
    author: { login: AGENT },
    authorAssociation: 'MEMBER',
    mergedAt: null,
    closes: true,
    headRefOid: HEAD,
    reviewDecision: 'APPROVED',
    reviewRequests: [{ login: 'o' }],
    ...over,
  };
}

interface World {
  s: FakeBoardState;
  gh: ReturnType<typeof fakeGitHub>;
  deps: Deps;
  store: ReturnType<typeof fakeKeyStore>;
  facts: PullFacts;
}

/** An item in progress, assigned to the agent, whose pull request is covered, green, approved and up to date. */
async function world(over: Partial<FakePr> = {}, runPhase = 'care', wrap = (gh: Deps['gh']) => gh): Promise<World> {
  const s = boardState({ readme: README });
  s.repo = { ...s.repo, nameWithOwner: REPO, owner: 'o' };
  s.item.issue.number = 7;
  s.item.issue.assignees = [AGENT];
  s.item.fields.status = { name: 'In progress', updatedAt: '2026-12-13T05:00:00Z' };
  s.item.fields.attempt = { number: 1 };
  s.item.fields.runPhase = { name: runPhase, updatedAt: '2026-12-13T05:00:00Z' };
  s.heads = { main: BASE_TIP, [BRANCH]: HEAD };
  s.prs = [pr(over)];
  s.branchProtection.main = ['test'];
  s.checks[9] = [{ name: 'test', state: 'SUCCESS', bucket: 'pass', link: 'l', completedAt: '2026-12-13T05:00:00Z' }];
  s.compare.main = { aheadBy: 0, files: [], commits: [] };
  const gh = fakeGitHub(s);
  const deps: Deps = {
    gh: wrap(gh),
    git: fakeCaller([]),
    t3: fakeCaller([]),
    readDir: async () => [],
    readFile: async (path) => (path === '/t3/userdata/environment-id' ? 'env-1\n' : ''),
    now: () => new Date('2026-12-13T07:00:00Z'),
    nonce: () => 'nonce-1',
    open: async () => {
      throw new Error('no secret file');
    },
    uid: 0,
    t3Home: '/t3',
    templatesDir: '',
  };
  const { projectId, fields } = await readBoard(gh, BOARD);
  const facts: PullFacts = {
    board: BOARD,
    projectId,
    fields,
    runPhase,
    repo: REPO,
    issue: 7,
    attempt: 1,
    agent: AGENT,
    branch: BRANCH,
    defaultBranch: 'main',
    project: '/work/r',
  };
  return { s, gh, deps, store: fakeKeyStore(), facts };
}

const behind = (s: FakeBoardState): void => {
  s.compare.main = { aheadBy: 1, files: [], commits: [{ sha: BASE_TIP }] };
};

async function careOf(w: World): Promise<CareRead> {
  const read = await readCare(w.deps, { facts: w.facts, url: PR_URL, runId: 'test' });
  assert.equal(read.state, 'open');
  return read as CareRead;
}

/** One tick's upkeep: the tick's own read, then what another writer does, then the writes. */
async function tick(w: World, opts: { idle?: boolean; meanwhile?: (s: FakeBoardState) => void } = {}) {
  const read = await careOf(w);
  opts.meanwhile?.(w.s);
  return upkeep(w.deps, w.store, w.facts, read, opts.idle ?? true);
}

const refOf = (over: Partial<PrRef> = {}): PrRef => ({
  number: 9,
  url: PR_URL,
  headRefOid: HEAD,
  state: 'OPEN',
  headRefName: BRANCH,
  headRepository: REPO,
  isCrossRepository: false,
  closes: [],
  mergedAt: null,
  ...over,
});

const threadWith = (pullRequests: ThreadPullRequest[]): ThreadShow => ({ id: 'thread-7', pullRequests }) as ThreadShow;

// ---- withCloses ----

test('withCloses appends the line and keeps the rest byte for byte', () => {
  assert.equal(withCloses('Text', 'o/r', 7), 'Text\n\nCloses #7');
  assert.equal(withCloses('Text\n', 'o/r', 7), 'Text\n\n\nCloses #7');
  assert.equal(withCloses('One\r\nTwo', 'o/r', 7), 'One\r\nTwo\r\n\r\nCloses #7');
  assert.equal(withCloses('', 'o/r', 7), 'Closes #7');
});

test('withCloses gives null when a line already names the issue', () => {
  for (const line of [
    'Closes #7',
    'fixes #7',
    'Resolves o/r#7',
    'closed: #7',
    'Closes https://github.com/o/r/issues/7',
  ]) {
    assert.equal(withCloses(`Text\n\n${line}\nMore`, 'o/r', 7), null, line);
    assert.equal(withCloses(`Text\r\n${line}\r\nMore`, 'o/r', 7), null, `${line} with CRLF`);
  }
});

test('withCloses does not take another issue or repository for the task', () => {
  for (const line of ['Closes #77', 'Resolves other/repo#7', 'Closes #1', 'See #7', 'This closes #7 later']) {
    assert.equal(withCloses(line, 'o/r', 7), `${line}\n\nCloses #7`, line);
  }
});

// ---- taskPulls ----

test('Second pull request of the thread', async () => {
  const w = await world();
  const url = `https://github.com/${REPO}/pull/10`;
  w.s.prs.push(pr({ number: 10, url, headRefName: 'docs/more', closes: false }));
  const pulls = await taskPulls(w.deps, w.facts, threadWith([{ number: 10, url, state: 'open' }]));
  assert.deepEqual(
    pulls.map((p) => [p.number, p.closes]),
    [
      [9, [7]],
      [10, []],
    ],
  );
});

test('the pull request of the branch is listed though it closes no issue, and once', async () => {
  const w = await world({ closes: false });
  const pulls = await taskPulls(w.deps, w.facts, threadWith([{ number: 9, url: PR_URL, state: 'open' }]));
  assert.deepEqual(
    pulls.map((p) => p.number),
    [9],
  );
  assert.equal((await taskPulls(w.deps, w.facts, null)).length, 1);
});

test('Pull request of another repository', async () => {
  const w = await world({ isCrossRepository: true, headRepository: 'fork/r' });
  const fork = `https://github.com/${REPO}/pull/10`;
  w.s.prs.push(pr({ number: 10, url: fork, isCrossRepository: true, headRepository: 'fork/r' }));
  const pulls = await taskPulls(
    w.deps,
    w.facts,
    threadWith([
      { number: 5, url: 'https://github.com/other/repo/pull/5', state: 'open' },
      { number: 10, url: fork, state: 'open' },
      { number: 11, url: null, state: 'open' },
    ]),
  );
  assert.deepEqual(pulls, []);
  assert.ok(!w.gh.calls.some((line) => line.includes('other/repo')));
});

test('a merged pull request of the thread is left out', async () => {
  const w = await world({ state: 'MERGED' });
  assert.deepEqual(await taskPulls(w.deps, w.facts, threadWith([{ number: 9, url: PR_URL, state: 'merged' }])), []);
  assert.deepEqual(await taskPulls(w.deps, w.facts, threadWith([{ number: 9, url: PR_URL, state: 'open' }])), []);
});

// ---- linkPull ----

test('Description without the issue', async () => {
  const w = await world({ body: 'Text', closes: false });
  assert.equal(await linkPull(w.deps, w.facts, refOf()), 'edited');
  assert.deepEqual(w.gh.writes(), [EDIT]);
  assert.equal(w.s.prs[0]!.body, 'Text\n\nCloses #7');
});

test('the description is read again right before the edit, after every other check', async () => {
  const w = await world({ body: 'Text', closes: false });
  await linkPull(w.deps, w.facts, refOf());
  const edit = w.gh.calls.indexOf(EDIT);
  assert.match(w.gh.calls[edit - 1]!, /^pr view .*\bbody\b/);
});

test('a linked pull request is not read or edited', async () => {
  const w = await world();
  const before = w.gh.calls.length;
  assert.equal(await linkPull(w.deps, w.facts, refOf({ closes: [7] })), 'linked');
  assert.equal(w.gh.calls.length, before);
});

test('Link does not appear', async () => {
  const w = await world({ body: 'Text', closes: false, baseRefName: 'release' });
  assert.equal(await linkPull(w.deps, w.facts, refOf()), 'no-link');
  assert.equal(await linkPull(w.deps, w.facts, refOf()), 'no-link');
  assert.deepEqual(w.gh.writes(), [EDIT]);
});

test('a description or a head that changed before the edit is changed, with no write', async () => {
  for (const change of [
    (s: FakeBoardState) => (s.prs[0]!.body = 'Other text'),
    (s: FakeBoardState) => (s.prs[0]!.headRefOid = OTHER_HEAD),
    (s: FakeBoardState) => (s.prs[0]!.state = 'MERGED'),
  ]) {
    const w = await world({ body: 'Text', closes: false });
    let views = 0;
    competing(w.s, 'pr-view', (s) => {
      if (++views === 2) change(s);
    });
    assert.equal(await linkPull(w.deps, w.facts, refOf()), 'changed');
    assert.deepEqual(w.gh.writes(), []);
  }
});

test('a claim that changed before the edit is changed, with no write', async () => {
  const w = await world({ body: 'Text', closes: false });
  competing(w.s, 'pr-view', (s) => {
    s.item.issue.assignees = ['o'];
  });
  assert.equal(await linkPull(w.deps, w.facts, refOf()), 'changed');
  assert.deepEqual(w.gh.writes(), []);
});

test('an edit that fails throws', async () => {
  const failing =
    (gh: Deps['gh']): Deps['gh'] =>
    async (args, opts) =>
      args.includes('--body-file') ? { code: 1, stdout: '', stderr: 'HTTP 500', timedOut: false } : gh(args, opts);
  const w = await world({ body: 'Text', closes: false }, 'care', failing);
  await assert.rejects(linkPull(w.deps, w.facts, refOf()), /gh pr edit: exit 1/);
});

// ---- upkeep ----

test('a pull request that needs nothing gets no write and no fresh read', async () => {
  const w = await world();
  const read = await careOf(w);
  const before = w.gh.calls.length;
  assert.deepEqual(await upkeep(w.deps, w.store, w.facts, read, true), { made: [], failed: [] });
  assert.equal(w.gh.calls.length, before);
});

test('Behind and ready', async () => {
  const w = await world();
  behind(w.s);
  assert.deepEqual(await tick(w), { made: ['update'], failed: [] });
  assert.deepEqual(await tick(w), { made: [], failed: [] });
  assert.deepEqual(w.gh.writes(), [UPDATE]);
  w.s.compare.main!.commits = [{ sha: 'd'.repeat(40) }];
  assert.deepEqual(await tick(w), { made: ['update'], failed: [] });
});

const notReady: [string, (w: World) => void, boolean?][] = [
  ['Behind without an approval', (w) => (w.s.prs[0]!.reviewDecision = 'REVIEW_REQUIRED')],
  [
    'Behind with an open review comment',
    (w) => {
      w.s.permissions.o = 'admin';
      w.s.prComments[9] = [
        { id: 1, html_url: `${PR_URL}#c1`, body: 'Why?', user: { login: 'o' }, created_at: '2026-12-13T06:00:00Z' },
      ];
    },
  ],
  ['Behind and a draft', (w) => (w.s.prs[0]!.isDraft = true)],
  ['Behind and blocked', (w) => (w.s.prs[0]!.mergeStateStatus = 'BLOCKED')],
  ['Behind and dirty', (w) => (w.s.prs[0]!.mergeStateStatus = 'DIRTY')],
  ['Behind and conflicting', (w) => (w.s.prs[0]!.mergeable = 'CONFLICTING')],
  ['Behind and uncovered', (w) => (w.s.prs[0]!.body = '')],
  ['Behind and a check pending', (w) => (w.s.checks[9]![0]!.bucket = 'pending')],
  ['Behind and a check failed', (w) => (w.s.checks[9]![0]!.bucket = 'fail')],
  ['Behind and the thread busy', () => {}, false],
];
for (const [name, change, idle] of notReady) {
  test(`${name}: the branch is not updated`, async () => {
    const w = await world();
    behind(w.s);
    change(w);
    await tick(w, { idle: idle ?? true });
    assert.ok(!w.gh.writes().includes(UPDATE));
  });
  if (idle === undefined) {
    test(`${name} on the fresh read only: the branch is not updated`, async () => {
      const w = await world();
      behind(w.s);
      await tick(w, { meanwhile: () => change(w) });
      assert.ok(!w.gh.writes().includes(UPDATE));
      assert.equal(w.store.values.size, 0);
    });
  }
}

test('Armed for an uncovered head', async () => {
  const w = await world({ body: '', autoMergeRequest: { enabledAt: 'x' } });
  assert.deepEqual(await tick(w, { idle: false }), { made: ['auto-off'], failed: [] });
  assert.deepEqual(w.gh.writes(), [AUTO_OFF]);
});

test('auto-merge that stays on after two tries is a failure', async () => {
  const w = await world({ body: '', autoMergeRequest: { enabledAt: 'x' } });
  competing(w.s, 'pr-view', (s) => (s.prs[0]!.autoMergeRequest = { enabledAt: 'x' }));
  const got = await tick(w);
  assert.deepEqual(got.failed, ['auto-off: auto-merge is still on after two tries']);
  assert.deepEqual(w.gh.writes(), [AUTO_OFF, AUTO_OFF]);
});

test('a head covered since the read keeps auto-merge on', async () => {
  const w = await world({ body: '', autoMergeRequest: { enabledAt: 'x' } });
  await tick(w, { meanwhile: (s) => (s.prs[0]!.body = COVERED) });
  assert.deepEqual(w.gh.writes(), []);
});

test('a reviewer is requested once', async () => {
  const w = await world({ reviewRequests: [] });
  assert.deepEqual(await tick(w, { idle: false }), { made: ['reviewer'], failed: [] });
  w.s.prs[0]!.reviewRequests = [];
  assert.deepEqual(await tick(w), { made: [], failed: [] });
  assert.deepEqual(w.gh.writes(), [REVIEWER]);
});

test('no reviewer is requested for a draft or after a review', async () => {
  const draft = await world({ reviewRequests: [], isDraft: true });
  await tick(draft);
  assert.deepEqual(draft.gh.writes(), []);
  const reviewed = await world({ reviewRequests: [] });
  reviewed.s.reviews[9] = [{ id: 1, user: { login: 'o' }, state: 'APPROVED', body: '', submitted_at: 'x' }];
  await tick(reviewed);
  assert.deepEqual(reviewed.gh.writes(), []);
});

test('Owner is the author', async () => {
  const w = await world({ reviewRequests: [], author: { login: 'o' } });
  behind(w.s);
  const first = await tick(w);
  assert.equal(first.failed.length, 1);
  assert.match(first.failed[0]!, /^reviewer: gh pr edit: exit 1/);
  assert.deepEqual(first.made, ['update']);
  assert.deepEqual((await tick(w)).failed, []);
});

test('Reviewer request fails while the thread is busy', async () => {
  const w = await world({ reviewRequests: [], author: { login: 'o' } });
  await tick(w, { idle: false });
  await tick(w, { idle: false });
  await tick(w);
  assert.deepEqual(w.gh.writes(), [REVIEWER]);
});

test('a once-only write is recorded before it is made, so a crash does not repeat it', async () => {
  const seen: unknown[] = [];
  let w: World;
  const crashing =
    (gh: Deps['gh']): Deps['gh'] =>
    async (args, opts): Promise<CallResult> => {
      if (!args.includes('--add-reviewer') && !args.some((a) => a.includes('update-branch'))) return gh(args, opts);
      seen.push((w.store.values.get(KEY) as { tried: string[] }).tried.at(-1));
      throw new Error('the server stopped');
    };
  w = await world({ reviewRequests: [] }, 'care', crashing);
  behind(w.s);
  await tick(w);
  await tick(w);
  assert.deepEqual(seen, ['reviewer 9', `update ${HEAD} ${BASE_TIP}`]);
});

test('a store that fails makes no once-only write', async () => {
  const w = await world({ reviewRequests: [] });
  const read = await careOf(w);
  const store = { ...w.store, update: async () => ({ failed: 'disk full' }) };
  const got = await upkeep(w.deps, store, w.facts, read, true);
  assert.deepEqual(got, { made: [], failed: ['reviewer: disk full'] });
  assert.deepEqual(w.gh.writes(), []);
});

test('Pull request becomes ready', async () => {
  for (const [phase, draft, want] of [
    ['implement', false, 'care'],
    ['plan', false, 'care'],
    ['plan', true, 'implement'],
  ] as const) {
    const w = await world({ isDraft: draft }, phase);
    assert.deepEqual(await tick(w), { made: [`phase ${want}`], failed: [] });
    assert.equal(w.s.item.fields.runPhase?.name, want);
  }
});

test('Run phase stays when it fits the pull request', async () => {
  for (const [phase, draft] of [
    ['care', false],
    ['care', true],
    ['implement', true],
  ] as const) {
    const w = await world({ isDraft: draft }, phase);
    await tick(w);
    assert.deepEqual(w.gh.writes(), []);
  }
});

test('Run phase that another writer changed is not written', async () => {
  const w = await world({}, 'implement');
  await tick(w, { meanwhile: (s) => (s.item.fields.runPhase = { name: 'care', updatedAt: 'x' }) });
  assert.deepEqual(w.gh.writes(), []);
});

test('a board that lacks a run field fails the phase write only', async () => {
  const w = await world({}, 'implement');
  w.facts = { ...w.facts, fields: { gap: 'no Run phase field' } };
  assert.deepEqual(await tick(w), { made: [], failed: ['phase care: no Run phase field'] });
});

const writes: [string, () => Promise<World>][] = [
  [
    'update',
    async () => {
      const w = await world();
      behind(w.s);
      return w;
    },
  ],
  ['auto-off', () => world({ body: '', autoMergeRequest: { enabledAt: 'x' } })],
  ['reviewer', () => world({ reviewRequests: [] })],
  ['phase care', () => world({}, 'implement')],
];
const rivals: [string, (s: FakeBoardState) => void][] = [
  ['head', (s) => (s.prs[0]!.headRefOid = OTHER_HEAD)],
  ['state', (s) => (s.prs[0]!.state = 'CLOSED')],
  ['assignee', (s) => (s.item.issue.assignees = ['o'])],
  ['Status', (s) => (s.item.fields.status = { name: 'Ready', updatedAt: 'x' })],
  ['Attempt', (s) => (s.item.fields.attempt = { number: 2 })],
  ['conductor', (s) => (s.readme = README.replace('env-1', 'env-2'))],
];
for (const [write, make] of writes) {
  for (const [what, change] of rivals) {
    test(`${write} is refused when the ${what} changed after the tick's read`, async () => {
      const w = await make();
      const got = await tick(w, { meanwhile: (s) => void competing(s, 'pr-view', change) });
      assert.deepEqual(got, { made: [], failed: [] });
      assert.deepEqual(w.gh.writes(), []);
      assert.equal(w.store.values.size, 0);
    });
  }
}
