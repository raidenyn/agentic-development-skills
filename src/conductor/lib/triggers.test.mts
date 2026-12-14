import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardWorld, type BoardWorld } from '../../../tests/support/conductor/fake-driver.mts';
import { fakeItem } from '../../../tests/support/conductor/fake-github.mts';
import { readBoardItems } from './board.mts';
import type { BoardEnd, BoardRead, RunInfo, ThreadState } from './conductor.types.mts';
import { boardEnded } from './triggers.mts';

const REPO = 'raidenyn-shadow/conductor-workflow-scratch';
const BOARD = 'https://github.com/users/raidenyn-shadow/projects/1';
const READY = '2026-12-13T04:19:46Z';
const CLOCK = '2026-12-13T07:00:00.000Z';
const AGENT = 'agent-bot';

/** A board whose one item sits in a closed milestone and holds no work. */
function world(): BoardWorld {
  const w = boardWorld();
  w.state.item.issue.milestone = { number: 1, state: 'CLOSED' };
  w.state.item.fields.status = { name: 'Done', updatedAt: READY };
  w.state.milestones[REPO] = [{ number: 1, title: 'M1', state: 'closed' }];
  return w;
}

const readOf = (w: BoardWorld): Promise<BoardRead> => readBoardItems(w.deps, BOARD);

/** The end-of-board read: the agent's login and the states of the board's threads. */
function endRead(threads: [string, ThreadState][] = []): BoardEnd {
  return { agent: AGENT, threads: new Map(threads) };
}

/** One unfinished run of the board, named by its key and title. */
function unfinished(issue: number): RunInfo {
  return {
    id: `run-${issue}`,
    key: `${REPO}#${issue} attempt 1 ready ${READY}`,
    title: `${REPO}#${issue} attempt 1`,
    status: 'waiting',
    tags: [BOARD],
    startedAt: CLOCK,
  };
}

test('a board ends when every milestone holding an item is closed and no open issue is held', async () => {
  const w = world();
  assert.equal(boardEnded(await readOf(w), [], endRead()), true);
});

test('a board with no milestone holding an item has not ended', async () => {
  const w = world();
  w.state.item.issue.milestone = null;
  assert.equal(boardEnded(await readOf(w), [], endRead()), false);
});

test('Milestone reopened: the board conducts again', async () => {
  const w = world();
  assert.equal(boardEnded(await readOf(w), [], endRead()), true);
  w.state.item.issue.milestone = { number: 1, state: 'OPEN' };
  w.state.milestones[REPO] = [{ number: 1, title: 'M1', state: 'open' }];
  w.state.item.fields.status = { name: 'Ready', updatedAt: READY };
  assert.equal(boardEnded(await readOf(w), [], endRead()), false);
});

test('Open issue still assigned', async () => {
  const w = world();
  w.state.item.issue.assignees = [AGENT];
  assert.equal(boardEnded(await readOf(w), [], endRead()), false);
});

test('an assignment to another account holds no board open', async () => {
  const w = world();
  w.state.item.issue.assignees = ['someone-else'];
  assert.equal(boardEnded(await readOf(w), [], endRead()), true);
});

test('a live Run thread holds the board; a settled one does not', async () => {
  const w = world();
  w.state.item.fields.runThread = { text: 'thread-1' };
  assert.equal(boardEnded(await readOf(w), [], endRead([['thread-1', 'live']])), false);
  assert.equal(boardEnded(await readOf(w), [], endRead([['thread-1', 'unknown']])), false);
  assert.equal(boardEnded(await readOf(w), [], endRead([['thread-1', 'settled']])), true);
  assert.equal(boardEnded(await readOf(w), [], endRead([['thread-1', 'archived']])), true);
});

test('an unfinished run of a board issue holds the board open', async () => {
  const w = world();
  assert.equal(boardEnded(await readOf(w), [unfinished(1)], endRead()), false);
  const ended: RunInfo = { ...unfinished(1), status: 'stopped', endedAt: CLOCK };
  assert.equal(boardEnded(await readOf(w), [ended], endRead()), true);
});

test('a closed issue holds nothing open', async () => {
  const w = world();
  w.state.item.issue.state = 'CLOSED';
  w.state.item.issue.closedAt = CLOCK;
  w.state.item.issue.assignees = [AGENT];
  w.state.item.fields.runThread = { text: 'thread-1' };
  assert.equal(boardEnded(await readOf(w), [], endRead([['thread-1', 'live']])), true);
});

test('a second item of a still-open milestone keeps the board open', async () => {
  const w = world();
  w.state.milestones[REPO] = [
    { number: 1, title: 'M1', state: 'closed' },
    { number: 2, title: 'M2', state: 'open' },
  ];
  w.state.boards[0]!.items.push(
    fakeItem(2, { issue: { milestone: { number: 2, state: 'OPEN' }, body: '<!-- task: o/rfc/m/2 -->' } }),
  );
  assert.equal(boardEnded(await readOf(w), [], endRead()), false);
});
