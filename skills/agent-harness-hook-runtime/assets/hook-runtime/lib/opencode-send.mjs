// Generated from src/hook-runtime/lib/opencode-send.mts by scripts/build.mts. Do not edit.
// Sends one dispatch's handler reports from the OpenCode plugin's own process (design D3a): a timer
// turn lets the dispatch result exist before the send; the host effect that result causes may follow it.
import { homeFolder, postRecords, readEndpoint } from './telemetry.mjs';

/** Posts the reports of one dispatch; never throws and never starts a process. */
export async function sendReports(reports, opts = {}) {
  try {
    if (!reports?.length) return;
    // Yield one turn, as `reportSessionStart` does, so the caller returns its result first.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const now = (opts.now ?? Date.now)();
    // One expired report must not lose the reports that are still live (design D3a).
    const live = reports.filter((r) => r.deadlineAt > now);
    if (!live.length) return;
    const remaining = Math.min(...live.map((r) => r.deadlineAt)) - now;
    const endpoint = readEndpoint(opts.home ?? homeFolder());
    if (endpoint === null) return;
    await postRecords(
      endpoint,
      live.flatMap((r) => r.records),
      opts.send,
      Math.max(1, remaining),
    );
  } catch {}
}
