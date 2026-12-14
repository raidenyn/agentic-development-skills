import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardWorld, type BoardWorld } from '../../../tests/support/conductor/fake-driver.mts';
import { fakeCaller } from '../../../tests/support/conductor/fakes.mts';
import { type FakeBoard, fakeItem } from '../../../tests/support/conductor/fake-github.mts';
import { listBoards, notListed } from './boards.mts';

/** One board of `owner`, numbered `number`, with no items. */
function boardAt(owner: string, number: number): FakeBoard {
  return {
    url: `https://github.com/users/${owner}/projects/${number}`,
    id: `PVT_${owner}_${number}`,
    kind: 'users',
    owner,
    number,
    readme: '',
    fields: [],
    items: [],
  };
}

/** A world whose agent is `login`, which can reach the repository `repo` owned by `repo`'s first path part. */
function world(login: string, repo: string): BoardWorld {
  const w = boardWorld();
  w.state.login = login;
  w.state.repo = { ...w.state.repo, nameWithOwner: repo, owner: repo.split('/')[0] ?? repo };
  return w;
}

test('discovery follows every page and names each board once', async () => {
  const w = world('u', 'u/r');
  w.state.boards = Array.from({ length: 120 }, (_, i) => boardAt('u', i + 1));
  const found = await listBoards(w.deps);
  assert.equal(found.length, 120);
  assert.equal(new Set(found.map((b) => b.id)).size, 120);
  // The viewer's boards and the repository owner's boards are the same 120: two pages each, each board once.
  assert.equal(w.gh.calls.filter((c) => c.includes('viewer { login boards')).length, 2);
  assert.equal(w.gh.calls.filter((c) => c.includes('owner: user(login: $login)')).length, 2);
});

test('a board of the repository owner account is found through its repository', async () => {
  const w = world('agent', 'another-account/repo');
  w.state.boards = [boardAt('another-account', 7)];
  assert.deepEqual(
    (await listBoards(w.deps)).map((b) => b.url),
    ['https://github.com/users/another-account/projects/7'],
  );
});

test('a linked board of a third account is found through its repository', async () => {
  const w = world('agent', 'third/repo');
  const board = boardAt('acct', 9);
  board.items = [fakeItem(3, { issue: { repository: 'third/repo' } })];
  w.state.boards = [board];
  assert.deepEqual(
    (await listBoards(w.deps)).map((b) => b.url),
    ['https://github.com/users/acct/projects/9'],
  );
});

test('an unlinked board of a third account is not listed', async () => {
  const w = world('agent', 'another-account/repo');
  w.state.boards = [boardAt('another-account', 1)];
  assert.equal(await notListed(w.deps, 'https://github.com/users/third/projects/10'), true);
  assert.equal(await notListed(w.deps, 'https://github.com/users/another-account/projects/1/'), false);
});

test('a failed listing throws, so the tick can end with it and write nothing', async () => {
  const w = world('agent', 'agent/r');
  w.deps.gh = fakeCaller([[/./, { code: 1, stderr: 'gh: Server Error (HTTP 500)' }]]);
  await assert.rejects(listBoards(w.deps), /Server Error/);
});
