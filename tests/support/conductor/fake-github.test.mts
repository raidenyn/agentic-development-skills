import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addLabel,
  agentLogin,
  compareChanges,
  readBoard,
  readBoardItems,
  readComments,
  readLabelEvents,
  readRepo,
  rereadIssue,
  setOption,
} from '../../../modules/execution/src/conductor/lib/board.mts';
import type { Caller, Deps } from '../../../modules/execution/src/conductor/lib/conductor.types.mts';
import { boardState, competing, fakeGitHub, fakeItem, issueKey, type FakeBoard, type FakePr } from './fake-github.mts';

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
/** The deps of a board read: only `gh` is reached, so every other caller is the same fake. */
const depsOf = (gh: Caller): Deps => ({
  gh,
  git: gh,
  t3: gh,
  readFile: async () => '',
  now: () => new Date('2026-12-13T05:00:00Z'),
  nonce: () => 'nonce-1',
  open: async () => {
    throw new Error('no secret file');
  },
  uid: 0,
  t3Home: '/t3',
  templatesDir: '',
});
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
  assert.deepEqual(await compareChanges(gh, REPO, 'main', 'feat/x'), {
    aheadBy: 0,
    addedChangeFolders: [],
    filesComplete: true,
  });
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
  const full = await run(
    gh,
    `pr list --repo ${REPO} --head feat/1-x --state open --json headRepository,closingIssuesReferences`,
  );
  assert.deepEqual(Object.keys(full.json[0].headRepository).sort(), ['id', 'name', 'nameWithOwner']);
  assert.equal(full.json[0].headRepository.nameWithOwner, REPO);
  assert.deepEqual(full.json[0].closingIssuesReferences[0].repository.owner.login, 'raidenyn-shadow');
  assert.equal(full.json[0].closingIssuesReferences[0].number, 1);
});

test('pr list honours --state, --head and --repo', async () => {
  const merged: FakePr = { ...PR, number: 6, state: 'MERGED', mergedAt: '2026-12-12T18:16:36Z' };
  const gh = fakeGitHub(boardState({ prs: [PR, merged, { ...PR, number: 7, state: 'CLOSED' }] }));
  const numbers = async (line: string) =>
    (await run(gh, `pr list --head feat/1-x --json number ${line}`)).json.map((p: any) => p.number);
  assert.deepEqual(await numbers('--state open'), [5]);
  assert.deepEqual(await numbers('--state merged'), [6]);
  assert.deepEqual(await numbers('--state closed'), [6, 7]);
  assert.deepEqual(await numbers('--state all'), [5, 6, 7]);
  await assert.rejects(numbers('--state bogus'), /invalid --state bogus/);
  assert.deepEqual(await numbers(`--state all --repo ${REPO}`), [5, 6, 7]);
  assert.deepEqual(await numbers('--state all --repo other/repo'), []);
  assert.deepEqual((await run(gh, 'pr list --head nope --state all --json number')).json, []);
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

test('pr checks takes the pull request by number or by URL', async () => {
  const state = boardState({ prs: [PR] });
  state.checks[5] = [{ name: 'ci', state: 'FAILURE', bucket: 'fail' }];
  const gh = fakeGitHub(state);
  const url = `https://github.com/${REPO}/pull/5`;
  for (const ref of ['5', url]) {
    assert.deepEqual((await run(gh, `pr checks ${ref} --required --json name,state,bucket`)).json, [
      { name: 'ci', state: 'FAILURE', bucket: 'fail' },
    ]);
  }
});

test('an unmatched command throws', async () => {
  await assert.rejects(fakeGitHub(boardState())(['frobnicate']), /no handler for: frobnicate/);
});

const SECOND: FakeBoard = {
  url: 'https://github.com/orgs/acme/projects/2',
  id: 'PVT_second',
  kind: 'orgs',
  owner: 'acme',
  number: 2,
  readme: 'second readme',
  fields: [],
  items: [],
};

test('a second board reads its own items, readme and fields, and the first item stays first', async () => {
  const state = boardState();
  const fields = state.fields.map((f) => ({ ...f, id: `${f.id}_second` }));
  state.boards.push({
    ...SECOND,
    fields,
    items: [fakeItem(9, { issue: { repository: 'acme/widgets' } })],
  });
  const gh = fakeGitHub(state);
  const read = await readBoardItems(depsOf(gh), SECOND.url);
  assert.equal(read.ref.id, 'PVT_second');
  assert.equal(read.ref.owner, 'acme');
  assert.equal(read.readme, 'second readme');
  assert.deepEqual(
    read.items.map((i) => i.content.number),
    [9],
  );
  assert.equal(read.items[0]!.content.repository.nameWithOwner, 'acme/widgets');
  assert.ok('status' in read.fields && /_second$/.test(read.fields.status));
  assert.equal(state.item.issue.number, 1);
  const first = await readBoardItems(depsOf(gh), 'https://github.com/users/raidenyn-shadow/projects/1');
  assert.deepEqual(
    first.items.map((i) => i.content.number),
    [1],
  );
  assert.equal(first.ref.id, state.projectId);
  assert.ok('status' in first.fields && !/_second$/.test(first.fields.status));
});

test('two repositories may hold the same issue number without sharing facts', async () => {
  const state = boardState();
  const second: FakeBoard = {
    ...SECOND,
    fields: state.fields,
    items: [fakeItem(1, { issue: { repository: 'acme/widgets', title: 'Second one' } })],
  };
  state.boards.push(second);
  const gh = fakeGitHub(state);
  const deps = depsOf(gh);
  state.issueComments[issueKey(REPO, 1)] = [{ id: 1, author: 'o', body: 'primary', createdAt: state.now }];
  state.issueComments[issueKey('acme/widgets', 1)] = [{ id: 2, author: 'o', body: 'secondary', createdAt: state.now }];
  assert.deepEqual(
    (await readComments(deps, 'acme/widgets', 1))!.map((c) => c.body),
    ['secondary'],
  );
  assert.deepEqual(
    (await readComments(deps, REPO, 1))!.map((c) => c.body),
    ['primary'],
  );
  state.labelEvents[issueKey('acme/widgets', 1)] = [
    { actor: 'o', label: 'blocked', action: 'labeled', createdAt: state.now },
  ];
  assert.deepEqual(
    (await readLabelEvents(deps, 'acme/widgets', 1))!.map((e) => e.actor),
    ['o'],
  );
  await addLabel(deps, 'acme/widgets', 1, 'blocked');
  assert.deepEqual(second.items[0]!.issue.labels, ['blocked']);
  assert.deepEqual(state.item.issue.labels, []);
  const { items } = await rereadIssue(gh, 'acme/widgets', 1, second.id);
  assert.equal(items[0]!.content.title, 'Second one');
  assert.deepEqual(items[0]!.content.labels.nodes, [{ name: 'blocked' }]);
  const primary = await rereadIssue(gh, REPO, 1, state.projectId);
  assert.equal(primary.items[0]!.content.title, 'Add a greet function');
  await assert.rejects(rereadIssue(gh, 'acme/widgets', 9, second.id), /the issue was not found/);
});

test('an item milestone comes back from the board read and the reread', async () => {
  const state = boardState();
  state.item.issue.milestone = { number: 7, state: 'OPEN' };
  state.milestones[REPO] = [{ number: 7, title: 'v7', state: 'open' }];
  const gh = fakeGitHub(state);
  const read = await readBoardItems(depsOf(gh), 'https://github.com/users/raidenyn-shadow/projects/1');
  assert.deepEqual(read.items[0]!.content.milestone, { number: 7, state: 'OPEN' });
  assert.deepEqual(read.milestones, [{ title: 'v7', open: true }]);
  const { items } = await rereadIssue(gh, REPO, 1, state.projectId);
  assert.deepEqual(items[0]!.content.milestone, { number: 7, state: 'OPEN' });
});

test('competing changes the state just before a named call, between a read and a write', async () => {
  const state = boardState();
  const gh = fakeGitHub(state);
  const facts = { itemId: state.item.id, projectId: state.projectId };
  assert.equal((await rereadIssue(gh, REPO, 1, facts.projectId)).items[0]!.phase?.name, 'Feature');
  const before = gh.calls.length;
  competing(state, 'item-edit', (s) => {
    s.item.issue.labels = ['owner'];
  });
  competing(state, 'item-edit', (s) => {
    s.item.issue.assignees = ['owner'];
  });
  const phase = state.fields.find((f) => f.name === 'Phase')!;
  await setOption(gh, facts, phase.id, 'ff002106');
  assert.deepEqual(gh.calls.slice(before), [
    `project item-edit --id ${state.item.id} --project-id ${state.projectId} --field-id ${phase.id} --single-select-option-id ff002106`,
  ]);
  assert.deepEqual(state.item.issue.labels, ['owner']);
  assert.deepEqual(state.item.issue.assignees, ['owner']);
  assert.deepEqual(state.item.fields.phase, { name: 'Planning', updatedAt: state.now });
});
