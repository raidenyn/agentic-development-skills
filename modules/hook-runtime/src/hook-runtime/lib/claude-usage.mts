// Records the usage of one Claude Code turn end from the transcripts the payload names, and returns
// what to send. It runs after the hook's output was written and never throws.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Report } from '../../../api/lib/handler.types.mts';
import { transcriptEntries } from '../../../api/lib/usage.mts';
import type { UsageOwner } from '../../../api/lib/usage.types.mts';
import { isRegularFile } from '../../../../telemetry/api/lib/telemetry.mts';
import type { HarnessEventRecord } from '../../../../telemetry/api/lib/telemetry.types.mts';
import { HOST } from './claude-adapter.mts';
import { MAX_MERGED_RECORDS } from './reports.mts';
import { usageDeadline, usageRecords } from './usage-event.mts';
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

function recordsFor(turn: ClaudeTurn, agent: string, file: string): HarnessEventRecord[] {
  if (!file || !isRegularFile(file)) return [];
  const owner: UsageOwner = { host: HOST, session: turn.sessionId, agent };
  const added = recordUsage(turn.repoRoot, owner, transcriptEntries(readFileSync(file, 'utf8'), owner));
  return usageRecords(added, owner, 'transcript');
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
function subagentRecords(turn: ClaudeTurn, transcript: string): HarnessEventRecord[] {
  const folder = join(transcript.replace(/\.jsonl$/, ''), 'subagents');
  const running = runningSubagents(turn.payload);
  const records: HarnessEventRecord[] = [];
  for (const name of transcriptFiles(folder)) {
    const agent = /^agent-(.+)\.jsonl$/.exec(name)?.[1];
    const file = join(folder, name);
    if (!agent || running.has(agent) || unchanged(turn, agent, file)) continue;
    records.push(...safely(() => recordsFor(turn, agent, file)));
  }
  return records;
}

function safely<T>(record: () => T[]): T[] {
  try {
    return record();
  } catch {
    return [];
  }
}

function rootRecords(turn: ClaudeTurn): HarnessEventRecord[] {
  const transcript = textOf(turn.payload.transcript_path);
  if (!transcript || !isRegularFile(transcript)) return [];
  claimSession(turn.repoRoot, { host: HOST, session: turn.sessionId }, transcript);
  return [...safely(() => recordsFor(turn, 'main', transcript)), ...subagentRecords(turn, transcript)];
}

// One report per send, each no larger than a send holds. The deadline starts here, after every
// transcript was read: a slow scan must not use up the time to send what it read.
function reportsOf(turn: ClaudeTurn, records: HarnessEventRecord[]): Report[] {
  if (records.length === 0) return [];
  const deadlineAt = usageDeadline({ now: turn.now(), env: turn.env });
  const reports: Report[] = [];
  for (let i = 0; i < records.length; i += MAX_MERGED_RECORDS) {
    reports.push({ records: records.slice(i, i + MAX_MERGED_RECORDS), deadlineAt });
  }
  return reports;
}

/** Deletes old ledgers when a root session starts; there is nothing to send. */
export function pruneClaudeUsage(repoRoot: string, sessionId: string, now: number): Report[] {
  pruneUsage(repoRoot, { host: HOST, session: sessionId }, now);
  return [];
}

/** Records the usage of one mapped turn end and returns what to send; never throws. */
export function claudeUsage(turn: ClaudeTurn): Report[] {
  return safely(() => {
    if (turn.payload.hook_event_name === 'Stop') return reportsOf(turn, rootRecords(turn));
    return reportsOf(turn, recordsFor(turn, turn.agentId, textOf(turn.payload.agent_transcript_path)));
  });
}
