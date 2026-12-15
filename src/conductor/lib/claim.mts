import { createHash } from 'node:crypto';
import {
  agentLogin,
  assignAgent,
  createBranch,
  launchKeyThreads,
  readAllLabels,
  readBack,
  readBoard,
  readComments,
  readReadmeById,
  readRepo,
  rereadIssue,
  setNumber,
  setOption,
  setText,
} from './board.mts';
import { ADMISSION_ROLES, itemKind, overflowNames, phaseAdmission, takenReasons, trustReason } from './admission.mts';
import { CommandError, fail } from './github.mts';
import { acquired, emptyLedger } from './ledger.mts';
import { readTakeovers } from './owner.mts';
import { readRecordRequired } from './run-record.mts';
import { launchKey, branchName, runKey } from './run-key.mts';
import {
  answerBrief,
  applyBrief,
  careBrief,
  closeBrief,
  continueBrief,
  loadTemplates,
  planningBrief,
  startBrief,
} from './messages.mts';
import { resolveCell } from './models.mts';
import { findPullRequest } from './pr.mts';
import { readInUse } from './ready.mts';
import { environmentId, threadShow } from './server.mts';
import { gapMessage, namesServer, parseSettings } from './settings.mts';
import {
  expectedSnapshot,
  GUARD_FIELDS,
  holds,
  linkedNames,
  show,
  snapshotOf,
  sortedSet,
  transitionSpec,
} from './snapshot.mts';
import type {
  BoardItem,
  BriefBase,
  Caller,
  ClaimFacts,
  ClaimSnapshot,
  Current,
  Deps,
  Done,
  FieldIds,
  ClaimGuardOutcome,
  GuardOptions,
  GuardOutcome,
  GuardRead,
  HoldCheck,
  Intent,
  Io,
  JudgedGuard,
  LookBase,
  LookCheck,
  LookInput,
  LookOutcome,
  LookRead,
  Ledger,
  LedgerStore,
  Op,
  OrdinaryInput,
  OwnedCheck,
  OwnedGuard,
  OwnedResult,
  ResolveOutcome,
  Resolved,
  Settings,
  StateWriter,
  TakeoverCheck,
  TakeoverRule,
  TemplateSet,
  ThreadShow,
  Transition,
  TransitionSpec,
  TurnGuardOutcome,
  TurnSpec,
} from './conductor.types.mts';

export { expectedSnapshot, transitionSpec } from './snapshot.mts';

const TASK_KEY = /^<!-- task: [a-z0-9-]+\/[a-z0-9-]+\/[0-9]+ -->$/;
const PLAN_KEY = /^<!-- plan: [a-z0-9-]+\/[a-z0-9-]+ -->$/;
const BODY_CHANGED = 'the issue body changed since the look';
/** The reason a run stops with code `takeover` when its guard finds the attempt taken over. */
export const TAKEN_OVER = 'taken over by the owner';

/** Whether `url` names `github.com/<repo>`: host and path only, case ignored; credentials are dropped. */
export function originMatches(url: string, repo: string): boolean {
  const m = /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^@/\s]*@)?([^/:\s]+)[:/](.+?)(?:\.git)?\/?$/i.exec(url.trim());
  return m !== null && m[1]!.toLowerCase() === 'github.com' && m[2]!.toLowerCase() === repo.toLowerCase();
}

const NO_ORIGIN_ANSWERS = [/No such remote/, /not a git repository/, /cannot change to/];

/** Whether the folder's origin names the repository; a folder with no origin does not, and any other git failure throws. */
async function originOf(deps: Deps, folder: string, repo: string): Promise<boolean> {
  const r = await deps.git(['-C', folder, 'remote', 'get-url', 'origin']);
  if (r.code === 0) return originMatches(r.stdout, repo);
  if (r.code !== null && !r.timedOut && NO_ORIGIN_ANSWERS.some((p) => p.test(r.stderr))) return false;
  fail('git remote get-url', r);
}

async function threadsOf(deps: Deps, folder: string, key: string): Promise<string[] | { error: string }> {
  try {
    return await launchKeyThreads(deps.t3, folder, key);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** The look's reads without the thread search and the models. The origin URL never leaves it: only whether it names the repository. */
export async function readAdmission(
  deps: Deps,
  input: Pick<OrdinaryInput, 'board' | 'repo' | 'issue' | 'project'>,
): Promise<LookBase> {
  const { board, repo, issue, project } = input;
  const [boardRead, env, canonical, agent, matches] = await Promise.all([
    readBoard(deps.gh, board),
    environmentId(deps.readFile, deps.t3Home),
    readRepo(deps.gh, repo),
    agentLogin(deps.gh),
    originOf(deps, project, repo),
  ]);
  const { items, editIds, edits, editsComplete } = await rereadIssue(deps.gh, repo, issue, boardRead.projectId);
  return {
    settings: parseSettings(boardRead.readme),
    environmentId: env,
    items,
    editIds,
    edits,
    editsComplete,
    repo: canonical,
    agent,
    fields: boardRead.fields,
    projectId: boardRead.projectId,
    originMatches: matches,
  };
}

/** Every read of the look: the admission reads, then the models and the launch key's threads. */
export async function readLook(deps: Deps, input: OrdinaryInput): Promise<LookRead> {
  const base = await readAdmission(deps, input);
  const settings = base.settings.settings;
  const cell = (role: (typeof ADMISSION_ROLES)[number]) =>
    resolveCell(role, settings.model[role], deps.readFile, deps.t3Home);
  const [plan, implement, threads] = await Promise.all([
    cell('plan'),
    cell('implement'),
    threadsOf(deps, input.project, launchKey(input.repo, input.issue, input.attempt)),
  ]);
  return { ...base, models: { plan, implement }, threads };
}

/** The guard's part of an admission read. */
export function guardReadOf(read: LookBase): GuardRead {
  return {
    settings: read.settings,
    environmentId: read.environmentId,
    items: read.items,
    editIds: read.editIds,
    edits: read.edits,
    editsComplete: read.editsComplete,
  };
}

const itemOf = (r: LookBase): BoardItem | undefined => (r.items.length === 1 ? r.items[0] : undefined);
const firstLine = (body: string): string => (body.split('\n')[0] ?? '').replace(/\r$/, '');
const phaseOf = (item: BoardItem): string | null => item.phase?.name ?? null;

function checkSettings(r: Pick<LookBase, 'settings' | 'environmentId'>): string | null {
  const gap = r.settings.gaps[0];
  if (gap !== undefined) return `settings gap: ${gapMessage(gap)}`;
  if (!namesServer(r.settings.settings, r.environmentId)) {
    return `the board names another conductor: ${r.settings.settings.conductor ?? 'none'}`;
  }
  return null;
}

function itemKindReason(r: LookBase, allowClosed: boolean): string | null {
  const item = itemOf(r);
  if (item === undefined)
    return r.items.length === 0 ? 'item not on the board' : 'issue sits on the board more than once';
  if (item.isArchived) return 'item archived';
  if (!allowClosed && item.content.state !== 'OPEN') return 'issue is closed';
  const line = firstLine(item.content.body);
  if (!TASK_KEY.test(line) && !PLAN_KEY.test(line)) return 'no task key on the first line';
  return null;
}

function checkItemKind(r: LookBase): string | null {
  return itemKindReason(r, false);
}

function checkPhase(r: LookBase): string | null {
  const phase = phaseAdmission(itemOf(r)!);
  return phase.ok ? null : phase.reason;
}

function checkBlockers(r: LookBase): string | null {
  const open = itemOf(r)!.content.blockedBy.nodes.filter((b) => b.state === 'OPEN');
  return open.length > 0 ? `blocker open: ${open.map((b) => `#${b.number}`).join(', ')}` : null;
}

function checkReady(r: LookBase, input: LookInput): string | null {
  const status = itemOf(r)!.status;
  if (status?.name !== 'Ready') return 'Status is not Ready';
  return status.updatedAt === input.ready ? null : `ready stamp changed: ${status.updatedAt}`;
}

function checkOverflow(r: LookBase): string | null {
  const over = overflowNames(itemOf(r)!);
  return over.length > 0 ? `overflow: ${over.join(',')}` : null;
}

function checkTaken(r: LookBase): string | null {
  const taken = takenReasons(itemOf(r)!, false);
  return taken.length > 0 ? `taken: ${taken.join(',')}` : null;
}

function checkTrust(r: LookBase): string | null {
  return trustReason(itemOf(r)!, r.agent);
}

function checkRepository(r: LookBase, input: LookInput): string | null {
  if ('unreadable' in r.repo) return `repository unreadable: ${input.repo}`;
  if (r.repo.nameWithOwner !== input.repo)
    return `repository spelled ${input.repo}, not ${r.repo.nameWithOwner} as GitHub has it`;
  if (r.repo.defaultBranch === null) return 'no default branch';
  return r.repo.push ? null : 'no push permission';
}

function checkFields(r: LookBase): string | null {
  return 'gap' in r.fields ? `field gap: ${r.fields.gap}` : null;
}

function checkOrigin(r: LookBase, input: LookInput): string | null {
  return r.originMatches ? null : `origin does not name github.com/${input.repo}`;
}

const BASE_CHECKS: LookCheck[] = [
  checkSettings,
  checkItemKind,
  checkPhase,
  checkBlockers,
  checkReady,
  checkOverflow,
  checkTaken,
  checkTrust,
  checkRepository,
  checkFields,
  checkOrigin,
];

const RESTART_CHECKS: LookCheck[] = [
  checkSettings,
  checkItemKind,
  checkPhase,
  checkBlockers,
  checkOverflow,
  checkTrust,
  checkRepository,
  checkFields,
];

/** The look's checks a restart's proof makes: an ordinary task, its trust at this revision and the repository. */
export function restartReason(read: LookBase, input: LookInput): string | null {
  const item = itemOf(read);
  const allowClosed = item !== undefined && itemKind(item) !== null;
  for (const check of RESTART_CHECKS) {
    const failed = check === checkItemKind ? itemKindReason(read, allowClosed) : check(read, input);
    if (failed !== null) return failed;
  }
  return null;
}

function firstFailure(read: LookBase, input: LookInput): string | null {
  for (const check of BASE_CHECKS) {
    const failed = check(read, input);
    if (failed !== null) return failed;
  }
  return null;
}

function modelGap(r: LookRead): string | null {
  for (const role of ADMISSION_ROLES) {
    const outcome = r.models[role];
    if (!outcome.ok) return `${role} model: ${outcome.gap}`;
  }
  return null;
}

function threadGap(r: LookRead, input: Pick<OrdinaryInput, 'repo' | 'issue' | 'attempt'>): string | null {
  if (!Array.isArray(r.threads)) return `thread search failed: ${r.threads.error}`;
  return r.threads.length > 0 ? `taken: thread ${launchKey(input.repo, input.issue, input.attempt)}` : null;
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

export function factsOf(r: LookBase, input: Pick<OrdinaryInput, 'repo' | 'issue' | 'attempt' | 'project'>): ClaimFacts {
  const item = itemOf(r)!;
  const repo = r.repo as Exclude<LookRead['repo'], { unreadable: true }>;
  const phase = phaseOf(item);
  const branch = branchName({
    number: item.content.number,
    title: item.content.title,
    body: item.content.body,
    phase,
  })!;
  const kind = itemKind(item);
  return {
    itemId: item.id,
    issueId: item.content.id,
    projectId: r.projectId,
    repo: repo.nameWithOwner,
    owner: repo.owner,
    issue: input.issue,
    attempt: input.attempt,
    agent: r.agent,
    defaultBranch: repo.defaultBranch!,
    branch,
    launchKey: launchKey(input.repo, input.issue, input.attempt),
    project: input.project,
    ...(kind === null ? {} : { item: kind }),
    fields: r.fields as FieldIds,
    revision: { bodySha256: sha256(item.content.body), lastEditId: r.editIds[0] ?? null },
    before: snapshotOf(item, linkedNames(item)),
  };
}

/** The look's decision: the first failing check as `reason`, or the claim facts alone (no body, no edit history). */
export function judgeLook(read: LookRead, input: OrdinaryInput): LookOutcome {
  const reason = firstFailure(read, input) ?? modelGap(read) ?? threadGap(read, input);
  return reason === null ? { ok: true, facts: factsOf(read, input) } : { ok: false, reason };
}

/** The look's checks again, without the thread search and the models, and the issue revision must equal the facts. */
export function admission(read: LookBase, input: LookInput, facts: ClaimFacts): string | null {
  const failed = firstFailure(read, input);
  if (failed !== null) return failed;
  const same = sha256(itemOf(read)!.content.body) === facts.revision.bodySha256;
  return same && (read.editIds[0] ?? null) === facts.revision.lastEditId ? null : BODY_CHANGED;
}

/** The claimed branch (design D6, the branch field after the pull request), or `'ambiguous'`. */
export function claimedBranches(item: BoardItem, repo: string, branchDone: boolean): string[] | 'ambiguous' {
  const linked = linkedNames(item);
  if (linked.length > 0) return linked;
  if (!branchDone) return [];
  const closing = item.content.closedByPullRequestsReferences;
  if (closing.totalCount > closing.nodes.length) return 'ambiguous';
  const own = closing.nodes.filter((p) => !p.isCrossRepository && p.headRepository?.nameWithOwner === repo);
  const heads = sortedSet(own.map((p) => p.headRefName));
  return heads.length > 1 ? 'ambiguous' : heads;
}

function fieldSpecReason(
  actual: ClaimSnapshot,
  expected: ClaimSnapshot,
  current: Current | null,
  field: keyof ClaimSnapshot,
  label: string,
): string | null {
  const stamp = expected.statusStamp;
  const spec = current?.spec.field === field ? current.spec : null;
  if (spec === null) {
    return holds(field, actual, expected[field], stamp)
      ? null
      : `${label} is ${show(actual[field])}, expected ${show(expected[field])}`;
  }
  if (holds(field, actual, spec.before, stamp)) return null;
  if (current!.intentRecorded && holds(field, actual, spec.target, stamp)) return null;
  const allowed = current!.intentRecorded ? ` or ${show(spec.target)}` : '';
  return `${label} is ${show(actual[field])}, expected ${show(spec.before)}${allowed}`;
}

function fieldReason(
  actual: ClaimSnapshot,
  expected: ClaimSnapshot,
  current: Current | null,
  skipStatus = false,
): string | null {
  for (const [field, label] of GUARD_FIELDS) {
    if (skipStatus && field === 'status') continue;
    const reason = fieldSpecReason(actual, expected, current, field, label);
    if (reason !== null) return reason;
  }
  return null;
}

/**
 * Whether a close run's changed body passes: the edit history is complete, every edit after the facts' revision was
 * made by the agent and none was deleted; with no edit at the look, the oldest entry (the original text) is left out.
 */
function closeEditAllowed(read: GuardRead, facts: ClaimFacts): boolean {
  if (!read.editsComplete) return false;
  const older = facts.revision.lastEditId;
  const at = older === null ? read.edits.length - 1 : read.edits.findIndex((e) => e.id === older);
  if (older !== null && at < 0) return false;
  const after = read.edits.slice(0, Math.max(0, at));
  return after.length > 0 && after.every((e) => e.editor === facts.agent && !e.deleted);
}

function identityReason(read: GuardRead, item: BoardItem, facts: ClaimFacts): string | null {
  if (item.id !== facts.itemId) return 'not the claimed item';
  if (item.content.id !== facts.issueId) return 'not the claimed issue';
  if (item.isArchived) return 'item archived';
  const same = sha256(item.content.body) === facts.revision.bodySha256;
  if (same && (read.editIds[0] ?? null) === facts.revision.lastEditId) return null;
  return facts.item === 'close' && closeEditAllowed(read, facts) ? null : BODY_CHANGED;
}

const refuse = (reason: string, closedOrGone = false): JudgedGuard => ({ ok: false, reason, closedOrGone });

/** Pure: closed or gone first, then the item, the revision, the settings and every claim field. */
export function judgeGuard(
  read: GuardRead,
  facts: ClaimFacts,
  done: readonly Done[],
  current: Current | null,
  opts: GuardOptions = {},
): JudgedGuard {
  if (read.items.length !== 1) {
    return refuse(read.items.length === 0 ? 'item not on the board' : 'issue sits on the board more than once');
  }
  const item = read.items[0]!;
  const closed = item.content.state !== 'OPEN';
  if (closed && opts.closedOk !== true) return refuse('issue is closed', true);
  const branchDone = done.some((d) => d.t === 'branch');
  const branches = claimedBranches(item, facts.repo, branchDone);
  if (branches === 'ambiguous') return refuse('the claimed branch is ambiguous');
  if (branchDone && branches.length === 0) return refuse(`the branch ${facts.branch} is gone`, true);
  const reason =
    identityReason(read, item, facts) ??
    checkSettings(read) ??
    fieldReason(snapshotOf(item, branches), expectedSnapshot(facts, done), current, closed && opts.closedOk === true);
  return reason === null ? { ok: true, item } : refuse(reason);
}

async function readGuard(deps: Deps, facts: ClaimFacts): Promise<GuardRead> {
  const [readme, env, reread] = await Promise.all([
    readReadmeById(deps.gh, facts.projectId),
    environmentId(deps.readFile, deps.t3Home),
    rereadIssue(deps.gh, facts.repo, facts.issue, facts.projectId),
  ]);
  return {
    settings: parseSettings(readme),
    environmentId: env,
    items: reread.items,
    editIds: reread.editIds,
    edits: reread.edits,
    editsComplete: reread.editsComplete,
  };
}

/** After phase-implement or phase-care, a closed issue or gone branch whose pull request merged is the merged route. */
async function failed(
  deps: Deps,
  facts: ClaimFacts,
  done: readonly Done[],
  judged: { reason: string; closedOrGone: boolean },
): Promise<ClaimGuardOutcome> {
  const phased = done.some((d) => d.t === 'phase-implement' || d.t === 'phase-care');
  if (judged.closedOrGone && phased) {
    const found = await findPullRequest(deps.gh, facts);
    if (found.kind === 'one' && found.pr.state === 'MERGED') {
      return { kind: 'merged', url: found.pr.url, number: found.pr.number };
    }
  }
  return { kind: 'fail', reason: judged.reason };
}

const BLOCKED = 'blocked';

/** The channel a held run waits on: `<run id>/hold`. */
export function holdChannel(runId: string): string {
  return `${runId}/hold`;
}

/** The channel a run waiting in care is woken on: `<run id>/care`. */
export function careChannel(runId: string): string {
  return `${runId}/care`;
}

/** Whether the ledger records the issue's `blocked` as this run's own question label: only `adding` and `own` are. */
function ownQuestionLabel(ledger: Ledger): boolean {
  const state = ledger.question?.label;
  return state === 'adding' || state === 'own';
}

/**
 * Whether the issue's `blocked` holds the run: not the run's own question label and not the restart's own label. An
 * incomplete label list is never read as "no blocked": a caller that has not resolved it refuses the turn.
 */
export function heldByLabel(item: BoardItem, ledger: Ledger): boolean {
  const labels = item.content.labels;
  if (labels.totalCount > labels.nodes.length) return true;
  if (!labels.nodes.some((l) => l.name === BLOCKED)) return false;
  if (ledger.restartLabel === 'held') return false;
  return !ownQuestionLabel(ledger);
}

/** The agent's takeover comments on the issue; a failed comments read throws, never reads as none. */
async function takeoverComments(deps: Deps, facts: ClaimFacts): Promise<ReturnType<typeof readTakeovers>> {
  const comments = await readComments(deps, facts.repo, facts.issue);
  if (comments === null) throw new CommandError('the issue comments cannot be read');
  return readTakeovers(comments.filter((c) => c.author === facts.agent));
}

/** Whether a takeover comment is for this claim: an ordinary run names this run, a restart its attempt not seen. */
function matchesTakeover(
  t: ReturnType<typeof readTakeovers>[number],
  facts: ClaimFacts,
  runId: string,
  seen: readonly number[] | null,
): boolean {
  return seen === null ? t.runId === runId : t.attempt === facts.attempt && !seen.includes(t.id);
}

/** Whether the run record or an agent takeover comment shows this attempt was taken over. */
export async function takenOver(
  deps: Deps,
  io: Io,
  facts: ClaimFacts,
  runId: string,
  seen: readonly number[] | null,
): Promise<boolean> {
  const record = await readRecordRequired(io.store, runId);
  if (record?.takeover === true || record?.ownerCancel === true) return true;
  const found = await takeoverComments(deps, facts);
  return found.some((t) => matchesTakeover(t, facts, runId, seen));
}

/** A restart's first guard after its thread launched: its own accepted take-over waits for the record-only turn. */
async function ownTakeoverState(
  deps: Deps,
  io: Io,
  facts: ClaimFacts,
  runId: string,
  seen: readonly number[],
): Promise<{ takenOver: boolean; ownOnly: boolean }> {
  const record = await readRecordRequired(io.store, runId);
  if (record?.ownerCancel === true) return { takenOver: true, ownOnly: false };
  const own = record?.takeover === true;
  const found = await takeoverComments(deps, facts);
  const other = found.some((t) => matchesTakeover(t, facts, runId, seen) && !(own && t.runId === runId));
  return { takenOver: other, ownOnly: own && !other };
}

/** The guard's take-over answer, and whether a launched restart's first guard skips the hold for its own take-over. */
export async function takeoverStatus(
  deps: Deps,
  check: TakeoverCheck,
  facts: ClaimFacts,
): Promise<{ takenOver: boolean; ownOnly: boolean }> {
  if (check.own === true) return ownTakeoverState(deps, check.io, facts, check.runId, check.seen ?? []);
  return { takenOver: await takenOver(deps, check.io, facts, check.runId, check.seen), ownOnly: false };
}

/** A guard's take-over check, with the exception a launched restart's first guard takes. */
export async function takenOverFor(deps: Deps, check: TakeoverCheck, facts: ClaimFacts): Promise<boolean> {
  return (await takeoverStatus(deps, check, facts)).takenOver;
}

/** The guard with the read it judged, for a caller that renders from the same settings; no hold check. */
async function claimGuard(
  deps: Deps,
  facts: ClaimFacts,
  done: readonly Done[],
  current: Current | null,
  opts: GuardOptions = {},
): Promise<{ outcome: ClaimGuardOutcome; read: GuardRead }> {
  const read = await readGuard(deps, facts);
  const judged = judgeGuard(read, facts, done, current, opts);
  const outcome: ClaimGuardOutcome = judged.ok
    ? { kind: 'pass', item: judged.item }
    : await failed(deps, facts, done, judged);
  return { outcome, read };
}

/**
 * The item with every label when the guard's one-page read cut the list; null when the full read fails, so the caller
 * refuses the turn rather than guessing that `blocked` is absent.
 */
async function withAllLabels(deps: Deps, facts: ClaimFacts, item: BoardItem): Promise<BoardItem | null> {
  const labels = item.content.labels;
  if (labels.totalCount <= labels.nodes.length) return item;
  const names = await readAllLabels(deps.gh, facts.repo, facts.issue).catch(() => null);
  if (names === null) return null;
  return {
    ...item,
    content: { ...item.content, labels: { totalCount: names.length, nodes: names.map((name) => ({ name })) } },
  };
}

/** The guard with the read it judged; with `hold` a `blocked` label outside the pool answers `{ kind: 'hold' }`. */
export async function guarded(
  deps: Deps,
  facts: ClaimFacts,
  done: readonly Done[],
  current: Current | null,
  hold?: HoldCheck,
  opts: GuardOptions = {},
): Promise<{ outcome: GuardOutcome; read: GuardRead }> {
  const found = await claimGuard(deps, facts, done, current, opts);
  const item = found.outcome.kind === 'pass' ? found.outcome.item : null;
  if (hold === undefined || item === null) return found;
  const labelled = await withAllLabels(deps, facts, item);
  const held = labelled === null || heldByLabel(labelled, hold.ledger ?? emptyLedger());
  return held ? { outcome: { kind: 'hold' }, read: found.read } : found;
}

/** Rereads the item, the issue and the readme, and judges them against the facts and the done transitions. */
export async function guard(
  deps: Deps,
  facts: ClaimFacts,
  done: readonly Done[],
  current: Current | null,
  opts: GuardOptions = {},
): Promise<ClaimGuardOutcome> {
  return (await claimGuard(deps, facts, done, current, opts)).outcome;
}

const roleOf = (turn: TurnSpec): 'plan' | 'implement' => {
  if (turn.brief === 'apply' || turn.brief === 'care') return 'implement';
  if (turn.brief === 'start' || turn.brief === 'item') return 'plan';
  return turn.phase === 'implement' || turn.phase === 'care' ? 'implement' : 'plan';
};

const changed = (a: Resolved, b: Resolved): boolean =>
  a.engine.instanceId !== b.engine.instanceId || a.engine.model !== b.engine.model || a.effort !== b.effort;

function briefOf(t: TemplateSet, base: BriefBase, model: Resolved, s: Settings, turn: TurnSpec): string {
  switch (turn.brief) {
    case 'start':
      return startBrief(t, base, model, s);
    case 'apply':
      return applyBrief(t, base, model, s, turn.head, turn.change, turn.folder);
    case 'care':
      return careBrief(t, base, model, turn);
    case 'item':
      return turn.item === 'planning' ? planningBrief(t, base, model, s) : closeBrief(t, base, model, s);
    case 'answer':
      return answerBrief(t, base, turn.phase, turn);
    case 'continue':
      return continueBrief(t, base, turn.phase, turn.waitedFor);
  }
}

/** The guard of a turn: no `current`, then the turn's model and its brief from the same read. */
export async function turnGuard(
  deps: Deps,
  facts: ClaimFacts,
  done: readonly Done[],
  base: BriefBase,
  turn: TurnSpec,
  hold?: HoldCheck,
  current: Current | null = null,
  takeover?: TakeoverCheck,
  fixedModel?: Resolved,
  opts: GuardOptions = {},
): Promise<TurnGuardOutcome> {
  const exempt = turn.brief === 'answer' && turn.takeover;
  let skipHold = exempt;
  if (!exempt && takeover !== undefined) {
    const status = await takeoverStatus(deps, takeover, facts);
    if (status.takenOver) return { kind: 'taken-over' };
    skipHold = status.ownOnly;
  }
  const check = skipHold ? undefined : hold;
  const { outcome, read } = await guarded(deps, facts, done, current, check, opts);
  if (outcome.kind !== 'pass') return outcome;
  const role = roleOf(turn);
  const settings = read.settings.settings;
  const resolved: ResolveOutcome =
    fixedModel === undefined
      ? await resolveCell(role, settings.model[role], deps.readFile, deps.t3Home)
      : { ok: true, value: fixedModel };
  if (!resolved.ok) return { kind: 'fail', reason: `${role} model: ${resolved.gap}` };
  const model = resolved.value;
  const cutoff = turn.brief === 'apply' && turn.first ? deps.now().toISOString() : null;
  if (turn.brief === 'apply' && turn.confirmed !== null && changed(model, turn.confirmed)) {
    return { kind: 'reswitch', model, cutoff };
  }
  const templates = await loadTemplates(deps.readFile, deps.templatesDir);
  return { kind: 'turn', brief: briefOf(templates, base, model, settings, turn), model, cutoff };
}

const FIELD_LABELS = new Map(GUARD_FIELDS);

/** The check of an owned write on the item its guard read: write, skip, or stop. */
export function ownedCheck(spec: TransitionSpec, ledger: Ledger, item: BoardItem | null): OwnedResult {
  if (item === null) return { action: 'stop', detail: 'no board item read' };
  const actual = snapshotOf(item, linkedNames(item));
  const at = (value: unknown): boolean => holds(spec.field, actual, value, actual.statusStamp);
  if (at(spec.before)) return { action: 'write', detail: spec.t };
  const label = FIELD_LABELS.get(spec.field)!;
  if (!at(spec.target)) {
    const expected = `${show(spec.before)} or ${show(spec.target)}`;
    return { action: 'stop', detail: `${label} is ${show(actual[spec.field])}, expected ${expected}` };
  }
  if (ledger.intents.includes(spec.t)) return { action: 'skip', detail: spec.t };
  return { action: 'stop', detail: `taken: ${label} changed by someone else` };
}

/** Adds `intent` once, then applies `record`, in one ledger update. */
export function recordIntent(intent: Intent, record?: (l: Ledger) => Ledger): (l: Ledger) => Ledger {
  return (l) => {
    const next = l.intents.includes(intent) ? l : { ...l, intents: [...l.intents, intent] };
    return record ? record(next) : next;
  };
}

/** One owned write: read the ledger, guard, check, record the intent and the run record, then write and read back. */
export async function runOwned(
  store: LedgerStore,
  guard: OwnedGuard,
  check: OwnedCheck,
  intent: Intent,
  write: () => Promise<void>,
  record?: (l: Ledger) => Ledger,
  writeState?: StateWriter,
  io?: Io,
): Promise<OwnedResult> {
  const ledger = (await store.read()) ?? emptyLedger();
  const read = await guard(ledger, io);
  if (read.kind === 'fail') return { action: 'stop', detail: read.reason };
  if (read.kind === 'taken-over') return { action: 'taken-over', detail: TAKEN_OVER };
  if (read.kind === 'merged') return { action: 'merged', detail: String(read.number) };
  const decided = check(ledger, read.item);
  if (decided.action !== 'write') return decided;
  const updated = await store.update(recordIntent(intent, record));
  await writeState?.(updated);
  await write();
  return { action: 'write', detail: intent };
}

const WRITES: Record<Transition, (gh: Caller, f: ClaimFacts, value?: string) => Promise<void>> = {
  assign: (gh, f) => assignAgent(gh, f.repo, f.issue, f.agent),
  status: (gh, f) => setOption(gh, f, f.fields.status, f.fields.inProgress),
  attempt: (gh, f) => setNumber(gh, f, f.fields.attempt, f.attempt),
  phase: (gh, f) => setOption(gh, f, f.fields.runPhase, f.fields.plan),
  branch: (gh, f) => createBranch(gh, f),
  'run-thread': (gh, f, value) => setText(gh, f, f.fields.runThread, value!),
  'phase-implement': (gh, f) => setOption(gh, f, f.fields.runPhase, f.fields.implement),
  'phase-care': (gh, f) => setOption(gh, f, f.fields.runPhase, f.fields.care),
};

function ownedWrite(deps: Deps, spec: TransitionSpec, facts: ClaimFacts, value?: string): () => Promise<void> {
  const reached = (item: BoardItem): boolean =>
    holds(spec.field, snapshotOf(item, linkedNames(item)), spec.target, null);
  return async () => {
    await WRITES[spec.t](deps.gh, facts, value);
    await readBack(deps.gh, facts, reached, spec.t);
  };
}

/** The guard lets the field hold its target either way: the check tells a target without its intent apart, as taken. */
const asCurrent = (spec: TransitionSpec): Current => ({ spec, intentRecorded: true });

function withAssignees(read: LookBase, item: BoardItem, logins: string[]): LookBase {
  const assignees = { totalCount: logins.length, nodes: logins.map((login) => ({ login })) };
  return { ...read, items: [{ ...item, content: { ...item.content, assignees } }] };
}

/** The reason of a run refused admission, from the look or from the recount at the first claim write. */
export const NO_SLOT = 'no free slot';

/** Whether the board holds no free slot on a fresh recount, leaving out this run's item. */
async function boardIsFull(
  deps: Deps,
  io: Io,
  read: LookBase,
  facts: ClaimFacts,
  input: OrdinaryInput,
): Promise<boolean> {
  const max = read.settings.settings.maxParallel ?? 1;
  return (await readInUse(deps, io, input.board, [runKey(input)], { item: facts.itemId })) >= max;
}

/**
 * Admission on one fresh read, with the assignment counted as not made when its intent is recorded, then the guard.
 * With the step's `io` it recounts the slots here too: a run paused after its look replays that result, so only a
 * fresh count at the first claim write keeps it from claiming past `maxParallel`.
 */
function assignGuard(deps: Deps, facts: ClaimFacts, done: readonly Done[], spec: TransitionSpec, input: OrdinaryInput) {
  return async (ledger: Ledger, io?: Io): Promise<ClaimGuardOutcome> => {
    const read = await readAdmission(deps, input);
    const item = itemOf(read);
    const own =
      ledger.intents.includes('assign') &&
      item !== undefined &&
      holds('assignees', snapshotOf(item, []), spec.target, null);
    const refused = admission(own ? withAssignees(read, item, facts.before.assignees) : read, input, facts);
    if (refused !== null) return { kind: 'fail', reason: refused };
    // An intent alone is not a claim: only a field at its target with its intent holds the run's slot. A run retried
    // after recording the assignment intent but before the assignment still recounts.
    const holdsSlot = item !== undefined && acquired(facts, ledger, item).length > 0;
    if (!holdsSlot && io !== undefined && (await boardIsFull(deps, io, read, facts, input))) {
      return { kind: 'fail', reason: NO_SLOT };
    }
    const judged = judgeGuard(guardReadOf(read), facts, done, asCurrent(spec));
    return judged.ok ? { kind: 'pass', item: judged.item } : { kind: 'fail', reason: judged.reason };
  };
}

function threadMismatch(t: ThreadShow, facts: ClaimFacts): string | null {
  if (t.title !== facts.launchKey) return `thread ${t.id} is titled ${show(t.title)}, not ${show(facts.launchKey)}`;
  if (t.branch !== facts.branch) return `thread ${t.id} is on branch ${show(t.branch)}, not ${show(facts.branch)}`;
  return t.archived ? `thread ${t.id} is archived` : null;
}

async function takenOverBy(deps: Deps, facts: ClaimFacts, rule: TakeoverRule, io: Io | undefined): Promise<boolean> {
  if (io === undefined) throw new Error('a takeover guard needs the step store');
  return takenOverFor(deps, { ...rule, io }, facts);
}

function threadGuard(
  deps: Deps,
  facts: ClaimFacts,
  done: readonly Done[],
  spec: TransitionSpec,
  id: string,
  takeover?: TakeoverRule,
  closedOk = false,
) {
  const opts: GuardOptions = closedOk ? { closedOk: true } : {};
  return async (_ledger: Ledger, io?: Io): Promise<ClaimGuardOutcome> => {
    if (takeover !== undefined && (await takenOverBy(deps, facts, takeover, io))) return { kind: 'taken-over' };
    const reason = threadMismatch(await threadShow(deps.t3, id), facts);
    return reason === null ? guard(deps, facts, done, asCurrent(spec), opts) : { kind: 'fail', reason };
  };
}

function guardOf(
  deps: Deps,
  facts: ClaimFacts,
  done: readonly Done[],
  spec: TransitionSpec,
  value?: string,
  takeover?: TakeoverRule,
  closedOk = false,
): OwnedGuard {
  if (spec.t === 'run-thread') {
    if (value === undefined) throw new Error('run-thread needs the thread id');
    return threadGuard(deps, facts, done, spec, value, takeover, closedOk);
  }
  const opts: GuardOptions = closedOk ? { closedOk: true } : {};
  return async (_ledger, io) => {
    if (takeover !== undefined && (await takenOverBy(deps, facts, takeover, io))) return { kind: 'taken-over' };
    return guard(deps, facts, done, asCurrent(spec), opts);
  };
}

function opOf(
  name: string,
  spec: TransitionSpec,
  facts: ClaimFacts,
  deps: Deps,
  guardFn: OwnedGuard,
  value?: string,
): Extract<Op, { op: 'owned' }> {
  return {
    op: 'owned',
    name,
    intent: spec.t,
    guard: guardFn,
    check: (ledger, item) => ownedCheck(spec, ledger, item),
    write: ownedWrite(deps, spec, facts, value),
  };
}

/** The Op for one transition other than `assign`: its guard (with `current`), its check, and its write with read-back. */
export function ownedOp(
  name: string,
  t: Exclude<Transition, 'assign'>,
  facts: ClaimFacts,
  done: readonly Done[],
  deps: Deps,
  value?: string,
  takeover?: TakeoverRule,
): Extract<Op, { op: 'owned' }> {
  const spec = transitionSpec(t, facts, value);
  const closedOk = t === 'run-thread' && facts.item !== undefined;
  return opOf(name, spec, facts, deps, guardOf(deps, facts, done, spec, value, takeover, closedOk), value);
}

/** The Op of `claim-assign`: admission on the run input, then the guard, the check and the assignment with read-back. */
export function assignOp(
  name: string,
  facts: ClaimFacts,
  done: readonly Done[],
  deps: Deps,
  input: OrdinaryInput,
): Extract<Op, { op: 'owned' }> {
  const spec = transitionSpec('assign', facts);
  return opOf(name, spec, facts, deps, assignGuard(deps, facts, done, spec, input));
}

/** `claim-facts`: no board read and no board write; the facts land with the `facts` intent in one update. */
export function factsOp(facts: ClaimFacts): Extract<Op, { op: 'owned' }> {
  return {
    op: 'owned',
    name: 'claim-facts',
    intent: 'facts',
    guard: async () => ({ kind: 'pass', item: null }),
    check: (l) =>
      l.intents.includes('facts') ? { action: 'skip', detail: 'facts' } : { action: 'write', detail: 'facts' },
    write: async () => {},
    record: (l) => ({ ...l, facts }),
  };
}
