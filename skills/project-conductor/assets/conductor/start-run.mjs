// Generated from modules/execution/src/conductor/start-run.mts by scripts/build.mts. Do not edit.
import { claimItem, recordThread } from './lib/claim.mjs';
import { openThread } from './lib/launch.mjs';
import { itemBrief, loadTemplates, startBrief } from './lib/messages.mjs';
import { LEFT_BRANCH_NEED, notifyItem } from './lib/notices.mjs';
import { attempt, isFailure, named, skip, stop, within } from './lib/ops.mjs';
import { boardPool, runNaming } from './lib/run-key.mjs';

/** The item's visible thread with its first instruction, or why it was not opened. */
async function launch(deps, input, runId, claimed) {
  const { facts, plan, settings } = claimed;
  const base = {
    board: input.board,
    repo: facts.repo,
    issue: facts.issue,
    attempt: facts.attempt,
    branch: facts.branch,
    runId,
  };
  const templates = await loadTemplates(deps.readFile, deps.templatesDir);
  const message =
    facts.item === undefined
      ? startBrief(templates, base, plan, settings)
      : itemBrief(templates, base, plan, settings, { kind: facts.item, skill: facts.skill });
  return openThread(deps, {
    project: facts.project,
    branch: facts.branch,
    launchKey: facts.launchKey,
    model: plan,
    message,
  });
}

/** One notice about a start that needs the owner; it changes nothing about how the run ends. */
function* tellOwner(deps, input, what) {
  yield* attempt('notice', (io) =>
    notifyItem(deps, io.store, {
      board: input.board,
      repo: input.repo,
      issue: input.issue,
      attempt: input.attempt,
      thread: null,
      key: what.key,
      reason: 'the task could not be started',
      need: what.need,
      text: what.reason,
    }),
  );
}

const LAUNCH_NEED =
  'look at the reason below; the next tick records a thread that was opened, else it makes the task Ready again and tries again, with a growing pause of up to an hour';

function* claimRefused(deps, input, claimed) {
  const { reason, leftBranch } = claimed;
  if (leftBranch !== undefined) {
    yield* tellOwner(deps, input, { key: `left branch ${leftBranch}`, reason, need: LEFT_BRANCH_NEED });
  }
  return yield* claimed.end === 'skipped' ? skip(reason) : stop(reason);
}

/** Opens the claimed item's thread and records it. */
function* openAndRecord(deps, input, runId, claimed) {
  const opened = yield* attempt('open-thread', () => launch(deps, input, runId, claimed));
  if (isFailure(opened) || !opened.ok) {
    const reason = isFailure(opened) ? opened.failed : opened.reason;
    yield* tellOwner(deps, input, { key: `start ${reason}`, reason, need: LAUNCH_NEED });
    return yield* stop(reason);
  }
  const refused = yield* attempt('record-thread', () => recordThread(deps, claimed.facts, opened.thread));
  if (isFailure(refused)) return yield* stop(refused.failed);
  if (refused !== null) return yield* stop(refused);
  return { outcome: 'completed', thread: opened.thread };
}

/**
 * The start run: claims one Ready item, opens its visible thread and records it, all inside the board's lock. The
 * thread does the work; the run waits for nothing, and every failure ends it stopped with the reason.
 */
export function* startItem(input, runId, deps) {
  yield* named(runNaming(input));
  return yield* within(boardPool(input.board), function* () {
    const claimed = yield* attempt('claim', () => claimItem(deps, input));
    if (isFailure(claimed)) return yield* stop(claimed.failed);
    if (!claimed.ok) return yield* claimRefused(deps, input, claimed);
    return yield* openAndRecord(deps, input, runId, claimed);
  });
}
