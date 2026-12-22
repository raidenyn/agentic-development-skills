import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boardState,
  type FakeBoardState,
  type FakePr,
  fakeGitHub,
} from '../../../tests/support/conductor/fake-github.mts';
import { fakeCaller } from '../../../tests/support/conductor/fakes.mts';
import { issueState, VIEW_FIELDS, viewPullRequest } from './advance.mts';
import type { ClaimFacts, Deps, FieldIds } from './conductor.types.mts';

const BRANCH = 'feat/7-add-a-greet-function';
const HEAD = 'a'.repeat(40);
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
const prUrl = (s: Setup, number = 12): string => `https://github.com/${s.facts.repo}/pull/${number}`;
const merged = { repo: 'o/r', issue: 7, branch: BRANCH } as ClaimFacts;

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

test('viewPullRequest throws on a null answer or a missing requested field', async () => {
  const nul = fakeCaller([[/^pr view /, { stdout: 'null' }]]);
  await assert.rejects(
    viewPullRequest(nul, 'https://github.com/o/r/pull/1', VIEW_FIELDS),
    /gh pr view: exit 0: unexpected output/,
  );
  const noHead = fakeCaller([[/^pr view /, { stdout: JSON.stringify({ url: 'u', number: 1, state: 'OPEN' }) }]]);
  await assert.rejects(viewPullRequest(noHead, 'https://github.com/o/r/pull/1', VIEW_FIELDS), /unexpected output/);
});

test('issueState throws the command error of a failed issue view', async () => {
  const gh = fakeCaller([[/^issue view /, { code: 1, stderr: 'HTTP 502' }]]);
  await assert.rejects(issueState(gh, merged), /gh issue view: exit 1: HTTP 502/);
});
