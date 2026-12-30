// The usage ledger's format and what is summed from it. Never emitted: imported with `import type`.

/** One model response in an agent's ledger file. */
export interface UsageEntry {
  v: 1;
  id: string;
  at: number;
  host: string;
  session: string;
  agent: string;
  model: string;
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  costMicroUsd?: number;
}

/** `session.json` of a ledger folder: who the session is and which worktree it belongs to. */
export interface UsageSession {
  v: 1;
  host: string;
  session: string;
  worktree: string;
  transcript?: string;
}

export interface UsageSum {
  responses: number;
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  /** Present only when every entry has a cost. */
  costMicroUsd?: number;
}

/** The session and agent a response belongs to. */
export interface UsageOwner {
  host: string;
  session: string;
  agent: string;
}

/** The four counts as a host gave them, not yet checked. */
export interface UsageCounts {
  input: unknown;
  cacheRead: unknown;
  cacheWrite: unknown;
  output: unknown;
}
