// The path-glob matcher's test seam (design D2, Hand-written matchers). Type-only: never emitted.

/** Test seam: a counter that the matcher adds one step per (pattern segment, path segment) state it evaluates. */
export interface StepMeter {
  steps: number;
}
