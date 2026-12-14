import type { Clock } from './runtime.types.mts';

// A session start reported as `harness.versions` (design D2, D5, D6).
export interface SessionStartReport {
  repoRoot: string;
  host: string;
  sessionId: string;
  agentId: string;
  afterCompact?: boolean;
  env?: NodeJS.ProcessEnv; // default process.env
  send?: typeof fetch;
  now?: () => number; // default Date.now, or the clock's now when a clock is given
  clock?: Clock; // its send timer and now; the 0 ms yield before the send stays real
}
