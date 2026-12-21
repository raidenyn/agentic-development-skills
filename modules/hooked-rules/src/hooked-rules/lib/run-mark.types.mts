// The hand-off a conductor run's phase records in its run mark: null while the phase is still open,
// then the state `task-run` records before it ends the turn. Type-only: never emitted.
export type Handoff =
  | null
  | 'plan-reported'
  | 'waiting'
  | 'pr-armed'
  | 'item-closed'
  | 'step-done'
  | 'step-question'
  | 'step-waiting'
  | 'step-stopped';

// The run mark at `<git dir>/agent-harness/conductor-run.json`: the predicate reads only these
// fields; `task-run` writes them, and other fields are ignored. Type-only: never emitted.
export interface RunMark {
  /** The launch key, e.g. `o/r#38 attempt 1`; empty is invalid. */
  launchKey: string;
  /** The phase the run is in: `plan` or `implement`. */
  phase: 'plan' | 'implement';
  /** Null until the phase is handed off. */
  handoff: Handoff;
}

// A small file's text with the identity from the same `fstat`, or absent when there is no file.
// Type-only: never emitted.
export type MarkFile = { kind: 'text'; text: string; id: MarkId } | { kind: 'absent' };

// A run mark file's identity from `fstat`: a rewrite through `mv` changes the inode, so the triple is
// how an owner record is bound to the mark it claimed. Type-only: never emitted.
export interface MarkId {
  ino: number;
  mtimeMs: number;
  size: number;
}

// The run's owner at `<git dir>/agent-harness/conductor-run.owner.json`: the session that wrote the
// current mark, and the mark's identity at that moment. Type-only: never emitted.
export interface RunOwner {
  /** The launch key of the claimed mark. */
  launchKey: string;
  /** The phase of the claimed mark. */
  phase: 'plan' | 'implement';
  /** The mark's file identity when it was claimed. */
  mark: MarkId;
  /** The host that claimed the run, e.g. `claude-code` or `opencode`. */
  host: string;
  /** The session that claimed the run. */
  sessionId: string;
}

// A run mark together with its file identity and the git directory it was read from. Type-only: never
// emitted.
export interface MarkRead {
  mark: RunMark;
  id: MarkId;
  gitDir: string;
}
