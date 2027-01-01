// Type-only declarations for the OpenCode adapter split. This file is never emitted by the build.
import type { DispatchResult, EventPayload, Handler } from '../../../api/lib/handler.types.mts';
import type { UsageCounts } from '../../../api/lib/usage.types.mts';
import type { AdapterDeclaration } from './requirements.types.mts';
import type { Runtime } from './runtime.mts';
import type { StartedCall } from './started-calls.types.mts';

export type HostObject = any;
export type Who = { sessionId: string; agentId: string };
export type Bounded<T> = { value: T } | { error: unknown } | { timedOut: true };
export type Received = { receivedAt?: number; hostCreatedAt?: number };
export type PluginRuntime = Pick<Runtime, 'dispatch'> & {
  handlers?: (Handler & Record<string, any>)[];
  problems?: string[];
};
export type Out = Partial<DispatchResult> & { notices: string[] };
export type SlotEntry = { generation: number; received: Received };
export type Slot = { busy: boolean; queue: SlotEntry[] };
export type Rec = { parentID: string | null; directory: string | null };
export type Miss = { error: unknown } | { timedOut: true };
export type Entry = { promise: Promise<Rec | Miss>; result?: Rec | Miss; settle(r: Rec | Miss): void };
export type Own = 'own' | 'foreign' | 'undecided';
// `real` is false only for a caller-local fallback identity: such a caller may dispatch its own
// handler, but it must not start a session or read/write a compaction mark. `gen` is the identity
// generation the real identity was resolved at: a mark must not be consumed under it once the
// identity has been corrected (a provisional identity resolved from a miss).
export type Gate = { who: Who; real: boolean; gen?: number };
export type Within = <T>(fn: () => T | Promise<T>, ms: number) => Promise<Bounded<T>>;
export type Waited<T> = Bounded<T>;
export type PluginOptions = {
  runtimeFactory?: (opts: { repoRoot: string; host: string }) => Promise<PluginRuntime>;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: any) => void;
  adapter?: AdapterDeclaration;
  now?: () => number;
};

// The fixed environment every module receives: the host's ctx and the values setup resolved.
export type Host = {
  ctx: HostObject;
  repoRoot: string;
  hostDir: string | null;
  runtime: PluginRuntime;
  handlers: (Handler & Record<string, any>)[];
  handlersLoadedAt: number;
  adapter: AdapterDeclaration;
  deadlines: Record<string, unknown>;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (t: any) => void;
  now: () => number;
};

// A queued finished child id: withheld while the child runs or settles, then delivering on every
// root event up to and including the root's next turn end.
export type Finished = 'withheld' | 'delivering';

// One response's usage as the event stream gave it, not yet recorded.
export type StepUsage = { id: unknown; at: unknown; model: string; costUsd: unknown; counts: UsageCounts };

// A session's tokens and cost so far, the reasoning tokens inside the output.
export type SessionTotal = { input: number; cacheRead: number; cacheWrite: number; output: number; costUsd: number };

// One shared mutable store; every module reads and writes it directly, synchronously.
export type State = {
  identities: Map<string, Promise<Who>>;
  identityValues: Map<string, Who>;
  identityGen: Map<string, number>;
  provisional: Map<string, string>;
  parents: Map<string, string | null>;
  lifecycle: Map<string, 'running' | 'idle'>;
  settling: Set<string>;
  // children whose subagent job the host reports as running
  jobs: Set<string>;
  pendingFinished: Map<string, Map<string, Finished>>;
  generations: Map<string, number>;
  slots: Map<string, Slot>;
  started: Map<string, Promise<void>>;
  pending: Map<string, string[]>;
  compacted: Set<string>;
  hooked: Set<string>;
  owned: Map<string, 'own' | 'foreign'>;
  pendingOwns: Map<string, Promise<Own>>;
  unwritten: Set<string>;
  markWrites: Map<string, Promise<void>>;
  staleMarks: Map<string, string>;
  records: Map<string, Entry>;
  rereads: Map<string, Entry>;
  prefixes: Map<string, string>;
  // step message id -> model of its start; session id -> usage not yet recorded
  steps: Map<string, string>;
  usage: Map<string, StepUsage[]>;
  totals: Map<string, SessionTotal>;
  // `<sid>\0<call id>` of a recorded call -> the record it is filed under
  calls: Map<string, { session: string; agent: string }>;
  // session id -> calls named at its start, not yet handed over
  recovered: Map<string, StartedCall[]>;
  disposed: boolean;
};

export type Records = {
  within: Within;
  waitFor<T>(p: Promise<T>, deadline?: number): Promise<Waited<T>>;
  record(sid: string): Promise<Rec | Miss>;
  recordWithin(sid: string, deadline?: number): Promise<Rec | Miss>;
  rereadWithin(sid: string, deadline?: number): Promise<Rec | Miss>;
  seed(sid: string, data: HostObject): void;
  chain(sid: string): string[];
  knownRoot(sid: string): string | null;
  folderOf(v: HostObject): string | null;
  sessionFolder(sid: string): string | null;
  same(folder: string): boolean;
};

export type Identity = {
  owns(sid: string, opts?: { retry?: boolean; deadline?: number }): Promise<Own>;
  knownOwn(sid: string): boolean;
  foreignNow(sid: string): boolean;
  identity(sid: string): Promise<Who>;
  identityWithin(sid: string, deadline?: number): Promise<Who>;
};

export type Marks = {
  persistDeferredMark(sid: string, deadline?: number): Promise<void>;
  setMark(sid: string): Promise<void>;
  takeMark(sid: string, who: Who, opts?: { persistedOnly?: boolean; gen?: number }): boolean;
};

export type Dispatch = {
  begin(sid: string, from: 'hook' | 'event'): Promise<Gate | null>;
  run(sid: string, event: EventPayload, who: Who, startedAt?: number, received?: Received): Promise<Out | null>;
  sessionStart(sid: string, who: Who, afterCompact: boolean): Promise<void>;
  ensureStarted(sid: string, who?: Who, gen?: number): Promise<void>;
  enqueueTurnEnd(sid: string, received: Received): void;
  compact(sid: string): Promise<void>;
  recordUsage(sid: string): Promise<void>;
  queueSystem(sid: string, ...texts: unknown[]): void;
  flush(sid: string, input: HostObject): void;
};

export type Hooks = {
  register(): Promise<void>;
  onEvent(ev: HostObject): void;
};
