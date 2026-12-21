// The session-wide state (spec "Session state"): one file per session in the Git-common session
// directory, so every agent context of the session shares it across the repository's worktrees. It
// keeps the facts the turn end reads — the change names of successful `openspec` calls, the apply flag
// and the stop blocks and run stop records already recorded. Type-only: never emitted.
import type { HoldLockOptions } from './ledger.types.mts';

// What names a session: its repository, host and host session id. The session file and its lock are
// keyed by these; the per-agent delivery ledgers stay in each checkout's state directory.
export interface SessionKey {
  repoRoot: string;
  host: string;
  sessionId?: unknown;
}

export interface StopRecord {
  /** The change the stop block named. */
  change: string;
  /** The newest apply iteration the block was recorded for; 0 when apply.md has none. */
  iteration: number;
  /** The verify state of that iteration: `pass` when verify recorded a pass, otherwise `none`. */
  verify: 'none' | 'pass';
  /** The block's id, so its release removes exactly the record it wrote. */
  id: string;
}

export interface RunStopRecord {
  /** The launch key of the run mark; with `phase`, names the one phase the block held open. */
  launchKey: string;
  /** The phase the block held open. */
  phase: 'plan' | 'implement';
  /** The block's id, so its release removes exactly the record it wrote. */
  id: string;
}

// A child the session recorded (design D6c): its start's call id, its id once a launch result gives
// it, and its role, so a continuation addressed to that id is checked as a start with the same role.
export type KnownChild = { callId?: string; id?: string; role: 'writer' | 'review' };

// An open child the session tracks (design D4): its start's call id, role, tool and starter, then the
// facts the start's `tool.after` and later events add.
export interface ChildEntry {
  callId: string;
  role: 'writer' | 'review';
  tool: string;
  starter: string;
  startedAt: number;
  background?: boolean;
  id?: string;
  shell?: boolean;
  continued?: boolean;
  waiting?: boolean;
}

// A child id whose end was seen: `turn` for a `turn.end`, `notice` for a finished or task-stop notice.
export type EndedChild = { id: string; by: 'turn' | 'notice' };

export interface SessionState {
  version: 1;
  /** The `--change` names of successful `openspec` calls, newest last, at most 20. */
  changes: string[];
  /** Whether the apply skill was invoked in any agent context of this session; survives a compaction. */
  applied: boolean;
  /** The stop blocks already recorded, newest last, at most 40. */
  stops: StopRecord[];
  /** The conductor phases already blocked, newest last, at most 40; the key is absent when empty. */
  runStops?: RunStopRecord[];
  /** The open child entries, newest last, at most 32; the key is absent when empty. */
  children?: ChildEntry[];
  /** The children the session recorded, newest last, at most 32; the key is absent when empty. */
  known?: KnownChild[];
  /** The child ids whose end was seen, newest last, at most 32; the key is absent when empty. */
  ended?: EndedChild[];
}

// fn returns the next session state and the value to hand back. It returns null to write nothing;
// returning the state it was given also writes nothing, except that a broken file is repaired.
export type SessionOperation<T> = (state: SessionState, locked: boolean) => { state: SessionState; value: T } | null;

// The session lock primitive, injectable so a test can drive the late-takeover path exactly. The
// first argument is the session directory, and a failed acquisition withholds the write.
export type UseSession = <T>(dir: string, fn: SessionOperation<T>, options?: HoldLockOptions) => Promise<T | null>;
