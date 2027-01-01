// The record of started calls on the command hosts (design D2): every hook event is its own process,
// so a call is recorded, and closed, in the git common dir. Nothing here throws into a hook.
import type { AdaptedEvent, Report } from '../../../api/lib/handler.types.mts';
import {
  closeTurn,
  noteResult,
  noteStart,
  openCalls,
  pruneCalls,
  recordedKind,
  startedCall,
  takeCalls,
} from './started-calls.mts';
import type { StartedCall } from './started-calls.types.mts';
import { unknownNotice, unknownReports } from './unknown-calls.mts';

export interface CallHost {
  host: string;
  toEvent(payload: unknown, repoRoot: string): AdaptedEvent | null;
  // The session's own checkout, which a command may have left.
  home(payload: any, opts: { cwd: string; env: NodeJS.ProcessEnv }): string;
  // True when the host tells the model itself that this call's outcome is unknown.
  reportsUnknownCall?(call: StartedCall, env: NodeJS.ProcessEnv): boolean;
}

export interface Recovery {
  notice: string | null;
  // Runs once the output was written: removes the calls, prunes old folders, returns the reports.
  finish(): Report[];
}

const sessionOf = (host: string, mapped: AdaptedEvent) => ({ host, session: mapped.sessionId });

// Removes what a result or a turn end closes. It runs first, before the event's checkout is looked
// for, and in every copy of the entry: removing twice changes nothing.
export function closeCalls(
  host: CallHost,
  payload: unknown,
  { cwd, env, start }: { cwd: string; env: NodeJS.ProcessEnv; start: number },
): void {
  try {
    const home = host.home(payload, { cwd, env });
    const mapped = host.toEvent(payload, home);
    if (mapped) closeMapped(host.host, mapped, home, start);
  } catch {}
}

function closeMapped(host: string, mapped: AdaptedEvent, home: string, start: number): void {
  const { event, agentId } = mapped;
  const session = sessionOf(host, mapped);
  if (event.type === 'turn.end') closeTurn(home, session, { agent: agentId, before: start });
  else if (event.type === 'tool.after' && recordedKind(event.tool?.kind)) {
    noteResult(home, session, { agent: agentId, id: event.tool?.callId });
  }
}

// A call that no copy handles runs all the same: made from another repository, or from a worktree
// without the runtime. The session's own checkout records it, where its result closes it.
export function recordAway(
  host: CallHost,
  payload: unknown,
  { cwd, env, start }: { cwd: string; env: NodeJS.ProcessEnv; start: number },
): void {
  try {
    const home = host.home(payload, { cwd, env });
    recordStart(host.host, host.toEvent(payload, home), { repoRoot: home, at: start, denied: false });
  } catch {}
}

/** Records a call the host is about to be allowed to run. */
export function recordStart(
  host: string,
  mapped: AdaptedEvent | null,
  { repoRoot, at, denied }: { repoRoot: string; at: number; denied: boolean },
): void {
  if (denied || mapped?.event.type !== 'tool.before') return;
  const call = startedCall(mapped.event, { agent: mapped.agentId, at });
  if (call) noteStart(repoRoot, sessionOf(host, mapped), call);
}

/** What a root session start that does not follow a compaction has to tell and to clean up. */
export function recoverCalls(
  host: CallHost,
  mapped: AdaptedEvent,
  { repoRoot, env, now }: { repoRoot: string; env: NodeJS.ProcessEnv; now: () => number },
): Recovery | null {
  const { event, agentId } = mapped;
  if (event.type !== 'session.start' || agentId !== 'main' || event.afterCompact) return null;
  const session = sessionOf(host.host, mapped);
  const calls = openCalls(repoRoot, session);
  const hostReports = (call: StartedCall) => host.reportsUnknownCall?.(call, env) === true;
  return {
    notice: unknownNotice(calls.filter((call) => !hostReports(call))),
    finish: () => {
      const taken = takeCalls(repoRoot, session, calls);
      pruneCalls(repoRoot, session, now());
      return unknownReports(taken, session, hostReports, { now: now(), env });
    },
  };
}
