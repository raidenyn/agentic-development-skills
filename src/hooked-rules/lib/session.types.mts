// The session-wide state (spec "Session state"): one file per session in the Git-common session
// directory, so every agent context of the session shares it across the repository's worktrees. It
// keeps the facts the turn end reads — the change names of successful `openspec` calls, the apply flag
// and the stop blocks already recorded. Type-only: never emitted.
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

export interface SessionState {
  version: 1;
  /** The `--change` names of successful `openspec` calls, newest last, at most 20. */
  changes: string[];
  /** Whether the apply skill was invoked in any agent context of this session; survives a compaction. */
  applied: boolean;
  /** The stop blocks already recorded, newest last, at most 40. */
  stops: StopRecord[];
}

// fn returns the next session state and the value to hand back. It returns null to write nothing;
// returning the state it was given also writes nothing, except that a broken file is repaired.
export type SessionOperation<T> = (state: SessionState, locked: boolean) => { state: SessionState; value: T } | null;

// The session lock primitive, injectable so a test can drive the late-takeover path exactly. The
// first argument is the session directory, and a failed acquisition withholds the write.
export type UseSession = <T>(dir: string, fn: SessionOperation<T>, options?: HoldLockOptions) => Promise<T | null>;
