import assert from 'node:assert/strict';
import { test } from 'node:test';
import type {
  AgentOutcome,
  AskAnswer,
  BoardItem,
  CallResult,
  ClaimFacts,
  ClaimSnapshot,
  Deps,
  EngineCtx,
  EngineGlobals,
  EngineModel,
  FieldIds,
  Ledger,
  ModelSelection,
  Op,
  ParsedSettings,
  Resolved,
  RunEnd,
  RunInput,
  StepResult,
  Standing,
  SwitchResult,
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
  t3Home: '/h',
  templatesDir: '/t',
};
const ctx: EngineCtx = { runId: 'r', g: {} as EngineGlobals };
const item: BoardItem | null = null;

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
  { op: 'agent', name: 'a', kind: 'task', brief: 'b', timeout: '12 hours' },
  { op: 'ask', name: 'q', title: 't', choices: ['a', { value: 'b', requireReason: true }], data: null },
  { op: 'wait', name: 'w', channel: 'r/turn-1', timeout: '24 hours' },
  { op: 'prWait', name: 'p', project: '/p', url: 'u', until: 'checks', timeout: '2 hours' },
  { op: 'sleep', name: 'z', duration: '1 minute' },
  { op: 'stop', reason: 'r' },
];
const used = [ledger, input, resolved, switched, outcome, answer, standing, end, parsed, deps, ctx];

test('the contract types hold sample values', () => {
  assert.equal(samples.length, 9);
  assert.equal(used.length, 11);
});

test('a step result accepts item done without a head', () => {
  const r: StepResult = { kind: 'done', phase: 'item' };
  assert.equal(r.kind, 'done');
});

test('emptyLedger is the empty ledger and a new object each call', () => {
  const expected: Ledger = { facts: null, intents: [], release: { baseline: null, entries: [], stamp: null } };
  assert.deepEqual(emptyLedger(), expected);
  assert.notEqual(emptyLedger(), emptyLedger());
  assert.notEqual(emptyLedger().intents, emptyLedger().intents);
});
