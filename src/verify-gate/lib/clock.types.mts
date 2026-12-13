// The verify gate's time seam (design D1). Type-only: never emitted.
//
// A tool declares its own copy because tools share code only through `src/shared/` and `src/build.json`;
// this shape matches the hook runtime's `Clock` in `src/hook-runtime/lib/runtime.types.mts`.
export type Clock = {
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (t: any) => void;
};
