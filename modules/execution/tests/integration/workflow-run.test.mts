// The built workflows, as T3 loads them: the installed entry file registers the conductor's four definitions, and each
// run of the built code replays from its journal to the same operation names without doing anything again.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { ASSETS, importAsset } from '../../../../tests/support/assets.mts';
import { tempDir } from '../../../../tests/support/temp.mts';
import type { Op } from '../../src/conductor/lib/conductor.types.mts';
import { KEEPER_KEY } from '../../src/conductor/lib/keeper.mts';
import {
  boardWorld,
  type BoardWorld,
  driveScript,
  HEAD,
  planWorld,
  README,
  RUN_ID,
  runWorld,
} from '../support/conductor/fake-driver.mts';

const BOARD = 'https://github.com/users/o/projects/1';
const built = <T,>(file: string) => importAsset<T>(path.join(ASSETS.conductor, file));

/** The parts of the T3 host an entry file touches while it is loaded, answering with what they were given. */
function hostGlobals(t: TestContext): void {
  const globals = globalThis as unknown as Record<string, unknown>;
  const any = () => ({});
  globals.T3 = { workflow: (name: string) => ({ name }), every: any, webhook: any };
  globals.Effect = { fn: (body: unknown) => body };
  globals.Schema = { Struct: any, optional: any, Literals: any, Array: any };
  t.after(() => {
    for (const key of ['T3', 'Effect', 'Schema']) delete globals[key];
  });
}

test('the installed entry registers the four workflows', async (t) => {
  const tmp = await tempDir();
  t.after(() => tmp.cleanup());
  const { ENTRY } = await built<typeof import('../../src/conductor/lib/install.mts')>('lib/install.mjs');
  const modules = path.join(ASSETS.conductor, 'conductor.mjs');
  const entry = path.join(tmp.dir, 'project-conductor.mjs');
  await writeFile(entry, ENTRY.replace('./project-conductor/conductor.mjs', modules));
  hostGlobals(t);
  const { default: registered } = await importAsset<{ default: Array<{ name: string }> }>(entry);
  assert.deepEqual(
    registered.map((definition) => definition.name),
    ['project-conductor-task', 'project-conductor-switch', 'project-conductor-tick', 'project-conductor-smoke'],
  );
});

/** Every call and write the world saw. */
const seen = (w: BoardWorld): string[] => [...w.gh.calls, ...w.t3.calls, ...w.git.calls];

/** The run done once, then again on a fresh world from the journal: the same names and end, and nothing called. */
async function assertReplays<W extends BoardWorld>(
  world: () => W,
  script: (w: W) => Generator<Op, unknown, unknown>,
  names: string[],
): Promise<void> {
  const w = world();
  const first = await driveScript(w, script(w));
  // A tick puts the board or repository after the step's own word.
  assert.deepEqual(
    first.names.map((name) => name.split(' ')[0]),
    names,
  );
  assert.ok(seen(w).length > 0);
  const again = world();
  const replay = await driveScript(again, script(again), { agent: {} }, first.journal);
  assert.deepEqual(replay.names, first.names);
  assert.deepEqual(replay.value, first.value);
  assert.deepEqual(seen(again), []);
}

test('a start run replays to the same operations', async () => {
  const { startItem } = await built<typeof import('../../src/conductor/start-run.mts')>('start-run.mjs');
  await assertReplays(runWorld, (w) => startItem(w.input, RUN_ID, w.deps), ['claim', 'open-thread', 'record-thread']);
});

test('a switch run replays to the same operations', async () => {
  const { switchRun } = await built<typeof import('../../src/conductor/switch-run.mts')>('switch-run.mjs');
  const input = { board: BOARD, repo: 'o/r', issue: 7, attempt: 1, head: HEAD };
  await assertReplays(planWorld, (w) => switchRun(input, RUN_ID, w.deps), ['look', 'thread', 'switch']);
});

/** A board this server conducts, with nothing Ready. */
function quietBoard(): BoardWorld {
  const w = boardWorld();
  w.state.readme = README;
  w.state.item.fields.status = { name: 'Backlog', updatedAt: '2026-12-13T04:19:46Z' };
  w.store.values.set(KEEPER_KEY, { folder: '/keeper' });
  w.store.values.set(`project-conductor/project/${w.state.repo.nameWithOwner}`, { folder: '/work/r' });
  return w;
}

test('a tick replays to the same operations', async () => {
  const { tick } = await built<typeof import('../../src/conductor/tick.mts')>('tick.mjs');
  await assertReplays(
    quietBoard,
    (w) => {
      const board = `https://github.com/users/${w.state.repo.owner}/projects/1`;
      return tick({ trigger: 'hand', board }, RUN_ID, w.deps);
    },
    [
      'hand-board',
      'started',
      'preflight',
      'read',
      'read-again',
      'identity-again',
      'project',
      'start-read',
      'listed',
      'sweep',
      'pass',
    ],
  );
});
