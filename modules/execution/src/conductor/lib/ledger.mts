import {
  agentLogin,
  clearField,
  compareChanges,
  deleteBranch,
  launchKeyThreads,
  readBack,
  readReadmeById,
  remoteHead,
  removeAgent,
  rereadIssue,
  setOption,
} from './board.mts';
import { cancelKey, purposeOf, readCancelEntry } from './cancel.mts';
import { decodeJson } from './github.mts';
import { postTakeover } from './owner.mts';
import { patchRecordRequired, readRecordRequired } from './run-record.mts';
import { environmentId } from './server.mts';
import type {
  BoardItem,
  Caller,
  CancelPurpose,
  ClaimFacts,
  ClaimSnapshot,
  Deps,
  EngineEnd,
  Ledger,
  LedgerStore,
  QuestionRecord,
  ReleaseBaseline,
  ReleaseEntry,
  ReleasePlan,
  ReleaseRead,
  ReleaseSpec,
  ReleaseWrite,
  RunRecord,
  Store,
  Transition,
} from './conductor.types.mts';
import { namesServer, parseSettings } from './settings.mts';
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

export function emptyLedger(): Ledger {
  return { facts: null, intents: [], established: [], release: { baseline: null, entries: [], stamp: null } };
}

/** The store key of the run's ledger. */
export function ledgerKey(runId: string): string {
  return `project-conductor/claim/${runId}`;
}

// ---- decoding ----

const TRANSITIONS = ['assign', 'status', 'attempt', 'phase', 'branch', 'run-thread', 'phase-implement', 'phase-care'];
const INTENTS = ['facts', ...TRANSITIONS];
const WRITE_NAMES = ['r1', 'r2', 'r3', 'r4a', 'r4b', 'r6'];
const FACT_STRINGS = [
  'itemId',
  'issueId',
  'projectId',
  'repo',
  'owner',
  'agent',
  'defaultBranch',
  'branch',
  'launchKey',
  'project',
];
const FIELD_ID_KEYS = [
  'status',
  'ready',
  'inProgress',
  'runPhase',
  'plan',
  'implement',
  'care',
  'attempt',
  'runThread',
];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === 'string';
const isStringOrNull = (v: unknown): boolean => v === null || isString(v);
const isStrings = (v: unknown): boolean => Array.isArray(v) && v.every(isString);
const isOneOf = (names: readonly string[]) => (v: unknown) => isString(v) && names.includes(v);

function expect(ok: boolean, what: string): void {
  if (!ok) throw new Error(`not a conductor ledger: ${what}`);
}

function checkSnapshot(v: unknown, what: string): void {
  expect(isObject(v), what);
  const s = v as Record<string, unknown>;
  expect(isStrings(s.assignees) && isStrings(s.branches), `${what} sets`);
  expect(
    ['status', 'statusStamp', 'runPhase', 'runThread'].every((k) => isStringOrNull(s[k])),
    `${what} values`,
  );
  expect(s.attempt === null || typeof s.attempt === 'number', `${what} attempt`);
}

function checkFacts(v: unknown): void {
  if (v === null) return;
  expect(isObject(v), 'facts');
  const f = v as Record<string, unknown>;
  expect(
    FACT_STRINGS.every((k) => isString(f[k])),
    'facts names',
  );
  expect(typeof f.issue === 'number' && typeof f.attempt === 'number', 'facts numbers');
  expect(
    isObject(f.fields) && FIELD_ID_KEYS.every((k) => isString((f.fields as Record<string, unknown>)[k])),
    'facts fields',
  );
  const r = f.revision;
  expect(isObject(r) && isString(r.bodySha256) && isStringOrNull(r.lastEditId), 'facts revision');
  checkSnapshot(f.before, 'facts before');
}

function checkEntry(v: unknown): boolean {
  return (
    isObject(v) && isOneOf(WRITE_NAMES)(v.write) && (v.state === 'started' || v.state === 'done') && isString(v.at)
  );
}

const QUESTION_LABELS = ['foreign', 'adding', 'own', 'none', 'released'];

function checkQuestion(v: unknown): void {
  expect(isObject(v), 'question');
  const q = v as Record<string, unknown>;
  expect(isString(q.text), 'question text');
  expect(isOneOf(QUESTION_LABELS)(q.label), 'question label');
  expect(q.parked === undefined || isString(q.parked), 'question parked');
  expect(q.addingAt === undefined || isString(q.addingAt), 'question addingAt');
  expect(q.commentId === undefined || Number.isInteger(q.commentId), 'question commentId');
}

function checkRelease(v: unknown): void {
  expect(isObject(v), 'release');
  const r = v as Record<string, unknown>;
  if (r.baseline !== null) {
    expect(isObject(r.baseline), 'baseline');
    const b = r.baseline as Record<string, unknown>;
    checkSnapshot(b.snapshot, 'baseline snapshot');
    expect(Array.isArray(b.acquired) && b.acquired.every(isOneOf(TRANSITIONS)), 'baseline acquired');
  }
  expect(Array.isArray(r.entries) && r.entries.every(checkEntry), 'release entries');
  expect(isStringOrNull(r.stamp), 'release stamp');
}

/** The stored value as a ledger; throws on any other shape. A ledger stored before `established` existed reads as holding none. */
export function decodeLedger(value: unknown): Ledger {
  expect(isObject(value), 'not an object');
  const l = value as Record<string, unknown>;
  checkFacts(l.facts);
  expect(Array.isArray(l.intents) && l.intents.every(isOneOf(INTENTS)), 'intents');
  checkRelease(l.release);
  const established = l.established ?? [];
  expect(Array.isArray(established) && established.every(isOneOf(TRANSITIONS)), 'established');
  expect(l.question === undefined || isObject(l.question), 'question');
  if (l.question !== undefined) checkQuestion(l.question);
  expect(l.restartLabel === undefined || isOneOf(['held', 'foreign'])(l.restartLabel), 'restartLabel');
  expect(l.labelDecision === undefined || isOneOf(['removed', 'kept'])(l.labelDecision), 'labelDecision');
  return { ...(value as Record<string, unknown>), established } as unknown as Ledger;
}

// ---- acquisition ----

const CLAIM: Transition[] = ['assign', 'status', 'attempt', 'phase', 'branch'];
const actualOf = (item: BoardItem): ClaimSnapshot => snapshotOf(item, linkedNames(item));

/** The claim transitions whose field holds the target and whose intent is recorded. */
export function acquired(facts: ClaimFacts, ledger: Ledger, item: BoardItem): Transition[] {
  const actual = actualOf(item);
  return CLAIM.filter((t) => {
    const spec = transitionSpec(t, facts);
    return ledger.intents.includes(t) && holds(spec.field, actual, spec.target, facts.before.statusStamp);
  });
}

const WRITE_OF: [ReleaseWrite, Transition | null][] = [
  ['r1', 'branch'],
  ['r2', 'phase'],
  ['r3', 'attempt'],
  ['r4a', null],
  ['r4b', null],
  ['r6', 'assign'],
];

/** Today's release writes in today's order, limited to acquired fields; Status is always renewed. */
export function releaseWrites(acq: readonly Transition[]): ReleaseWrite[] {
  return WRITE_OF.filter(([, t]) => t === null || acq.includes(t)).map(([w]) => w);
}

const LABELS = new Map(GUARD_FIELDS);

/** A claim field in neither its before-state nor its target with the intent recorded. */
function unexplainedField(facts: ClaimFacts, ledger: Ledger, item: BoardItem): string | null {
  const actual = actualOf(item);
  const stamp = facts.before.statusStamp;
  for (const t of CLAIM) {
    const spec = transitionSpec(t, facts);
    if (holds(spec.field, actual, spec.before, stamp)) continue;
    const recorded = ledger.intents.includes(t);
    if (recorded && holds(spec.field, actual, spec.target, stamp)) continue;
    const allowed = recorded ? ` or ${show(spec.target)}` : '';
    return `${LABELS.get(spec.field)} is ${show(actual[spec.field])}, expected ${show(spec.before)}${allowed}`;
  }
  return null;
}

function identityReason(facts: ClaimFacts, read: ReleaseRead): string | null {
  const settings = read.settings.settings;
  if (!namesServer(settings, read.environmentId)) {
    return `the board names another conductor: ${settings.conductor ?? 'none'}`;
  }
  if (read.item === null) return 'item not on the board';
  return read.item.id === facts.itemId && read.item.content.id === facts.issueId ? null : 'not the claimed item';
}

function aheadReason(facts: ClaimFacts, ledger: Ledger, read: ReleaseRead): string | null {
  const n = read.aheadBy;
  if (!ledger.intents.includes('branch') || n === null || n <= 0) return null;
  return `the branch ${facts.branch} has ${n} commit${n === 1 ? '' : 's'} beyond ${facts.defaultBranch}`;
}

/** Run thread, threads, pull requests and commits: the conditions of every release judgement and guard. */
function conditionReason(facts: ClaimFacts, ledger: Ledger, read: ReleaseRead): string | null {
  const thread = read.item?.runThread?.text ?? '';
  if (thread !== '') return `Run thread is set: ${thread}`;
  if (read.threads.length > 0) return `a thread is titled ${facts.launchKey}`;
  if (read.branchPrs > 0) return `a pull request from ${facts.branch}`;
  const same = read.closing.find((p) => !p.isCrossRepository);
  if (same !== undefined) return `closing pull request #${same.number} is not cross-repository`;
  if (read.closingOverflow) return 'the closing pull requests overflow';
  return aheadReason(facts, ledger, read);
}

const NOTHING: ReleasePlan = { kind: 'nothing' };
const keep = (reason: string, keepLedger: boolean): ReleasePlan => ({ kind: 'keep', reason, keepLedger });
const release = (baseline: ReleaseBaseline): ReleasePlan => ({
  kind: 'release',
  baseline,
  writes: releaseWrites(baseline.acquired),
});

/** Release from a stored baseline; otherwise judge acquisition once on this read: a vanished item, or no field at its target with its intent, is nothing to release. */
export function releaseDecision(ledger: Ledger | null, read: ReleaseRead): ReleasePlan {
  if (ledger?.release.baseline) return release(ledger.release.baseline);
  const facts = ledger?.facts ?? null;
  if (ledger === null || facts === null || read.item === null) return NOTHING;
  if (read.item.id !== facts.itemId || read.item.content.id !== facts.issueId)
    return keep('not the claimed item', false);
  const acq = acquired(facts, ledger, read.item);
  if (acq.length === 0) return NOTHING;
  const reason =
    identityReason(facts, read) ?? unexplainedField(facts, ledger, read.item) ?? conditionReason(facts, ledger, read);
  if (reason !== null) return keep(reason, false);
  return release({
    snapshot: expectedSnapshot(
      facts,
      acq.map((t) => ({ t })),
    ),
    acquired: acq,
  });
}

// ---- the release writes ----

const SPECS: Record<ReleaseWrite, (f: ClaimFacts, l: Ledger) => Omit<ReleaseSpec, 'write'>> = {
  r1: (f) => ({ field: 'branches', before: [f.branch], target: [], beforeStamp: null, targetStamp: null }),
  r2: () => ({ field: 'runPhase', before: 'plan', target: null, beforeStamp: null, targetStamp: null }),
  r3: (f) => ({ field: 'attempt', before: f.attempt, target: null, beforeStamp: null, targetStamp: null }),
  r4a: (f, l) => ({
    field: 'status',
    before: l.release.baseline?.acquired.includes('status') ? 'In progress' : 'Ready',
    target: null,
    beforeStamp: f.before.statusStamp,
    targetStamp: null,
  }),
  r4b: (_f, l) => ({ field: 'status', before: null, target: 'Ready', beforeStamp: null, targetStamp: l.release.stamp }),
  r6: (f) => ({
    field: 'assignees',
    before: sortedSet([...f.before.assignees, f.agent]),
    target: sortedSet(f.before.assignees),
    beforeStamp: null,
    targetStamp: null,
  }),
};

const specOf = (write: ReleaseWrite, f: ClaimFacts, l: Ledger): ReleaseSpec => ({ write, ...SPECS[write](f, l) });

/** Whether the ledger records `write` as done. */
export function writeDone(ledger: Ledger, write: ReleaseWrite): boolean {
  return ledger.release.entries.some((e) => e.write === write && e.state === 'done');
}

/** The baseline with the target of every done release write applied, the latest per field. */
function releaseSnapshot(facts: ClaimFacts, ledger: Ledger, baseline: ReleaseBaseline): ClaimSnapshot {
  const snap = structuredClone(baseline.snapshot);
  const fields = snap as Record<keyof ClaimSnapshot, unknown>;
  for (const e of ledger.release.entries) {
    if (e.state !== 'done') continue;
    const spec = specOf(e.write, facts, ledger);
    fields[spec.field] = spec.target;
    if (spec.target === 'Ready') snap.statusStamp = spec.targetStamp;
  }
  return snap;
}

/** Every field equal to the release snapshot, except the write's own field, which holds its before-state. */
function snapshotReason(spec: ReleaseSpec, expected: ClaimSnapshot, item: BoardItem): string | null {
  const actual = actualOf(item);
  for (const [field, label] of GUARD_FIELDS) {
    const own = field === spec.field;
    const value = own ? spec.before : expected[field];
    if (!holds(field, actual, value, own ? spec.beforeStamp : expected.statusStamp)) {
      return `${label} is ${show(actual[field])}, expected ${show(value)}`;
    }
  }
  return null;
}

/** The release guard of `write` on a fresh read: null when it may write, else the reason the claim is kept. */
export function releaseGuard(write: ReleaseWrite, ledger: Ledger, read: ReleaseRead): string | null {
  const { facts } = ledger;
  const { baseline } = ledger.release;
  if (facts === null || baseline === null) return 'no release baseline';
  return (
    identityReason(facts, read) ??
    conditionReason(facts, ledger, read) ??
    snapshotReason(specOf(write, facts, ledger), releaseSnapshot(facts, ledger, baseline), read.item!)
  );
}

// ---- resuming ----

/**
 * Whether a Ready stamp is the one `r4b` wrote: not the facts' stamp, and no earlier, at whole seconds, than the write's start less 5 s (the spec's tolerance).
 * A local clock more than 5 s ahead of GitHub makes the read-back throw inside `onEnd`, which runs once: the ledger then stays at `r4b started`,
 * so the next cancel's cleanup or the owner resumes it with the board Ready and the agent still assigned.
 */
export function stampIsOurs(updatedAt: string, readyStamp: string, startedAt: string): boolean {
  const s = (iso: string) => Math.floor(Date.parse(iso) / 1000);
  return updatedAt !== readyStamp && s(updatedAt) >= s(startedAt) - 5;
}

const MADE: Record<
  ReleaseWrite,
  (a: ClaimSnapshot, f: ClaimFacts, head: string | null, entry: ReleaseEntry) => boolean
> = {
  r1: (a, f, head) => head === null && !a.branches.includes(f.branch),
  r2: (a) => a.runPhase === null,
  r3: (a) => a.attempt === null,
  r4a: (a) => a.status === null,
  r4b: (a, f, _head, entry) =>
    a.status === 'Ready' && a.statusStamp !== null && stampIsOurs(a.statusStamp, f.before.statusStamp ?? '', entry.at),
  r6: (a, f) => holds('assignees', a, f.before.assignees, null),
};

/**
 * Whether a fresh read shows the write's field already at the target it would make, so the write need not be made: an
 * agent the owner already unassigned, a branch that is already gone, a Status already cleared.
 */
export function releaseMade(write: ReleaseWrite, ledger: Ledger, read: ReleaseRead, at: string): boolean {
  const facts = ledger.facts;
  if (facts === null || read.item === null || read.item.id !== facts.itemId) return false;
  return MADE[write](actualOf(read.item), facts, read.branchHead, { write, state: 'started', at });
}

/** A started write: done when its field is at the target this write made, retry at its exact before-state, else keep. */
export function resumeState(entry: ReleaseEntry, ledger: Ledger, read: ReleaseRead): 'done' | 'retry' | 'keep' {
  const { facts } = ledger;
  if (facts === null || read.item === null || read.item.id !== facts.itemId) return 'keep';
  const actual = actualOf(read.item);
  if (MADE[entry.write](actual, facts, read.branchHead, entry)) return 'done';
  const spec = specOf(entry.write, facts, ledger);
  return holds(spec.field, actual, spec.before, spec.beforeStamp) ? 'retry' : 'keep';
}

// ---- the release driver ----

/** How many pull requests, in any state, come from the facts' branch, closing the issue or not. */
async function branchPulls(gh: Caller, facts: ClaimFacts): Promise<number> {
  const name = 'gh pr list';
  const args = ['pr', 'list', '--repo', facts.repo, '--head', facts.branch, '--state', 'all', '--json', 'number'];
  const list = decodeJson(name, await gh(args));
  if (!Array.isArray(list)) throw new Error(`${name}: the answer is not a list`);
  return list.length;
}

/** Commits of the facts' branch beyond the default branch, read by the branch's name; null when it is absent. */
async function branchAhead(gh: Caller, facts: ClaimFacts, head: string | null): Promise<number | null> {
  if (head === null) return null;
  return (await compareChanges(gh, facts.repo, facts.defaultBranch, facts.branch)).aheadBy;
}

/** One fresh read for the release; any failed read throws. */
export async function readRelease(deps: Deps, facts: ClaimFacts): Promise<ReleaseRead> {
  const [readme, env, reread, threads, branchPrs, branchHead] = await Promise.all([
    readReadmeById(deps.gh, facts.projectId),
    environmentId(deps.readFile, deps.t3Home),
    rereadIssue(deps.gh, facts.repo, facts.issue, facts.projectId),
    launchKeyThreads(deps.t3, facts.project, facts.launchKey),
    branchPulls(deps.gh, facts),
    remoteHead(deps.gh, facts.repo, facts.branch),
  ]);
  const item = reread.items.length === 1 ? reread.items[0]! : null;
  const closing = item?.content.closedByPullRequestsReferences ?? { totalCount: 0, nodes: [] };
  return {
    item,
    environmentId: env,
    settings: parseSettings(readme),
    threads,
    branchPrs,
    closing: closing.nodes.map((p) => ({ number: p.number, isCrossRepository: p.isCrossRepository })),
    closingOverflow: closing.totalCount > closing.nodes.length,
    aheadBy: await branchAhead(deps.gh, facts, branchHead),
    branchHead,
  };
}

const RELEASE_WRITES: Record<ReleaseWrite, (gh: Caller, f: ClaimFacts) => Promise<void>> = {
  r1: (gh, f) => deleteBranch(gh, f),
  r2: (gh, f) => clearField(gh, f, f.fields.runPhase),
  r3: (gh, f) => clearField(gh, f, f.fields.attempt),
  r4a: (gh, f) => clearField(gh, f, f.fields.status),
  r4b: (gh, f) => setOption(gh, f, f.fields.status, f.fields.ready),
  r6: (gh, f) => removeAgent(gh, f.repo, f.issue, f.agent),
};

/** One release write of the D6 table as a program call: the tick's leftover release makes the same write. */
export function applyReleaseWrite(gh: Caller, facts: ClaimFacts, write: ReleaseWrite): Promise<void> {
  return RELEASE_WRITES[write](gh, facts);
}

/** Replaces the entry of `write` with one in `state`; after `r4b` done, `stamp` becomes the release stamp. */
function record(write: ReleaseWrite, state: ReleaseEntry['state'], at: string, stamp?: string | null) {
  return (l: Ledger): Ledger => {
    const entries = [...l.release.entries.filter((e) => e.write !== write), { write, state, at }];
    return { ...l, release: { ...l.release, entries, stamp: stamp === undefined ? l.release.stamp : stamp } };
  };
}

const doneStamp = (write: ReleaseWrite, snap: ClaimSnapshot): string | null | undefined =>
  write === 'r4b' ? snap.statusStamp : undefined;

/** The write's field at the target this write made, on a reread (and the branch's remote head for `r1`). */
export async function readBackRelease(deps: Deps, facts: ClaimFacts, entry: ReleaseEntry): Promise<ClaimSnapshot> {
  const head = entry.write === 'r1' ? await remoteHead(deps.gh, facts.repo, facts.branch) : null;
  const made = (item: BoardItem) => MADE[entry.write](actualOf(item), facts, head, entry);
  return actualOf(await readBack(deps.gh, facts, made, entry.write));
}

/** The started entry of `write` on this read: the ledger with it marked done when it was made, else `retry` or `keep`. */
async function resolveStarted(
  deps: Deps,
  store: LedgerStore,
  ledger: Ledger,
  write: ReleaseWrite,
  read: ReleaseRead,
): Promise<'retry' | 'keep' | Ledger> {
  const entry = ledger.release.entries.find((e) => e.write === write && e.state === 'started');
  if (entry === undefined) return 'retry';
  const state = resumeState(entry, ledger, read);
  if (state !== 'done') return state;
  const stamp = doneStamp(entry.write, actualOf(read.item!));
  return store.update(record(entry.write, 'done', deps.now().toISOString(), stamp));
}

/** One release write: guard on a fresh read, record started, write, read back, record done; null keeps the claim. */
async function releaseOne(deps: Deps, store: LedgerStore, ledger: Ledger, write: ReleaseWrite): Promise<Ledger | null> {
  if (writeDone(ledger, write)) return ledger;
  const facts = ledger.facts!;
  const read = await readRelease(deps, facts);
  const resolved = await resolveStarted(deps, store, ledger, write, read);
  if (resolved === 'keep') return null;
  if (resolved !== 'retry') return resolved;
  if (releaseGuard(write, ledger, read) !== null) return null;
  const entry: ReleaseEntry = { write, state: 'started', at: deps.now().toISOString() };
  await store.update(record(write, 'started', entry.at));
  await RELEASE_WRITES[write](deps.gh, facts);
  const snap = await readBackRelease(deps, facts, entry);
  return store.update(record(write, 'done', deps.now().toISOString(), doneStamp(write, snap)));
}

/** The plan: from a stored baseline without a read, otherwise judged once on a fresh read. */
async function planOf(deps: Deps, ledger: Ledger, facts: ClaimFacts): Promise<ReleasePlan> {
  const { baseline } = ledger.release;
  return baseline !== null ? release(baseline) : releaseDecision(ledger, await readRelease(deps, facts));
}

/** The release writes in order from `ledger`; false when the claim is kept. */
async function releaseAll(deps: Deps, store: LedgerStore, ledger: Ledger, writes: ReleaseWrite[]): Promise<boolean> {
  let current: Ledger | null = ledger;
  for (const write of writes) {
    current = await releaseOne(deps, store, current, write);
    if (current === null) return false;
  }
  return true;
}

const CLAIM_INTENTS: Transition[] = ['assign', 'status', 'attempt', 'phase', 'branch'];

/** Whether the run holds a claim: a claim write's intent was recorded, or a restart proof established one. */
function holdsClaim(ledger: Ledger | null): boolean {
  if (ledger === null) return false;
  return CLAIM_INTENTS.some((t) => ledger.intents.includes(t) || ledger.established.includes(t));
}

/** Whether the value is the store's failure value. */
function isFailure(value: unknown): boolean {
  return typeof value === 'object' && value !== null && typeof (value as { failed?: unknown }).failed === 'string';
}

/** The run's ledger from the workflow store, or null; a failed or malformed read is no ledger. */
export async function readLedger(store: Store, runId: string): Promise<Ledger | null> {
  const value = await store.get(ledgerKey(runId));
  if (value === null || isFailure(value)) return null;
  try {
    return decodeLedger(value);
  } catch {
    return null;
  }
}

/** The owner question of one run, or null before the run recorded one or when the ledger cannot be read. */
export async function readQuestion(store: Store, runId: string): Promise<QuestionRecord | null> {
  return (await readLedger(store, runId))?.question ?? null;
}

/** Records the run's owner question in its ledger, replacing any earlier one; null when the store refuses. */
export async function recordQuestion(
  store: Store,
  runId: string,
  question: QuestionRecord,
): Promise<QuestionRecord | null> {
  const ledger = await readLedger(store, runId);
  if (ledger === null) return null;
  return (await store.put(ledgerKey(runId), { ...ledger, question })) === null ? question : null;
}

/** Replaces the run's question with `patch` merged into it; null when there is no ledger or the store refuses. */
export async function patchQuestion(
  store: Store,
  runId: string,
  patch: Partial<QuestionRecord>,
): Promise<QuestionRecord | null> {
  const ledger = await readLedger(store, runId);
  if (ledger === null || ledger.question === undefined) return null;
  const question: QuestionRecord = { ...ledger.question, ...patch };
  return (await store.put(ledgerKey(runId), { ...ledger, question })) === null ? question : null;
}

/** The release of a `released` cancel: today's decision, writes and read-backs; a read error throws and keeps the store. */
async function releaseClaim(
  deps: Deps,
  store: LedgerStore,
  ledger: Ledger | null,
): Promise<'nothing' | 'released' | 'kept' | 'kept-ledger'> {
  const facts = ledger?.facts ?? null;
  const plan = ledger === null || facts === null ? NOTHING : await planOf(deps, ledger, facts);
  if (plan.kind === 'keep' && plan.keepLedger) return 'kept-ledger';
  if (plan.kind !== 'release') return plan.kind === 'keep' ? 'kept' : 'nothing';
  const withBaseline =
    ledger!.release.baseline !== null
      ? ledger!
      : await store.update((l) => ({ ...l, release: { ...l.release, baseline: plan.baseline } }));
  return (await releaseAll(deps, store, withBaseline, plan.writes)) ? 'released' : 'kept-ledger';
}

/** The takeover record of an owner's cancel, when the run holds a claim; the record's owner mark lands first. */
async function postOwnerTakeover(deps: Deps, runId: string, ledger: Ledger | null, record: RunRecord): Promise<void> {
  if (!holdsClaim(ledger) && !record.isRestart) return;
  const agent = ledger?.facts?.agent ?? (await agentLogin(deps.gh));
  await postTakeover(
    deps,
    { board: record.board, repo: record.repo, issue: record.issue, restart: record.restart },
    agent,
    record.attempt,
    runId,
  );
}

/** Whether a ledger holds claim evidence worth a record: its facts, a claim intent or a restart's established fields. */
function hasEvidence(ledger: Ledger | null): boolean {
  return ledger !== null && (ledger.facts !== null || ledger.intents.length > 0 || ledger.established.length > 0);
}

/**
 * The end of the cleanup: the record must name the purpose or the owner's mark (a failed read, a missing record or a
 * failed write throws), the owner's takeover is posted while the claim evidence is still in place, and only then do the
 * ledger and the cancel entry go. A run with no evidence and no record simply loses its entry.
 */
async function finishCleanup(
  deps: Deps,
  store: LedgerStore,
  records: Store,
  runId: string,
  ledger: Ledger | null,
  record: RunRecord | null,
  purpose: CancelPurpose | null,
  outcome: 'nothing' | 'released' | 'kept' | 'kept-ledger',
): Promise<void> {
  if (record === null) {
    if (hasEvidence(ledger)) throw new Error(`the run record ${runId} is missing`);
    if (outcome !== 'kept-ledger') await store.remove();
    await records.delete(cancelKey(runId));
    return;
  }
  if (purpose !== null) {
    await patchRecordRequired(records, runId, { cancelPurpose: purpose });
  } else {
    await patchRecordRequired(records, runId, { ownerCancel: true });
    await postOwnerTakeover(deps, runId, ledger, record);
  }
  if (outcome !== 'kept-ledger') await store.remove();
  await records.delete(cancelKey(runId));
}

/**
 * `onEnd` of a cancelled run: the cancel's purpose decides. `released` runs the release decision; `settled`, `restart`
 * and `stopped` keep the claim with no write; no purpose is the owner's cancel, which keeps the claim and writes the
 * takeover record. A failed record read, a missing record for a run that holds evidence, or a failed write throws and
 * leaves the evidence and the cancel entry as they were.
 */
export async function releaseOnCancel(
  deps: Deps,
  store: LedgerStore,
  records: Store,
  runId: string,
  reason: string | undefined,
): Promise<'nothing' | 'released' | 'kept' | 'kept-ledger'> {
  const stored = await store.read();
  const ledger = stored === null ? null : decodeLedger(stored);
  const record = await readRecordRequired(records, runId);
  const purpose = purposeOf(await readCancelEntry(records, runId), reason);
  const outcome = purpose === 'released' ? await releaseClaim(deps, store, ledger) : 'kept';
  await finishCleanup(deps, store, records, runId, ledger, record, purpose, outcome);
  return outcome;
}

const DELETED_ON_END = new Set(['completed', 'stopped', 'skipped']);

/** What `onEnd` does with the ledger: a cancelled run releases its claim; a completed, stopped or skipped run deletes it; any other outcome keeps it for the owner. */
export function onEndAction(outcome: EngineEnd['outcome']): 'delete' | 'release' | 'keep' {
  if (outcome === 'cancelled') return 'release';
  return DELETED_ON_END.has(outcome) ? 'delete' : 'keep';
}
