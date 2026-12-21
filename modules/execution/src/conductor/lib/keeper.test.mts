import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
  README,
  anyAgent,
  boardWorld,
  driveScript,
  fakeThread,
  type BoardWorld,
} from '../../../../../tests/support/conductor/fake-driver.mts';
import { readBoardItems } from './board.mts';
import type { EngineModel, Op, TickCtx } from './conductor.types.mts';
import { KEEPER_TEMPLATE, callText, keeper, keeperBrief, organize } from './keeper.mts';
import { render } from './messages.mts';
import { parseSettings } from './settings.mts';

const BOARD = 'https://github.com/users/raidenyn-shadow/projects/1';
const MODEL: EngineModel = {
  instanceId: 'claudeAgent',
  model: 'claude-haiku-5-5',
  options: [{ id: 'effort', value: 'low' }],
};

/** The template file of the keeper turn, as it ships. */
const templateFile = (): Promise<string> =>
  readFile(new URL('../../../skills/project-conductor/templates/keeper.md', import.meta.url), 'utf8');

/** A world whose board names this server and whose keeper folder is recorded. */
function world(): BoardWorld {
  const w = boardWorld();
  w.state.readme = README;
  w.store.values.set('project-conductor/keeper', { folder: '/keeper' });
  return w;
}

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
    items: [],
    gate: () => (function* () {})(),
    stuck: () => 'unknown',
  };
}

test('the keeper turn is one agent op with a root workspace, five minutes and the keeper template', async () => {
  const w = world();
  const gen = keeper('keeper-1', {
    project: '/keeper',
    model: MODEL,
    call: { tool: 't3_thread_interrupt', threadId: 'th-1' },
  });
  const driven = await driveScript(w, gen as unknown as Generator<Op, unknown, unknown>, {
    agent: anyAgent(() => ({ outcome: 'done', value: { done: true } })),
  });
  const [op] = driven.ops;
  assert.equal(op?.op, 'agent');
  const agentOp = op as Extract<Op, { op: 'agent' }>;
  assert.equal(agentOp.kind, 'keeper');
  assert.equal(agentOp.project, '/keeper');
  assert.deepEqual(agentOp.model, MODEL);
  assert.deepEqual(agentOp.workspace, { type: 'root' });
  assert.equal(agentOp.timeout, '5 minutes');
  assert.ok(agentOp.brief.includes('`t3_thread_interrupt` with `threadId` "th-1"'), agentOp.brief);
  assert.equal(agentOp.thread, undefined);
});

test('the brief is the keeper template rendered with the one call it makes', async () => {
  const template = await templateFile();
  assert.equal(KEEPER_TEMPLATE, template);
  const calls = [
    { tool: 't3_project_list' as const },
    { tool: 't3_thread_organize' as const, threadId: 'th-1', action: 'settle' as const },
    { tool: 't3_thread_organize' as const, threadId: 'th-2', action: 'archive' as const },
    { tool: 't3_thread_interrupt' as const, threadId: 'th-3' },
  ];
  for (const call of calls) {
    const text = callText(call);
    assert.equal(keeperBrief(call), render(template, { call: text }));
    assert.ok(!keeperBrief(call).includes('{{'));
  }
  assert.ok(callText(calls[2]!).includes('`t3_thread_organize` with `threadId` "th-2" and `action` "archive"'));
});

test('Helper turn fails: the thread stays as it was and the step is undone', async () => {
  const w = world();
  w.threads.set('th-1', fakeThread({ id: 'th-1' }));
  const done = await driveScript(w, organize(await ctxOf(w), 'th-1', 'settle'), {
    agent: anyAgent(() => ({ outcome: 'failed', reason: 'the model is down' })),
  });
  assert.equal(done.value, 'undone');
  assert.equal(w.threads.get('th-1')?.settled, false);
});

test('Helper claims success without effect: the read-back decides', async () => {
  const w = world();
  w.threads.set('th-1', fakeThread({ id: 'th-1' }));
  const done = await driveScript(w, organize(await ctxOf(w), 'th-1', 'settle'), {
    agent: anyAgent(() => ({ outcome: 'done', value: { done: true } })),
  });
  assert.equal(done.value, 'undone');
});

test('a thread the read-back shows settled or archived is done', async () => {
  for (const action of ['settle', 'archive'] as const) {
    const w = world();
    const thread = fakeThread({ id: 'th-1', settled: action === 'settle', archived: action === 'archive' });
    w.threads.set('th-1', thread);
    const done = await driveScript(w, organize(await ctxOf(w), 'th-1', action), {
      agent: anyAgent(() => ({ outcome: 'done', value: { done: true } })),
    });
    assert.equal(done.value, 'done', action);
  }
});

test('a store failure in organize is a failure of the tick, not an undone step', async () => {
  const w = world();
  w.failures.add('store');
  const done = await driveScript(w, organize(await ctxOf(w), 'th-1', 'settle'));
  assert.deepEqual(done.value, { failed: 'store failed' });
});

test('a failed read-back leaves the step undone', async () => {
  const w = world();
  w.threads.set('th-1', fakeThread({ id: 'th-1', unreadable: true }));
  const done = await driveScript(w, organize(await ctxOf(w), 'th-1', 'archive'), {
    agent: anyAgent(() => ({ outcome: 'done', value: { done: true } })),
  });
  assert.equal(done.value, 'undone');
});
