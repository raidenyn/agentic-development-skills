import {
  launchKeyThreads,
  postComment,
  readAllLabels,
  readComments,
  readLabelEvents,
  removeLabel,
  remoteHead,
} from './board.mts';
import {
  claimedBranches,
  factsOf,
  holdChannel,
  NO_SLOT,
  ownedOp,
  readAdmission,
  restartReason,
  TAKEN_OVER,
  takenOverFor,
} from './claim.mts';
import { itemKind, itemResume } from './admission.mts';
import { CommandError, decodeJson, fail, isNotFound } from './github.mts';
import { decodeLedger, emptyLedger, ledgerKey, readLedger } from './ledger.mts';
import { loadTemplates, render } from './messages.mts';
import { resolveCell } from './models.mts';
import { owned, step, stopRun, wait } from './ops.mts';
import { threadShow } from './server.mts';
import { claimHolds as claimStillHolds, readTakeovers } from './owner.mts';
import { readInUse } from './ready.mts';
import { clip } from './result.mts';
import { patchRecord, recordOf } from './run-record.mts';
import { launchKey } from './run-key.mts';
import type {
  ClaimFacts,
  Deps,
  Done,
  Io,
  IssueComment,
  LabelEvent,
  Ledger,
  LookBase,
  Op,
  RestartCtx,
  RestartInput,
  RestartLabelRead,
  RestartLabelWrite,
  RestartLaunch,
  RestartProof,
  RunInfo,
  Store,
  Transition,
} from './conductor.types.mts';

const TASK_WORKFLOW = 'project-conductor-task';
const UNFINISHED = ['running', 'waiting', 'paused'];
const BLOCKED = 'blocked';
const STOPPED_HEAD = 'Run stopped by the conductor.';
const QUESTION_HEAD = 'Question from the task thread.';
const ANSWER_HEAD = 'Answer from the task thread.';
const COMPARE_FILES = 300;
const NO_COMMENT = 'the restart comment is not on the issue';

/** The value of the store's failure variant, or null. */
function failureOf(value: unknown): string | null {
  return typeof value === 'object' && value !== null && typeof (value as { failed?: unknown }).failed === 'string'
    ? String((value as { failed: unknown }).failed)
    : null;
}

/** The stored ledger, an empty one when there is none; a malformed value throws, as every ledger read does. */
function ledgerFrom(value: unknown): Ledger {
  return value === null ? emptyLedger() : decodeLedger(value);
}

/** One ledger update from the store a step sees: the ledger it wrote, or null when the store refused. */
async function updateLedger(store: Store, runId: string, f: (l: Ledger) => Ledger): Promise<Ledger | null> {
  const value = await store.update(ledgerKey(runId), (prev) => f(ledgerFrom(prev)));
  return failureOf(value) === null && value !== null ? decodeLedger(value) : null;
}

// ---- the issue's comments and labels ----

function lines(comment: IssueComment): string[] {
  return comment.body.replace(/\r\n/g, '\n').split('\n');
}

function firstLine(text: string): string {
  return (text.split('\n')[0] ?? '').replace(/\r$/, '');
}

/** The agent's restart comment for `attempt`, whose id is the payload's `restart`; null when the issue holds none. */
export function restartCommentIn(
  comments: readonly IssueComment[],
  templates: { 'restart-comment': string },
  agent: string,
  id: number,
  attempt: number,
): IssueComment | null {
  const head = firstLine(templates['restart-comment']);
  const second = `Attempt: ${attempt}`;
  const found = comments.find((c) => {
    const text = lines(c);
    return c.id === id && c.author === agent && text[0] === head && text[1] === second;
  });
  return found ?? null;
}

/** Why the restart may not go on with these comments, or null: a completion comment or a takeover record it lists. */
function commentReasons(
  comments: readonly IssueComment[],
  templates: { 'restart-done': string },
  input: RestartInput,
  agent: string,
): string | null {
  const done = firstLine(templates['restart-done']);
  const second = `Attempt: ${input.attempt}`;
  const completed = comments.some((c) => {
    const text = lines(c);
    return c.author === agent && text[0] === done && text[1] === second;
  });
  if (completed) return 'the restart already has its completion comment';
  const seen = input.takeoversSeen ?? [];
  const takeover = readTakeovers(comments.filter((c) => c.author === agent)).find(
    (t) => t.attempt === input.attempt && !seen.includes(t.id),
  );
  return takeover === undefined ? null : 'a takeover record for this attempt is on the issue';
}

/** Whether an account other than the agent added or removed `blocked` after `since`; unreadable events count as yes. */
export function otherAccountChanged(events: LabelEvent[] | null, agent: string, since: string): boolean {
  if (events === null) return true;
  return events.some((e) => e.label === BLOCKED && e.actor !== agent && e.createdAt > since);
}

// ---- the claim's own state ----

/**
 * Why the claim is not the one the payload expects, or null: n at most maxAttempts, Status "In progress" and the
 * agent. A closed item run may carry Status Done, as its first turn sets it; its first guard still refuses the closed
 * issue before the launch.
 */
function claimReason(read: LookBase, facts: ClaimFacts, input: RestartInput): string | null {
  const item = read.items[0]!;
  const max = read.settings.settings.maxAttempts;
  if (max !== null && input.attempt > max) return `Attempt ${input.attempt} is beyond maxAttempts ${max}`;
  if (item.attempt?.number !== input.attempt) return `Attempt is not ${input.attempt}`;
  const closedItemRun = itemKind(item) !== null && item.content.state !== 'OPEN';
  if (!closedItemRun && item.status?.name !== 'In progress') {
    return `Status is ${item.status?.name ?? 'unset'}, not In progress`;
  }
  return item.content.assignees.nodes.some((n) => n.login === facts.agent) ? null : 'the agent is not assigned';
}

/** Why the board's Run phase is not the resume phase, or null. */
function phaseReason(read: LookBase, input: RestartInput): string | null {
  const phase = read.items[0]!.runPhase?.name ?? null;
  return phase === input.resume ? null : `Run phase is ${phase ?? 'unset'}, not ${input.resume}`;
}

/** Why the payload's branch is not the claimed branch, or null. */
function branchReason(read: LookBase, facts: ClaimFacts, input: RestartInput): string | null {
  const branches = claimedBranches(read.items[0]!, facts.repo, true);
  if (branches === 'ambiguous') return 'the claimed branch is ambiguous';
  return branches.length === 1 && branches[0] === input.branch
    ? null
    : `the claimed branch is ${branches.join(', ') || 'none'}, not ${input.branch}`;
}

/**
 * The claim transitions the proof found: the five claim fields, with the resume phase's own transition. The proof has
 * already checked each of them, and a branch its pull request unlinked is still the claimed one.
 */
export function establishedOf(resume: RestartInput['resume']): Transition[] {
  const phase: Transition = resume === 'plan' ? 'phase' : resume === 'implement' ? 'phase-implement' : 'phase-care';
  return ['assign', 'status', 'attempt', phase, 'branch'];
}

const escapePattern = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Why the run may not go on under this launch key, or null: its own key is exactly the restart key of the payload's
 * comment with a whole try number, and no other unfinished run carries the launch key.
 */
function runKeyReason(runs: readonly RunInfo[], facts: ClaimFacts, input: RestartInput, runId: string): string | null {
  const head = `${launchKey(facts.repo, facts.issue, facts.attempt)} restart ${input.restart} try `;
  const key = new RegExp(`^${escapePattern(head)}[1-9][0-9]*$`);
  const mine = runs.find((r) => r.id === runId);
  if (mine === undefined || !key.test(mine.key)) {
    return `the run ${runId} is not under the restart key of comment ${input.restart}`;
  }
  const other = runs.find((r) => r.id !== runId && UNFINISHED.includes(r.status));
  return other === undefined ? null : `another unfinished run has the launch key: ${other.id}`;
}

/** Whether a message is the launch instruction of `runId`: a line `Run: <run id>`. */
function namesRun(text: string, runId: string): boolean {
  return text.split('\n').some((line) => line.replace(/\r$/, '').trim() === `Run: ${runId}`);
}

/**
 * The live thread this run launched: titled with its launch key and carrying its run id in a message. A run resumed
 * after its launch but before the thread was recorded recognises its own thread with this, never a competing launch.
 * If inspection fails, throw so the recovery step pauses rather than treating an unknown thread as someone else's.
 */
export async function ownThread(deps: Deps, facts: ClaimFacts, runId: string): Promise<string | null> {
  const threads = await launchKeyThreads(deps.t3, facts.project, facts.launchKey);
  for (const id of threads) {
    const show = await threadShow(deps.t3, id);
    if (show.messages.some((m) => m.role === 'user' && namesRun(m.text, runId))) return id;
  }
  return null;
}

/** Why the launch key is already taken, or null: another unfinished run under it, or a live thread titled with it. */
async function takenReason(
  deps: Deps,
  io: Io,
  facts: ClaimFacts,
  input: RestartInput,
  runId: string,
): Promise<string | null> {
  const runs = await io.runs({
    workflow: TASK_WORKFLOW,
    // The space keeps attempt 2 from matching attempt 20, and `try ` from matching a longer try number.
    keyPrefix: `${launchKey(facts.repo, facts.issue, facts.attempt)} `,
    statuses: [],
  });
  const keyed = runKeyReason(runs, facts, input, runId);
  if (keyed !== null) return keyed;
  const threads = await launchKeyThreads(deps.t3, facts.project, facts.launchKey);
  return threads.length > 0 ? `taken: thread ${facts.launchKey}` : null;
}

// ---- the launch-only checks ----

/** One worktree of the project, as `git worktree list --porcelain` reports it. */
interface Worktree {
  path: string;
  head: string;
  branch: string | null;
}

/** The worktrees of `git worktree list --porcelain`; a detached worktree has no branch. */
export function parseWorktrees(text: string): Worktree[] {
  const list: Worktree[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '');
    const current = list[list.length - 1];
    if (line.startsWith('worktree ')) list.push({ path: line.slice(9), head: '', branch: null });
    else if (current !== undefined && line.startsWith('HEAD ')) current.head = line.slice(5);
    else if (current !== undefined && line.startsWith('branch '))
      current.branch = line.slice(7).replace(/^refs\/heads\//, '');
  }
  return list;
}

const samePath = (a: string, b: string): boolean => a.replace(/\/+$/, '') === b.replace(/\/+$/, '');

/** The named worktree as the project lists it, or why it is not a worktree of the project on the claimed branch. */
async function namedWorktree(
  deps: Deps,
  facts: ClaimFacts,
  input: RestartInput,
): Promise<{ ok: true; entry: Worktree | null } | { ok: false; reason: string }> {
  const path = input.worktree;
  if (path === undefined) return { ok: true, entry: null };
  const listed = await deps.git(['-C', facts.project, 'worktree', 'list', '--porcelain']);
  if (listed.code !== 0) fail('git worktree list', listed);
  const entry = parseWorktrees(listed.stdout).find((t) => samePath(t.path, path));
  if (entry === undefined) return { ok: false, reason: `the worktree ${path} is not a worktree of ${facts.project}` };
  return entry.branch === facts.branch
    ? { ok: true, entry }
    : { ok: false, reason: `the worktree ${path} is on ${entry.branch ?? 'no branch'}, not ${facts.branch}` };
}

/** Why the named worktree may not launch, or null: outside the main checkout, clean, and at the remote head if asked. */
async function worktreeLaunchReason(
  deps: Deps,
  facts: ClaimFacts,
  entry: Worktree,
  remote: string | null,
  resume: RestartInput['resume'],
): Promise<string | null> {
  const { path } = entry;
  if (samePath(path, facts.project)) return `the worktree ${path} is the main checkout`;
  const status = await deps.git(['-C', path, 'status', '--porcelain']);
  if (status.code !== 0) fail('git status', status);
  if (status.stdout.trim() !== '') return `the worktree ${path} is not clean`;
  return resume === 'plan' || (remote !== null && entry.head === remote)
    ? null
    : `the worktree ${path} is not at the remote head of ${facts.branch}`;
}

/** The branch's pull requests of its repository, in any state: how many there are and how many are open. */
export async function readPulls(deps: Deps, repo: string, branch: string): Promise<{ total: number; open: number }> {
  const name = 'pr list';
  const r = await deps.gh([
    'pr',
    'list',
    '--repo',
    repo,
    '--head',
    branch,
    '--state',
    'all',
    '--json',
    'number,state,headRepository',
  ]);
  const list = decodeJson(name, r);
  if (!Array.isArray(list)) throw new CommandError(`${name}: exit 0: the answer is not a list`);
  const mine = list.filter((p) => String(p?.headRepository?.nameWithOwner ?? '') === repo);
  return { total: mine.length, open: mine.filter((p) => p.state === 'OPEN').length };
}

/** The change a file names: its folder and the name without `archive/` and the date prefix. */
export function changeOfFile(filename: string): { name: string; folder: string } | null {
  const parts = filename.split('/');
  if (parts[0] !== 'openspec' || parts[1] !== 'changes' || parts.length < 4) return null;
  if (parts[2] === 'archive') {
    const dir = parts[3];
    if (dir === undefined || parts.length < 5) return null;
    return { name: dir.replace(/^\d{4}-\d{2}-\d{2}-/, ''), folder: `openspec/changes/archive/${dir}/` };
  }
  const name = parts[2];
  return name === undefined ? null : { name, folder: `openspec/changes/${name}/` };
}

/** Whether `folder` is in the tree at `ref`; a 404 is no, any other failure throws. */
async function folderAt(deps: Deps, repo: string, folder: string, ref: string): Promise<boolean> {
  const name = 'gh api contents';
  const path = `repos/${repo}/contents/${folder.replace(/\/+$/, '')}?ref=${ref}`;
  const r = await deps.gh(['api', path]);
  if (isNotFound(r)) return false;
  if (r.code !== 0) fail(name, r);
  return true;
}

/** The folders the changed files name, each once, at the head and at the merge base alike. */
function changedFolders(
  files: readonly { filename?: unknown; previous_filename?: unknown }[],
): Map<string, { name: string; folder: string }> {
  const folders = new Map<string, { name: string; folder: string }>();
  for (const file of files) {
    for (const name of [file.filename, file.previous_filename]) {
      const change = changeOfFile(String(name ?? ''));
      if (change !== null) folders.set(change.folder, change);
    }
  }
  return folders;
}

/**
 * The one change the branch adds at `head`: a folder the tree of `head` holds and the tree of its merge base with the
 * default branch does not, or why there is not exactly one.
 */
export async function readChange(
  deps: Deps,
  facts: Pick<ClaimFacts, 'repo' | 'defaultBranch'>,
  head: string,
): Promise<{ ok: true; change: string; folder: string } | { ok: false; reason: string }> {
  const name = 'gh api compare';
  const r = await deps.gh(['api', `repos/${facts.repo}/compare/${facts.defaultBranch}...${head}?per_page=100`]);
  const body = decodeJson(name, r) as { files?: unknown; merge_base_commit?: { sha?: unknown } } | null;
  const files = Array.isArray(body?.files) ? body.files : [];
  if (files.length >= COMPARE_FILES) return { ok: false, reason: 'the branch changes 300 files or more' };
  const base = body?.merge_base_commit?.sha;
  if (typeof base !== 'string' || base === '') throw new CommandError(`${name}: exit 0: no merge base commit`);
  const added: { name: string; folder: string }[] = [];
  for (const change of changedFolders(files).values()) {
    if (!(await folderAt(deps, facts.repo, change.folder, base))) added.push(change);
  }
  if (added.length === 0) return { ok: false, reason: 'the branch adds no change folder' };
  if (added.length > 1) return { ok: false, reason: `the branch adds ${added.length} change folders, not one` };
  const one = added[0]!;
  return { ok: true, change: one.name, folder: one.folder };
}

type LaunchRead = Pick<RestartLaunch, 'head' | 'change' | 'folder'>;

/** The launch-only checks: the remote head, the named worktree, the pull requests and the change folder. */
async function launchReasons(
  deps: Deps,
  facts: ClaimFacts,
  input: RestartInput,
  entry: Worktree | null,
): Promise<({ ok: true } & LaunchRead) | { ok: false; reason: string }> {
  const remote = await remoteHead(deps.gh, facts.repo, facts.branch);
  const worktree = entry === null ? null : await worktreeLaunchReason(deps, facts, entry, remote, input.resume);
  if (worktree !== null) return { ok: false, reason: worktree };
  if (input.resume === 'plan') {
    if (remote !== null) return { ok: true, head: remote, change: null, folder: null };
    return entry === null
      ? { ok: false, reason: `the branch ${facts.branch} has no remote head and no worktree holds it` }
      : { ok: true, head: null, change: null, folder: null };
  }
  if (remote === null) return { ok: false, reason: `the branch ${facts.branch} has no remote head` };
  const pulls = await readPulls(deps, facts.repo, facts.branch);
  if (pulls.total > 0 && pulls.open === 0)
    return { ok: false, reason: `the branch ${facts.branch} has no open pull request` };
  if (input.resume === 'care' && pulls.open === 0) {
    return { ok: false, reason: 'Run phase is care and the branch has no open pull request' };
  }
  const change = await readChange(deps, facts, remote);
  return change.ok ? { ok: true, head: remote, change: change.change, folder: change.folder } : change;
}

// ---- the proof ----

/** Records the proof's facts, established transitions and label in the ledger, and the claim state in the record. */
async function storeProof(
  store: Store,
  runId: string,
  proof: Extract<RestartProof, { ok: true }>,
): Promise<{ label: 'held' | 'foreign' } | { reason: string }> {
  let written: Ledger | null = null;
  const value = await store.update(ledgerKey(runId), (prev) => {
    const before = ledgerFrom(prev);
    const next: Ledger = {
      ...before,
      facts: proof.facts,
      established: proof.established,
      restartLabel: before.restartLabel === 'foreign' ? 'foreign' : proof.label,
    };
    written = next;
    return next;
  });
  if (failureOf(value) !== null || written === null) return { reason: 'the restart proof could not be recorded' };
  await patchRecord(store, runId, recordOf(written));
  return { label: (written as Ledger).restartLabel ?? proof.label };
}

/** Why the proof refuses after a failed read: the read's own message, cut to the detail limit. */
function readFailure(error: unknown): string {
  return `the restart cannot be proven: ${clip(error instanceof Error ? error.message : String(error))}`;
}

/** The restart comment and its exclusions: the agent's comment for attempt n, no completion, no unlisted takeover. */
async function commentProof(
  deps: Deps,
  input: RestartInput,
  facts: ClaimFacts,
): Promise<{ ok: true; restart: IssueComment } | { ok: false; reason: string }> {
  const comments = await readComments(deps, facts.repo, facts.issue);
  if (comments === null) return { ok: false, reason: 'the issue comments cannot be read' };
  const templates = await loadTemplates(deps.readFile, deps.templatesDir);
  const restart = restartCommentIn(comments, templates, facts.agent, input.restart, input.attempt);
  if (restart === null) {
    return { ok: false, reason: `the issue holds no restart comment ${input.restart} for this attempt` };
  }
  const commented = commentReasons(comments, templates, input, facts.agent);
  return commented === null ? { ok: true, restart } : { ok: false, reason: commented };
}

/** Why a restart of an item run may not resume here, or null: only in plan, and only in Run phase plan or empty. */
function itemRestartReason(read: LookBase, resume: RestartInput['resume']): string | null {
  const item = read.items.length === 1 ? read.items[0] : undefined;
  if (item === undefined || itemKind(item) === null) return null;
  return itemResume(item) ?? (resume === 'plan' ? null : `an item run resumes only in plan, not ${resume}`);
}

/** The admission refusals of a restart proof: the ordinary task rules and the item run's resume phase. */
function restartAdmissionReason(read: LookBase, input: RestartInput): string | null {
  return restartReason(read, input) ?? itemRestartReason(read, input.resume);
}

/**
 * The bullets of the spec's "Restart run" in order, on fresh reads: the board and the ordinary task, its trust, the
 * restart comment and its exclusions, the claim's attempt and phase, the launch key, the claimed branch, the origin and
 * the named worktree, a slot, the resume model, the launch-only checks and the label's events. The facts, the
 * established transitions and the label land in the run's ledger, never as a claim write.
 */
async function proof(deps: Deps, io: Io, input: RestartInput, runId: string): Promise<RestartProof> {
  const read = await readAdmission(deps, input);
  const settings = read.settings.settings;
  const admitted = restartAdmissionReason(read, input);
  if (admitted !== null) return { ok: false, reason: admitted };
  const facts0 = factsOf(read, input);
  const comments = await commentProof(deps, input, facts0);
  if (!comments.ok) return { ok: false, reason: comments.reason };
  const restart = comments.restart;
  const claim = claimReason(read, facts0, input);
  if (claim !== null) return { ok: false, reason: claim };
  const phase = phaseReason(read, input);
  if (phase !== null) return { ok: false, reason: phase };
  const taken = await takenReason(deps, io, facts0, input, runId);
  if (taken !== null) return { ok: false, reason: taken };
  const branch = branchReason(read, facts0, input);
  if (branch !== null) return { ok: false, reason: branch };
  // The branch the proof verified is the branch the run works on, whatever the issue's title says now.
  const facts: ClaimFacts = { ...facts0, branch: input.branch };
  if (!read.originMatches) return { ok: false, reason: `origin does not name github.com/${input.repo}` };
  const worktree = await namedWorktree(deps, facts, input);
  if (!worktree.ok) return { ok: false, reason: worktree.reason };
  const slots = await readInUse(deps, io, input.board, [], { runId, item: facts.itemId });
  if (slots >= (settings.maxParallel ?? 1)) return { ok: false, reason: NO_SLOT };
  const role = input.resume === 'plan' ? 'plan' : 'implement';
  const model = await resolveCell(role, settings.model[role], deps.readFile, deps.t3Home);
  if (!model.ok) return { ok: false, reason: `${role} model: ${model.gap}` };
  const launch = await launchReasons(deps, facts, input, worktree.entry);
  if (!launch.ok) return { ok: false, reason: launch.reason };
  const events = await readLabelEvents(deps, facts.repo, facts.issue);
  const label = otherAccountChanged(events, facts.agent, restart.createdAt) ? 'foreign' : 'held';
  const established = establishedOf(input.resume);
  const result: Extract<RestartProof, { ok: true }> = {
    ok: true,
    facts,
    label,
    model: model.value,
    head: launch.head,
    change: launch.change,
    folder: launch.folder,
    established,
  };
  const stored = await storeProof(io.store, runId, result);
  if ('reason' in stored) return { ok: false, reason: stored.reason };
  return { ...result, label: stored.label };
}

/**
 * The proof of a restart: every refused read, failed thread search, failed Git command or malformed answer becomes the
 * refusal value the run stops with, never a thrown step that would bypass the `before-claim` stop.
 */
export async function proveRestart(deps: Deps, io: Io, input: RestartInput, runId: string): Promise<RestartProof> {
  if (!Number.isInteger(input.attempt) || input.attempt < 2) {
    return { ok: false, reason: 'a restart needs a whole-number attempt of at least 2' };
  }
  try {
    return await proof(deps, io, input, runId);
  } catch (error) {
    return { ok: false, reason: readFailure(error) };
  }
}

/**
 * The ledger a restart's guard judges on: while `restartLabel` is `held`, another account's change of `blocked` after
 * the restart comment stores `foreign`, and its own label then holds the run like any other.
 */
export async function guardLedger(
  deps: Deps,
  facts: ClaimFacts,
  restart: RestartInput,
  store: Store,
  runId: string,
): Promise<Ledger | null> {
  const ledger = await readLedger(store, runId);
  if (ledger?.restartLabel !== 'held') return ledger;
  const comments = await readComments(deps, facts.repo, facts.issue);
  const mine = comments?.find((c) => c.id === restart.restart);
  if (mine === undefined) return updateLedger(store, runId, (l) => ({ ...l, restartLabel: 'foreign' }));
  const events = await readLabelEvents(deps, facts.repo, facts.issue);
  return otherAccountChanged(events, facts.agent, mine.createdAt)
    ? updateLedger(store, runId, (l) => ({ ...l, restartLabel: 'foreign' }))
    : ledger;
}

// ---- steps 12, 13 and 14 ----

/** The claim of the restart as a fresh read shows it: this server's board, the issue open (an item run's may be closed), the agent assigned, attempt n. */
async function claimHolds(ctx: RestartCtx): Promise<boolean> {
  return claimStillHolds(ctx.deps, ctx.facts, { closedOk: ctx.facts.item !== undefined });
}

/** The completion comment of step 13, guarded by a fresh claim read; a refusal leaves it unposted. */
function* completionComment(ctx: RestartCtx, thread: string): Generator<Op, void, unknown> {
  const posted = yield* step<{ posted: boolean; reason?: string }>('restart-comment', async () => {
    if (!(await claimHolds(ctx))) return { posted: false, reason: 'the claim is gone' };
    const templates = await loadTemplates(ctx.deps.readFile, ctx.deps.templatesDir);
    const text = render(templates['restart-done'], { attempt: String(ctx.facts.attempt), threadId: thread }).replace(
      /\n$/,
      '',
    );
    try {
      const id = await postComment(ctx.deps, ctx.facts.repo, ctx.facts.issue, text);
      const comments = await readComments(ctx.deps, ctx.facts.repo, ctx.facts.issue);
      return comments?.some((c) => c.id === id)
        ? { posted: true }
        : { posted: false, reason: 'the completion comment cannot be read back' };
    } catch {
      return { posted: false, reason: 'the completion comment could not be posted' };
    }
  });
  if (!posted.posted) yield* stopRun(ctx.runId, posted.reason ?? 'the completion comment was not posted', 'guard');
}

/** The issue's labels, every page, or null when the read fails. */
async function labelsNow(deps: Deps, facts: ClaimFacts): Promise<string[] | null> {
  try {
    return await readAllLabels(deps.gh, facts.repo, facts.issue);
  } catch {
    return null;
  }
}

/** The newest agent comment starting with `head`, or undefined. */
function newestByAgent(comments: readonly IssueComment[], agent: string, head: string): IssueComment | undefined {
  return comments
    .filter((c) => c.author === agent && c.body.replace(/\r/g, '').startsWith(head))
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
    .at(-1);
}

/** Whether step 14 keeps `blocked`: another account's event, unreadable reads, a newer stop or an unanswered question. */
export function restartLabelDecision(read: RestartLabelRead, restart: IssueComment, agent: string): 'remove' | 'keep' {
  const { comments, labels, events } = read;
  if (comments === null || labels === null || events === null || !labels.includes(BLOCKED)) return 'keep';
  if (otherAccountChanged(events, agent, restart.createdAt)) return 'keep';
  const stop = newestByAgent(comments, agent, STOPPED_HEAD);
  if (stop !== undefined && stop.createdAt > restart.createdAt) return 'keep';
  const question = newestByAgent(comments, agent, QUESTION_HEAD);
  if (question === undefined || question.createdAt <= restart.createdAt) return 'remove';
  const answer = newestByAgent(comments, agent, ANSWER_HEAD);
  return answer !== undefined && answer.createdAt > question.createdAt ? 'remove' : 'keep';
}

/** The `blocked` removal of step 14: `removed` only when the label went, whatever the reason it stays. */
async function removeBlocked(ctx: RestartCtx): Promise<'removed' | 'kept'> {
  try {
    await removeLabel(ctx.deps, ctx.facts.repo, ctx.facts.issue, BLOCKED);
    return 'removed';
  } catch {
    return 'kept';
  }
}

/** Records step 14's decision in the ledger, then clears `restartLabel`, then in the run record. */
async function recordDecision(ctx: RestartCtx, store: Store, decision: 'removed' | 'kept'): Promise<RestartLabelWrite> {
  const reason = decision === 'removed' ? 'the label is gone' : 'the label stays';
  if ((await updateLedger(store, ctx.runId, (l) => ({ ...l, labelDecision: decision }))) === null) {
    return { ok: false, decision, reason: 'the label decision could not be recorded' };
  }
  const cleared = await updateLedger(store, ctx.runId, (l) => {
    const { restartLabel: _cleared, ...rest } = l;
    return rest as Ledger;
  });
  if (cleared === null) return { ok: false, decision, reason: 'restartLabel could not be cleared' };
  await patchRecord(store, ctx.runId, { labelDecision: decision });
  return { ok: true, decision, reason };
}

/** Step 14's decision on `blocked`, by "lock kept for a question" and the issue's label events. */
async function decideRestartLabel(ctx: RestartCtx, store: Store): Promise<RestartLabelWrite> {
  if (!(await claimHolds(ctx))) return { ok: false, decision: 'kept', reason: 'the claim is gone' };
  const read: RestartLabelRead = {
    comments: await readComments(ctx.deps, ctx.facts.repo, ctx.facts.issue),
    labels: await labelsNow(ctx.deps, ctx.facts),
    events: await readLabelEvents(ctx.deps, ctx.facts.repo, ctx.facts.issue),
  };
  const restart = read.comments?.find((c) => c.id === ctx.restart.restart);
  if (restart === undefined) return { ok: false, decision: 'kept', reason: NO_COMMENT };
  // A label another account changed, or one whose events were unreadable when the proof ran, is never removed.
  const ledger = await readLedger(store, ctx.runId);
  const removable =
    ledger?.restartLabel !== 'foreign' && restartLabelDecision(read, restart, ctx.facts.agent) === 'remove';
  return recordDecision(ctx, store, removable ? await removeBlocked(ctx) : 'kept');
}

/** Step 14, guarded: a refused read or a refused write stops the run, and the label stays. */
function* labelDecision(ctx: RestartCtx): Generator<Op, void, unknown> {
  const decided = yield* step<RestartLabelWrite>('restart-label', (io) => decideRestartLabel(ctx, io.store));
  if (!decided.ok) yield* stopRun(ctx.runId, decided.reason, 'guard');
}

/** A recorded pause of a restart's guard: long, since the owner's label may stay for days. */
const HOLD_TIMEOUT = '24 hours';

/**
 * The guard before each of steps 12 to 14: while `restartLabel` is `held`, another account's change of `blocked` makes
 * it `foreign`, and the guard then holds outside the pool while the label is on the issue.
 */
function* restartGuard(ctx: RestartCtx, k: number): Generator<Op, boolean, unknown> {
  for (let h = 1; ; h++) {
    const name = h === 1 ? `restart-guard-${k}` : `restart-guard-${k}-${h}`;
    const outcome = yield* step<{ kind: 'go' | 'hold' | 'taken-over' }>(name, async (io) => {
      const takeover = { io, runId: ctx.runId, seen: ctx.restart.takeoversSeen ?? [] };
      if (await takenOverFor(ctx.deps, takeover, ctx.facts)) return { kind: 'taken-over' };
      const ledger = await guardLedger(ctx.deps, ctx.facts, ctx.restart, io.store, ctx.runId);
      if (ledger?.restartLabel !== 'foreign') return { kind: 'go' };
      const labels = await readAllLabels(ctx.deps.gh, ctx.facts.repo, ctx.facts.issue).catch(() => null);
      return labels === null || labels.includes(BLOCKED) ? { kind: 'hold' } : { kind: 'go' };
    });
    if (outcome.kind === 'taken-over') {
      yield* stopRun(ctx.runId, TAKEN_OVER, 'takeover');
      return false;
    }
    if (outcome.kind === 'go') return true;
    const waitName = h === 1 ? `hold-restart-guard-${k}` : `hold-restart-guard-${k}-${h}`;
    yield* wait({ name: waitName, channel: holdChannel(ctx.runId), timeout: HOLD_TIMEOUT });
  }
}

/** Step 12: the thread id in "Run thread", as an owned write whose guard reads the established transitions as done. */
function* restartThread(ctx: RestartCtx, thread: string): Generator<Op, boolean, unknown> {
  const done: Done[] = ctx.established.map((t) => ({ t }));
  const op = ownedOp('restart-thread', 'run-thread', ctx.facts, done, ctx.deps, thread, {
    runId: ctx.runId,
    seen: ctx.restart.takeoversSeen ?? [],
  });
  // The record keeps the thread as the ordinary transitions do, so a recovery reads it without the ledger.
  op.runRecord = { threadId: thread };
  const written = yield* owned(op);
  if (written.action === 'write' || written.action === 'skip') return true;
  yield* stopRun(ctx.runId, written.detail, written.action === 'taken-over' ? 'takeover' : 'guard');
  return false;
}

/**
 * Steps 12, 13 and 14 of a restart: "Run thread", the completion comment and the decision on `blocked`, each after its
 * own guard; a refused guard stops the run and writes nothing of the steps after it.
 */
export function* finishRestart(ctx: RestartCtx, thread: string): Generator<Op, void, unknown> {
  if (!(yield* restartGuard(ctx, 1))) return;
  if (!(yield* restartThread(ctx, thread))) return;
  if (!(yield* restartGuard(ctx, 2))) return;
  yield* completionComment(ctx, thread);
  if (!(yield* restartGuard(ctx, 3))) return;
  yield* labelDecision(ctx);
}
