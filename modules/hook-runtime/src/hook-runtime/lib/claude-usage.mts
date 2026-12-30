// Records the usage of one Claude Code turn end from the transcripts the payload names, and returns
// what to send. It runs after the hook's output was written and never throws.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Report } from '../../../api/lib/handler.types.mts';
import { transcriptEntries } from '../../../api/lib/usage.mts';
import type { UsageOwner } from '../../../api/lib/usage.types.mts';
import { isRegularFile } from '../../../../telemetry/api/lib/telemetry.mts';
import { HOST } from './claude-adapter.mts';
import { usageReport } from './usage-event.mts';
import { agentLedger, claimSession, pruneUsage, recordUsage } from './usage-ledger.mts';

export interface ClaudeTurn {
  payload: Record<string, unknown>;
  repoRoot: string;
  sessionId: string;
  agentId: string;
  now: () => number;
  env: NodeJS.ProcessEnv;
}

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

function reportsFor(turn: ClaudeTurn, agent: string, file: string): Report[] {
  if (!file || !isRegularFile(file)) return [];
  const owner: UsageOwner = { host: HOST, session: turn.sessionId, agent };
  const added = recordUsage(turn.repoRoot, owner, transcriptEntries(readFileSync(file, 'utf8'), owner));
  const report = usageReport(added, owner, 'transcript', { now: turn.now(), env: turn.env });
  return report ? [report] : [];
}

function runningSubagents(payload: Record<string, unknown>): Set<string> {
  const tasks = Array.isArray(payload.background_tasks) ? payload.background_tasks : [];
  return new Set(tasks.filter((t) => t?.status === 'running' && t.type === 'subagent').map((t) => textOf(t.id)));
}

// A subagent file that did not change since its ledger file was written holds nothing new.
function unchanged(turn: ClaudeTurn, agent: string, file: string): boolean {
  try {
    const owner = { host: HOST, session: turn.sessionId, agent };
    return statSync(file).mtimeMs <= statSync(agentLedger(turn.repoRoot, owner)).mtimeMs;
  } catch {
    return false;
  }
}

function transcriptFiles(folder: string): string[] {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}

// The subagents beside the root transcript that are not running: one stopped without a
// `SubagentStop` is picked up here.
function subagentReports(turn: ClaudeTurn, transcript: string): Report[] {
  const folder = join(transcript.replace(/\.jsonl$/, ''), 'subagents');
  const running = runningSubagents(turn.payload);
  const reports: Report[] = [];
  for (const name of transcriptFiles(folder)) {
    const agent = /^agent-(.+)\.jsonl$/.exec(name)?.[1];
    const file = join(folder, name);
    if (!agent || running.has(agent) || unchanged(turn, agent, file)) continue;
    reports.push(...safely(() => reportsFor(turn, agent, file)));
  }
  return reports;
}

function safely(record: () => Report[]): Report[] {
  try {
    return record();
  } catch {
    return [];
  }
}

function rootReports(turn: ClaudeTurn): Report[] {
  const transcript = textOf(turn.payload.transcript_path);
  if (!transcript || !isRegularFile(transcript)) return [];
  claimSession(turn.repoRoot, { host: HOST, session: turn.sessionId }, transcript);
  return [...safely(() => reportsFor(turn, 'main', transcript)), ...subagentReports(turn, transcript)];
}

/** Deletes old ledgers when a root session starts; there is nothing to send. */
export function pruneClaudeUsage(repoRoot: string, sessionId: string, now: number): Report[] {
  pruneUsage(repoRoot, { host: HOST, session: sessionId }, now);
  return [];
}

/** Records the usage of one mapped turn end and returns what to send; never throws. */
export function claudeUsage(turn: ClaudeTurn): Report[] {
  return safely(() => {
    if (turn.payload.hook_event_name === 'Stop') return rootReports(turn);
    return reportsFor(turn, turn.agentId, textOf(turn.payload.agent_transcript_path));
  });
}
