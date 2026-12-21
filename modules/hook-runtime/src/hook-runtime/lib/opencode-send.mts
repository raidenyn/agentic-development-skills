// Sends one dispatch's handler reports from the OpenCode plugin's own process (design D3a): a timer
// turn lets the dispatch result exist before the send; the host effect that result causes may follow it.
import { homeFolder, postRecords, readEndpoint } from '../../../../telemetry/api/lib/telemetry.mts';
import { liveReports } from './reports.mts';
import type { Report } from '../../../api/lib/handler.types.mts';

type SendReportsOptions = { home?: string; send?: typeof fetch; now?: () => number };

/** Posts the reports of one dispatch; never throws and never starts a process. */
export async function sendReports(reports: Report[] | undefined, opts: SendReportsOptions = {}): Promise<void> {
  try {
    if (!reports?.length) return;
    // Yield one turn, as `reportSessionStart` does, so the caller returns its result first.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const now = (opts.now ?? Date.now)();
    const live = liveReports(reports, now);
    if (live === null) return;
    const remaining = live.deadlineAt - now;
    const endpoint = readEndpoint(opts.home ?? homeFolder());
    if (endpoint === null) return;
    await postRecords(endpoint, live.records, opts.send, Math.max(1, remaining));
  } catch {}
}
