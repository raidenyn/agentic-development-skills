import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FakeThread } from '../../../tests/support/conductor/fake-driver.mts';
import { fakeItem } from '../../../tests/support/conductor/fake-github.mts';
import { addItem, tickWorld } from '../../../tests/support/conductor/tick-ctx.mts';
import { readBoardItems } from './board.mts';
import type { StatusRead } from './conductor.types.mts';
import { itemLines, redactHookUrls, statusText, tickResults, tickText } from './status.mts';

const linesOf = async (w: ReturnType<typeof tickWorld>): Promise<string[]> =>
  itemLines(w.deps, await readBoardItems(w.deps, w.input.board), 'agent-bot');

const STATES: [string, Partial<FakeThread>][] = [
  ['works', { status: 'running', activeRunId: 't' }],
  ['works', { pendingBackgroundTasks: 1 }],
  ['waits for you', { status: 'running', activeRunId: 't', pendingRequestCount: 1 }],
  ['idle', {}],
  ['failed', { turns: [{ status: 'failed' }] }],
  ['missing', { archived: true }],
  ['unknown', { unreadable: true, title: 'x' }],
];
for (const [says, over] of STATES) {
  test(`an item whose thread ${JSON.stringify(over)} says "${says}"`, async () => {
    const w = tickWorld();
    Object.assign(w.threads.get('mcp:1')!, over);
    if (says === 'unknown') {
      w.deps.t3 = async () => ({ code: 1, stdout: '', stderr: 'T3 is not running', timedOut: false });
    }
    assert.deepEqual(await linesOf(w), [`o/r#7 attempt 1 plan: ${says} (thread mcp:1)`]);
  });
}

test('a hidden thread of an earlier version, a deleted one and none at all are missing', async () => {
  const w = tickWorld();
  w.threads.delete('mcp:1');
  assert.deepEqual(await linesOf(w), ['o/r#7 attempt 1 plan: missing (thread mcp:1)']);
  w.state.item.fields.runThread = null;
  w.state.item.fields.runPhase = null;
  assert.deepEqual(await linesOf(w), ['o/r#7 attempt 1 no Run phase: missing (thread none)']);
  w.state.item.fields.runThread = { text: 'workflow:1' };
  assert.deepEqual(await linesOf(w), ['o/r#7 attempt 1 no Run phase: missing (thread workflow:1)']);
});

test("the owner's item is listed as such, and an item that is not in progress, closed or archived not at all", async () => {
  const w = tickWorld();
  const status = { name: 'In progress', updatedAt: 'x' };
  const at = { repository: 'o/r' };
  addItem(w, fakeItem(8, { issue: { ...at, assignees: ['o'] }, fields: { status } }));
  addItem(w, fakeItem(9, { issue: at, fields: { status: { name: 'Ready', updatedAt: 'x' } } }));
  addItem(w, fakeItem(10, { issue: { ...at, state: 'CLOSED' }, fields: { status } }));
  addItem(w, fakeItem(11, { isArchived: true, issue: at, fields: { status } }));
  assert.deepEqual(await linesOf(w), [
    'o/r#7 attempt 1 plan: idle (thread mcp:1)',
    "o/r#8: the owner's (not assigned to the agent)",
  ]);
});

/** One board's status read, as `statusText` prints it. */
function status(over: Partial<StatusRead> = {}): StatusRead {
  return {
    board: 'https://github.com/users/u/projects/1',
    ours: true,
    held: false,
    items: [],
    runs: [],
    gaps: [],
    notes: [],
    triggers: [],
    refused: [],
    ...over,
  };
}

test('the status text lists the items in progress, the runs and the gaps', () => {
  const text = statusText(
    status({
      items: ['o/r#7 attempt 1 plan: idle (thread mcp:1)'],
      runs: [{ id: 'run-1', state: 'running', name: 'o/r#7 attempt 1' }],
      gaps: ['The board has no Run thread field.'],
      notes: ['The switch model does not resolve.'],
    }),
  );
  assert.deepEqual(text.split('\n'), [
    'board: https://github.com/users/u/projects/1',
    'this server: yes',
    'in progress:',
    '- o/r#7 attempt 1 plan: idle (thread mcp:1)',
    'open runs:',
    '- run-1 running o/r#7 attempt 1',
    'gaps:',
    '- The board has no Run thread field.',
    'notes:',
    '- The switch model does not resolve.',
    'trigger check:',
    '- none',
    'refused deliveries:',
    '- none',
  ]);
});

test('a status with no run list says so, and a board of another server says that', () => {
  assert.match(statusText(status({ noRunList: 'no list' })), /open runs:\n- no list/);
  assert.match(statusText(status({ ours: false })), /this server: no$/m);
  assert.match(statusText(status({ ours: false, held: true })), /this server: no \(held\)/);
});

test('a hook URL is redacted in the status text', () => {
  const text = statusText(
    status({
      triggers: ['hook https://example.test/api/hooks/wf-project-conductor-tick.github/secret-token is inactive'],
    }),
  );
  assert.match(text, /\[redacted\]/);
  assert.doesNotMatch(text, /secret-token/);
});

test('redactHookUrls keeps the path and hides the token of every hook URL', () => {
  const line = 'a https://h.test/api/hooks/wf-project-conductor-tick.github/tok b /api/hooks/wf-x.y/t2 c';
  const out = redactHookUrls(line);
  assert.doesNotMatch(out, /tok\b|t2\b/);
  assert.match(out, /wf-project-conductor-tick\.github\/\[redacted\]/);
  assert.match(out, /^a https:\/\/h\.test\/api\/hooks\/wf-project-conductor-tick\.github\/\[redacted\] b /);
});

test('a tick’s board results are its RunEnd’s results, and the board lines are printed for that shape', () => {
  const results = [
    {
      board: 'https://github.com/users/u/projects/1',
      phases: ['threads'],
      gaps: ['The board has no Run thread field.'],
      notes: ['thread o/r#7: quiet: notice sent'],
      start: { started: [], report: [{ issue: 'o/r#8', started: false, reason: 'no free slot' }] },
    },
  ];
  const read = { outcome: 'completed', results };
  assert.deepEqual(tickResults(read), results);
  assert.deepEqual(tickResults(results), results);
  assert.equal(tickResults({ outcome: 'skipped', reason: 'not a POST' }), null);
  const text = tickText(read);
  assert.match(text, /board https:\/\/github\.com\/users\/u\/projects\/1/);
  assert.match(text, /gap: The board has no Run thread field\./);
  assert.match(text, /thread o\/r#7: quiet: notice sent/);
  assert.match(text, /not started o\/r#8: no free slot/);
});
