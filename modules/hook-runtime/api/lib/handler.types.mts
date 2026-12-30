// The hook handler interface (harness RFC, contract "Hook handler interface"), as the runtime
// implements it in modules/hook-runtime/src/hook-runtime/lib/runtime.mts. Never emitted: imported with `import type`.
import type { HarnessEventRecord } from '../../../telemetry/api/lib/telemetry.types.mts';

export type HarnessEvent = 'tool.before' | 'tool.after' | 'prompt' | 'turn.end' | 'compact' | 'session.start';
export type HostName = 'claude-code' | 'opencode' | 'codex' | (string & {});
export type ToolKind = 'shell' | 'edit' | 'read' | 'skill' | 'other';

// A host event after the adapter normalized it. Fields beyond `type` and `host` depend on the type.
export interface EventPayload {
  type: HarnessEvent;
  host: HostName;
  tool?: { name: string; kind: ToolKind; input: Record<string, unknown>; callId?: unknown };
  // tool.before / tool.after on a shell tool: the command line.
  command?: string;
  // tool.after on an edit tool: repo-relative paths with forward slashes.
  files?: string[];
  // on a tool event: the invoked skill's name, for a skill call or a read of its SKILL.md.
  skill?: string;
  // how a tool event reached the skill: a Skill call, or a Read of the skill file.
  skillVia?: 'call' | 'read';
  // tool.after: whether the call succeeded. Absent on Codex when a shell call's exit code is unknown.
  ok?: boolean;
  prompt?: string;
  afterCompact?: boolean;
  // turn.end: running background subagents; always 0 on Codex, which names none.
  background?: number;
  // tool.after of a call that starts a child (a subagent tool call, a backgrounded shell call):
  // whether it runs on in the background, and its agent, task or child session id when known.
  launch?: { background: boolean; id?: string };
  // root turn.end: the ids of the session's background tasks still running, only when the host
  // gave the list (on OpenCode always, including
  // children that are settling or waiting for their own background work).
  backgroundIds?: string[];
  // root events: ids of background children whose completion notice arrived.
  finishedIds?: string[];
  // Claude Code root prompt: ids of agents whose interim notice says they wait on their own work.
  waitingIds?: string[];
  [field: string]: unknown;
}

// What an adapter extracts from a host payload: the event and who it belongs to.
export interface AdaptedEvent {
  event: EventPayload;
  sessionId: string;
  agentId: string;
}

export interface HandlerContext {
  repoRoot: string;
  host: HostName;
  sessionId?: string;
  agentId?: string;
  // Epoch milliseconds by which the handler must settle.
  deadline: number;
  signal: AbortSignal;
  // Epoch milliseconds at which the runtime received the triggering host event; always set by the
  // runtime, in process and in a worker alike.
  receivedAt?: number;
  // Epoch milliseconds at which the host created the event; given only as a finite positive integer.
  hostCreatedAt?: number;
  // Hands harness event records to the runtime while this call is open; records reported after it
  // ended, or by a replaced worker, are dropped. A proof's report is a no-op.
  report?(records: HarnessEventRecord[]): void;
  // Per session and agent; set before the handler runs.
  stateDir?: string;
  // This tool's section of .agents/harness.json.
  config: Record<string, any>;
  proof(name: string): Promise<string | null>;
  trace(outcome: unknown): void;
  // Arms a fail-closed deny for this tool.before call: any later failure of the handler (throw,
  // reject, invalid value, deadline, dead worker) becomes a deny instead of a fail-open notice.
  // Ignored outside tool.before, once the call has ended, and for an empty or non-string text.
  failClosed(text: string): void;
}

export type HandlerResult =
  | { deny: string }
  | { context: string; stale?: string }
  | { block: string; stale?: string; ack?: () => unknown; release?: () => unknown };

// Returns null when the proof holds, otherwise the failure text.
export type ProofCheck = (context: HandlerContext) => string | null | undefined | Promise<string | null | undefined>;

export interface Handler {
  name: string;
  // The tool folder the handler came from; defaults to name.
  tool?: string;
  events: readonly HarnessEvent[];
  handle(
    event: EventPayload,
    context: HandlerContext,
    extra?: { cleanupDeadline?: number },
  ): HandlerResult | null | undefined | Promise<HandlerResult | null | undefined>;
  proofs?: Record<string, ProofCheck>;
  // The tool kinds this handler declared in tool.json; it applies only to tool.before and
  // tool.after, so other events always reach the handler.
  tools?: readonly ToolKind[];
  // Per-event budget in milliseconds.
  timeouts?: Partial<Record<HarnessEvent, number>>;
  // Text that replaces "Do this step by hand." in a failure notice.
  manual?: string;
}

// The merged result of one dispatch, before an adapter turns it into host output.
export interface DispatchResult {
  notices: string[];
  outcomes: Record<string, string>;
  deny?: string;
  block?: string;
  context?: string;
  // The text to show if the result is superseded; joins the handlers' stale texts with JOIN.
  stale?: string;
  ack?: () => Promise<void>;
  release?: () => Promise<void>;
  // Discard a release-only block's delivery callback on confirmed delivery, without invoking release.
  settle?: () => Promise<void>;
  // The handler reports of this dispatch, each bounded by its own deadline (design D3a).
  reports?: Report[];
}

// One handler report: the records it handed over and when their send must be over.
export type Report = { records: HarnessEventRecord[]; deadlineAt: number };

export interface SpawnOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
  timeoutMs?: number;
  signal?: AbortSignal;
  // Keep at most this many bytes of each stream; the oldest bytes are dropped.
  maxBytes?: number;
}

export interface SpawnResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  pgid?: number;
  timedOut: boolean;
  truncated: boolean;
  stdout: string;
  stderr: string;
}

export interface LockHandle {
  release(): Promise<void>;
}

// The context a handler receives inside a worker: processes and the gate lock go through the
// supervisor, which owns them (harness design D3).
export interface WorkerContext extends HandlerContext {
  spawn(argv: readonly unknown[], opts?: SpawnOptions): Promise<SpawnResult>;
  lock: { acquire(dir: string): Promise<LockHandle | null> };
}
