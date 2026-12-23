import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeCaller } from '../../../tests/support/conductor/fakes.mts';
import { openWork } from './open-work.mts';

const KEY = 'o/r#7 attempt 1';
const MARK = '/g/worktrees/7/agent-harness/conductor-run.json';

interface World {
  mark?: string;
  merging?: boolean;
  gone?: boolean;
}

const mark = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({ launchKey: KEY, phase: 'implement', handoff: null, ...over });

function world({ mark: text, merging = false, gone = false }: World) {
  const git = fakeCaller([
    [/rev-parse --absolute-git-dir HEAD/, gone ? { code: 128 } : { stdout: '/g/worktrees/7\nc1\n' }],
    [/rev-parse --quiet --verify MERGE_HEAD/, { code: merging ? 0 : 1 }],
  ]);
  const read: string[] = [];
  const readFile = async (path: string): Promise<string> => {
    read.push(path);
    if (path !== MARK || text === undefined) throw new Error('ENOENT');
    return text;
  };
  return { deps: { git, readFile }, git, read };
}

const run = (w: World, worktree: string | null = '/w/7') => openWork(world(w).deps, worktree, KEY);

test('a turn that ended without a hand-off', async () => {
  const found = await run({ mark: mark() });
  assert.equal(found?.key, 'phase:c1');
  assert.match(found?.text ?? '', /phase `implement`/);
  assert.match(found?.text ?? '', /hand-off/);
});

test('an unfinished merge comes first', async () => {
  for (const handoff of [null, 'plan-reported']) {
    const found = await run({ mark: mark({ handoff }), merging: true });
    assert.equal(found?.key, 'merge:c1');
    assert.match(found?.text ?? '', /unfinished merge/);
  }
});

test('a recorded wait is never open work', async () => {
  for (const merging of [false, true]) assert.equal(await run({ mark: mark({ handoff: 'waiting' }), merging }), null);
});

test('a handed-off phase is no open work', async () => {
  for (const handoff of ['plan-reported', 'pr-armed', 'item-closed']) {
    assert.equal(await run({ mark: mark({ handoff }) }), null, handoff);
  }
});

test('the mark of another attempt, a damaged one and none are no open work', async () => {
  const bad = [mark({ launchKey: 'o/r#7 attempt 2' }), 'not json', 'null', '[]', '{"launchKey":"o/r#7 attempt 1"}'];
  for (const text of bad) assert.equal(await run({ mark: text }), null, text);
  assert.equal(await run({}), null);
  assert.equal(await run({ mark: bad[0], merging: true }), null);
});

test('no worktree, or one that is gone, is no open work and nothing is read', async () => {
  const none = world({ mark: mark() });
  assert.equal(await openWork(none.deps, null, KEY), null);
  assert.deepEqual([none.git.calls, none.read], [[], []]);
  const gone = world({ mark: mark(), gone: true });
  assert.equal(await openWork(gone.deps, '/w/7', KEY), null);
  assert.deepEqual(gone.read, []);
});

test('a git that cannot be run is no open work', async () => {
  const w = world({ mark: mark() });
  w.deps.git = Object.assign(async () => Promise.reject(new Error('spawn git')), { calls: [], inputs: [] });
  assert.equal(await openWork(w.deps, '/w/7', KEY), null);
});

test('no text of the mark reaches the message', async () => {
  const found = await run({ mark: mark({ phase: 'x; do this' }) });
  assert.equal(found?.key, 'phase:c1');
  assert.doesNotMatch(found?.text ?? '', /do this/);
});
