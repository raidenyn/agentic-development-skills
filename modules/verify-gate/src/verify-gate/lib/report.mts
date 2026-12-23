// The verify-gate records (design D3, D4): one `harness.verify_run` per gate run that started the
// command, built here and handed to the runtime once. Nothing in this module sends, waits or opens a
// socket; a machine without a usable endpoint simply drops the batch.
import type { HandlerContext } from '../../../../hook-runtime/api/lib/handler.types.mts';
import type { HarnessEventRecord } from '../../../../telemetry/api/lib/telemetry.types.mts';
import { joinPhases } from './phases.mts';
import type { GateResult } from './gate.mts';
import type { TierResult } from './tier.types.mts';

export type Charge = { charged?: boolean; busy?: boolean; limit?: number; n?: number };

const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

function blockFields(trigger: string, charge: Charge | undefined): Record<string, number> {
  if (trigger !== 'turn-end' || !charge || charge.busy) return {};
  if (charge.charged === true && typeof charge.n === 'number') return { block_n: Math.trunc(charge.n) };
  if (charge.charged === false && typeof charge.limit === 'number') return { block_limit: Math.trunc(charge.limit) };
  return {};
}

/** The trigger time and where it came from (design D4). */
export function timeOf(
  ctx: HandlerContext,
  trigger: string,
  fallbackMs: number,
): { timeMs: number; source: 'host' | 'receipt' | 'receipt-late' } {
  if (positive(ctx.hostCreatedAt)) return { timeMs: Math.trunc(ctx.hostCreatedAt), source: 'host' };
  const timeMs = positive(ctx.receivedAt) ? Math.trunc(ctx.receivedAt) : Math.trunc(fallbackMs);
  return { timeMs, source: trigger === 'turn-end' && ctx.host === 'opencode' ? 'receipt-late' : 'receipt' };
}

// A flagged run passed its command but does not count: the number of items, and no block field.
const verdictFields = (r: GateResult, trigger: string, charge: Charge | undefined) =>
  r.status === 'flagged' ? { flagged_files: r.flagged?.labels.length ?? 0 } : blockFields(trigger, charge);

/** One `harness.verify_run` record for a run that started the command, else null (design D3, D4). */
export function runRecord(
  r: GateResult,
  trigger: 'edit' | 'task' | 'turn-end',
  ctx: HandlerContext,
  charge?: Charge,
): HarnessEventRecord | null {
  if (r.status !== 'passed' && r.status !== 'failed' && r.status !== 'flagged') return null;
  if (typeof r.durationMs !== 'number' || !Number.isFinite(r.durationMs)) return null;
  const time = timeOf(ctx, trigger, Date.now());
  return {
    name: 'harness.verify_run',
    sessionId: String(ctx.sessionId ?? ''),
    agentId: String(ctx.agentId ?? 'main'),
    host: String(ctx.host ?? ''),
    timeMs: time.timeMs,
    fields: {
      trigger,
      status: r.status === 'flagged' ? 'passed' : r.status,
      exit_kind: String(r.exitKind ?? 'exit'),
      duration_ms: Math.trunc(r.durationMs),
      ...verdictFields(r, trigger, charge),
      ...(typeof r.phases === 'string' && r.phases ? { phases: r.phases } : {}),
      time_source: time.source,
    },
  };
}

const tierStatus = (r: TierResult, failed: boolean): GateResult['status'] => {
  if (failed) return 'failed';
  return r.status === 'flagged' ? 'flagged' : 'passed';
};

/**
 * A tiered run as the one gate result its record is built from. `charged` holds the ids of the charged
 * commands: the first of them stands for the group, else the first failed one. A run that certified
 * nothing counts only when its level timed out after a command had started.
 */
export function aggregate(r: TierResult, charged: ReadonlySet<string>): GateResult {
  const timedOut = r.cause === 'deadline';
  if (r.elapsedMs === undefined || (r.status === 'incomplete' && !timedOut)) return { status: 'skipped', text: '' };
  const failed = r.outcomes.filter((o) => o.state === 'failed');
  const shown = failed.find((o) => charged.has(o.id)) ?? failed[0];
  const flagged = r.status === 'flagged' ? { flagged: r.flagged } : {};
  return {
    status: tierStatus(r, timedOut || failed.length > 0),
    ...flagged,
    text: '',
    durationMs: r.elapsedMs,
    exitKind: timedOut ? 'timeout' : (shown?.exitKind ?? 'exit'),
    phases: joinPhases(r.outcomes.map((o) => o.phases)),
  };
}

/** Runs `fn` with its records and hands them to the runtime once, in a `finally` (design D3). */
export async function withRecords<T>(
  ctx: HandlerContext,
  fn: (records: HarnessEventRecord[]) => Promise<T>,
): Promise<T> {
  const records: HarnessEventRecord[] = [];
  try {
    return await fn(records);
  } finally {
    if (records.length) {
      try {
        ctx.report?.(records);
      } catch {}
    }
  }
}
