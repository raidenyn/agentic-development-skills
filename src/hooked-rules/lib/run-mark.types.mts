// The hand-off a conductor run's phase records in its run mark: null while the phase is still open,
// then the state `task-run` records before it ends the turn. Type-only: never emitted.
export type Handoff = null | 'plan-reported' | 'waiting' | 'pr-armed';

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

// A run mark's text, or absent when there is no file. Type-only: never emitted.
export type MarkFile = { kind: 'text'; text: string } | { kind: 'absent' };
