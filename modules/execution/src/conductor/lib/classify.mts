import type { RunInfo } from './conductor.types.mts';

/** The launch key a run's key or title begins with: `<repo>#<n> attempt <n>`. */
const LAUNCH_KEY = /^(\S+)#(\d+) attempt (\d+)(?:\s|$)/;

/** The attempt a run's key or title names; null for a run whose key and title name none. */
export function launchOf(run: RunInfo): { repo: string; issue: number; attempt: number } | null {
  for (const text of [run.key, run.title]) {
    const m = LAUNCH_KEY.exec(text);
    if (m !== null) return { repo: m[1]!, issue: Number(m[2]), attempt: Number(m[3]) };
  }
  return null;
}
