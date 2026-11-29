// Type-only declarations of the hooked-rules handler: its injectable seams. Never emitted.
import type { LedgerOptions } from './lib/ledger.types.mts';
import type { RuleLoad, RuleOptions } from './lib/rules.types.mts';
import type { UseSession } from './lib/session.types.mts';

export type LoadRules = (repoRoot: string, options?: RuleOptions) => RuleLoad;

// The handler's injectable seams: the rules loader, the session lock and the ledger's test hook.
export interface Env {
  load: LoadRules;
  useSession: UseSession;
  ledgerHooks?: LedgerOptions['hooks'];
}

// The block one turn end hands back: its text and the release that removes its record.
export interface StopBlock {
  block: string;
  release: () => Promise<void>;
}
