// Type-only declarations of the hooked-rules handler: its injectable seams. Never emitted.
import type { Clock } from './lib/clock.types.mts';
import type { Runner } from './lib/head-review.types.mts';
import type { LedgerOptions } from './lib/ledger.types.mts';
import type { Rule, RuleLoad, RuleOptions } from './lib/rules.types.mts';
import type { RunMark } from './lib/run-mark.types.mts';
import type { SessionState, UseSession } from './lib/session.types.mts';

export type LoadRules = (repoRoot: string, options?: RuleOptions) => RuleLoad;

// The handler's injectable seams: the rules loader, the session lock, the ledger's test hook, the
// head-review proof's process runner (else the supervisor's spawn) and the time seam.
export interface Env {
  load: LoadRules;
  useSession: UseSession;
  ledgerHooks?: LedgerOptions['hooks'];
  runner?: Runner;
  clock?: Clock;
}

// The block one turn end hands back: its text and the release that removes its record.
export interface StopBlock {
  block: string;
  release: () => Promise<void>;
}

// One predicate's contribution to a turn-end block: its text, the records it adds in the same write,
// and the ids its release removes.
export interface StopPart {
  text: string;
  add(state: SessionState): SessionState;
  ids: string[];
}

// The conductor predicate's inputs: the run mark to hold, null when there is no mark or the run is
// owned elsewhere, and the rules that list the predicate.
export interface ConductorInput {
  mark: RunMark | null;
  rules: Rule[];
}
