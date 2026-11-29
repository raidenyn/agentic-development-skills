// A change the stop predicate reports: one the session named that has an apply receipt and no
// finalize receipt, so the turn end may block. Type-only: never emitted.
export interface PendingChange {
  /** The change name, as the session recorded it from a successful `openspec` call. */
  name: string;
  /** The newest apply iteration found in any searched checkout; 0 when apply.md has no iteration line. */
  iteration: number;
  /** The verify state of that iteration: `pass` when verify recorded a pass, otherwise `none`. */
  verify: 'none' | 'pass';
}
