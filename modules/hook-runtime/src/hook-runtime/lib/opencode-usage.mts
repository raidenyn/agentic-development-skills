// The usage OpenCode streams to the plugin: kept per session as it arrives, recorded in the ledger at
// the moments the dispatch chooses.
import { usageEntry } from '../../../api/lib/usage.mts';
import type { UsageEntry, UsageOwner } from '../../../api/lib/usage.types.mts';
import type { Report } from '../../../api/lib/handler.types.mts';
import { HOST, isId } from './opencode-event.mts';
import { usageReport } from './usage-event.mts';
import { claimSession, recordUsage } from './usage-ledger.mts';
import type { Host, HostObject, SessionTotal, State, StepUsage, Who } from './opencode.types.mts';

const STEP_EVENTS = new Set(['session.step.ended', 'session.step.failed']);
const NO_USAGE: SessionTotal = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, costUsd: 0 };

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

// Tokens as the host gives them, for one step and for a session's running total alike.
function totalOf(data: HostObject): SessionTotal {
  const { tokens, cost } = data;
  return {
    input: Number(tokens.input ?? 0),
    cacheRead: Number(tokens.cache?.read ?? 0),
    cacheWrite: Number(tokens.cache?.write ?? 0),
    output: Number(tokens.output ?? 0) + Number(tokens.reasoning ?? 0),
    costUsd: Number(cost ?? 0),
  };
}

const combine = (a: SessionTotal, b: SessionTotal, sign: 1 | -1): SessionTotal => ({
  input: a.input + sign * b.input,
  cacheRead: a.cacheRead + sign * b.cacheRead,
  cacheWrite: a.cacheWrite + sign * b.cacheWrite,
  output: a.output + sign * b.output,
  costUsd: a.costUsd + sign * b.costUsd,
});

function stepUsage(state: State, sid: string, ev: HostObject): StepUsage | null {
  const { assistantMessageID, tokens, cost } = ev.data;
  if (!tokens) return null;
  const known = state.totals.get(sid);
  if (known) state.totals.set(sid, combine(known, totalOf(ev.data), 1));
  return {
    id: assistantMessageID,
    at: ev.created,
    model: takeModel(state, assistantMessageID),
    costUsd: cost,
    counts: {
      input: tokens.input,
      cacheRead: tokens.cache?.read,
      cacheWrite: tokens.cache?.write,
      output: withReasoning(tokens.output, tokens.reasoning),
    },
  };
}

// What the host's running total of the session holds beyond the steps seen: a title or another call
// the host streams no step for. A session not seen from its start takes its first total as the base,
// so its history is not counted again.
function unexplained(state: State, sid: string, ev: HostObject): StepUsage | null {
  if (!ev.data.tokens) return null;
  const total = totalOf(ev.data);
  const known = state.totals.get(sid);
  state.totals.set(sid, total);
  if (!known) return null;
  const rest = combine(total, known, -1);
  const [input, cacheRead, cacheWrite, output] = [rest.input, rest.cacheRead, rest.cacheWrite, rest.output].map((n) =>
    Math.max(0, n),
  );
  if (!input && !cacheRead && !cacheWrite && !output) return null;
  const counts = { input, cacheRead, cacheWrite, output };
  return { id: ev.id, at: ev.created, model: 'unknown', costUsd: Math.max(0, rest.costUsd), counts };
}

function usageOf(state: State, sid: string, ev: HostObject): StepUsage | null {
  if (STEP_EVENTS.has(ev.type)) return stepUsage(state, sid, ev);
  return ev.type === 'session.usage.updated' ? unexplained(state, sid, ev) : null;
}

function noteStart(state: State, data: HostObject): void {
  const { assistantMessageID, model } = data;
  if (isId(assistantMessageID) && isId(model?.id) && isId(model?.providerID))
    state.steps.set(assistantMessageID, `${model.providerID}/${model.id}`);
}

/** Keeps a step's model or usage; synchronous; ignores every other event. */
export function noteStep(state: State, ev: HostObject): void {
  const sid = ev?.data?.sessionID;
  if (!isId(sid)) return;
  // Moved: another instance may count the usage from here on, so the next total is a new base.
  if (ev.type === 'session.moved') state.totals.delete(sid);
  if (state.owned.get(sid) === 'foreign') return;
  // Only a session created here has a sequence 1; an import's 0 comes with the imported totals.
  if (ev.durable?.seq === 1) state.totals.set(sid, NO_USAGE);
  if (ev.type === 'session.step.started') {
    noteStart(state, ev.data);
    return;
  }
  const usage = usageOf(state, sid, ev);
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
