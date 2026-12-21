import type { Handler, HostName, Report } from '../../../api/lib/handler.types.mts';

export type RuntimeHandler = Handler & Record<string, any>;

export type Clock = {
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (t: any) => void;
};

// Everything a module-level runtime helper reads from one createRuntime call.
export type Env = {
  repoRoot: string;
  host: HostName;
  sorted: RuntimeHandler[];
  problems: string[];
  now: () => number;
  clock: Clock;
  budgetMs?: number;
  // The environment the entry got (Claude Code's `env`); unset reads process.env per report.
  processEnv?: NodeJS.ProcessEnv;
};

// One handler run's open flag, traced outcome, armed fail-closed text and reports, shared by its ctx
// closures and the code after the race.
export type RunState = { open: boolean; traced: string | undefined; armed: string | null; reports: Report[] };

export type Settled = { ok: true; value: unknown } | { ok: false; error: unknown };

// One dispatch's texts and callbacks, before mergeResult writes them as a DispatchResult.
export type DispatchAcc = {
  notices: string[];
  outcomes: Record<string, string>;
  texts: Record<string, string[]>;
  staleTexts: string[];
  acks: (() => unknown)[];
  releases: (() => unknown)[];
  settles: (() => unknown)[];
  cleanups: Promise<unknown>[];
  cleanupUntil: number;
  spent: boolean;
  reports: Report[];
};
