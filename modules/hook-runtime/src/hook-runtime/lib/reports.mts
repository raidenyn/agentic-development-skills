// The live reports of one dispatch, trimmed for sending (design D3a): reports whose deadline has
// passed are left out, and merged records beyond the cap are dropped from the end.
import type { Report } from '../../../api/lib/handler.types.mts';
import type { HarnessEventRecord } from '../../../../telemetry/api/lib/telemetry.types.mts';

export const MAX_MERGED_RECORDS = 32;

export type LiveReports = { records: HarnessEventRecord[]; deadlineAt: number };

/** The records and earliest deadline to send, or null when no report is still live. */
export function liveReports(reports: Report[], now: number): LiveReports | null {
  const live = reports.filter((r) => r.deadlineAt > now);
  if (!live.length) return null;
  return {
    records: live.flatMap((r) => r.records).slice(0, MAX_MERGED_RECORDS),
    deadlineAt: Math.min(...live.map((r) => r.deadlineAt)),
  };
}
