// Generated from modules/execution/src/conductor/switch-run.mts by scripts/build.mts. Do not edit.
import { notifyItem } from './lib/notices.mjs';
import { attempt, isFailure, named, skip, sleep, stop, within } from './lib/ops.mjs';
import { boardPool, launchKey, runNaming } from './lib/run-key.mjs';
import { threadShow } from './lib/server.mjs';
import { makeSwitch, readSwitch } from './lib/switch.mjs';
import { isIdle } from './lib/thread-table.mjs';

/** 40 looks, 30 seconds apart: 20 minutes. */
const LOOKS = 40;
const PAUSE = '30 seconds';

function* finish(end) {
  if (end.end === 'completed') return { outcome: 'completed', thread: end.thread };
  return yield* end.end === 'skipped' ? skip(end.reason) : stop(end.reason);
}

/** The item's thread as "Run thread" names it, or how the run ends. */
function* look(input, deps) {
  const found = yield* attempt('look', async (io) => {
    const read = await readSwitch(deps, io.store, input);
    return read.ok ? { thread: read.facts.thread } : read.end;
  });
  return isFailure(found) ? { end: 'stopped', reason: found.failed } : found;
}

/** Waits until the thread is idle: null when it is, else how the run ends. */
function* waitIdle(deps, thread) {
  for (let k = 1; k <= LOOKS; k++) {
    const idle = yield* attempt(`thread ${k}`, async () => isIdle(await threadShow(deps.t3, thread)));
    if (isFailure(idle)) return { end: 'stopped', reason: idle.failed };
    if (idle) return null;
    yield* sleep({ name: `sleep ${k}`, duration: PAUSE });
  }
  return { end: 'skipped', reason: 'the thread stayed busy for 20 minutes' };
}

/** One notice per head and reason about a model that could not be set. */
function* tellOwner(input, deps, thread, reason) {
  const { board, repo, issue, head } = input;
  yield* attempt('notice', (io) =>
    notifyItem(deps, io.store, {
      board,
      repo,
      issue,
      attempt: input.attempt,
      thread,
      key: `switch model ${head} ${reason}`,
      reason: 'the thread could not be switched to the implement model',
      need: 'correct `model.implement` in the board readme block or the provider; the next tick tries again',
      text: reason,
    }),
  );
}

/**
 * The switch run: once the task's thread is idle, moves it from planning to implementing in place. The board's lock is
 * held for the switch alone, never for the wait.
 */
export function* switchRun(input, runId, deps) {
  const key = launchKey(input.repo, input.issue, input.attempt);
  yield* named({ ...runNaming(input), title: `${key} switch` });
  const found = yield* look(input, deps);
  if ('end' in found) return yield* finish(found);
  const busy = yield* waitIdle(deps, found.thread);
  if (busy !== null) return yield* finish(busy);
  const made = yield* within(boardPool(input.board), () =>
    attempt('switch', (io) => makeSwitch(deps, io.store, input, runId)),
  );
  const end = isFailure(made) ? { end: 'stopped', reason: made.failed } : made;
  if (end.end === 'stopped' && end.notice === true) yield* tellOwner(input, deps, found.thread, end.reason);
  return yield* finish(end);
}
