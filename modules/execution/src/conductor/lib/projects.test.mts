import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  README,
  anyAgent,
  boardWorld,
  driveScript,
  type BoardWorld,
} from '../../../tests/support/conductor/fake-driver.mts';
import { fakeCaller } from '../../../tests/support/conductor/fakes.mts';
import { readBoardItems } from './board.mts';
import type { TickCtx } from './conductor.types.mts';
import { parseSettings } from './settings.mts';
import { checkFolder, projectGapMessage, projectKey, projectOf, readProject } from './projects.mts';

const REPO = 'raidenyn-shadow/conductor-workflow-scratch';
const KEEPER_KEY = 'project-conductor/keeper';
const BOARD = 'https://github.com/users/raidenyn-shadow/projects/1';

/** A world whose board names this server, with the keeper folder recorded unless a test removes it. */
function world(withKeeper = true): BoardWorld {
  const w = boardWorld();
  w.state.readme = README;
  if (withKeeper) w.store.values.set(KEEPER_KEY, { folder: '/keeper' });
  return w;
}

/** The ctx of one board's tick, as its phases receive it. */
async function ctxOf(w: BoardWorld): Promise<TickCtx> {
  const board = await readBoardItems(w.deps, BOARD);
  return {
    deps: w.deps,
    runId: 'run-1',
    input: { trigger: 'timer' },
    board,
    settings: parseSettings(README).settings,
    boardGaps: [],
    gapped: [],
    repoGaps: [],
    agent: 'agent-bot',
    claimed: [],
    settled: new Set(),
  };
}

const LISTED_NOTHING = anyAgent(() => ({ outcome: 'done', value: { done: true, projects: [] } }));

/** A git that answers `origin` by folder: the repository's own for `/keeper` and the named ones, a stranger's otherwise. */
function gitByFolder(w: BoardWorld, origins: Record<string, string>): void {
  w.deps.git = fakeCaller([
    [/rev-parse --show-toplevel/, { stdout: '/somewhere\n' }],
    [
      /remote get-url origin/,
      (args) => {
        const folder = args[1] ?? '';
        if (folder === '/gone') return { code: 128, stderr: 'fatal: cannot change to /gone' };
        const origin = origins[folder];
        return origin === undefined ? { stdout: 'https://github.com/other/repository.git\n' } : { stdout: origin };
      },
    ],
  ]);
}

test('Known project: the verified entry needs no helper turn', async () => {
  const w = world();
  w.store.values.set(projectKey(REPO), { folder: '/work/r' });
  const done = await driveScript(w, projectOf(await ctxOf(w), REPO));
  assert.deepEqual(done.value, { folder: '/work/r' });
  assert.deepEqual(
    done.ops.filter((op) => op.op === 'agent'),
    [],
  );
});

test('Helper names a wrong folder: the folder is not used and the entry is not written', async () => {
  const w = world();
  const ctx = await ctxOf(w);
  gitByFolder(w, { '/keeper': 'https://github.com/raidenyn-shadow/conductor-workflow-scratch.git' });
  const answer = anyAgent(() => ({
    outcome: 'done',
    value: { done: true, projects: [{ folder: '/wrong', repository: REPO }] },
  }));
  const done = await driveScript(w, projectOf(ctx, REPO), { agent: answer });
  assert.deepEqual(done.value, { gap: 'no project' });
  assert.equal((w.store.values.get(projectKey(REPO)) as { folder?: string }).folder, undefined);
  assert.equal(done.ops.filter((op) => op.op === 'agent').length, 1);
});

test('Project moved: one helper turn lists the projects again and the entry is replaced', async () => {
  const w = world();
  w.store.values.set(projectKey(REPO), { folder: '/gone' });
  const ctx = await ctxOf(w);
  gitByFolder(w, {
    '/new': 'https://github.com/raidenyn-shadow/conductor-workflow-scratch.git',
    '/keeper': 'https://github.com/raidenyn-shadow/conductor-workflow-scratch.git',
  });
  const answer = anyAgent(() => ({
    outcome: 'done',
    value: { done: true, projects: [{ folder: '/new', repository: REPO }] },
  }));
  const done = await driveScript(w, projectOf(ctx, REPO), { agent: answer });
  assert.deepEqual(done.value, { folder: '/new' });
  assert.deepEqual(w.store.values.get(projectKey(REPO)), { folder: '/new' });
});

test('No keeper folder: no helper turn runs and the gap names the command that sets it', async () => {
  const w = world(false);
  const done = await driveScript(w, projectOf(await ctxOf(w), REPO));
  assert.deepEqual(done.value, { gap: 'no keeper project' });
  assert.deepEqual(
    done.ops.filter((op) => op.op === 'agent'),
    [],
  );
});

/** The outcome of `projectOf` on a board whose readme had `lines` replaced, and the models its helper turns ran on. */
async function withModels(...lines: [string, string][]) {
  const w = world();
  w.state.readme = lines.reduce((text, [from, to]) => text.replace(from, to), README);
  const ctx = { ...(await ctxOf(w)), settings: parseSettings(w.state.readme).settings };
  const done = await driveScript(w, projectOf(ctx, REPO), { agent: LISTED_NOTHING });
  const turns = done.ops.flatMap((op) => (op.op === 'agent' ? [op.model?.model] : []));
  return { value: done.value, turns };
}

const NO_SWITCH: [string, string] = [
  'model.switch: claudeAgent/claude-haiku-5-5#low',
  'model.switch: claudeAgent/nope#low',
];
const NO_IMPLEMENT: [string, string] = [
  'model.implement: claudeAgent/claude-opus-5-5#high',
  'model.implement: claudeAgent/nope#high',
];

test('Switch model unresolved, no project entry: one helper turn runs on the implement model', async () => {
  assert.deepEqual(await withModels(NO_SWITCH), { value: { gap: 'no project' }, turns: ['claude-opus-5-5'] });
});

test('No helper model, no project entry: no helper turn runs and the gap names both lines', async () => {
  assert.deepEqual(await withModels(NO_SWITCH, NO_IMPLEMENT), { value: { gap: 'no helper model' }, turns: [] });
  const text = projectGapMessage(REPO, { gap: 'no helper model' });
  assert.match(text, /no helper model.*`model\.implement`.*`model\.switch`/);
});

test('Repository with two projects: both are named and nothing is started for it', async () => {
  const w = world();
  const ctx = await ctxOf(w);
  gitByFolder(w, {
    '/one': 'https://github.com/raidenyn-shadow/conductor-workflow-scratch.git',
    '/two': 'https://github.com/raidenyn-shadow/conductor-workflow-scratch.git',
    '/keeper': 'https://github.com/raidenyn-shadow/conductor-workflow-scratch.git',
  });
  const answer = anyAgent(() => ({
    outcome: 'done',
    value: {
      done: true,
      projects: [
        { folder: '/one', repository: REPO },
        { folder: '/two', repository: REPO },
      ],
    },
  }));
  const done = await driveScript(w, projectOf(ctx, REPO), { agent: answer });
  assert.deepEqual(done.value, { gap: 'several projects', named: ['/one', '/two'] });
  assert.equal((w.store.values.get(projectKey(REPO)) as { folder?: string }).folder, undefined);
});

test('a failed listing is no project, even when it carries one valid folder', async () => {
  const w = world();
  const answer = anyAgent(() => ({
    outcome: 'done',
    value: { done: false, projects: [{ folder: '/one', repository: REPO }] },
  }));
  const done = await driveScript(w, projectOf(await ctxOf(w), REPO), { agent: answer });
  assert.deepEqual(done.value, { gap: 'no project' });
  assert.equal(w.store.values.has(projectKey(REPO)), false);
});

test('a store that fails the entry read is a failure, not a missing entry, and runs no helper turn', async () => {
  const w = world();
  w.store.values.set(projectKey(REPO), { folder: '/work/r' });
  w.failures.add('store');
  const done = await driveScript(w, projectOf(await ctxOf(w), REPO));
  assert.deepEqual(done.value, { failed: 'store failed' });
  assert.deepEqual(
    done.ops.filter((op) => op.op === 'agent'),
    [],
  );
});

test('a t3 command that fails is a failure, not the gap no keeper project', async () => {
  const w = world();
  // A failed command result, as the real caller hands one: the folder is not named as a non-project, so it is no fact.
  w.deps.t3 = fakeCaller([[/thread list --project/, { code: 1, stderr: 't3: the store is locked (EACCES)' }]]);
  const done = await driveScript(w, projectOf(await ctxOf(w), REPO));
  assert.match((done.value as { failed: string }).failed, /t3 thread list: exit 1/);
  assert.deepEqual(
    done.ops.filter((op) => op.op === 'agent'),
    [],
  );
});

test('a permission-denied message of a failed t3 command is a failure, not the gap', async () => {
  const w = world();
  w.deps.t3 = fakeCaller([[/thread list --project/, { code: 1, stderr: 'cannot access database: permission denied' }]]);
  const done = await driveScript(w, projectOf(await ctxOf(w), REPO));
  // The message holds words that a loose classifier read as "no project"; the whole message is what decides.
  assert.match((done.value as { failed: string }).failed, /cannot access database: permission denied/);
});

test('an ENOENT that is not the project answer is a failure, not the gap', async () => {
  const w = world();
  w.deps.t3 = fakeCaller([
    [/thread list --project/, { code: 1, stderr: "Error: ENOENT: no such file or directory, open '/t3/store'" }],
  ]);
  const done = await driveScript(w, projectOf(await ctxOf(w), REPO));
  assert.match((done.value as { failed: string }).failed, /ENOENT/);
});

test('T3 answer with a prefix is not the project wording, and so a failure', async () => {
  const w = world();
  w.deps.t3 = fakeCaller([
    [/thread list --project/, { code: 1, stderr: 'Error while listing: No T3 Code project matches this folder' }],
  ]);
  const done = await driveScript(w, projectOf(await ctxOf(w), REPO));
  assert.match((done.value as { failed: string }).failed, /No T3 Code project matches/);
});

test('a t3 answer that is not a list is a failure, not the gap no keeper project', async () => {
  const w = world();
  w.deps.t3 = fakeCaller([[/thread list --project/, { stdout: 'not json' }]]);
  const done = await driveScript(w, projectOf(await ctxOf(w), REPO));
  assert.match((done.value as { failed: string }).failed, /output is not JSON/);
});

test('a t3 answer that names no project is the gap, not a failure', async () => {
  const w = world();
  w.deps.t3 = fakeCaller([[/thread list --project/, { code: 1, stderr: 'No T3 Code project matches this folder' }]]);
  const done = await driveScript(w, projectOf(await ctxOf(w), REPO));
  assert.deepEqual(done.value, { gap: 'no keeper project' });
});

test('checkFolder: the origin must name the repository and t3 must list the folder', async () => {
  const w = world();
  gitByFolder(w, { '/mine': 'https://github.com/raidenyn-shadow/conductor-workflow-scratch.git' });
  assert.equal(await checkFolder(w.deps, REPO, '/mine'), true);
  assert.equal(await checkFolder(w.deps, REPO, '/theirs'), false);
  assert.equal(await checkFolder(w.deps, REPO, '/gone'), false);
  w.deps.t3 = fakeCaller([[/thread list --project/, { code: 1, stderr: 'No T3 Code project matches' }]]);
  assert.equal(await checkFolder(w.deps, REPO, '/mine'), false);
});

/** A tick of `trigger` after one listing that found no project, `hours` later: its outcome and its helper turns. */
async function afterMiss(hours: number, input: TickCtx['input'] = { trigger: 'timer' }) {
  const w = world();
  const start = w.deps.now();
  await driveScript(w, projectOf(await ctxOf(w), REPO), { agent: LISTED_NOTHING });
  w.deps.now = () => new Date(start.getTime() + hours * 3_600_000);
  const done = await driveScript(w, projectOf({ ...(await ctxOf(w)), input }, REPO), { agent: LISTED_NOTHING });
  return { gap: done.value, turns: done.ops.filter((op) => op.op === 'agent').length };
}

test('No project found: it is remembered for a day and no helper turn runs meanwhile', async () => {
  assert.deepEqual(await afterMiss(23), { gap: { gap: 'no project' }, turns: 0 });
});

test('No project found: after a day the projects are listed again', async () => {
  assert.equal((await afterMiss(25)).turns, 1);
});

test('A hand tick lists the projects again at once', async () => {
  assert.equal((await afterMiss(0, { trigger: 'hand', board: BOARD })).turns, 1);
});

test('Several projects are remembered with their folders', async () => {
  const w = world();
  gitByFolder(w, {
    '/one': 'https://github.com/raidenyn-shadow/conductor-workflow-scratch.git',
    '/two': 'https://github.com/raidenyn-shadow/conductor-workflow-scratch.git',
    '/keeper': 'https://github.com/raidenyn-shadow/conductor-workflow-scratch.git',
  });
  const answer = anyAgent(() => ({
    outcome: 'done',
    value: {
      done: true,
      projects: [
        { folder: '/one', repository: REPO },
        { folder: '/two', repository: REPO },
      ],
    },
  }));
  await driveScript(w, projectOf(await ctxOf(w), REPO), { agent: answer });
  const again = await driveScript(w, projectOf(await ctxOf(w), REPO));
  assert.deepEqual(again.value, { gap: 'several projects', named: ['/one', '/two'] });
});

test('A failed listing is not remembered', async () => {
  const w = world();
  const failed = anyAgent(() => ({ outcome: 'done', value: { done: false } }));
  await driveScript(w, projectOf(await ctxOf(w), REPO), { agent: failed });
  assert.equal(w.store.values.has(projectKey(REPO)), false);
});

test('A remembered miss keeps the known folder, which is used again as soon as it passes the check', async () => {
  const w = world();
  w.store.values.set(projectKey(REPO), { folder: '/work/r' });
  gitByFolder(w, { '/keeper': 'https://github.com/raidenyn-shadow/conductor-workflow-scratch.git' });
  await driveScript(w, projectOf(await ctxOf(w), REPO), { agent: LISTED_NOTHING });
  gitByFolder(w, { '/work/r': 'https://github.com/raidenyn-shadow/conductor-workflow-scratch.git' });
  const done = await driveScript(w, projectOf(await ctxOf(w), REPO));
  assert.deepEqual(done.value, { folder: '/work/r' });
});

test('the project read hands on the threads of the one listing that verified the folder', async () => {
  const w = world();
  w.store.values.set(projectKey(REPO), { folder: '/work/r' });
  const row = { threadId: 't1', title: 'x', projectId: 'p1', settled: true };
  w.deps.t3 = fakeCaller([[/^thread list --project \/work\/r --json$/, { stdout: JSON.stringify([row, {}]) }]]);
  assert.deepEqual(await readProject(w.deps, w.store, REPO), {
    folder: '/work/r',
    threads: [
      { id: 't1', title: 'x', projectId: 'p1', settled: true },
      { id: '', title: '', projectId: '', settled: false },
    ],
  });
  w.store.values.delete(projectKey(REPO));
  assert.equal(await readProject(w.deps, w.store, REPO), null);
});
