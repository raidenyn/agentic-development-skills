import type { Ledger } from './conductor.types.mts';

export function emptyLedger(): Ledger {
  return { facts: null, intents: [], release: { baseline: null, entries: [], stamp: null } };
}
