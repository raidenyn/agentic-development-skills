import type {
  AgentOutcome,
  Op,
  SettleResult,
  TickCtx,
  TickInput,
} from '../../../src/conductor/lib/conductor.types.mts';
import { readBoardItems } from '../../../src/conductor/lib/board.mts';
import { readClaimed } from '../../../src/conductor/lib/items.mts';
import { parseSettings } from '../../../src/conductor/lib/settings.mts';
import {
  anyAgent,
  type BoardWorld,
  BRANCH,
  driveBoard,
  fakeThread,
  type FakeThread,
  planWorld,
  type RunWorld,
} from './fake-driver.mts';
import type { FakeItem } from './fake-github.mts';

export const BOARD_THREAD = 'board-1';
export const KEY = 'o/r#7 attempt 1';

/** A planned task `o/r#7` on a board with a board thread, and a helper turn that settles the thread its step names. */
export function tickWorld(): RunWorld {
  const w = planWorld();
  w.state.readme = w.state.readme.replace('model.plan:', `boardThread: ${BOARD_THREAD}\nmodel.plan:`);
  w.threads.set(BOARD_THREAD, fakeThread({ id: BOARD_THREAD }));
  w.store.values.set('project-conductor/keeper', { folder: '/keeper' });
  w.answers.agent = settling(w);
  return w;
}

function settling(w: BoardWorld): Record<string, AgentOutcome<unknown>> {
  return anyAgent((name) => {
    const thread = w.threads.get(/^organize settle (\S+) /.exec(name)?.[1] ?? '');
    if (thread !== undefined) thread.settled = true;
    return { outcome: 'done', value: { done: true } };
  });
}

/** The facts a tick hands its phases, read from the world as it is now. */
export async function tickCtx(w: RunWorld, input: TickInput = { trigger: 'timer' }): Promise<TickCtx> {
  const board = await readBoardItems(w.deps, w.input.board);
  return {
    deps: w.deps,
    runId: 'tick-1',
    input,
    board,
    settings: parseSettings(w.state.readme).settings,
    agent: 'agent-bot',
    boardGaps: [],
    gapped: [],
    repoGaps: [],
    claimed: await readClaimed(w.deps, w.store, board, 'agent-bot'),
    settled: new Set(),
    notes: [],
    reports: [],
  };
}

/** Drives one phase over the world as it is now, or over a `ctx` read before it changed. */
export async function drivePhase<T>(
  w: RunWorld,
  phase: (ctx: TickCtx) => Generator<Op, T, unknown>,
  ctx?: TickCtx,
): Promise<{ value: T; ctx: TickCtx; names: string[] }> {
  const used = ctx ?? (await tickCtx(w));
  const { scripts } = await driveBoard(w, [() => phase(used) as Generator<Op, never, unknown>]);
  const { end, names } = scripts[0]!;
  return { value: end as T, ctx: used, names };
}

/** Another item of the board. */
export function addItem(w: RunWorld, item: FakeItem): void {
  w.state.boards[0]!.items.push(item);
}

/** A live, idle thread on the task's branch. */
export function addThread(w: RunWorld, over: Partial<FakeThread> & { id: string }): FakeThread {
  const thread = fakeThread({ branch: BRANCH, title: KEY, ...over });
  w.threads.set(thread.id, thread);
  return thread;
}

/** The board stops naming this server. */
export function rename(w: RunWorld): void {
  w.state.readme = w.state.readme.replace('server:env-1', 'server:env-2');
}

export const notices = (w: RunWorld): string[] => w.sent.filter((s) => s.thread === BOARD_THREAD).map((s) => s.text);
export const settledOnes = (w: RunWorld): string[] =>
  [...w.threads.values()].filter((thread) => thread.settled).map((thread) => thread.id);
export const actionsOf = (results: SettleResult[]): string[] => results.map((r) => `${r.action}: ${r.detail ?? ''}`);

/** The phase up to and with its first step whose name starts with `last`, as a tick that dies right after it. */
export function* dieAfter(gen: Generator<Op, unknown, unknown>, last: string): Generator<Op, void, unknown> {
  let next = gen.next();
  while (!next.done) {
    const op = next.value;
    const value = yield op;
    if ('name' in op && op.name.startsWith(last)) return;
    next = gen.next(value);
  }
}
