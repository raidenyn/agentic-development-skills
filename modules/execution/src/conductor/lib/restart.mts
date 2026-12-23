import { createBranch, postComment, readBack, readComments, setNumber, setText } from './board.mts';
import { freeBranch } from './free-branch.mts';
import { freshItem } from './fresh-claim.mts';
import { attemptOf, issueName, launchKeyOf, runThreadOf } from './items.mts';
import { openThread } from './launch.mts';
import { applyBrief, continueMessage, itemBrief, loadTemplates, render, startBrief } from './messages.mts';
import { attempt, isFailure } from './ops.mts';
import { doing, hintedItem, planKey, planRestart } from './restart-read.mts';
import { boardKey } from './run-key.mts';
import { sendMessage, threadShow } from './server.mts';
import { resetState, stateKey } from './states.mts';
import type {
  BriefBase,
  FieldIds,
  Op,
  RestartHint,
  RestartPlan,
  RestartReport,
  Store,
  TickCtx,
} from './conductor.types.mts';

type Continue = Extract<RestartPlan, { do: 'continue' }>;
type Replace = Extract<RestartPlan, { do: 'replace' }>;

/** What a continued thread is asked to look at. */
const LOOK = 'the owner asked for a restart of this task; go on with it where it stopped';

/** The whole-board gap, or the gap of the hinted repository, that refuses a restart; null when there is none. */
function gapReason(ctx: TickCtx, hint: RestartHint): string | null {
  if (ctx.boardGaps.length > 0) return ctx.boardGaps[0]!;
  if ('gap' in ctx.board.fields) return ctx.board.fields.gap;
  const repo = hint.repo.toLowerCase();
  const gapped = ctx.gapped.find((name) => name.toLowerCase() === repo);
  if (gapped === undefined) return null;
  return ctx.repoGaps.find((gaps) => gaps.repo === gapped)?.gaps[0] ?? `the repository ${gapped} has a gap`;
}

// ---- continued ----

/** Starts a new state for the item and wakes its idle thread; what the thread does when it may get no message. */
async function continueThread(ctx: TickCtx, store: Store, plan: Continue): Promise<{ busy: string | null }> {
  const { deps } = ctx;
  const { item, thread } = plan;
  const { repository, number } = item.content;
  const claim = { projectId: ctx.board.ref.id, repo: repository.nameWithOwner, issue: number, agent: ctx.agent };
  const fresh = await freshItem(deps, claim);
  if (!fresh.ok) throw new Error(fresh.reason);
  if (runThreadOf(fresh.item) !== thread) throw new Error('"Run thread" changed since it was read');
  const templates = await loadTemplates(deps.readFile, deps.templatesDir);
  await resetState(store, stateKey(claim.repo, claim.issue));
  const busy = doing(await threadShow(deps.t3, thread));
  if (busy === null) await sendMessage(deps.t3, thread, continueMessage(templates, launchKeyOf(item), LOOK));
  return { busy };
}

// ---- restarted ----

/** The item read fresh right before a write: still the agent's claim, at the attempt and the thread the plan expects. */
async function guard(ctx: TickCtx, plan: Replace, expected: readonly number[]): Promise<void> {
  const fresh = await freshItem(ctx.deps, plan.facts);
  if (!fresh.ok) throw new Error(fresh.reason);
  if (runThreadOf(fresh.item) !== (plan.old ?? '')) throw new Error('"Run thread" changed since it was read');
  const now = attemptOf(fresh.item);
  if (!expected.includes(now)) throw new Error(`"Attempt" is ${now}, not ${expected.join(' or ')}`);
}

const fieldsOf = (ctx: TickCtx): FieldIds => {
  const { fields } = ctx.board;
  if ('gap' in fields) throw new Error(fields.gap);
  return fields;
};

async function free(ctx: TickCtx, plan: Replace, store: Store): Promise<void> {
  const { repo, issue, attempt: n } = plan.facts;
  await guard(ctx, plan, [n - 1, n]);
  await freeBranch(ctx.deps, store, stateKey(repo, issue), plan.free);
}

async function writeAttempt(ctx: TickCtx, plan: Replace): Promise<void> {
  const { attempt: n } = plan.facts;
  if (plan.attemptSet) return;
  await guard(ctx, plan, [n - 1]);
  await setNumber(ctx.deps.gh, { itemId: plan.itemId, projectId: plan.facts.projectId }, fieldsOf(ctx).attempt, n);
  await readBack(ctx.deps.gh, plan.facts, (item) => item.attempt?.number === n, 'attempt');
}

async function comment(ctx: TickCtx, plan: Replace): Promise<void> {
  const { deps } = ctx;
  const { repo, issue, attempt: n } = plan.facts;
  await guard(ctx, plan, [n]);
  const templates = await loadTemplates(deps.readFile, deps.templatesDir);
  const body = render(templates['restart-comment'], { attempt: String(n), previousThread: plan.old ?? 'none' });
  const comments = await readComments(deps, repo, issue);
  if (comments === null) throw new Error('the comments of the issue cannot be read');
  const head = body.split('\n').slice(0, 2).join('\n');
  const there = comments.some(
    (c) => c.author === ctx.agent && c.body.replaceAll('\r\n', '\n').split('\n').slice(0, 2).join('\n') === head,
  );
  if (!there) await postComment(deps, repo, issue, body);
}

async function branch(ctx: TickCtx, plan: Replace): Promise<void> {
  if (!plan.createBranch) return;
  await guard(ctx, plan, [plan.facts.attempt]);
  await createBranch(ctx.deps.gh, { ...plan.facts, issueId: plan.issueId });
}

/** The first instruction of the new thread: the apply instruction past the plan, else the one of the item's kind. */
async function instruction(ctx: TickCtx, plan: Replace): Promise<string> {
  const { deps, settings } = ctx;
  const { model, target, kind, skill, oldWorktree } = plan;
  const { board, repo, issue, attempt: n, branch: name } = plan.facts;
  const templates = await loadTemplates(deps.readFile, deps.templatesDir);
  const base: BriefBase = { board, repo, issue, attempt: n, branch: name, runId: ctx.runId };
  if (target !== null) return applyBrief(templates, base, model, settings, target);
  if (kind === null) return startBrief(templates, base, model, settings);
  return itemBrief(templates, base, model, settings, { kind, skill: skill! }, oldWorktree);
}

async function thread(ctx: TickCtx, plan: Replace): Promise<{ thread: string }> {
  const { facts, model } = plan;
  const message = await instruction(ctx, plan);
  await guard(ctx, plan, [facts.attempt]);
  const { project, branch: name } = facts;
  const opened = await openThread(ctx.deps, { project, branch: name, launchKey: planKey(plan), model, message });
  if (!opened.ok) throw new Error(opened.reason);
  return { thread: opened.thread };
}

async function record(ctx: TickCtx, plan: Replace, id: string): Promise<void> {
  const { projectId, attempt: n } = plan.facts;
  await guard(ctx, plan, [n]);
  await setText(ctx.deps.gh, { itemId: plan.itemId, projectId }, fieldsOf(ctx).runThread, id);
  await readBack(ctx.deps.gh, plan.facts, (item) => runThreadOf(item) === id, 'run-thread');
}

/** The steps before the thread, in the spec's order; each reads whether its effect is there already. */
const BEFORE = { free, attempt: writeAttempt, comment, branch };

type Outcome = Pick<RestartReport, 'outcome' | 'reason' | 'thread'>;

/** A step that failed: what was made stays, and the same command goes on from there. */
const brokeOff = (step: string, why: string, id?: string): Outcome => ({
  outcome: 'refused',
  reason: `the step "${step}" failed: ${why}; give the same command again to go on`,
  ...(id === undefined ? {} : { thread: id }),
});

function* replace(ctx: TickCtx, plan: Replace, name: (what: string) => string): Generator<Op, Outcome, unknown> {
  for (const [step, make] of Object.entries(BEFORE)) {
    if (step === 'branch' && !plan.createBranch) continue;
    const made = yield* attempt(name(step), async (io) => {
      await make(ctx, plan, io.store);
      return true;
    });
    if (isFailure(made)) return brokeOff(step, made.failed);
  }
  const opened = yield* attempt(name('thread'), () => thread(ctx, plan));
  if (isFailure(opened)) return brokeOff('thread', opened.failed);
  const recorded = yield* attempt(name('record'), async () => {
    await record(ctx, plan, opened.thread);
    return true;
  });
  if (isFailure(recorded)) return brokeOff('record', recorded.failed, opened.thread);
  return { outcome: 'restarted', thread: opened.thread };
}

function* made(ctx: TickCtx, hint: RestartHint): Generator<Op, Outcome, unknown> {
  const gap = gapReason(ctx, hint);
  if (gap !== null) return { outcome: 'refused', reason: gap };
  const name = (what: string) => `restart ${what} ${hint.repo}#${hint.issue} ${boardKey(ctx.board.ref.url)}`;
  const plan = yield* attempt(name('plan'), (io) => planRestart(ctx, io.store, hint));
  if (isFailure(plan)) return { outcome: 'refused', reason: plan.failed };
  if (plan.do === 'refuse') return { outcome: 'refused', reason: plan.reason };
  // The facts of this tick are older than the restart, so the thread table judges the item on the next one.
  ctx.settled.add(plan.do === 'continue' ? plan.item.id : plan.itemId);
  if (plan.do === 'replace') return yield* replace(ctx, plan, name);
  const sent = yield* attempt(name('continue'), (io) => continueThread(ctx, io.store, plan));
  if (isFailure(sent)) return { ...brokeOff('continue', sent.failed), thread: plan.thread };
  const said = { outcome: 'continued', thread: plan.thread } as const;
  return sent.busy === null ? said : { ...said, reason: `nothing was sent, since the thread ${sent.busy}` };
}

/** The owner's restart of one item, in the hand tick that names it; every other tick restarts nothing. */
export function* restart(ctx: TickCtx): Generator<Op, void, unknown> {
  if (ctx.input.trigger !== 'hand' || ctx.input.restart === undefined) return;
  const hint = ctx.input.restart;
  const item = hintedItem(ctx, hint);
  const issue = item === undefined ? `${hint.repo}#${hint.issue}` : issueName(item);
  const outcome = yield* made(ctx, hint);
  ctx.reports = [...(ctx.reports ?? []), { issue, attempt: hint.attempt, ...outcome }];
}
