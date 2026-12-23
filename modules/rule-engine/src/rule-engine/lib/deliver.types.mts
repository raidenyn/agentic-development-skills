// The delivery ledger of one agent context (design D5): the generation a compaction bumps, one entry
// per rule file name, and the load-error keys already reported. Type-only: never emitted.
import type { RuleOutcome } from './outcomes.types.mts';
import type { Rule } from './rules.types.mts';

export interface Entry {
  /** The sha256 of the rule file the entry was recorded for. */
  sha256: string;
  /** The ledger generation at which the entry was recorded. */
  generation: number;
  state: 'delivered' | 'pending';
  /** The matched gate patterns of a pending or confirmed rule. */
  patterns: string[];
  /** The `skill:<name>` and `command:<source>` triggers already delivered for this rule. */
  triggers: string[];
}

export interface Ledger {
  version: 1;
  /** Written for readability; the effective generation (the compaction-log line count) is used on read. */
  generation: number;
  entries: Record<string, Entry>;
  /** The `path:message` keys of load errors already reported in this context. */
  reported: string[];
}

export type DecisionResult = { context: string } | { deny: string } | null;

/** A decision's answer and what each rule did for it. */
export interface Decided {
  result: DecisionResult;
  outcomes: RuleOutcome[];
}

export interface Decision extends Decided {
  /** The next ledger; the same object as the argument when nothing was recorded. */
  ledger: Ledger;
}

// A deny-once candidate of one gate: the rule and the patterns the ledger would record.
export interface Denied {
  rule: Rule;
  patterns: string[];
  state: Entry['state'];
}

/** One segment of a masked command: its start offset and the offset after its last character. */
export interface Span {
  start: number;
  end: number;
}

/** One gated segment: the masked and the original text of the same span, so their offsets agree. */
export interface SegmentText {
  masked: string;
  original: string;
}
