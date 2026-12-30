// The `harness.usage` records of the responses one recording added, one per model. Pure.
import type { Report } from '../../../api/lib/handler.types.mts';
import { sumUsage } from '../../../api/lib/usage.mts';
import type { UsageEntry, UsageOwner, UsageSum } from '../../../api/lib/usage.types.mts';
import { SEND_TIMEOUT_MS } from '../../../../telemetry/api/lib/telemetry.mts';
import type { HarnessEventRecord } from '../../../../telemetry/api/lib/telemetry.types.mts';
import { sendBudgetMs } from './send-budget.mts';

/** Where the host recorded the usage. */
export type UsageSource = 'transcript' | 'events';

const sumFields = (sum: UsageSum): HarnessEventRecord['fields'] => ({
  responses: sum.responses,
  input_tokens: sum.input,
  cache_read_tokens: sum.cacheRead,
  cache_write_tokens: sum.cacheWrite,
  output_tokens: sum.output,
  cost_microusd: sum.costMicroUsd,
});

function byModel(entries: readonly UsageEntry[]): Map<string, UsageEntry[]> {
  const groups = new Map<string, UsageEntry[]>();
  for (const entry of entries) {
    const group = groups.get(entry.model);
    if (group) group.push(entry);
    else groups.set(entry.model, [entry]);
  }
  return groups;
}

/** One record per model, sorted by model; all entries belong to `owner`. */
export function usageRecords(
  entries: readonly UsageEntry[],
  owner: UsageOwner,
  source: UsageSource,
): HarnessEventRecord[] {
  return [...byModel(entries)]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([model, group]) => ({
      name: 'harness.usage',
      sessionId: owner.session,
      agentId: owner.agent,
      host: owner.host,
      timeMs: Math.max(...group.map((entry) => entry.at)),
      fields: { model, source, ...sumFields(sumUsage(group)) },
    }));
}

/** When a usage report stops being worth sending, counted from now. */
export const usageDeadline = (clock: { now: number; env: NodeJS.ProcessEnv }): number =>
  Math.trunc(clock.now + sendBudgetMs(clock.env, SEND_TIMEOUT_MS));

/** The report to send, or null for no entry. */
export function usageReport(
  entries: readonly UsageEntry[],
  owner: UsageOwner,
  source: UsageSource,
  clock: { now: number; env: NodeJS.ProcessEnv },
): Report | null {
  if (entries.length === 0) return null;
  return {
    records: usageRecords(entries, owner, source),
    deadlineAt: usageDeadline(clock),
  };
}
