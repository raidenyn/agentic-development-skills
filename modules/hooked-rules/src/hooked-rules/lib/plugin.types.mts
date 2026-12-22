// The plug-in contract, version 1 (design D3): what an installed tool can offer the rule engine.
// Type-only: never emitted.
import type { EventPayload, WorkerContext } from '../../../../hook-runtime/api/lib/handler.types.mts';
import type { Clock } from './clock.types.mts';

export interface PluginContext<S = unknown> {
  repoRoot: string;
  host: string;
  sessionId?: string;
  agentId: string; // 'main' for the root context
  deadline: number;
  receivedAt?: number; // the runtime's value, passed on unchanged
  signal: AbortSignal;
  spawn?: WorkerContext['spawn'];
  clock: Clock;
  live(): boolean; // not aborted and before the deadline
  stopOn(name: string): boolean; // the settings switch the stop on
  stopListed(name: string): boolean; // stopOn, and a valid enabled rule lists it
  session: SessionSlot<S>;
}
export interface SessionSlot<S> {
  read(): S; // unlocked
  update<T>(
    // under the session lock
    fn: (state: S, owned: boolean) => { state: S; value: T } | null,
    options?: { live?: () => boolean },
  ): Promise<T | null>;
}
export interface SessionPart<S> {
  empty(): S;
  parse(value: unknown): S | null; // null: not this plug-in's data
  record?(state: S, event: EventPayload): S; // pure; the same object when nothing changes
}
export interface Stop<S, P = unknown> {
  peek(ctx: PluginContext<S>): P | null; // unlocked and read-only; null: cannot block
  next(ctx: PluginContext<S>, peeked: P, state: S, seen: ReadonlySet<string>): { key: string; line: string } | null;
}
export interface GatedSegment {
  gates: readonly RegExp[];
  masked: string;
  original: string;
}
export interface Proof<S> {
  check(ctx: PluginContext<S>, segments: readonly GatedSegment[], cutoff: number): Promise<string | null>;
  timedOut?: string; // default `<name>: proof timed out`
}
export interface Guard<S> {
  before?(ctx: PluginContext<S>, event: EventPayload): Promise<{ deny: string } | null>;
  denied?(ctx: PluginContext<S>, event: EventPayload): Promise<void>;
  undo?(ctx: PluginContext<S>, event: EventPayload): Promise<void>;
  after?(ctx: PluginContext<S>, event: EventPayload): Promise<{ context: string } | null>;
  close?(ctx: PluginContext<S>, event: EventPayload): Promise<void>;
}
export interface RulePlugin<S = any> {
  session?: SessionPart<S>;
  stops?: Record<string, Stop<S>>;
  proofs?: Record<string, Proof<S>>;
  guard?: Guard<S>;
}
