// The writable-child guard's and finalize stop's session slot (design D5). Type-only: never emitted.

import type { Unmatched } from './scenario-links.types.mts';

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

// What the scenario reminder keeps (design D5): `base` holds `<key>:<content>` of what was unmatched when
// the session began, `pending` what its last turn end found, `told` the keys an edit notice named.
export interface ScenarioState {
  base: string[];
  pending: Unmatched[];
  told: string[];
}

export interface GuardState {
  /** The `--change` names of successful `openspec` calls, newest last, at most 20. */
  changes: string[];
  /** Whether the apply skill was invoked in any agent context of this session; survives a compaction. */
  applied: boolean;
  /** The open child entries, newest last, at most 32; the key is absent when empty. */
  children?: ChildEntry[];
  /** The children the session recorded, newest last, at most 32; the key is absent when empty. */
  known?: KnownChild[];
  /** The child ids whose end was seen, newest last, at most 32; the key is absent when empty. */
  ended?: EndedChild[];
  /** The scenario reminder's part; absent until the first prompt or turn end with its stop on. */
  scenarios?: ScenarioState;
}
