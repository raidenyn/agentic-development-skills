// The session file (design D5): one per session in the Git-common session directory, shared by every
// agent context across the repository's worktrees. Type-only: never emitted.
import type { HoldLockOptions } from './ledger.types.mts';

// What names a session: its repository, host and host session id.
export interface SessionKey {
  repoRoot: string;
  host: string;
  sessionId?: unknown;
}

export interface StopRecord {
  /** The stop that blocked. */
  stop: string;
  /** The plug-in's opaque key of what it blocked on. */
  key: string;
  /** The block's id, so its release removes exactly the record it wrote. */
  id: string;
}

export interface SessionFile {
  version: 1;
  /** The stop blocks already recorded, newest last, at most 40 per stop. */
  stops: StopRecord[];
  /** One slot per plug-in tool; the slot of a tool that is not loaded is kept as it is. */
  plugins: Record<string, unknown>;
}

// fn returns the next session state and the value to hand back. It returns null to write nothing;
// returning the state it was given also writes nothing, except that a broken file is repaired.
export type SessionOperation<T> = (state: SessionFile, locked: boolean) => { state: SessionFile; value: T } | null;

// The session lock primitive, injectable so a test can drive the late-takeover path exactly. The
// first argument is the session directory, and a failed acquisition withholds the write.
export type UseSession = <T>(dir: string, fn: SessionOperation<T>, options?: HoldLockOptions) => Promise<T | null>;
