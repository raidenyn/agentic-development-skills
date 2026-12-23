// The `harness.rule` records of one call: built from what each rule did, and handed to the runtime
// once. Nothing here sends, waits or decides; a report that cannot be made changes no answer.
import type { HandlerContext } from '../../../../hook-runtime/api/lib/handler.types.mts';
import type { HarnessEventRecord } from '../../../../telemetry/api/lib/telemetry.types.mts';
import type { RuleOutcome } from './outcomes.types.mts';

type ReportContext = Pick<HandlerContext, 'host' | 'sessionId' | 'agentId' | 'receivedAt' | 'hostCreatedAt' | 'report'>;

const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

// The host's event time, else the receipt's, else now.
function timeOf(ctx: ReportContext, nowMs: number): number {
  if (positive(ctx.hostCreatedAt)) return Math.trunc(ctx.hostCreatedAt);
  if (positive(ctx.receivedAt)) return Math.trunc(ctx.receivedAt);
  return Math.trunc(nowMs);
}

const keyOf = (outcome: RuleOutcome): string => `${outcome.rule}\0${outcome.moment}\0${outcome.outcome}`;

/** One `harness.rule` record per distinct outcome. */
export function outcomeRecords(outcomes: RuleOutcome[], ctx: ReportContext, nowMs: number): HarnessEventRecord[] {
  const distinct = new Map(outcomes.map((outcome) => [keyOf(outcome), outcome]));
  const timeMs = timeOf(ctx, nowMs);
  return [...distinct.values()].map(({ rule, moment, outcome }) => ({
    name: 'harness.rule',
    sessionId: String(ctx.sessionId ?? ''),
    agentId: String(ctx.agentId ?? 'main'),
    host: String(ctx.host ?? ''),
    timeMs,
    fields: { rule: rule.replace(/\.md$/, ''), moment, outcome },
  }));
}

/** Hands the records to the runtime once; no outcome, no report function or a throwing one is no error. */
export function reportOutcomes(outcomes: RuleOutcome[], ctx: ReportContext, nowMs: number): void {
  if (outcomes.length === 0) return;
  try {
    ctx.report?.(outcomeRecords(outcomes, ctx, nowMs));
  } catch {
    // Telemetry never changes the engine's answer.
  }
}
