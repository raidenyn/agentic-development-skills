// Type-only declarations of the rule-engine handler: its injectable seams. Never emitted.
import type { Clock } from '../../api/lib/clock.types.mts';
import type { LedgerOptions } from './lib/ledger.types.mts';
import type { RuleOutcome } from './lib/outcomes.types.mts';
import type { PluginSet } from './lib/plugin-set.types.mts';
import type { RuleLoad, RuleOptions } from './lib/rules.types.mts';
import type { UseSession } from './lib/session.types.mts';

export type LoadRules = (repoRoot: string, options?: RuleOptions) => RuleLoad;

// The handler's injectable seams: the rules loader, the session lock, the ledger's test hook, the
// plug-ins and the time seam.
export interface Env {
  load: LoadRules;
  useSession: UseSession;
  ledgerHooks?: LedgerOptions['hooks'];
  plugins: PluginSet;
  clock?: Clock;
  /** What each rule did during this call, reported once when the call is answered. */
  outcomes: RuleOutcome[];
}

// The block one turn end hands back: its text and the release that removes its records.
export interface StopBlock {
  block: string;
  release: () => Promise<void>;
  /** The names of the rules whose text is in the block. */
  rules: string[];
}
