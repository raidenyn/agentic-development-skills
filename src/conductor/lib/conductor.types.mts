/** The run's payload (D3). `repo` is the canonical nameWithOwner. */
export interface RunInput {
  board: string;
  repo: string;
  issue: number;
  attempt: number;
  ready: string;
  project: string;
}

export type Phase = 'plan' | 'implement';
export type StepResult =
  | { kind: 'done'; phase: Phase | 'item'; head?: string; pullRequest?: string }
  | { kind: 'question'; text: string; parked?: string }
  | { kind: 'waiting'; for: string }
  | { kind: 'stopped'; reason: string };

export interface ModelSelection {
  instanceId: string;
  model: string;
  options: unknown;
}
export interface SwitchResult {
  configured: boolean;
  readBack: ModelSelection | null;
  sent: boolean;
  ended: boolean;
  detail: string;
}

export interface EngineModel {
  instanceId: string;
  model: string;
  options: { id: string; value: string }[];
}
export interface Resolved {
  cell: string;
  effort: string;
  c: '/' | '$';
  /** agent.try's `model`. */
  engine: EngineModel;
  /** The arguments of t3_thread_configure. */
  configure: { instanceId: string; model: string; options: Record<string, string> };
}
export type Workspace = { type: 'root' } | { type: 'worktree'; baseRef: string; startFromOrigin: true; branch: string };

export type Transition =
  | 'assign'
  | 'status'
  | 'attempt'
  | 'phase'
  | 'branch'
  | 'run-thread'
  | 'phase-implement'
  | 'phase-care';
export type Intent = 'facts' | Transition;
export interface Done {
  t: Transition;
  /** The thread id of `run-thread`. */
  value?: string;
}

/** The claim as the board and the issue showed it before the run changed anything. */
export interface ClaimSnapshot {
  /** Logins assigned to the issue. */
  assignees: string[];
  /** Name of the Status option, or null when unset. */
  status: string | null;
  /** The `updatedAt` stamp of the Status value, or null. */
  statusStamp: string | null;
  /** The Attempt number field, or null. */
  attempt: number | null;
  /** Name of the Run phase option, or null. */
  runPhase: string | null;
  /** The Run thread text field, or null. */
  runThread: string | null;
  /** Names of the linked branches. */
  branches: string[];
}

/** Node ids of the board fields and their options. */
export interface FieldIds {
  /** The Status field id. */
  status: string;
  /** The Ready option id of Status. */
  ready: string;
  /** The In progress option id of Status. */
  inProgress: string;
  /** The Run phase field id. */
  runPhase: string;
  /** The Plan option id of Run phase. */
  plan: string;
  /** The Implement option id of Run phase. */
  implement: string;
  /** The Care option id of Run phase. */
  care: string;
  /** The Attempt field id. */
  attempt: string;
  /** The Run thread field id. */
  runThread: string;
}

/** Everything the claim read once and the later writes rely on. */
export interface ClaimFacts {
  /** Project item node id. */
  itemId: string;
  /** Issue node id. */
  issueId: string;
  /** Project node id. */
  projectId: string;
  /** Canonical nameWithOwner. */
  repo: string;
  /** Repository owner login. */
  owner: string;
  /** Issue number. */
  issue: number;
  /** The attempt this run claims. */
  attempt: number;
  /** The login the issue is assigned to. */
  agent: string;
  /** The repository's default branch. */
  defaultBranch: string;
  /** The task branch the run works on. */
  branch: string;
  /** The key that makes the thread launch idempotent. */
  launchKey: string;
  /** The local project path of the repository. */
  project: string;
  /** The board's field and option ids. */
  fields: FieldIds;
  /** What the issue body looked like at claim time. */
  revision: { bodySha256: string; lastEditId: string | null };
  /** The claim as found before the run wrote anything. */
  before: ClaimSnapshot;
}

export type ReleaseWrite = 'r1' | 'r2' | 'r3' | 'r4a' | 'r4b' | 'r6';
export interface ReleaseEntry {
  /** Which release write. */
  write: ReleaseWrite;
  /** `started` before the write is sent, `done` after it is confirmed. */
  state: 'started' | 'done';
  /** ISO time of the entry. */
  at: string;
}
export interface ReleaseBaseline {
  /** The claim as the release found it. */
  snapshot: ClaimSnapshot;
  /** The transitions this run had acquired. */
  acquired: Transition[];
}

export interface Ledger {
  /** The claim facts, or null before the facts write. */
  facts: ClaimFacts | null;
  /** Intents recorded so far. */
  intents: Intent[];
  /** The release's progress. */
  release: {
    baseline: ReleaseBaseline | null;
    entries: ReleaseEntry[];
    stamp: string | null;
  };
}

export interface LedgerStore {
  read(): Promise<Ledger | null>;
  update(f: (l: Ledger) => Ledger): Promise<Ledger>;
  remove(): Promise<void>;
}

export interface Settings {
  /** The conductor thread id. */
  conductor: string | null;
  /** The board thread id. */
  boardThread: string | null;
  maxParallel: number | null;
  reviewRounds: number | null;
  reconcileMinutes: number | null;
  maxAttempts: number | null;
  /** Model cells per role. */
  model: {
    plan: string | null;
    review: string | null;
    implement: string | null;
    switch: string | null;
  };
}
export interface ParsedSettings {
  settings: Settings;
  /** What is missing or unreadable in the settings block. */
  gaps: string[];
}

/** The `Value` fragment of a board field value. */
export interface FieldValue {
  /** Option name of a single-select value. */
  name?: string;
  /** When a single-select value was last set. */
  updatedAt?: string;
  /** A text value. */
  text?: string;
  /** A number value. */
  number?: number;
}
export interface Connection<T> {
  totalCount: number;
  nodes: T[];
}

/** The `IssueFacts` fragment plus `id` and `editIds`. */
export interface IssueContent {
  id: string;
  number: number;
  title: string;
  state: 'OPEN' | 'CLOSED';
  closedAt: string | null;
  body: string;
  repository: { nameWithOwner: string; owner: { login: string } };
  milestone: { number: number; state: string } | null;
  author: { login: string } | null;
  assignees: Connection<{ login: string }>;
  labels: Connection<{ name: string }>;
  blockedBy: Connection<{ number: number; state: string; stateReason: string | null }>;
  linkedBranches: Connection<{ ref: { name: string } | null }>;
  closedByPullRequestsReferences: Connection<{
    number: number;
    isCrossRepository: boolean;
    headRefName: string;
    headRepository: { nameWithOwner: string } | null;
    authorAssociation: string;
    author: { login: string } | null;
    mergedAt: string | null;
  }>;
  userContentEdits: Connection<{ editor: { login: string } | null; deletedAt: string | null }>;
  /** Edit ids, newest first, from the reread's `userContentEdits { nodes { id } }`. */
  editIds: string[];
}

export interface BoardItem {
  id: string;
  type: string;
  isArchived: boolean;
  status: { name: string; updatedAt: string } | null;
  phase: FieldValue | null;
  runPhase: FieldValue | null;
  attempt: FieldValue | null;
  runThread: FieldValue | null;
  content: IssueContent;
}

export interface CallResult {
  /** Exit code, or null when the program did not exit. */
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  /** Spawn error message, when the program could not start. */
  error?: string;
}
export type Caller = (args: readonly string[], opts?: { cwd?: string; timeoutMs?: number }) => Promise<CallResult>;

export interface Deps {
  gh: Caller;
  git: Caller;
  t3: Caller;
  readFile(path: string): Promise<string>;
  now(): Date;
  t3Home: string;
  templatesDir: string;
}

export type GuardOutcome =
  | { kind: 'pass'; item: BoardItem | null } // item null: factsOp's guard, which reads nothing
  | { kind: 'fail'; reason: string }
  | { kind: 'merged'; url: string; number: number };
export interface OwnedResult {
  action: 'write' | 'skip' | 'stop' | 'merged';
  detail: string;
}
export type OwnedGuard = (ledger: Ledger) => Promise<GuardOutcome>;
export type OwnedCheck = (ledger: Ledger, item: BoardItem | null) => OwnedResult;

export type AskChoice = string | { value: string; description?: string; requireReason?: boolean };

export type Op =
  | { op: 'name'; title: string; subject: string; tags: string[] }
  | { op: 'step'; name: string; run: () => Promise<unknown> } // the value is JSON by convention
  | {
      op: 'owned';
      name: string;
      intent: Intent;
      guard: OwnedGuard;
      check: OwnedCheck;
      write: () => Promise<void>;
      /** Applied in the update that records the intent. */
      record?: (l: Ledger) => Ledger;
    }
  | {
      op: 'agent';
      name: string;
      kind: 'task' | 'switch';
      brief: string;
      project?: string;
      thread?: unknown;
      model?: EngineModel;
      workspace?: Workspace;
      title?: string;
      timeout: string;
    }
  | { op: 'ask'; name: string; title: string; choices: AskChoice[]; data: unknown }
  | { op: 'wait'; name: string; channel: string; timeout: string }
  | {
      op: 'prWait';
      name: string;
      project: string;
      url: string;
      until: 'checks' | 'merged';
      timeout: string;
    }
  | { op: 'sleep'; name: string; duration: string }
  | { op: 'stop'; reason: string };

export interface AgentOutcome<V> {
  outcome: 'done' | 'failed';
  value?: V;
  reason?: string;
  thread?: unknown;
  threadId?: string;
}
export interface AskAnswer {
  choice: string;
  reason?: string;
  answeredBy?: string;
}
export interface Standing {
  state: 'open' | 'merged' | 'closed';
  checks: 'passing' | 'failing' | 'pending' | 'none';
  url: string;
}
export type RunEnd =
  | { outcome: 'completed'; issueState: string; pullRequest: string }
  | { outcome: 'stopped'; reason: string };

/** The host's API objects, typed `any` at exactly the calls `engine.mts` and `result.mts` make. */
export interface T3Api {
  workflow: any;
  step: any;
  agent: { try: any };
  ask: any;
  wait: any;
  sleep: any;
  stop: any;
  title: any;
  subject: any;
  tags: any;
  pullRequests: { wait: any };
  store: { entry: any };
}
export interface EffectApi {
  fn: any;
  gen: any;
  tryPromise: any;
  map: any;
  context: any;
  runPromiseWith: any;
}
export interface SchemaApi {
  Unknown: any;
  String: any;
  Number: any;
  Boolean: any;
  Null: any;
  Struct: any;
  optional: any;
  Literals: any;
  NullOr: any;
  Array: any;
}
export interface OptionApi {
  isNone: any;
}
export interface EngineGlobals {
  T3: T3Api;
  Effect: EffectApi;
  Schema: SchemaApi;
  Option: OptionApi;
}

/** What `drive` and `perform` carry: the run id for the ledger key and the globals read once. */
export interface EngineCtx {
  runId: string;
  g: EngineGlobals;
}
