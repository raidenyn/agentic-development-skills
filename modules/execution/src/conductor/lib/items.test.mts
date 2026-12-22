import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeCaller } from '../../../tests/support/conductor/fakes.mts';
import { ownThread, projectIdOf } from './items.mts';
import type { ThreadShow } from './conductor.types.mts';

const KEY = 'o/r#7 attempt 2';
const WANT = { projectId: 'p1', branch: 'feat/7-greet', launchKey: KEY };
const own = (over: Partial<ThreadShow> = {}, want: Parameters<typeof ownThread>[1] = WANT) =>
  ownThread(
    { id: 't1', title: KEY, branch: 'feat/7-greet', projectId: 'p1', archived: false, ...over } as ThreadShow,
    want,
  );

test('the thread of the launch key is the own one, and so is a renamed one', () => {
  assert.equal(own(), null);
  assert.equal(own({ title: 'Greeting, my favourite' }), null);
  assert.equal(own({ title: 'about o/r#7 attempt 1' }), null);
});

test('a thread that is not the own one names its reason', () => {
  assert.equal(own({ archived: true }), 'the thread t1 is archived');
  assert.equal(own({ id: 'workflow:1' }), 'the thread workflow:1 is a hidden thread of an earlier version');
  assert.equal(own({ projectId: 'p2' }), 'the thread t1 is in another T3 project');
  assert.equal(own({ branch: 'main' }), 'the thread t1 is on main, not feat/7-greet');
  assert.equal(own({ branch: null }), 'the thread t1 is on no branch, not feat/7-greet');
  assert.equal(own({ title: 'o/r#7 attempt 1' }), 'the thread t1 is titled o/r#7 attempt 1, not o/r#7 attempt 2');
  assert.equal(own({ title: 'o/r#8 attempt 2' }), 'the thread t1 is titled o/r#8 attempt 2, not o/r#7 attempt 2');
});

test('an item without a claimed branch takes a thread on any branch', () => {
  assert.equal(own({ branch: 'main' }, { ...WANT, branch: null }), null);
});

test('the project id is the one the threads of the folder name', async () => {
  const t3 = (list: unknown) => fakeCaller([[/^thread list --project \/p --json$/, { stdout: JSON.stringify(list) }]]);
  assert.equal(await projectIdOf(t3([{ threadId: 'a', projectId: 'p1' }]), '/p'), 'p1');
  assert.equal(await projectIdOf(t3([]), '/p'), null);
});
