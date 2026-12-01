// A session start reported as `harness.versions` (design D2, D5, D6).
export interface SessionStartReport {
  repoRoot: string;
  host: string;
  sessionId: string;
  agentId: string;
  afterCompact?: boolean;
  env?: NodeJS.ProcessEnv; // default process.env
  send?: typeof fetch;
  now?: () => number; // default Date.now; a test seam for the send budget
}
