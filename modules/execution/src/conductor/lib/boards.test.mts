import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardWorld, type BoardWorld } from '../../../tests/support/conductor/fake-driver.mts';
import { fakeCaller } from '../../../tests/support/conductor/fakes.mts';
import { type FakeBoard, fakeItem } from '../../../tests/support/conductor/fake-github.mts';
import { listBoards, notListed } from './boards.mts';
import type { BoardRef } from './conductor.types.mts';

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

/** The board a URL names, as the hand tick holds it. */
const refOf = (url: string, owner: string, number: number): BoardRef => ({
  url,
  id: `PVT_${owner}_${number}`,
  owner,
  number,
});

test('an unlinked board of a third account is not listed', async () => {
  const w = world('agent', 'another-account/repo');
  w.state.boards = [boardAt('another-account', 1)];
  const third = refOf('https://github.com/users/third/projects/10', 'third', 10);
  const own = refOf('https://github.com/users/another-account/projects/1', 'another-account', 1);
  // The third account owns none of its repositories and the board links none of the agent's.
  assert.equal(await notListed(w.deps, third, ['third/other']), true);
  assert.equal(await notListed(w.deps, own, ['another-account/repo']), false);
});

test('a targeted check lists the viewer own board without asking for any listing', async () => {
  const w = world('agent', 'another-account/repo');
  w.state.boards = [boardAt('agent', 4)];
  const own = refOf('https://github.com/users/agent/projects/4', 'agent', 4);
  assert.equal(await notListed(w.deps, own, []), false);
  assert.ok(!w.gh.calls.some((call) => call.includes('viewer { login boards:')), w.gh.calls.join('\n'));
});

test('a targeted check follows a linked board and 404s a repository the token cannot see', async () => {
  const w = world('agent', 'agent/repo');
  const linked = boardAt('acct', 9);
  linked.items = [fakeItem(3, { issue: { repository: 'agent/repo' } })];
  w.state.boards = [linked];
  const board = refOf('https://github.com/users/acct/projects/9', 'acct', 9);
  assert.equal(await notListed(w.deps, board, ['agent/repo']), false);
  assert.equal(await notListed(w.deps, board, ['someone/else']), true);
});

test('a personal owner is never asked of organization, and a failed lookup would not stop the check', async () => {
  const w = world('agent', 'agent/repo');
  const personal = refOf('https://github.com/users/personal/projects/8', 'personal', 8);
  assert.equal(await notListed(w.deps, personal, []), true);
  assert.ok(!w.gh.calls.some((call) => call.includes('organization(login:')), w.gh.calls.join('\n'));
});

test('an organization the viewer does not belong to is no evidence, and membership is', async () => {
  const w = world('agent', 'agent/repo');
  w.state.otherOrgs = ['acct'];
  const board = refOf('https://github.com/orgs/acct/projects/5', 'acct', 5);
  assert.equal(await notListed(w.deps, board, []), true);
  w.state.orgs = ['acct'];
  assert.equal(await notListed(w.deps, board, []), false);
});

test('an organization login the token cannot resolve is no evidence, and no error of the tick', async () => {
  const w = world('agent', 'agent/repo');
  // The URL says `orgs`, but the login names no organization: GitHub answers GraphQL NOT_FOUND.
  const ghost = refOf('https://github.com/orgs/ghost/projects/6', 'ghost', 6);
  assert.equal(await notListed(w.deps, ghost, []), true);
  assert.ok(
    w.gh.calls.some((call) => call.includes('organization(login:')),
    w.gh.calls.join('\n'),
  );
});

test('an authorization failure of the organization lookup is no non-membership, and throws', async () => {
  const w = world('agent', 'agent/repo');
  w.state.orgErrors.acct = { type: 'FORBIDDEN', message: 'Resource not accessible by integration' };
  const board = refOf('https://github.com/orgs/acct/projects/5', 'acct', 5);
  await assert.rejects(notListed(w.deps, board, []), /Resource not accessible by integration/);
});

test('a rate limit of the organization lookup is no non-membership, and throws', async () => {
  const w = world('agent', 'agent/repo');
  w.state.orgErrors.acct = { type: 'RATE_LIMITED', message: 'API rate limit exceeded' };
  const board = refOf('https://github.com/orgs/acct/projects/5', 'acct', 5);
  await assert.rejects(notListed(w.deps, board, []), /rate limit exceeded/);
});

test('the fake refuses the fragment GitHub refuses: owner login without the inline fragments', async () => {
  const w = world('agent', 'agent/repo');
  const query = `query($cursor: String) {
  viewer { login boards: projectsV2(first: 100, after: $cursor) { pageInfo { hasNextPage endCursor } nodes { id number url owner { __typename login } } } }
}`;
  const r = await w.deps.gh(['api', 'graphql', '-f', `query=${query}`]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /Field login does not exist on ProjectV2Owner/);
});

test('a failed listing throws, so the tick can end with it and write nothing', async () => {
  const w = world('agent', 'agent/r');
  w.deps.gh = fakeCaller([[/./, { code: 1, stderr: 'gh: Server Error (HTTP 500)' }]]);
  await assert.rejects(listBoards(w.deps), /Server Error/);
});

/** A `gh` for an agent with `count` repositories that link no board; it counts the queries that run at once. */
function manyRepos(w: BoardWorld, count: number, broken?: string) {
  const { gh } = w.deps;
  const seen = { now: 0, most: 0, repos: [] as string[] };
  const nodes = Array.from({ length: count }, (_, i) => ({
    nameWithOwner: `agent/r${i}`,
    owner: { __typename: 'User', login: 'agent' },
  }));
  const answer = (args: readonly string[]) => {
    const query = args.join(' ');
    if (query.includes('viewer { repositories')) {
      return { data: { viewer: { repositories: { pageInfo: { hasNextPage: false }, nodes } } } };
    }
    const name = args.find((arg) => arg.startsWith('name='))?.slice('name='.length);
    if (name === undefined) return null;
    seen.repos.push(name);
    if (name === broken) return { errors: [{ message: 'broken' }] };
    return { data: { repository: { boards: { pageInfo: { hasNextPage: false }, nodes: [] } } } };
  };
  w.deps.gh = async (args, opts) => {
    seen.now++;
    seen.most = Math.max(seen.most, seen.now);
    await new Promise<void>((resolve) => setImmediate(resolve));
    seen.now--;
    const body = answer(args);
    return body === null ? gh(args, opts) : { code: 0, stdout: JSON.stringify(body), stderr: '', timedOut: false };
  };
  return seen;
}

test('discovery asks about several repositories at once, never more than four, and finds the same boards', async () => {
  const w = world('agent', 'agent/r');
  w.state.boards = [boardAt('agent', 2), boardAt('agent', 1)];
  const before = await listBoards(w.deps);
  const seen = manyRepos(w, 9);
  assert.deepEqual(await listBoards(w.deps), before);
  assert.equal(seen.repos.length, 9);
  assert.equal(seen.most, 4);
});

test('One board query fails during discovery: the listing fails and asks about no further repository', async () => {
  const w = world('agent', 'agent/r');
  const seen = manyRepos(w, 12, 'r0');
  await assert.rejects(listBoards(w.deps), /holds errors/);
  // The queries that ran beside the failed one end; none may follow them.
  for (let turn = 0; turn < 20; turn++) await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(seen.now, 0);
  assert.deepEqual(seen.repos, ['r0', 'r1', 'r2', 'r3']);
});

test('Minor 2: discovery skips closed boards and a closed linked board is not listed', async () => {
  const w = world('u', 'u/r');
  const open = boardAt('u', 1);
  const closed: FakeBoard = { ...boardAt('u', 2), closed: true };
  w.state.boards = [open, closed];
  assert.deepEqual(
    (await listBoards(w.deps)).map((b) => b.number),
    [1],
  );
  const closedLinked: FakeBoard = {
    ...boardAt('acct', 9),
    closed: true,
    items: [fakeItem(3, { issue: { repository: 'u/r' } })],
  };
  w.state.boards = [closedLinked];
  const ref = refOf('https://github.com/users/acct/projects/9', 'acct', 9);
  assert.equal(await notListed(w.deps, ref, ['u/r']), true);

  // A closed board of the viewer's own account is not listed either.
  w.state.boards = [closed];
  assert.equal(await notListed(w.deps, refOf('https://github.com/users/u/projects/2', 'u', 2), []), true);
});
