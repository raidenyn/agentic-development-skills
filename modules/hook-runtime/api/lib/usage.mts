// The usage ledger's format, and reading the usage a Claude Code transcript recorded. Every function
// is pure: the hook runtime writes the ledger and the conductor reads it.
import type { UsageCounts, UsageEntry, UsageOwner, UsageSession, UsageSum } from './usage.types.mts';

type Json = Record<string, any>;

const isCount = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
const isText = (s: unknown): s is string => typeof s === 'string' && s !== '';

function parseObject(line: string): Json | null {
  try {
    const value: unknown = JSON.parse(line);
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;
  } catch {
    return null;
  }
}

// A count the host did not give is 0; a count it gave that is no count rejects the response.
const orZero = (n: unknown): unknown => (n === undefined || n === null ? 0 : n);

function counted(counts: UsageCounts): Pick<UsageEntry, 'input' | 'cacheRead' | 'cacheWrite' | 'output'> | null {
  const { input, output } = counts;
  const cacheRead = orZero(counts.cacheRead);
  const cacheWrite = orZero(counts.cacheWrite);
  if (!isCount(input) || !isCount(output) || !isCount(cacheRead) || !isCount(cacheWrite)) return null;
  return { input, cacheRead, cacheWrite, output };
}

function microUsd(usd: unknown): number | undefined {
  if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0) return undefined;
  const micro = Math.round(usd * 1_000_000);
  return isCount(micro) ? micro : undefined;
}

/** A ledger entry from a host's record of one response, or null when it cannot be trusted. */
export function usageEntry(
  owner: UsageOwner,
  facts: { id: unknown; at: unknown; model: unknown; costUsd?: unknown },
  counts: UsageCounts,
): UsageEntry | null {
  const { id, at } = facts;
  const four = counted(counts);
  if (!isText(id) || typeof at !== 'number' || !Number.isFinite(at) || at <= 0 || !four) return null;
  const cost = microUsd(facts.costUsd);
  return {
    v: 1,
    id,
    at,
    host: owner.host,
    session: owner.session,
    agent: owner.agent,
    model: isText(facts.model) ? facts.model : 'unknown',
    ...four,
    ...(cost === undefined ? {} : { costMicroUsd: cost }),
  };
}

function validEntry(value: Json): boolean {
  const texts = [value.id, value.host, value.session, value.agent, value.model].every(isText);
  const counts = [value.at, value.input, value.cacheRead, value.cacheWrite, value.output].every(isCount);
  return value.v === 1 && texts && counts && (value.costMicroUsd === undefined || isCount(value.costMicroUsd));
}

/** The valid entries of a ledger file; a line that does not parse or validate is skipped. */
export function parseLedger(text: string): UsageEntry[] {
  const entries: UsageEntry[] = [];
  for (const line of text.split('\n')) {
    const value = line ? parseObject(line) : null;
    if (value && validEntry(value)) entries.push(value as UsageEntry);
  }
  return entries;
}

export function parseSession(text: string): UsageSession | null {
  const value = parseObject(text);
  if (value?.v !== 1) return null;
  const texts = [value.host, value.session, value.worktree].every(isText);
  const transcript = value.transcript === undefined || isText(value.transcript);
  return texts && transcript ? (value as UsageSession) : null;
}

// The parsed lines of a transcript that can matter here. The substring check skips the large tool
// results without parsing them.
function transcriptLines(text: string): Json[] {
  const lines: Json[] = [];
  for (const line of text.split('\n')) {
    if (!line.includes('"assistant"') && !line.includes('"cost-state"')) continue;
    const value = parseObject(line);
    if (value) lines.push(value);
  }
  return lines;
}

// A response of this session's own: not copied by a fork, not a synthetic message.
function isResponse(line: Json): boolean {
  return (
    line.type === 'assistant' &&
    !line.forkedFrom &&
    line.message?.usage !== undefined &&
    line.message.model !== '<synthetic>'
  );
}

function transcriptEntry(line: Json, owner: UsageOwner): UsageEntry | null {
  const { id, model, usage } = line.message;
  return usageEntry(
    owner,
    { id, model, at: Date.parse(line.timestamp) },
    {
      input: usage?.input_tokens,
      cacheRead: usage?.cache_read_input_tokens,
      cacheWrite: usage?.cache_creation_input_tokens,
      output: usage?.output_tokens,
    },
  );
}

/** One entry per response of a transcript: the lines of one response repeat its id and usage. */
export function transcriptEntries(text: string, owner: UsageOwner): UsageEntry[] {
  const byId = new Map<string, UsageEntry>();
  for (const line of transcriptLines(text)) {
    const entry = isResponse(line) ? transcriptEntry(line, owner) : null;
    if (entry && !byId.has(entry.id)) byId.set(entry.id, entry);
  }
  return [...byId.values()];
}

const costOf = (line: Json, session: string): number | undefined =>
  line.type === 'cost-state' && line.sessionId === session ? microUsd(line.totalCostUSD) : undefined;

/**
 * The session's native cost: its last `cost-state` line, cumulative for the session and its
 * subagents. It is partial when a response follows it or a model's cost is unknown.
 */
export function transcriptCost(text: string, session: string): { microUsd: number; partial: boolean } | null {
  let found: { microUsd: number; partial: boolean } | null = null;
  for (const line of transcriptLines(text)) {
    const cost = costOf(line, session);
    if (cost !== undefined) found = { microUsd: cost, partial: line.hasUnknownModelCost === true };
    else if (found && isResponse(line)) found.partial = true;
  }
  return found;
}

export const totalTokens = (sum: Pick<UsageSum, 'input' | 'cacheRead' | 'cacheWrite' | 'output'>): number =>
  sum.input + sum.cacheRead + sum.cacheWrite + sum.output;

export function sumUsage(entries: readonly UsageEntry[]): UsageSum {
  const sum: UsageSum = { responses: entries.length, input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
  let cost = 0;
  let costed = 0;
  for (const entry of entries) {
    sum.input += entry.input;
    sum.cacheRead += entry.cacheRead;
    sum.cacheWrite += entry.cacheWrite;
    sum.output += entry.output;
    cost += entry.costMicroUsd ?? 0;
    if (entry.costMicroUsd !== undefined) costed += 1;
  }
  if (entries.length > 0 && costed === entries.length) sum.costMicroUsd = cost;
  return sum;
}
