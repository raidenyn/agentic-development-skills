import { claimItem, recordThread } from './lib/claim.mts';
import { openThread } from './lib/launch.mts';
import { itemBrief, loadTemplates, startBrief } from './lib/messages.mts';
import { notifyItem } from './lib/notices.mts';
import { attempt, isFailure, named, skip, stop, within } from './lib/ops.mts';
import { boardPool, launchKey, runNaming } from './lib/run-key.mts';
import type {
  BriefBase,
  ClaimResult,
  Deps,
  LaunchResult,
  Op,
  OrdinaryInput,
  RunEnd,
  RunInput,
  StoreFailure,
} from './lib/conductor.types.mts';

type Claimed = Extract<ClaimResult, { ok: true }>;

/** The item's visible thread with its first instruction, or why it was not opened. */
async function launch(deps: Deps, input: OrdinaryInput, runId: string, claimed: Claimed): Promise<LaunchResult> {
  const { facts, plan, settings } = claimed;
  const base: BriefBase = {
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
      : itemBrief(templates, base, plan, settings, facts.item);
  return openThread(deps, {
    project: facts.project,
    branch: facts.branch,
    launchKey: facts.launchKey,
    model: plan,
    message,
  });
}

/** One notice about a start that needs the owner; it changes nothing about how the run ends. */
function* tellOwner(
  deps: Deps,
  input: OrdinaryInput,
  what: { key: string; reason: string; need: string },
): Generator<Op, void, unknown> {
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

const LEFT_BRANCH_NEED =
  'remove the worktree and the local branch when their work is not needed; the next tick then starts the task';
const LAUNCH_NEED = 'look at the reason below; the claim stays, and the next tick records a thread that was opened';

function* claimRefused(
  deps: Deps,
  input: OrdinaryInput,
  claimed: Extract<ClaimResult, { ok: false }>,
): Generator<Op, RunEnd, unknown> {
  const { reason, leftBranch } = claimed;
  if (leftBranch !== undefined) {
    yield* tellOwner(deps, input, { key: `left branch ${leftBranch}`, reason, need: LEFT_BRANCH_NEED });
  }
  return yield* claimed.end === 'skipped' ? skip(reason) : stop(reason);
}

/** Opens the claimed item's thread and records it. */
function* openAndRecord(
  deps: Deps,
  input: OrdinaryInput,
  runId: string,
  claimed: Claimed,
): Generator<Op, RunEnd, unknown> {
  const opened: LaunchResult | StoreFailure = yield* attempt('open-thread', () => launch(deps, input, runId, claimed));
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
export function* startItem(input: RunInput, runId: string, deps: Deps): Generator<Op, RunEnd, unknown> {
  yield* named(runNaming(input));
  // The old restart still starts a run of this workflow; only a first attempt is started here.
  if ('resume' in input) return yield* stop(`${launchKey(input.repo, input.issue, input.attempt)} is no first attempt`);
  return yield* within(boardPool(input.board), function* () {
    const claimed = yield* attempt('claim', () => claimItem(deps, input));
    if (isFailure(claimed)) return yield* stop(claimed.failed);
    if (!claimed.ok) return yield* claimRefused(deps, input, claimed);
    return yield* openAndRecord(deps, input, runId, claimed);
  });
}
