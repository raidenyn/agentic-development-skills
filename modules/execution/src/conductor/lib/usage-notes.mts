// The notes on the tokens one item used, read from the usage ledger of its thread's worktree. It
// reads only, and a failed read throws.
import { join, resolve } from 'node:path';
import {
  parseLedger,
  parseSession,
  sumUsage,
  totalTokens,
  transcriptCost,
} from '../../../../hook-runtime/api/lib/usage.mts';
import type { UsageEntry, UsageSession } from '../../../../hook-runtime/api/lib/usage.types.mts';
import type { Deps } from './conductor.types.mts';

type Reads = Pick<Deps, 'git' | 'readFile' | 'readDir'>;

export interface UsageRun {
  issue: string;
  launchKey: string;
  attempt: number;
  worktree: string;
}

interface Checkout {
  usage: string;
  top: string;
  gitDir: string;
}

interface Ledger {
  entries: UsageEntry[];
  sessions: UsageSession[];
}

const SOURCES: Record<string, string> = { 'claude-code': 'transcript', opencode: 'events' };

async function checkoutOf(deps: Reads, worktree: string): Promise<Checkout> {
  const args = ['-C', worktree, 'rev-parse', '--git-common-dir', '--show-toplevel', '--absolute-git-dir'];
  const r = await deps.git(args);
  const [common = '', top = '', gitDir = ''] = r.stdout.split('\n');
  if (r.code !== 0 || !common || !top || !gitDir) throw new Error(`git rev-parse: exit ${r.code}: ${r.stderr.trim()}`);
  return { usage: join(resolve(worktree, common), 'agent-harness', 'usage'), top, gitDir };
}

async function listed(deps: Reads, path: string): Promise<string[]> {
  return [...(await deps.readDir(path))].sort();
}

/** The session folders of the ledger; a repository that has none yet lists nothing. */
async function folders(deps: Reads, usage: string): Promise<string[]> {
  try {
    return await listed(deps, usage);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

/** The session of a folder; a missing or invalid `session.json` is no session. */
async function sessionOf(deps: Reads, folder: string): Promise<UsageSession | null> {
  try {
    return parseSession(await deps.readFile(join(folder, 'session.json')));
  } catch {
    return null;
  }
}

async function entriesOf(deps: Reads, folder: string): Promise<UsageEntry[]> {
  const entries: UsageEntry[] = [];
  for (const name of await listed(deps, folder)) {
    if (name.endsWith('.jsonl')) entries.push(...parseLedger(await deps.readFile(join(folder, name))));
  }
  return entries;
}

/** The entries of the sessions that belong to the worktree, each response once. */
async function readLedger(deps: Reads, checkout: Checkout): Promise<Ledger> {
  const byId = new Map<string, UsageEntry>();
  const sessions: UsageSession[] = [];
  for (const name of await folders(deps, checkout.usage)) {
    const folder = join(checkout.usage, name);
    const session = await sessionOf(deps, folder);
    if (session?.worktree !== checkout.top) continue;
    sessions.push(session);
    for (const entry of await entriesOf(deps, folder)) {
      const key = `${entry.host}\n${entry.id}`;
      if (!byId.has(key)) byId.set(key, entry);
    }
  }
  return { entries: [...byId.values()], sessions };
}

/** When the run's implement phase began; `plan` for a plan mark; null when the mark does not tell. */
async function phaseStart(deps: Reads, gitDir: string, launchKey: string): Promise<number | 'plan' | null> {
  try {
    const mark = JSON.parse(await deps.readFile(join(gitDir, 'agent-harness', 'conductor-run.json')));
    if (mark?.launchKey !== launchKey) return null;
    if (mark.phase === 'plan') return 'plan';
    const start = mark.phase === 'implement' ? Date.parse(mark.phaseStartedAt) : Number.NaN;
    return Number.isNaN(start) ? null : start;
  } catch {
    return null;
  }
}

const tokens = (entries: readonly UsageEntry[]): number => totalTokens(sumUsage(entries));

function groups(entries: readonly UsageEntry[], key: (e: UsageEntry) => string): [string, UsageEntry[]][] {
  const found = new Map<string, UsageEntry[]>();
  for (const entry of entries) {
    const group = found.get(key(entry));
    if (group) group.push(entry);
    else found.set(key(entry), [entry]);
  }
  return [...found];
}

const largestFirst = (entries: readonly UsageEntry[], key: (e: UsageEntry) => string): [string, number][] =>
  groups(entries, key)
    .map(([name, group]): [string, number] => [name, tokens(group)])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

function totalLine(issue: string, entries: UsageEntry[]): string {
  const sum = sumUsage(entries);
  const total = totalTokens(sum);
  const sub = tokens(entries.filter((entry) => entry.agent !== 'main'));
  const share = total === 0 ? 0 : Math.round((sub / total) * 100);
  return (
    `usage ${issue}: ${total} tokens = fresh input ${sum.input} + cache read ${sum.cacheRead} + ` +
    `cache write ${sum.cacheWrite} + output ${sum.output}; subagents ${sub} (${share}%)`
  );
}

/** Phases in time order: the earlier one first. */
function phaseLine(issue: string, entries: UsageEntry[], start: number | 'plan' | null, attempt: number): string {
  const head = `usage ${issue} by phase: `;
  if (start === null) return `${head}not recorded`;
  const before = attempt >= 2 ? 'before implement' : 'plan';
  const phase = (e: UsageEntry): string => (start === 'plan' ? 'plan' : e.at >= start ? 'implement' : before);
  const found = groups(entries, phase).sort(([a], [b]) => Number(a === 'implement') - Number(b === 'implement'));
  return head + found.map(([name, group]) => `${name} ${tokens(group)}`).join('; ');
}

interface Cost {
  microUsd: number;
  partial: boolean;
  logged: boolean;
}

const summed = (costs: (Cost | null)[]): Cost => ({
  microUsd: costs.reduce((total, cost) => total + (cost?.microUsd ?? 0), 0),
  partial: costs.some((cost) => !cost || cost.partial),
  logged: costs.some((cost) => cost?.logged),
});

async function sessionCost(deps: Reads, session: UsageSession | undefined, id: string): Promise<Cost | null> {
  if (!session?.transcript) return null;
  try {
    const cost = transcriptCost(await deps.readFile(session.transcript), id);
    return cost && { ...cost, logged: true };
  } catch {
    return null;
  }
}

/** Claude Code logs a cost per session, in its own transcript. */
async function claudeCost(deps: Reads, entries: UsageEntry[], sessions: UsageSession[]): Promise<Cost> {
  const costs: (Cost | null)[] = [];
  for (const id of new Set(entries.map((entry) => entry.session))) {
    const session = sessions.find((s) => s.host === 'claude-code' && s.session === id);
    costs.push(await sessionCost(deps, session, id));
  }
  return summed(costs);
}

/** OpenCode logs a cost per response. */
const eventCost = (entries: UsageEntry[]): Cost =>
  summed(
    entries.map((e) =>
      e.costMicroUsd === undefined ? null : { microUsd: e.costMicroUsd, partial: false, logged: true },
    ),
  );

const dollars = (microUsd: number): string => `$${(microUsd / 1_000_000).toFixed(microUsd < 1_000_000 ? 4 : 2)}`;

function costText(host: string, cost: Cost): string {
  if (!cost.logged) return `${host} none logged`;
  return `${host} ${dollars(cost.microUsd)}${cost.partial ? ' (partial)' : ''}`;
}

async function costLine(deps: Reads, issue: string, ledger: Ledger): Promise<string> {
  const costs: [string, Cost][] = [];
  for (const [host, entries] of groups(ledger.entries, (e) => e.host).sort(([a], [b]) => a.localeCompare(b))) {
    const cost = host === 'claude-code' ? await claudeCost(deps, entries, ledger.sessions) : eventCost(entries);
    costs.push([host, cost]);
  }
  const head = `usage ${issue} native cost: `;
  if (!costs.some(([, cost]) => cost.logged)) return `${head}none logged`;
  return head + costs.map(([host, cost]) => costText(host, cost)).join('; ');
}

/** The notes on one item's usage; a failed read throws. */
export async function usageNotes(deps: Reads, run: UsageRun): Promise<string[]> {
  const checkout = await checkoutOf(deps, run.worktree);
  const ledger = await readLedger(deps, checkout);
  const { issue } = run;
  if (ledger.entries.length === 0) return [`usage ${issue}: none recorded`];
  const start = await phaseStart(deps, checkout.gitDir, run.launchKey);
  const models = largestFirst(ledger.entries, (e) => e.model);
  const hosts = largestFirst(ledger.entries, (e) => e.host);
  return [
    totalLine(issue, ledger.entries),
    phaseLine(issue, ledger.entries, start, run.attempt),
    `usage ${issue} by model: ${models.map(([name, n]) => `${name} ${n}`).join('; ')}`,
    `usage ${issue} by host: ${hosts.map(([name, n]) => `${name} ${n} (${SOURCES[name] ?? 'unknown'})`).join('; ')}`,
    await costLine(deps, issue, ledger),
  ];
}
