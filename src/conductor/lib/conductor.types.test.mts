import assert from 'node:assert/strict';
import { test } from 'node:test';
import type {
  AgentOutcome,
  AskAnswer,
  BoardItem,
  CallResult,
  Connection,
  ClaimFacts,
  ClaimSnapshot,
  Deps,
  Done,
  EngineCtx,
  EngineGlobals,
  EngineModel,
  FieldIds,
  IssueContent,
  Ledger,
  LedgerStore,
  ModelSelection,
  Op,
  ParsedSettings,
  Resolved,
  RunEnd,
  ReleaseBaseline,
  ReleaseEntry,
  RunInput,
  RunRecord,
  StepResult,
  Standing,
  SwitchResult,
  Workspace,
} from './conductor.types.mts';
import { emptyLedger } from './ledger.mts';

const snapshot: ClaimSnapshot = {
  assignees: [],
  status: null,
  statusStamp: null,
  attempt: null,
  runPhase: null,
  runThread: null,
  branches: [],
};
const fields: FieldIds = {
  status: 'f1',
  ready: 'o1',
  inProgress: 'o2',
  runPhase: 'f2',
  plan: 'o3',
  implement: 'o4',
  care: 'o5',
  attempt: 'f3',
  runThread: 'f4',
};
const facts: ClaimFacts = {
  itemId: 'i',
  issueId: 'is',
  projectId: 'p',
  repo: 'o/r',
  owner: 'o',
  issue: 1,
  attempt: 1,
  agent: 'a',
  defaultBranch: 'main',
  branch: 'task/1',
  launchKey: 'k',
  project: '/p',
  fields,
  revision: { bodySha256: 'x', lastEditId: null },
  before: snapshot,
};
const ledger: Ledger = { ...emptyLedger(), facts };
const input: RunInput = { board: 'b', repo: 'o/r', issue: 1, attempt: 1, ready: 'Ready', project: '/p' };
const engineModel: EngineModel = { instanceId: 'i', model: 'm', options: [{ id: 'effort', value: 'high' }] };
const resolved: Resolved = {
  cell: 'c',
  effort: 'high',
  c: '/',
  engine: engineModel,
  configure: { instanceId: 'i', model: 'm', options: { effort: 'high' } },
};
const selection: ModelSelection = { instanceId: 'i', model: 'm', options: null };
const switched: SwitchResult = { configured: true, readBack: selection, sent: true, ended: true, detail: '' };
const outcome: AgentOutcome<StepResult> = { outcome: 'done', value: { kind: 'done', phase: 'plan' } };
const answer: AskAnswer = { choice: 'yes' };
const standing: Standing = { state: 'open', checks: 'none', url: 'u' };
const end: RunEnd = { outcome: 'stopped', reason: 'r' };
const parsed: ParsedSettings = {
  settings: {
    conductor: null,
    boardThread: null,
    maxParallel: null,
    reviewRounds: null,
    reconcileMinutes: null,
    maxAttempts: null,
    model: { plan: null, review: null, implement: null, switch: null },
  },
  gaps: [],
};
const call: CallResult = { code: 0, stdout: '', stderr: '', timedOut: false };
const deps: Deps = {
  gh: async () => call,
  git: async () => call,
  t3: async () => call,
  readFile: async () => '',
  now: () => new Date(0),
  nonce: () => 'nonce-1',
  open: async () => {
    throw new Error('no secret file');
  },
  uid: 0,
  t3Home: '/h',
  templatesDir: '/t',
};
const fn = () => undefined;
const globals: EngineGlobals = {
  T3: {
    workflow: fn,
    step: fn,
    agent: { try: fn },
    ask: fn,
    wait: fn,
    sleep: fn,
    stop: fn,
    skip: fn,
    within: fn,
    start: fn,
    runs: fn,
    cancel: fn,
    signal: fn,
    title: fn,
    subject: fn,
    tags: fn,
    pullRequests: { wait: fn },
    store: { entry: fn, entries: fn },
    every: fn,
    webhook: fn,
  },
  Effect: { fn, gen: fn, tryPromise: fn, map: fn, context: fn, runPromiseWith: fn },
  Schema: {
    Unknown: 1,
    String: 1,
    Number: 1,
    Boolean: 1,
    Null: 1,
    Struct: fn,
    optional: fn,
    Literals: fn,
    NullOr: fn,
    Array: fn,
    Union: fn,
  },
  Option: { isNone: fn },
};
const ctx: EngineCtx = { runId: 'r', g: globals };
const empty = <T,>(): Connection<T> => ({ totalCount: 0, nodes: [] });
const content: IssueContent = {
  id: 'is',
  number: 1,
  title: 't',
  state: 'OPEN',
  closedAt: null,
  body: 'b',
  repository: { nameWithOwner: 'o/r', owner: { login: 'o' } },
  milestone: null,
  author: { login: 'a' },
  assignees: { totalCount: 1, nodes: [{ login: 'a' }] },
  labels: empty(),
  blockedBy: { totalCount: 1, nodes: [{ number: 2, state: 'CLOSED', stateReason: 'COMPLETED' }] },
  linkedBranches: { totalCount: 1, nodes: [{ ref: { name: 'task/1' } }] },
  closedByPullRequestsReferences: {
    totalCount: 1,
    nodes: [
      {
        number: 3,
        isCrossRepository: false,
        headRefName: 'task/1',
        headRepository: { nameWithOwner: 'o/r' },
        authorAssociation: 'MEMBER',
        author: { login: 'a' },
        mergedAt: null,
      },
    ],
  },
  userContentEdits: { totalCount: 1, nodes: [{ editor: { login: 'a' }, deletedAt: null }] },
  editIds: ['e1'],
};
const boardItem: BoardItem = {
  id: 'i',
  type: 'ISSUE',
  isArchived: false,
  status: { name: 'Ready', updatedAt: '2026-01-01T00:00:00Z' },
  phase: { name: 'Plan' },
  runPhase: { name: 'plan', updatedAt: 'u' },
  attempt: { number: 1 },
  runThread: { text: 'th' },
  content,
};
const done: Done = { t: 'run-thread', value: 'th' };
const runRecord: RunRecord = {
  board: 'b',
  repo: 'o/r',
  issue: 1,
  attempt: 1,
  ready: 'Ready',
  launchKey: 'k',
  acquired: ['assign'],
  isRestart: false,
  claim: 'partial',
  stopCode: 'guard',
};
const root: Workspace = { type: 'root' };
const worktree: Workspace = { type: 'worktree', baseRef: 'main', startFromOrigin: true, branch: 'task/1' };
const entry: ReleaseEntry = { write: 'r4a', state: 'started', at: '2026-01-01T00:00:00Z' };
const baseline: ReleaseBaseline = { snapshot, acquired: ['assign', 'status'] };
const store: LedgerStore = {
  read: async () => ledger,
  update: async (f) => f(ledger),
  remove: async () => {},
};
const item: BoardItem | null = boardItem;

const samples: Op[] = [
  { op: 'name', title: 't', subject: 's', tags: [] },
  { op: 'step', name: 's', run: async () => null },
  {
    op: 'owned',
    name: 'o',
    intent: 'facts',
    guard: async () => ({ kind: 'pass', item }),
    check: () => ({ action: 'write', detail: '' }),
    write: async () => {},
  },
  { op: 'agent', name: 'a', kind: 'task', brief: 'b', model: engineModel, workspace: worktree, timeout: '12 hours' },
  { op: 'ask', name: 'q', title: 't', choices: ['a', { value: 'b', requireReason: true }], data: null },
  { op: 'wait', name: 'w', channel: 'r/turn-1', timeout: '24 hours' },
  { op: 'prWait', name: 'p', project: '/p', url: 'u', until: 'checks', timeout: '2 hours' },
  { op: 'sleep', name: 'z', duration: '1 minute' },
  { op: 'stop', reason: 'r' },
];
const used = [
  ledger,
  input,
  resolved,
  switched,
  outcome,
  answer,
  standing,
  end,
  parsed,
  deps,
  ctx,
  boardItem,
  done,
  root,
  entry,
  baseline,
  store,
  runRecord,
];

test('the contract types hold sample values', () => {
  assert.equal(samples.length, 9);
  assert.equal(used.length, 18);
});

test('a step result accepts item done without a head', () => {
  const r: StepResult = { kind: 'done', phase: 'item' };
  assert.equal(r.kind, 'done');
});

test('emptyLedger is the empty ledger and a new object each call', () => {
  const expected: Ledger = {
    facts: null,
    intents: [],
    established: [],
    release: { baseline: null, entries: [], stamp: null },
  };
  assert.deepEqual(emptyLedger(), expected);
  assert.notEqual(emptyLedger(), emptyLedger());
  assert.notEqual(emptyLedger().intents, emptyLedger().intents);
});
