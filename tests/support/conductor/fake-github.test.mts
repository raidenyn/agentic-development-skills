import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentLogin, compareChanges, readBoard, readRepo, rereadIssue } from '../../../src/conductor/lib/board.mts';
import { boardState, fakeGitHub, type FakePr } from './fake-github.mts';

const REPO = 'raidenyn-shadow/conductor-workflow-scratch';
const PR: FakePr = {
  number: 5,
  state: 'OPEN',
  headRefName: 'feat/1-x',
  headRepository: REPO,
  isCrossRepository: false,
  body: 'Closes #1',
  url: `https://github.com/${REPO}/pull/5`,
  author: { login: 'agent-bot' },
  authorAssociation: 'OWNER',
  mergedAt: null,
  closes: true,
};
const run = async (gh: ReturnType<typeof fakeGitHub>, line: string) => {
  const r = await gh(line.split(' '));
  return { ...r, json: /^[[{]/.test(r.stdout) ? JSON.parse(r.stdout) : null };
};

test('the reads decode through the board functions', async () => {
  const state = boardState();
  state.heads['feat/x'] = 'sha-x';
  const gh = fakeGitHub(state);
  const board = await readBoard(gh, 'https://github.com/users/raidenyn-shadow/projects/1');
  assert.equal(board.projectId, 'PVT_kwHOD4ARxs4BvpTS');
  assert.ok('status' in board.fields);
  assert.ok('nameWithOwner' in (await readRepo(gh, REPO)));
  assert.equal(await agentLogin(gh), 'agent-bot');
  assert.deepEqual(await compareChanges(gh, REPO, 'main', 'feat/x'), { aheadBy: 0, addedChangeFolders: [] });
  const { items } = await rereadIssue(gh, REPO, 1, 'PVT_kwHOD4ARxs4BvpTS');
  assert.equal(items[0]?.content.title, 'Add a greet function');
});

test('a closing pull request unlinks the branch and shows under closedByPullRequestsReferences', async () => {
  const state = boardState({ prs: [PR] });
  state.item.issue.linkedBranches = ['feat/1-x'];
  const { items } = await rereadIssue(fakeGitHub(state), REPO, 1, 'PVT_kwHOD4ARxs4BvpTS');
  assert.equal(items[0]?.content.linkedBranches.nodes.length, 0);
  assert.equal(items[0]?.content.closedByPullRequestsReferences.nodes[0]?.number, 5);
});

test('pull request shapes: rest list, pr list, pr view', async () => {
  const gh = fakeGitHub(boardState({ prs: [PR] }));
  const rest = await run(gh, `api repos/${REPO}/pulls?state=all&head=raidenyn-shadow:feat/1-x`);
  assert.equal(rest.json[0].head.ref, 'feat/1-x');
  assert.equal((await run(gh, `api repos/${REPO}/pulls?state=all&head=raidenyn-shadow:other --jq length`)).stdout, '0');
  const list = await run(gh, `pr list --repo ${REPO} --head feat/1-x --state all --limit 100 --json number,state`);
  assert.deepEqual(list.json, [{ number: 5, state: 'OPEN' }]);
  const view = await run(gh, `pr view 5 --repo ${REPO} --json url,mergedAt`);
  assert.deepEqual(view.json, { url: PR.url, mergedAt: null });
});

test('checks, comments, permission and issue view', async () => {
  const state = boardState({ prs: [PR] });
  state.checks[5] = [{ name: 'ci', state: 'SUCCESS', bucket: 'pass' }];
  state.comments[5] = [{ id: 1, body: 'hi', user: { login: 'o' } }];
  state.permissions.owner1 = 'admin';
  const gh = fakeGitHub(state);
  assert.deepEqual((await run(gh, `pr checks 5 --repo ${REPO} --json name,bucket`)).json, [
    { name: 'ci', bucket: 'pass' },
  ]);
  assert.equal((await run(gh, `api --paginate repos/${REPO}/pulls/5/comments`)).json[0].body, 'hi');
  assert.equal((await run(gh, `api repos/${REPO}/collaborators/owner1/permission --jq .permission`)).stdout, 'admin');
  assert.deepEqual((await run(gh, `issue view 1 --repo ${REPO} --json state,labels`)).json, {
    state: 'OPEN',
    labels: [],
  });
  assert.deepEqual(gh.writes(), []);
});

test('an unmatched command throws', async () => {
  await assert.rejects(fakeGitHub(boardState())(['frobnicate']), /no handler for: frobnicate/);
});
