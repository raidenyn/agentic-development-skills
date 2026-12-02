// Sends one dispatch's handler reports from the OpenCode plugin's own process (design D3a): a timer
// turn lets the hook's result reach the host first, then the reports go out within their budget.
import { homeFolder, postRecords, readEndpoint } from '../../shared/lib/telemetry.mts';
import type { Report } from '../../shared/lib/handler.types.mts';

type SendReportsOptions = { home?: string; send?: typeof fetch; now?: () => number };

/** Posts the reports of one dispatch; never throws and never starts a process. */
export async function sendReports(reports: Report[] | undefined, opts: SendReportsOptions = {}): Promise<void> {
  try {
    if (!reports?.length) return;
    // Yield one turn, as `reportSessionStart` does, so the caller returns its result first.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const now = (opts.now ?? Date.now)();
    const deadlineAt = Math.min(...reports.map((r) => r.deadlineAt));
    const remaining = deadlineAt - now;
    if (!(remaining > 0)) return;
    const endpoint = readEndpoint(opts.home ?? homeFolder());
    if (endpoint === null) return;
    await postRecords(
      endpoint,
      reports.flatMap((r) => r.records),
      opts.send,
      Math.max(1, remaining),
    );
  } catch {}
}
