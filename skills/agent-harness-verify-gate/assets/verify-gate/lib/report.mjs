// Generated from modules/verify-gate/src/verify-gate/lib/report.mts by scripts/build.mts. Do not edit.
// The verify-gate records (design D3, D4): one `harness.verify_run` per gate run that started the
// command, built here and handed to the runtime once. Nothing in this module sends, waits or opens a
// socket; a machine without a usable endpoint simply drops the batch.

const positive = (value) => typeof value === 'number' && Number.isFinite(value) && value > 0;

function blockFields(trigger, charge) {
  if (trigger !== 'turn-end' || !charge || charge.busy) return {};
  if (charge.charged === true && typeof charge.n === 'number') return { block_n: Math.trunc(charge.n) };
  if (charge.charged === false && typeof charge.limit === 'number') return { block_limit: Math.trunc(charge.limit) };
  return {};
}

/** The trigger time and where it came from (design D4). */
export function timeOf(ctx, trigger, fallbackMs) {
  if (positive(ctx.hostCreatedAt)) return { timeMs: Math.trunc(ctx.hostCreatedAt), source: 'host' };
  const timeMs = positive(ctx.receivedAt) ? Math.trunc(ctx.receivedAt) : Math.trunc(fallbackMs);
  return { timeMs, source: trigger === 'turn-end' && ctx.host === 'opencode' ? 'receipt-late' : 'receipt' };
}

/** One `harness.verify_run` record for a run that started the command, else null (design D3, D4). */
export function runRecord(r, trigger, ctx, charge) {
  if (r.status !== 'passed' && r.status !== 'failed') return null;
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
      status: r.status,
      exit_kind: String(r.exitKind ?? 'exit'),
      duration_ms: Math.trunc(r.durationMs),
      ...blockFields(trigger, charge),
      ...(typeof r.phases === 'string' && r.phases ? { phases: r.phases } : {}),
      time_source: time.source,
    },
  };
}

/** Runs `fn` with its records and hands them to the runtime once, in a `finally` (design D3). */
export async function withRecords(ctx, fn) {
  const records = [];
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
