// Generated from modules/execution/src/conductor/lib/run-record.mts by scripts/build.mts. Do not edit.
import { isRestart } from './result.mjs';
import { launchKey } from './run-key.mjs';

/** Every stop code a stopped task run can carry, in the spec's order. */
export const STOP_CODES = [
  'takeover',
  'owner-stop',
  'guard',
  'before-claim',
  'turn-failed',
  'thread-stopped',
  'question-withdrawn',
  'pr-closed',
  'switch-failed',
  'check-failed',
];

/** The five claim writes of an ordinary start, in the order they are made. */
const CLAIM = ['assign', 'status', 'attempt', 'phase', 'branch'];

/** The store key of the run's record. */
export function recordKey(runId) {
  return `project-conductor/run/${runId}`;
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A stored value as a record; the store's failure value is no record. */
function isRecordValue(value) {
  return isObject(value) && !('failed' in value);
}

/** The stored record, or null when the store holds none (a failed read reads as none). */
export async function readRecord(store, runId) {
  const value = await store.get(recordKey(runId));
  return isRecordValue(value) ? value : null;
}

/** The record with `patch` merged into it; null when there is no record to patch. */
export async function patchRecord(store, runId, patch) {
  await store.update(recordKey(runId), (prev) => (isRecordValue(prev) ? { ...prev, ...patch } : undefined));
  return readRecord(store, runId);
}

/** The store's failure value, or null when the value is a real answer. */
function failureOf(value) {
  return isObject(value) && typeof value.failed === 'string' ? value.failed : null;
}

/** Applies `update` atomically to the run record when one exists; a missing record is left alone, a failure throws. */
async function updateRecordIfPresent(store, runId, update) {
  const written = await store.update(recordKey(runId), (prev) => {
    if (!isRecordValue(prev)) return prev === null ? undefined : prev;
    return update(prev);
  });
  const failure = failureOf(written);
  if (failure !== null) throw new Error(failure);
}

/**
 * Changes `told` and/or the refresh state in one atomic update while the record still holds a told cell; the record
 * is left untouched and false answers when `told` is gone, and a store failure answers false.
 */
export async function swapTold(store, runId, patch) {
  let changed = false;
  const written = await store.update(recordKey(runId), (prev) => {
    if (!isRecordValue(prev) || prev.told === undefined) return prev === null ? undefined : prev;
    changed = true;
    const next = { ...prev, ...patch };
    if (patch.refreshing === 'sending' && prev.refreshing === 'sent') next.refreshPrior = 'sent';
    return next;
  });
  if (failureOf(written) !== null) return false;
  return changed;
}

/** Marks a refresh `sent` when the record holds `sending`, whether or not the told cell is still there. */
export async function markSent(store, runId) {
  await updateRecordIfPresent(store, runId, (prev) => {
    if (prev.refreshing !== 'sending') return prev;
    const next = { ...prev, refreshing: 'sent' };
    delete next.refreshPrior;
    return next;
  });
}

/** Removes `sending` after a failed send, restoring an earlier `sent` mark when one was queued. */
export async function clearSending(store, runId) {
  await updateRecordIfPresent(store, runId, (prev) => {
    if (prev.refreshing !== 'sending') return prev;
    const next = { ...prev };
    delete next.refreshPrior;
    if (prev.refreshPrior === 'sent') next.refreshing = 'sent';
    else delete next.refreshing;
    return next;
  });
}

/**
 * Removes the told cell and answers the refresh state in one atomic update; the state is read even when no told cell
 * remains. A missing record answers null and a store failure throws.
 */
export async function takeTold(store, runId) {
  let refreshing = null;
  const written = await store.update(recordKey(runId), (prev) => {
    if (!isRecordValue(prev)) return prev === null ? undefined : prev;
    refreshing = prev.refreshing === 'sending' || prev.refreshing === 'sent' ? prev.refreshing : null;
    if (prev.told === undefined) return prev;
    const next = { ...prev };
    delete next.told;
    return next;
  });
  const failure = failureOf(written);
  if (failure !== null) throw new Error(failure);
  return refreshing;
}

/** Whether a value names a run: the identity a cleanup needs to mark the record and to post a takeover. */
function isUsableRecord(value) {
  if (!isRecordValue(value)) return false;
  const { board, repo, issue, attempt } = value;
  return (
    typeof board === 'string' &&
    board !== '' &&
    typeof repo === 'string' &&
    repo !== '' &&
    Number.isInteger(issue) &&
    issue > 0 &&
    Number.isInteger(attempt) &&
    attempt > 0
  );
}

/**
 * The stored record, throwing when the store read fails or the value is not a usable record; null only when none
 * exists. A cleanup that must not lose its evidence uses this instead of `readRecord`.
 */
export async function readRecordRequired(store, runId) {
  const value = await store.get(recordKey(runId));
  const failure = failureOf(value);
  if (failure !== null) throw new Error(failure);
  if (value === null) return null;
  if (!isUsableRecord(value)) throw new Error(`the run record ${runId} is malformed`);
  return value;
}

/**
 * The record with `patch` merged into it; a failed read, a missing or malformed record, or a store that does not take
 * the update throws, so a cleanup retry still holds the same evidence. The updater validates the value it actually
 * receives, so a record that vanishes or degrades between the read and the atomic update is a failure too, and never a
 * no-op that lets the caller drop the evidence.
 */
export async function patchRecordRequired(store, runId, patch) {
  const before = await readRecordRequired(store, runId);
  if (before === null) throw new Error(`the run record ${runId} is missing`);
  const written = await store.update(recordKey(runId), (prev) => {
    if (!isUsableRecord(prev)) throw new Error(`the run record ${runId} is not usable`);
    return { ...prev, ...patch };
  });
  const failure = failureOf(written);
  if (failure !== null) throw new Error(failure);
}

/** Applies `update` atomically to the run record; throws when the record is missing or the store fails. */
export async function updateRecordRequired(store, runId, update) {
  const written = await store.update(recordKey(runId), (prev) => {
    if (!isObject(prev)) throw new Error(`the run record ${runId} is missing`);
    return update(prev);
  });
  const failure = failureOf(written);
  if (failure !== null) throw new Error(failure);
}

/**
 * Clears the stored wait mark when `matches` accepts its wait name and mark: puts its `before` back or leaves none.
 * Another mark is left alone. Throws when the record is missing or the store fails.
 */
export async function unmarkWaitRequired(store, runId, matches) {
  await updateRecordRequired(store, runId, (prev) => {
    const prior = prev.waiting;
    if (!isObject(prior) || typeof prior.wait !== 'string' || !matches(prior.wait, prior)) return prev;
    const next = { ...prev };
    if (isObject(prior.before)) next.waiting = prior.before;
    else delete next.waiting;
    return next;
  });
}

/**
 * Writes the run's end into its record: nothing to write when the run has no record (one cancelled before its
 * first step), and a store that does not take the read or the write reports why, so the caller keeps the ledger
 * instead of deleting it unrecorded.
 */
export async function writeEnd(store, runId, outcome) {
  const stored = await store.get(recordKey(runId));
  const readFailure = failureOf(stored);
  if (readFailure !== null) throw new Error(readFailure);
  if (!isRecordValue(stored)) return;
  const written = await store.update(recordKey(runId), (prev) =>
    isRecordValue(prev) ? { ...prev, outcome } : undefined,
  );
  const writeFailure = failureOf(written);
  if (writeFailure !== null) throw new Error(writeFailure);
}

/** The record a run creates in its first step: the payload's identity and an empty claim. */
export function newRecord(input) {
  const record = {
    board: input.board,
    repo: input.repo,
    issue: input.issue,
    attempt: input.attempt,
    launchKey: launchKey(input.repo, input.issue, input.attempt),
    acquired: [],
    isRestart: isRestart(input),
    claim: 'none',
  };
  if (isRestart(input)) record.restart = input.restart;
  else record.ready = input.ready;
  return record;
}

/** The claim field each transition writes: Run phase's three transitions all write the same field. */
const FIELD_OF = {
  assign: 'assignees',
  status: 'status',
  attempt: 'attempt',
  phase: 'runPhase',
  branch: 'branches',
  'run-thread': 'runThread',
  'phase-implement': 'runPhase',
  'phase-care': 'runPhase',
};

/** The five claim fields of a claim, in the order its writes make them. */
const CLAIM_FIELDS = ['assignees', 'status', 'attempt', 'runPhase', 'branches'];

/** The claim fields the ledger holds: a claim intent's or a restart's established transition's. */
function heldFields(ledger) {
  return new Set([...ledger.intents, ...ledger.established].filter((t) => t !== 'facts').map((t) => FIELD_OF[t]));
}

/** The claim fields a ledger change acquired: the ledger's claim intents, a restart's established ones included. */
function acquiredOf(ledger) {
  const held = heldFields(ledger);
  return CLAIM.filter((t) => held.has(FIELD_OF[t]));
}

/** `none` before the first claim field's transition, `partial` until the last, `complete` after it. */
export function claimState(ledger) {
  const held = heldFields(ledger);
  const count = CLAIM_FIELDS.filter((field) => held.has(field)).length;
  if (count === 0) return 'none';
  return count === CLAIM_FIELDS.length ? 'complete' : 'partial';
}

/** The record fields a ledger change implies: the facts, the acquired claim fields and the claim state. */
export function recordOf(ledger) {
  const record = { claim: claimState(ledger), acquired: acquiredOf(ledger) };
  if (ledger.facts !== null) record.facts = ledger.facts;
  return record;
}

/** The writer that keeps the record in the step of the ledger change it follows. */
export function stateWriter(store, runId, extra) {
  return async (ledger) => {
    await patchRecord(store, runId, { ...recordOf(ledger), ...extra });
  };
}

/**
 * Whether the tick may delete a record: its run ended, no leftover release of it is unfinished, and either a
 * newer run of the item superseded it, or the issue is closed with its thread settled, or the agent is not
 * assigned, "Run thread" is empty and the Ready stamp is not the run's. A record that says the owner cancelled
 * the run stays while the agent is assigned.
 */
export function recordDeletable(record, item, superseded) {
  if (record.outcome === undefined) return false;
  if (record.release !== undefined && record.release.done === undefined) return false;
  if (record.ownerCancel === true && item.assigned) return false;
  if (superseded) return true;
  if (item.closed && item.settled) return true;
  return !item.assigned && (item.runThread ?? '') === '' && item.readyStamp !== record.ready;
}
