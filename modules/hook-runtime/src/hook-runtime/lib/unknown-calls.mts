// What a resumed session is told about the calls that have no result, and what telemetry counts of
// them (design D4, D6). Pure: no file and no clock of its own.
import type { Report } from '../../../api/lib/handler.types.mts';
import type { HarnessEventRecord } from '../../../../telemetry/api/lib/telemetry.types.mts';
import { MAX_MERGED_RECORDS } from './reports.mts';
import type { SessionName } from './session-folder.mts';
import type { StartedCall } from './started-calls.types.mts';
import { usageDeadline } from './usage-event.mts';

export const NOTICE_LIMIT = 10;
/** True when the host reports this call itself. */
export type ReportsCall = (call: StartedCall) => boolean;

const STATE = 'running processes, changed files, job status, the pull request and its checks';

const head = (n: number): string => {
  const calls = n === 1 ? '1 tool call' : `${n} tool calls`;
  const outcome = n === 1 ? 'Its outcome is unknown: it' : 'Their outcome is unknown: each';
  return `hook-runtime: ${calls} of this session had started when it was interrupted, and no result was recorded. ${outcome} may have finished, failed, or still be running as a local process or a remote job.`;
};

const tail = (n: number): string => {
  const [repeat, shown] = n === 1 ? ['it', 'it'] : ['one of them', 'such a call'];
  return `Before you repeat ${repeat}, check the state: ${STATE}. If the conversation shows ${shown} as aborted, rejected or failed, that is not known either.`;
};

const time = (at: number): string => new Date(at).toISOString().replace(/\.\d{3}Z$/, 'Z');

const line = (call: StartedCall): string => {
  const who = call.agent === 'main' ? '' : `, subagent ${call.agent}`;
  return `- ${call.tool}: ${call.input} (started ${time(call.at)}${who})`;
};

const earlier = (n: number): string[] => (n > 0 ? [`- and ${n} earlier call${n === 1 ? '' : 's'}`] : []);

/** The notice for the calls, oldest first, or null for none. */
export function unknownNotice(calls: readonly StartedCall[]): string | null {
  if (calls.length === 0) return null;
  const listed = calls.slice(-NOTICE_LIMIT);
  return [head(calls.length), ...listed.map(line), ...earlier(calls.length - listed.length), tail(calls.length)].join(
    '\n',
  );
}

export function unknownRecords(
  calls: readonly StartedCall[],
  session: SessionName,
  hostReports: ReportsCall,
  now: number,
): HarnessEventRecord[] {
  return calls.map((call) => ({
    name: 'harness.unknown_call',
    sessionId: session.session,
    agentId: call.agent,
    host: session.host,
    timeMs: now,
    fields: {
      tool: call.tool,
      kind: call.kind,
      age_ms: Math.max(0, now - call.at),
      reported_by: hostReports(call) ? 'host' : 'runtime',
    },
  }));
}

/** The records in reports of at most MAX_MERGED_RECORDS; [] for no call. */
export function unknownReports(
  calls: readonly StartedCall[],
  session: SessionName,
  hostReports: ReportsCall,
  clock: { now: number; env: NodeJS.ProcessEnv },
): Report[] {
  const records = unknownRecords(calls, session, hostReports, clock.now);
  const reports: Report[] = [];
  for (let i = 0; i < records.length; i += MAX_MERGED_RECORDS) {
    reports.push({ records: records.slice(i, i + MAX_MERGED_RECORDS), deadlineAt: usageDeadline(clock) });
  }
  return reports;
}
