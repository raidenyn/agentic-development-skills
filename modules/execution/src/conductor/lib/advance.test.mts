import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boardState,
  type FakeBoardState,
  type FakePr,
  fakeGitHub,
} from '../../../../../tests/support/conductor/fake-github.mts';
import { fakeCaller } from '../../../../../tests/support/conductor/fakes.mts';
import {
  checkImplementDone,
  checkPlanDone,
  issueState,
  mergedIdentity,
  VIEW_FIELDS,
  viewPullRequest,
} from './advance.mts';
import type { ClaimFacts, Deps, FieldIds, PrView } from './conductor.types.mts';

const BRANCH = 'feat/7-add-a-greet-function';
const HEAD = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const THREAD = 'thread-1';
const CHANGE_FILE = { filename: 'openspec/changes/add-greet/proposal.md', status: 'added' };

type Setup = { state: FakeBoardState; gh: ReturnType<typeof fakeGitHub>; facts: ClaimFacts; deps: Deps };

function setup(runPhase: string, over: Partial<FakeBoardState> = {}): Setup {
  const state = boardState({ heads: { main: 'sha-main', [BRANCH]: HEAD }, ...over });
  state.item.fields.attempt = { number: 1 };
  state.item.fields.runPhase = { name: runPhase };
  state.item.fields.runThread = { text: THREAD };
  state.compare[BRANCH] = { aheadBy: 2, files: [CHANGE_FILE] };
  const gh = fakeGitHub(state);
  const facts = {
    repo: state.repo.nameWithOwner,
    issue: state.item.issue.number,
    projectId: state.projectId,
    attempt: 1,
    branch: BRANCH,
    defaultBranch: 'main',
    fields: {} as FieldIds,
  } as ClaimFacts;
  return { state, gh, facts, deps: { gh } as unknown as Deps };
}

function pr(s: Setup, over: Partial<FakePr> = {}): FakePr {
  return {
    number: 12,
    state: 'OPEN',
    headRefName: BRANCH,
    headRepository: s.facts.repo,
    isCrossRepository: false,
    body: '',
    url: `https://github.com/${s.facts.repo}/pull/12`,
    author: { login: 'agent-bot' },
    authorAssociation: 'MEMBER',
    mergedAt: null,
    closes: true,
    headRefOid: HEAD,
    ...over,
  };
}

const plan = (s: Setup, head = HEAD, thread = THREAD) => checkPlanDone(s.deps, s.facts, [], thread, head);
const implement = (s: Setup, url: string, head = HEAD) => checkImplementDone(s.deps, s.facts, [], head, url);
const prUrl = (s: Setup, number = 12): string => `https://github.com/${s.facts.repo}/pull/${number}`;

test('a plan done passes with the one change folder', async () => {
  const s = setup('plan');
  assert.deepEqual(await plan(s), { ok: true, change: 'add-greet' });
});

test('a plan done is refused when the head moved', async () => {
  const s = setup('plan');
  s.state.heads[BRANCH] = OTHER;
  const out = await plan(s);
  assert.deepEqual(out, { ok: false, reason: 'the branch head is not the reported head' });
  assert.ok(!s.gh.calls.some((c) => c.includes('/compare/')));
});

test('a plan done is refused when the branch is gone (404)', async () => {
  const s = setup('plan');
  delete s.state.heads[BRANCH];
  assert.deepEqual(await plan(s), { ok: false, reason: `the branch ${BRANCH} is gone` });
});

test('a plan done is refused with two change folders', async () => {
  const s = setup('plan');
  const second = { filename: 'openspec/changes/other/proposal.md', status: 'added' };
  s.state.compare[BRANCH] = { aheadBy: 2, files: [CHANGE_FILE, second] };
  assert.deepEqual(await plan(s), { ok: false, reason: 'the branch adds 2 change folders, not one' });
});

test('a plan done is refused with no change folder', async () => {
  const s = setup('plan');
  s.state.compare[BRANCH] = { aheadBy: 1, files: [] };
  assert.deepEqual(await plan(s), { ok: false, reason: 'the branch adds 0 change folders, not one' });
});

test('a plan done is refused when the comparison lists 300 files, which may be cut', async () => {
  const s = setup('plan');
  const others = Array.from({ length: 299 }, (_, i) => ({ filename: `src/f${i}.ts`, status: 'added' }));
  s.state.compare[BRANCH] = { aheadBy: 1, files: [CHANGE_FILE, ...others] };
  assert.deepEqual(await plan(s), {
    ok: false,
    reason: 'the branch changes 300 files or more, so its change folders cannot be counted',
  });
});

test('a plan done is refused when Run thread is another thread', async () => {
  const s = setup('plan');
  assert.deepEqual(await plan(s, HEAD, 'thread-2'), { ok: false, reason: 'Run thread is not this thread' });
});

test('a plan done is refused when the board shows another attempt or phase', async () => {
  const attempt = setup('plan');
  attempt.state.item.fields.attempt = { number: 2 };
  assert.deepEqual(await plan(attempt), { ok: false, reason: 'Attempt is not 1' });
  const phase = setup('implement');
  assert.deepEqual(await plan(phase), { ok: false, reason: 'Run phase is not plan' });
});

test('an implement pullRequest that is no URL or names another repository stops without a gh call', async () => {
  const s = setup('implement');
  for (const value of ['not-a-url', 'https://github.com/x/y/pull/3']) {
    assert.deepEqual(await implement(s, value), {
      route: 'stop',
      reason: `not a pull request of ${s.facts.repo}: ${value}`,
    });
  }
  assert.deepEqual(s.gh.calls, []);
});

test('a repository name with a dot is no pattern: o/r.js is not o/rxjs', async () => {
  const s = setup('implement');
  s.facts.repo = 'o/r.js';
  const url = 'https://github.com/o/rxjs/pull/1';
  assert.deepEqual(await implement(s, url), { route: 'stop', reason: `not a pull request of o/r.js: ${url}` });
  assert.ok(!s.gh.calls.some((c) => c.startsWith('pr view')));
});

test('an open pull request with the reported head takes the open route', async () => {
  const s = setup('implement');
  s.state.prs = [pr(s)];
  const out = await implement(s, prUrl(s));
  assert.equal(out.route, 'open');
  assert.deepEqual((out as { pr: unknown }).pr, {
    number: 12,
    url: prUrl(s),
    state: 'OPEN',
    headRefName: BRANCH,
    headRepository: s.facts.repo,
    isCrossRepository: false,
    closes: [s.facts.issue],
    mergedAt: null,
  });
});

test('an open pull request with another head stops', async () => {
  const s = setup('implement');
  s.state.prs = [pr(s, { headRefOid: OTHER })];
  const out = await implement(s, prUrl(s));
  assert.equal(out.route, 'stop');
  assert.match((out as { reason: string }).reason, /head commit/);
});

test('an open pull request whose branch moved on the remote stops', async () => {
  const s = setup('implement');
  s.state.prs = [pr(s)];
  s.state.heads[BRANCH] = OTHER;
  assert.deepEqual(await implement(s, prUrl(s)), {
    route: 'stop',
    reason: 'the branch head is not the reported head',
  });
});

test('an open pull request stops when the board shows another phase', async () => {
  const s = setup('plan');
  s.state.prs = [pr(s)];
  assert.deepEqual(await implement(s, prUrl(s)), { route: 'stop', reason: 'Run phase is not implement' });
});

test('an open pull request that does not close the issue stops', async () => {
  const s = setup('implement');
  s.state.prs = [pr(s, { closes: false })];
  const out = await implement(s, prUrl(s));
  assert.equal(out.route, 'stop');
  assert.match((out as { reason: string }).reason, /does not close/);
});

test('a closed unmerged pull request stops', async () => {
  const s = setup('implement');
  s.state.prs = [pr(s, { state: 'CLOSED' })];
  assert.deepEqual(await implement(s, prUrl(s)), {
    route: 'stop',
    reason: 'the pull request was closed without merging',
  });
});

test('a merged pull request with the reported head takes the merged route with no board, graphql or ref read', async () => {
  const s = setup('implement');
  s.state.prs = [pr(s, { state: 'MERGED', mergedAt: '2026-12-13T06:00:00Z' })];
  delete s.state.heads[BRANCH];
  s.state.item.issue.state = 'CLOSED';
  const out = await implement(s, prUrl(s));
  assert.equal(out.route, 'merged');
  assert.equal((out as { pr: { number: number } }).pr.number, 12);
  assert.equal(s.gh.calls.length, 1);
  assert.ok(!s.gh.calls.some((c) => /^(project|api)/.test(c)));
});

test('a merged pull request with another headRefOid stops', async () => {
  const s = setup('implement');
  s.state.prs = [pr(s, { state: 'MERGED', headRefOid: OTHER })];
  const out = await implement(s, prUrl(s));
  assert.equal(out.route, 'stop');
  assert.match((out as { reason: string }).reason, /head commit/);
});

function view(over: Partial<PrView> = {}): PrView {
  return {
    url: 'https://github.com/o/r/pull/12',
    number: 12,
    state: 'MERGED',
    headRefOid: HEAD,
    headRefName: BRANCH,
    headRepository: 'o/r',
    isCrossRepository: false,
    mergedAt: '2026-12-13T06:00:00Z',
    closes: [7],
    ...over,
  };
}
const merged = { repo: 'o/r', issue: 7, branch: BRANCH } as ClaimFacts;

test('mergedIdentity holds for the right pull request, with or without a head', () => {
  assert.equal(mergedIdentity(view(), merged, HEAD, 12), null);
  assert.equal(mergedIdentity(view(), merged, null, 12), null);
  assert.equal(mergedIdentity(view(), merged, HEAD, null), null);
});

test('mergedIdentity names what differs', () => {
  assert.match(mergedIdentity(view(), merged, null, 13)!, /number/);
  assert.match(mergedIdentity(view({ headRepository: 'fork/r', isCrossRepository: true }), merged, HEAD, 12)!, /fork/);
  assert.match(mergedIdentity(view({ closes: [8] }), merged, HEAD, 12)!, /does not close/);
  assert.match(mergedIdentity(view({ headRefName: 'other' }), merged, HEAD, 12)!, /branch/);
  assert.match(mergedIdentity(view({ url: 'https://github.com/x/y/pull/12' }), merged, HEAD, 12)!, /repository/);
  assert.match(mergedIdentity(view({ headRefOid: OTHER }), merged, HEAD, 12)!, /head commit/);
});

test('issueState reads the state of the claimed issue', async () => {
  const s = setup('implement');
  s.state.item.issue.state = 'CLOSED';
  assert.equal(await issueState(s.gh, s.facts), 'CLOSED');
});

test('viewPullRequest asks for the fields and maps the closing references', async () => {
  const s = setup('implement');
  s.state.prs = [pr(s)];
  const got = await viewPullRequest(s.gh, prUrl(s), ['url', 'number', 'headRefOid', 'closingIssuesReferences']);
  assert.equal(got.number, 12);
  assert.equal(got.headRefOid, HEAD);
  assert.deepEqual(got.closes, [s.facts.issue]);
  assert.match(s.gh.calls[0]!, /^pr view \S+ --json url,number,headRefOid,closingIssuesReferences$/);
});

test('mergedIdentity compares the repository and branch names without case', () => {
  assert.equal(
    mergedIdentity(view({ url: 'https://github.com/O/R/pull/12' }), { ...merged, repo: 'O/R' }, HEAD, 12),
    null,
  );
  assert.equal(mergedIdentity(view({ headRepository: 'O/R' }), { ...merged, repo: 'O/R' }, HEAD, 12), null);
  assert.equal(mergedIdentity(view({ headRefName: BRANCH.toUpperCase() }), merged, HEAD, 12), null);
  assert.equal(mergedIdentity(view({ url: 'https://github.com/O/R/pull/12' }), merged, HEAD, 12), null);
});

test('checkImplementDone accepts a pull request URL whose repository differs in case', async () => {
  const s = setup('implement');
  s.state.prs = [pr(s)];
  const url = prUrl(s).replace(s.facts.repo, s.facts.repo.toUpperCase());
  const out = await implement(s, url);
  assert.equal(out.route, 'open');
});

test('viewPullRequest throws on a null answer or a missing requested field', async () => {
  const nul = fakeCaller([[/^pr view /, { stdout: 'null' }]]);
  await assert.rejects(
    viewPullRequest(nul, 'https://github.com/o/r/pull/1', VIEW_FIELDS),
    /gh pr view: exit 0: unexpected output/,
  );
  const noHead = fakeCaller([[/^pr view /, { stdout: JSON.stringify({ url: 'u', number: 1, state: 'OPEN' }) }]]);
  await assert.rejects(viewPullRequest(noHead, 'https://github.com/o/r/pull/1', VIEW_FIELDS), /unexpected output/);
});

test('a pull request whose fork was deleted gives an identity stop, not a throw', async () => {
  const raw = { url: 'u', number: 1, state: 'MERGED', headRepository: null, isCrossRepository: true };
  const gh = fakeCaller([[/^pr view /, { stdout: JSON.stringify(raw) }]]);
  const got = await viewPullRequest(gh, 'https://github.com/o/r/pull/1', ['url', 'number', 'state', 'headRepository']);
  assert.equal(got.headRepository, 'a deleted repository');
  const identity = mergedIdentity(
    view({ headRepository: got.headRepository, isCrossRepository: true }),
    merged,
    HEAD,
    12,
  );
  assert.match(identity!, /head repository a deleted repository is not o\/r/);
});

test('issueState throws the command error of a failed issue view', async () => {
  const gh = fakeCaller([[/^issue view /, { code: 1, stderr: 'HTTP 502' }]]);
  await assert.rejects(issueState(gh, merged), /gh issue view: exit 1: HTTP 502/);
});
