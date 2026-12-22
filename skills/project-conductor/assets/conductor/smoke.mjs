// Generated from modules/execution/src/conductor/smoke.mts by scripts/build.mts. Do not edit.
import { readBoard } from './lib/board.mjs';
import { keeperFolder } from './lib/keeper.mjs';
import { loadTemplates, render } from './lib/messages.mjs';
import { resolveCell } from './lib/models.mjs';
import { agent, attempt, isFailure, step } from './lib/ops.mjs';
import { threadShow } from './lib/server.mjs';
import { gapMessage, parseSettings } from './lib/settings.mjs';

/** The store keys a smoke run writes, one per run, deleted again before the run ends. */
export const SMOKE_PREFIX = 'project-conductor/smoke/';
const TURN_TIMEOUT = '5 minutes';
const CHECKS = 4;

function check(name, ok, detail = '') {
  return { name, ok, detail };
}

function failed(name, detail) {
  return { check: check(name, false, detail), carry: null };
}

/**
 * The board's settings gaps, its whole-board field gaps with the preflight's wording, and the switch model's engine; the
 * review cell is not read, so it is never a failure.
 */
async function readSettings(deps, board) {
  const { readme, fields } = await readBoard(deps.gh, board);
  const parsed = parseSettings(readme);
  const { model } = parsed.settings;
  const cells = await Promise.all(
    ['plan', 'implement', 'switch'].map((role) => resolveCell(role, model[role], deps.readFile, deps.t3Home)),
  );
  const gaps = [
    ...parsed.gaps.map(gapMessage),
    ...('gap' in fields ? [fields.gap] : []),
    ...cells.flatMap((cell) => (cell.ok ? [] : [cell.gap])),
  ];
  const last = cells[2];
  return { gaps, engine: last?.ok ? last.value.engine : null };
}

/** The settings check: the readme, the board's run fields, the three models and the keeper folder. */
function* settingsStage(deps, board) {
  const read = yield* attempt('smoke settings', () => readSettings(deps, board));
  if (isFailure(read)) return failed('settings', read.failed);
  if (read.gaps.length > 0 || read.engine === null) return failed('settings', read.gaps.join(' '));
  const folder = yield* keeperFolder({ deps }, 'smoke');
  if (isFailure(folder)) return failed('settings', folder.failed);
  if ('gap' in folder) return failed('settings', folder.gap);
  return { check: check('settings', true), carry: { folder: folder.folder, engine: read.engine } };
}

/** Whether the value read back is the one put; a read that failed is its failure text. */
function readBack(value, word) {
  if (isFailure(value)) return `read failed: ${value.failed}`;
  return value?.word === word ? null : 'the value read back differs';
}

/** The store check: put, read back and delete one entry; the delete runs also when the value differs. */
function* storeStage(runId, word) {
  const key = `${SMOKE_PREFIX}${runId}`;
  const put = yield* attempt('smoke store put', async (io) => io.store.put(key, { word }));
  if (isFailure(put)) return check('store', false, `put failed: ${put.failed}`);
  const value = yield* attempt('smoke store get', async (io) => io.store.get(key));
  const gone = yield* attempt('smoke store delete', async (io) => io.store.delete(key));
  const problems = [readBack(value, word), isFailure(gone) ? `could not delete ${key}: ${gone.failed}` : null];
  const found = problems.filter((p) => p !== null);
  return check('store', found.length === 0, found.join('; '));
}

/** The text the first turn's answer holds, or why it is not the word. */
function wordProblem(outcome, word) {
  if (outcome.outcome !== 'done') return `the turn failed: ${outcome.reason ?? 'no reason'}`;
  const got = outcome.value?.word;
  return typeof got === 'string' && got.trim() === word ? null : 'the turn did not return the word';
}

/** The first turn: a new thread in the keeper folder that is given the word and must give it back. */
function* turnStage(deps, to, word) {
  const texts = yield* attempt('smoke templates', () => loadTemplates(deps.readFile, deps.templatesDir));
  if (isFailure(texts)) return failed('turn', texts.failed);
  const first = yield* agent({
    name: 'smoke turn',
    kind: 'smoke',
    project: to.folder,
    model: to.engine,
    workspace: { type: 'root' },
    title: 'Conductor smoke run',
    timeout: TURN_TIMEOUT,
    brief: render(texts.smoke, { word }),
  });
  const problem = wordProblem(first, word);
  if (problem !== null) return failed('turn', problem);
  if (first.thread === undefined) return failed('turn', 'the turn returned no thread');
  return {
    check: check('turn', true),
    carry: { thread: first.thread, threadId: first.threadId, again: texts['smoke-again'] },
  };
}

/** What the thread's settled flag adds to the check: nothing for a settled thread, else a note that never fails it. */
function* settledNote(deps, threadId) {
  if (threadId === undefined) return 'the thread id is unknown, so its state was not read';
  const shown = yield* attempt('smoke thread show', () => threadShow(deps.t3, threadId));
  if (isFailure(shown)) return `thread ${threadId} cannot be read: ${shown.failed}`;
  return shown.settled ? '' : `thread ${threadId} is not settled`;
}

/** The second turn: the same thread must still hold the word, and settle itself. */
function* sameThreadStage(deps, turned, word) {
  const second = yield* agent({
    name: 'smoke again',
    kind: 'smoke',
    thread: turned.thread,
    timeout: TURN_TIMEOUT,
    brief: turned.again,
  });
  const problem = wordProblem(second, word);
  if (problem !== null) return check('same thread', false, problem);
  return check('same thread', true, yield* settledNote(deps, turned.threadId));
}

function result(checks) {
  return { ok: checks.length === CHECKS && checks.every((c) => c.ok), checks };
}

/**
 * One smoke run: the settings, the store, one turn and a second message to the same thread. It stops at the first
 * failed check, and every outside call is an `attempt`, so a failure is a check's result and never a paused run.
 */
export function* smoke(payload, runId, deps) {
  const word = yield* step('smoke word', async () => deps.nonce());
  const settings = yield* settingsStage(deps, payload.board);
  if (settings.carry === null) return result([settings.check]);
  const store = yield* storeStage(runId, word);
  if (!store.ok) return result([settings.check, store]);
  const turn = yield* turnStage(deps, settings.carry, word);
  if (turn.carry === null) return result([settings.check, store, turn.check]);
  return result([settings.check, store, turn.check, yield* sameThreadStage(deps, turn.carry, word)]);
}
