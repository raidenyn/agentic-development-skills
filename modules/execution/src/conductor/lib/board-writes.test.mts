import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardState, fakeGitHub } from '../../../../../tests/support/conductor/fake-github.mts';
import {
  assignAgent,
  clearField,
  createBranch,
  deleteBranch,
  readBack,
  remoteHead,
  removeAgent,
  setNumber,
  setOption,
  setText,
} from './board.mts';
import { CommandError } from './github.mts';

const REPO = 'raidenyn-shadow/conductor-workflow-scratch';
const AGENT = 'agent-bot';
const BRANCH = 'feat/1-add-a-greet-function';
const ITEM = 'PVTI_lAHOD4ARxs4BvpTSzhQ-7AU';
const PROJECT = 'PVT_kwHOD4ARxs4BvpTS';
const ISSUE_ID = 'I_kwDOWRYHIs8AAAABn8cvNw';
const facts = {
  repo: REPO,
  issue: 1,
  issueId: ISSUE_ID,
  itemId: ITEM,
  projectId: PROJECT,
  branch: BRANCH,
  defaultBranch: 'main',
};
const FIELDS = {
  status: 'PVTSSF_lAHOD4ARxs4BvpTSzhtov10',
  inProgress: '5c6b6863',
  runPhase: 'PVTSSF_lAHOD4ARxs4BvpTSzhtoxGM',
  plan: 'dc2e3575',
  attempt: 'PVTF_lAHOD4ARxs4BvpTSzhtoxGQ',
  runThread: 'PVTF_lAHOD4ARxs4BvpTSzhtoxGU',
};
const EDIT = `project item-edit --id ${ITEM} --project-id ${PROJECT} --field-id`;

test('assignAgent writes the assignee and the read-back sees it', async () => {
  const gh = fakeGitHub(boardState());
  await assignAgent(gh, REPO, 1, AGENT);
  assert.deepEqual(gh.writes(), [`issue edit 1 --repo ${REPO} --add-assignee ${AGENT}`]);
  await readBack(gh, facts, (i) => i.content.assignees.nodes.some((n) => n.login === AGENT), 'assignees');
});

test('removeAgent drops the assignee', async () => {
  const state = boardState();
  state.item.issue.assignees = [AGENT, 'someone'];
  const gh = fakeGitHub(state);
  await removeAgent(gh, REPO, 1, AGENT);
  assert.deepEqual(gh.writes(), [`issue edit 1 --repo ${REPO} --remove-assignee ${AGENT}`]);
  const item = await readBack(gh, facts, (i) => i.content.assignees.nodes.every((n) => n.login !== AGENT), 'assignees');
  assert.deepEqual(
    item.content.assignees.nodes.map((n) => n.login),
    ['someone'],
  );
});

test('setOption writes a single select option', async () => {
  const gh = fakeGitHub(boardState());
  await setOption(gh, facts, FIELDS.status, FIELDS.inProgress);
  assert.deepEqual(gh.writes(), [`${EDIT} ${FIELDS.status} --single-select-option-id ${FIELDS.inProgress}`]);
  await readBack(gh, facts, (i) => i.status?.name === 'In progress', 'status');
});

test('setNumber writes --number 1', async () => {
  const gh = fakeGitHub(boardState());
  await setNumber(gh, facts, FIELDS.attempt, 1);
  assert.deepEqual(gh.writes(), [`${EDIT} ${FIELDS.attempt} --number 1`]);
  await readBack(gh, facts, (i) => i.attempt?.number === 1, 'attempt');
});

test('setText writes --text', async () => {
  const gh = fakeGitHub(boardState());
  await setText(gh, facts, FIELDS.runThread, 'thread-7');
  assert.deepEqual(gh.writes(), [`${EDIT} ${FIELDS.runThread} --text thread-7`]);
  await readBack(gh, facts, (i) => i.runThread?.text === 'thread-7', 'run thread');
});

test('clearField writes --clear and the field reads back null', async () => {
  const state = boardState();
  state.item.fields.runPhase = { name: 'plan', updatedAt: '2026-12-13T05:00:00Z' };
  const gh = fakeGitHub(state);
  await clearField(gh, facts, FIELDS.runPhase);
  assert.deepEqual(gh.writes(), [`${EDIT} ${FIELDS.runPhase} --clear`]);
  await readBack(gh, facts, (i) => i.runPhase === null, 'run phase');
});

test('createBranch links and creates the branch, deleteBranch undoes both', async () => {
  const gh = fakeGitHub(boardState());
  await createBranch(gh, facts);
  const [linked] = gh.writes();
  assert.match(linked!, /^api graphql -f query=mutation[\s\S]*createLinkedBranch/);
  assert.ok(linked!.endsWith(` -f issue=${ISSUE_ID} -f oid=sha-main -f name=${BRANCH}`));
  assert.ok(gh.calls.indexOf(`api repos/${REPO}/git/ref/heads/main`) < gh.calls.indexOf(linked!));
  await readBack(gh, facts, (i) => i.content.linkedBranches.nodes.some((n) => n.ref?.name === BRANCH), 'branches');
  assert.equal(typeof (await remoteHead(gh, REPO, BRANCH)), 'string');
  await deleteBranch(gh, facts);
  assert.equal(gh.writes()[1], `api -X DELETE repos/${REPO}/git/refs/heads/${BRANCH}`);
  assert.equal(await remoteHead(gh, REPO, BRANCH), null);
  await readBack(gh, facts, (i) => i.content.linkedBranches.nodes.length === 0, 'branches');
});

test('createBranch throws when GitHub refuses the linked branch or the base is missing', async () => {
  const taken = boardState();
  taken.heads[BRANCH] = taken.heads.main!;
  await assert.rejects(createBranch(fakeGitHub(taken), facts), /createLinkedBranch: exit 0: the answer holds errors/);
  const noBase = fakeGitHub(boardState());
  await assert.rejects(createBranch(noBase, { ...facts, defaultBranch: 'trunk' }), /trunk not found/);
  assert.deepEqual(noBase.writes(), []);
});

test('readBack throws when the write was not applied', async () => {
  const state = boardState();
  state.hooks = { reread: (s) => (s.item.issue.assignees = []) };
  const gh = fakeGitHub(state);
  await assignAgent(gh, REPO, 1, AGENT);
  await assert.rejects(
    readBack(gh, facts, (i) => i.content.assignees.nodes.some((n) => n.login === AGENT), 'assignees'),
    (e: Error) => e instanceof CommandError && e.message === 'read-back assignees failed',
  );
});

test('a write the fake refuses throws a CommandError that names the command', async () => {
  const gh = fakeGitHub(boardState());
  await assert.rejects(
    setNumber(gh, facts, 'PVTF_unknown', 1),
    (e: Error) => e instanceof CommandError && /^gh project item-edit: exit 1/.test(e.message),
  );
  assert.deepEqual(gh.writes(), [`${EDIT} PVTF_unknown --number 1`]);
});
