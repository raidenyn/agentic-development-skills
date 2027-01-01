// The record of started tool calls: one file per call under the git common dir, removed when the call
// has a result or its agent's turn ends. A file that stays names a call whose outcome is unknown.
// Nothing here throws into a hook.
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EventPayload } from '../../../api/lib/handler.types.mts';
import { commonArea, type SessionName, sessionFolderName } from './session-folder.mts';
import type { CallKind, StartedCall } from './started-calls.types.mts';

export const CALLS_MAX_AGE_MS = 90 * 24 * 3600 * 1000;
export const INPUT_LIMIT = 200;
// Text is cut to this before whitespace is collapsed, so a large input costs little.
const RAW_LIMIT = 4000;

const KINDS: readonly string[] = ['shell', 'edit', 'other'];
export const recordedKind = (kind: string | undefined): boolean => KINDS.includes(kind ?? '');

function oneLine(text: string): string {
  const line = text.slice(0, RAW_LIMIT).replace(/\s+/g, ' ').trim();
  const points = [...line];
  return points.length <= INPUT_LIMIT ? line : `${points.slice(0, INPUT_LIMIT - 1).join('')}…`;
}

function inputText(event: EventPayload): string {
  const kind = event.tool?.kind;
  if (kind === 'shell' && typeof event.command === 'string') return event.command;
  if (kind === 'edit') return event.files?.length ? event.files.join(', ') : 'a file outside the repository';
  return JSON.stringify(event.tool?.input ?? {}) ?? '';
}

/** The call of a tool.before event, or null for a kind or id that is not recorded. */
export function startedCall(
  event: EventPayload,
  who: { agent: string; at: number; owner?: string },
): StartedCall | null {
  const tool = event.tool;
  const id = tool?.callId;
  if (!tool || !recordedKind(tool.kind) || typeof id !== 'string' || id === '') return null;
  try {
    const call: StartedCall = {
      v: 1,
      id,
      agent: who.agent,
      tool: tool.name,
      kind: tool.kind as CallKind,
      input: oneLine(inputText(event)),
      at: who.at,
    };
    return who.owner === undefined ? call : { ...call, owner: who.owner };
  } catch {
    return null;
  }
}

const sessionDir = (repoRoot: string, session: SessionName): string =>
  join(commonArea(repoRoot, 'calls'), sessionFolderName(session));

const fileName = (agent: string, id: string): string =>
  `${createHash('sha256').update(`${agent}\0${id}`).digest('hex').slice(0, 32)}.json`;

const callFile = (repoRoot: string, session: SessionName, call: { agent: string; id: string }): string =>
  join(sessionDir(repoRoot, session), fileName(call.agent, call.id));

export function noteStart(repoRoot: string, session: SessionName, call: StartedCall): void {
  try {
    mkdirSync(sessionDir(repoRoot, session), { recursive: true });
    writeFileSync(callFile(repoRoot, session, call), `${JSON.stringify(call)}\n`, { mode: 0o600 });
  } catch {}
}

function removeFile(file: string): boolean {
  try {
    unlinkSync(file);
    return true;
  } catch {
    return false;
  }
}

export function noteResult(repoRoot: string, session: SessionName, call: { agent: string; id: unknown }): void {
  const { agent, id } = call;
  if (typeof id !== 'string' || id === '') return;
  try {
    removeFile(callFile(repoRoot, session, { agent, id }));
  } catch {}
}

const isCall = (value: any): value is StartedCall =>
  value?.v === 1 &&
  ['id', 'agent', 'tool', 'kind', 'input'].every((key) => typeof value[key] === 'string') &&
  typeof value.at === 'number';

function readCall(file: string): StartedCall | null {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8'));
    return isCall(value) ? value : null;
  } catch {
    return null;
  }
}

/** The recorded calls, oldest first. */
export function openCalls(repoRoot: string, session: SessionName): StartedCall[] {
  try {
    const folder = sessionDir(repoRoot, session);
    return readdirSync(folder)
      .map((name) => readCall(join(folder, name)))
      .filter((call) => call !== null)
      .sort((a, b) => a.at - b.at);
  } catch {
    return [];
  }
}

/** Removes the agent's calls with `at` < `before` and the same `owner` (none on the command hosts). */
export function closeTurn(
  repoRoot: string,
  session: SessionName,
  turn: { agent: string; before: number; owner?: string },
): void {
  for (const call of openCalls(repoRoot, session)) {
    if (call.agent !== turn.agent || call.at >= turn.before || call.owner !== turn.owner) continue;
    noteResult(repoRoot, session, call);
  }
}

/** Removes the calls and returns those whose file this process removed. */
export function takeCalls(repoRoot: string, session: SessionName, calls: readonly StartedCall[]): StartedCall[] {
  try {
    return calls.filter((call) => removeFile(callFile(repoRoot, session, call)));
  } catch {
    return [];
  }
}

// A link is not followed, and a folder that cannot be read stays.
function pruneFolder(folder: string, now: number): void {
  try {
    const stat = lstatSync(folder);
    if (!stat.isDirectory() || now - stat.mtimeMs <= CALLS_MAX_AGE_MS) return;
    rmSync(folder, { recursive: true, force: true });
  } catch {}
}

/** Deletes session folders unchanged for CALLS_MAX_AGE_MS, but not `starting`'s; never throws. */
export function pruneCalls(repoRoot: string, starting: SessionName, now: number): void {
  try {
    const root = commonArea(repoRoot, 'calls');
    const own = sessionFolderName(starting);
    for (const name of readdirSync(root)) if (name !== own) pruneFolder(join(root, name), now);
  } catch {}
}
