import assert from 'node:assert/strict';
import { test } from 'node:test';
import { README, boardWorld, type BoardWorld } from '../../../tests/support/conductor/fake-driver.mts';
import type { BoardRef } from './conductor.types.mts';
import { preflight, stillOurs } from './preflight.mts';

const REPO = 'raidenyn-shadow/conductor-workflow-scratch';

/** A world whose board names this server and passes the preflight, until a test breaks one part of it. */
function world(): BoardWorld {
  const w = boardWorld();
  w.state.readme = README;
  return w;
}

/** The board of the world, as discovery names it. */
const boardOf = (w: BoardWorld): BoardRef => ({
  url: `https://github.com/users/${w.state.repo.owner}/projects/1`,
  id: w.state.projectId,
  owner: w.state.repo.owner,
  number: 1,
});

const calls = (w: BoardWorld, start: string): string[] => w.gh.calls.filter((c) => c.startsWith(start));

test('identity first: a board that names a conductor thread is read no further', async () => {
  const w = world();
  w.state.readme = README.replace('server:env-1', 'thread-1');
  const pre = await preflight(w.deps, boardOf(w));
  assert.equal(pre.identity, false);
  assert.equal(pre.settings, null);
  assert.deepEqual(pre.repoGaps, []);
  assert.ok(!w.gh.calls.some((call) => call.includes('fields(first: 100)')));
  assert.deepEqual(calls(w, 'api repos/'), []);
  assert.ok(!w.gh.calls.some((c) => c.includes('items(first:')));
});

test('a held board is not ours', async () => {
  const w = world();
  w.state.readme = README.replace('server:env-1', 'held');
  const pre = await preflight(w.deps, boardOf(w));
  assert.equal(pre.identity, false);
  assert.equal(pre.settings, null);
  assert.ok(!w.gh.calls.some((call) => call.includes('fields(first: 100)')));
  assert.equal(await stillOurs(w.deps, w.state.projectId), false);
});

test('a settings block that cannot be read is not this server either', async () => {
  const w = world();
  w.state.readme = '';
  const pre = await preflight(w.deps, boardOf(w));
  assert.equal(pre.identity, false);
  assert.ok(!w.gh.calls.some((call) => call.includes('fields(first: 100)')));
});

test('a board whose environment id cannot be read is not conducted', async () => {
  const w = world();
  const read = w.deps.readFile;
  w.deps.readFile = async (path) => {
    if (path.endsWith('environment-id')) throw new Error('ENOENT: no such file');
    return read(path);
  };
  assert.equal((await preflight(w.deps, boardOf(w))).identity, false);
});

test('A board field is missing: the gap names it and the board is still ours', async () => {
  const w = world();
  w.state.fields = w.state.fields.filter((f) => f.name !== 'Run thread');
  const pre = await preflight(w.deps, boardOf(w));
  assert.equal(pre.identity, true);
  assert.ok(
    pre.boardGaps.some((gap) => gap.includes('Run thread')),
    pre.boardGaps.join('\n'),
  );
});

test('Stop label missing: a repository without the label blocked is no gap', async () => {
  const w = world();
  const pre = await preflight(w.deps, boardOf(w));
  assert.deepEqual(pre.boardGaps, []);
  assert.deepEqual(pre.repoGaps, []);
  assert.deepEqual(w.state.labels[REPO] ?? [], []);
});

test('a model cell that does not resolve is a gap of the whole board', async () => {
  const w = world();
  w.state.readme = README.replace('model.plan: claudeAgent/claude-opus-5-5#high', 'model.plan: claudeAgent/nope#high');
  const pre = await preflight(w.deps, boardOf(w));
  assert.ok(
    pre.boardGaps.some((gap) => gap.includes('model.plan')),
    pre.boardGaps.join('\n'),
  );
});

test('a repository the agent cannot push to is a gap of that repository, in a serializable step value', async () => {
  const w = world();
  w.state.repo.push = false;
  const pre = await preflight(w.deps, boardOf(w));
  assert.deepEqual(pre.boardGaps, []);
  assert.deepEqual(
    pre.repoGaps.map((gaps) => gaps.repo),
    [REPO],
  );
  const [gaps = []] = pre.repoGaps.map((repo) => repo.gaps);
  assert.ok(
    gaps.some((gap) => gap.includes('push')),
    gaps.join('\n'),
  );
  // The step's value is journaled as JSON: a Map would arrive as `{}` and the gaps would vanish.
  assert.deepEqual(JSON.parse(JSON.stringify(pre.repoGaps)), pre.repoGaps);
});

test('a readme that cannot be read rejects, so the tick reports the board and goes on', async () => {
  const w = world();
  w.state.readmeBroken = [boardOf(w).url];
  await assert.rejects(preflight(w.deps, boardOf(w)), /Server Error/);
});

test('a switch model that does not resolve is a note and no gap; a missing one is neither', async () => {
  const w = world();
  w.state.readme = README.replace('claude-haiku-5-5#low', 'nope#low');
  const pre = await preflight(w.deps, boardOf(w));
  assert.deepEqual(pre.boardGaps, []);
  assert.equal(pre.notes.length, 1);
  assert.match(pre.notes[0]!, /model\.switch/);
  w.state.readme = README.replace(/model\.switch:.*\n/, '');
  const without = await preflight(w.deps, boardOf(w));
  assert.deepEqual([without.boardGaps, without.notes], [[], []]);
});
