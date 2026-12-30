// The usage OpenCode streams to the plugin: kept per session as it arrives, recorded in the ledger at
// the moments the dispatch chooses.
import { usageEntry } from '../../../api/lib/usage.mts';
import type { UsageEntry, UsageOwner } from '../../../api/lib/usage.types.mts';
import type { Report } from '../../../api/lib/handler.types.mts';
import { HOST, isId } from './opencode-event.mts';
import { usageReport } from './usage-event.mts';
import { claimSession, recordUsage } from './usage-ledger.mts';
import type { Host, HostObject, State, StepUsage, Who } from './opencode.types.mts';

const USAGE_EVENTS = new Set(['session.step.ended', 'session.step.failed', 'session.usage.recorded']);

// The model the start of a step named, forgotten once the step's usage was taken.
function takeModel(state: State, messageID: unknown): string {
  const key = String(messageID ?? '');
  const model = state.steps.get(key) ?? 'unknown';
  state.steps.delete(key);
  return model;
}

// Output tokens include thinking, which the host counts apart.
const withReasoning = (output: unknown, reasoning: unknown): unknown =>
  typeof output === 'number' ? output + Number(reasoning ?? 0) : output;

function stepUsage(state: State, ev: HostObject): StepUsage | null {
  const { assistantMessageID, tokens, cost } = ev.data;
  if (!tokens) return null;
  const titled = ev.type === 'session.usage.recorded';
  return {
    id: titled ? ev.id : assistantMessageID,
    at: ev.created,
    model: titled ? 'unknown' : takeModel(state, assistantMessageID),
    costUsd: cost,
    counts: {
      input: tokens.input,
      cacheRead: tokens.cache?.read,
      cacheWrite: tokens.cache?.write,
      output: withReasoning(tokens.output, tokens.reasoning),
    },
  };
}

function noteStart(state: State, data: HostObject): void {
  const { assistantMessageID, model } = data;
  if (isId(assistantMessageID) && isId(model?.id) && isId(model?.providerID))
    state.steps.set(assistantMessageID, `${model.providerID}/${model.id}`);
}

/** Keeps a step's model or usage; synchronous; ignores every other event. */
export function noteStep(state: State, ev: HostObject): void {
  const sid = ev?.data?.sessionID;
  if (!isId(sid) || state.owned.get(sid) === 'foreign') return;
  if (ev.type === 'session.step.started') {
    noteStart(state, ev.data);
    return;
  }
  const usage = USAGE_EVENTS.has(ev.type) ? stepUsage(state, ev) : null;
  if (!usage) return;
  const list = state.usage.get(sid);
  if (list) list.push(usage);
  else state.usage.set(sid, [usage]);
}

function entriesOf(list: StepUsage[], owner: UsageOwner): UsageEntry[] {
  const entries: UsageEntry[] = [];
  for (const { id, at, model, costUsd, counts } of list) {
    const entry = usageEntry(owner, { id, at, model, costUsd }, counts);
    if (entry) entries.push(entry);
  }
  return entries;
}

/** Takes the session's list, records it under `who` and returns the reports; never throws. */
export function takeUsage(host: Host, state: State, sid: string, who: Who): Report[] {
  const list = state.usage.get(sid);
  state.usage.delete(sid);
  if (!list?.length) return [];
  try {
    const owner: UsageOwner = { host: HOST, session: who.sessionId, agent: who.agentId };
    const added = recordUsage(host.repoRoot, owner, entriesOf(list, owner));
    if (who.agentId === 'main') claimSession(host.repoRoot, owner);
    const report = usageReport(added, owner, 'events', { now: host.now(), env: process.env });
    return report ? [report] : [];
  } catch {
    return [];
  }
}
