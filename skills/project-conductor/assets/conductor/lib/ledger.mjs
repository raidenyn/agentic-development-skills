// Generated from src/conductor/lib/ledger.mts by scripts/build.mts. Do not edit.
import { expectedSnapshot, GUARD_FIELDS, holds, linkedNames, snapshotOf, transitionSpec } from './claim.mjs';
import { namesServer } from './settings.mjs';

export function emptyLedger() {
  return { facts: null, intents: [], release: { baseline: null, entries: [], stamp: null } };
}

/** The store key of the run's ledger. */
export function ledgerKey(runId) {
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

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isString = (v) => typeof v === 'string';
const isStringOrNull = (v) => v === null || isString(v);
const isStrings = (v) => Array.isArray(v) && v.every(isString);
const isOneOf = (names) => (v) => isString(v) && names.includes(v);

function expect(ok, what) {
  if (!ok) throw new Error(`not a conductor ledger: ${what}`);
}

function checkSnapshot(v, what) {
  expect(isObject(v), what);
  const s = v;
  expect(isStrings(s.assignees) && isStrings(s.branches), `${what} sets`);
  expect(
    ['status', 'statusStamp', 'runPhase', 'runThread'].every((k) => isStringOrNull(s[k])),
    `${what} values`,
  );
  expect(s.attempt === null || typeof s.attempt === 'number', `${what} attempt`);
}

function checkFacts(v) {
  if (v === null) return;
  expect(isObject(v), 'facts');
  const f = v;
  expect(
    FACT_STRINGS.every((k) => isString(f[k])),
    'facts names',
  );
  expect(typeof f.issue === 'number' && typeof f.attempt === 'number', 'facts numbers');
  expect(isObject(f.fields) && FIELD_ID_KEYS.every((k) => isString(f.fields[k])), 'facts fields');
  const r = f.revision;
  expect(isObject(r) && isString(r.bodySha256) && isStringOrNull(r.lastEditId), 'facts revision');
  checkSnapshot(f.before, 'facts before');
}

function checkEntry(v) {
  return (
    isObject(v) && isOneOf(WRITE_NAMES)(v.write) && (v.state === 'started' || v.state === 'done') && isString(v.at)
  );
}

function checkRelease(v) {
  expect(isObject(v), 'release');
  const r = v;
  if (r.baseline !== null) {
    expect(isObject(r.baseline), 'baseline');
    const b = r.baseline;
    checkSnapshot(b.snapshot, 'baseline snapshot');
    expect(Array.isArray(b.acquired) && b.acquired.every(isOneOf(TRANSITIONS)), 'baseline acquired');
  }
  expect(Array.isArray(r.entries) && r.entries.every(checkEntry), 'release entries');
  expect(isStringOrNull(r.stamp), 'release stamp');
}

/** The stored value as a ledger; throws on any other shape. */
export function decodeLedger(value) {
  expect(isObject(value), 'not an object');
  const l = value;
  checkFacts(l.facts);
  expect(Array.isArray(l.intents) && l.intents.every(isOneOf(INTENTS)), 'intents');
  checkRelease(l.release);
  return value;
}

// ---- acquisition ----

const CLAIM = ['assign', 'status', 'attempt', 'phase', 'branch'];
const show = (value) => JSON.stringify(value);
const actualOf = (item) => snapshotOf(item, linkedNames(item));

/** The claim transitions whose field holds the target and whose intent is recorded. */
export function acquired(facts, ledger, item) {
  const actual = actualOf(item);
  return CLAIM.filter((t) => {
    const spec = transitionSpec(t, facts);
    return ledger.intents.includes(t) && holds(spec.field, actual, spec.target, facts.before.statusStamp);
  });
}

const WRITE_OF = [
  ['r1', 'branch'],
  ['r2', 'phase'],
  ['r3', 'attempt'],
  ['r4a', null],
  ['r4b', null],
  ['r6', 'assign'],
];

/** Today's release writes in today's order, limited to acquired fields; Status is always renewed. */
export function releaseWrites(acq) {
  return WRITE_OF.filter(([, t]) => t === null || acq.includes(t)).map(([w]) => w);
}

const LABELS = new Map(GUARD_FIELDS);

/** A claim field in neither its before-state nor its target with the intent recorded. */
function unexplainedField(facts, ledger, item) {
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

function identityReason(facts, read) {
  const settings = read.settings.settings;
  if (!namesServer(settings, read.environmentId)) {
    return `the board names another conductor: ${settings.conductor ?? 'none'}`;
  }
  if (read.item === null) return 'item not on the board';
  return read.item.id === facts.itemId && read.item.content.id === facts.issueId ? null : 'not the claimed item';
}

function aheadReason(facts, ledger, read) {
  const n = read.aheadBy;
  if (!ledger.intents.includes('branch') || n === null || n <= 0) return null;
  return `the branch ${facts.branch} has ${n} commit${n === 1 ? '' : 's'} beyond ${facts.defaultBranch}`;
}

/** Run thread, threads, pull requests and commits: the conditions of every release judgement and guard. */
function conditionReason(facts, ledger, read) {
  const thread = read.item?.runThread?.text ?? '';
  if (thread !== '') return `Run thread is set: ${thread}`;
  if (read.threads.length > 0) return `a thread is titled ${facts.launchKey}`;
  if (read.branchPrs > 0) return `a pull request from ${facts.branch}`;
  const same = read.closing.find((p) => !p.isCrossRepository);
  if (same !== undefined) return `closing pull request #${same.number} is not cross-repository`;
  if (read.closingOverflow) return 'the closing pull requests overflow';
  return aheadReason(facts, ledger, read);
}

const NOTHING = { kind: 'nothing' };
const keep = (reason, keepLedger) => ({ kind: 'keep', reason, keepLedger });
const release = (baseline) => ({
  kind: 'release',
  baseline,
  writes: releaseWrites(baseline.acquired),
});

/** Release from a stored baseline; otherwise judge acquisition once on this read. */
export function releaseDecision(ledger, read) {
  if (ledger?.release.baseline) return release(ledger.release.baseline);
  const facts = ledger?.facts ?? null;
  if (ledger === null || facts === null) return NOTHING;
  const identity = identityReason(facts, read);
  if (identity !== null) return keep(identity, false);
  const acq = acquired(facts, ledger, read.item);
  if (acq.length === 0) return NOTHING;
  const reason = unexplainedField(facts, ledger, read.item) ?? conditionReason(facts, ledger, read);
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

const sortedSet = (names) => [...new Set(names)].sort();

const SPECS = {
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

const specOf = (write, f, l) => ({ write, ...SPECS[write](f, l) });

/** Whether the ledger records `write` as done. */
export function writeDone(ledger, write) {
  return ledger.release.entries.some((e) => e.write === write && e.state === 'done');
}

/** The baseline with the target of every done release write applied, the latest per field. */
function releaseSnapshot(facts, ledger, baseline) {
  const snap = structuredClone(baseline.snapshot);
  const fields = snap;
  for (const e of ledger.release.entries) {
    if (e.state !== 'done') continue;
    const spec = specOf(e.write, facts, ledger);
    fields[spec.field] = spec.target;
    if (spec.target === 'Ready') snap.statusStamp = spec.targetStamp;
  }
  return snap;
}

/** Every field equal to the release snapshot, except the write's own field, which holds its before-state. */
function snapshotReason(spec, expected, item) {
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
export function releaseGuard(write, ledger, read) {
  const { facts } = ledger;
  const { baseline } = ledger.release;
  if (facts === null || baseline === null) return 'no release baseline';
  return (
    identityReason(facts, read) ??
    conditionReason(facts, ledger, read) ??
    snapshotReason(specOf(write, facts, ledger), releaseSnapshot(facts, ledger, baseline), read.item)
  );
}

// ---- resuming ----

export function stampIsOurs(updatedAt, readyStamp, startedAt) {
  const s = (iso) => Math.floor(Date.parse(iso) / 1000);
  return updatedAt !== readyStamp && s(updatedAt) >= s(startedAt) - 5;
}

const MADE = {
  r1: (a, f, read) => read.branchHead === null && !a.branches.includes(f.branch),
  r2: (a) => a.runPhase === null,
  r3: (a) => a.attempt === null,
  r4a: (a) => a.status === null,
  r4b: (a, f, _read, entry) =>
    a.status === 'Ready' && a.statusStamp !== null && stampIsOurs(a.statusStamp, f.before.statusStamp ?? '', entry.at),
  r6: (a, f) => holds('assignees', a, f.before.assignees, null),
};

/** A started write: done when its field is at the target this write made, retry at its exact before-state, else keep. */
export function resumeState(entry, ledger, read) {
  const { facts } = ledger;
  if (facts === null || read.item === null || read.item.id !== facts.itemId) return 'keep';
  const actual = actualOf(read.item);
  if (MADE[entry.write](actual, facts, read, entry)) return 'done';
  const spec = specOf(entry.write, facts, ledger);
  return holds(spec.field, actual, spec.before, spec.beforeStamp) ? 'retry' : 'keep';
}
