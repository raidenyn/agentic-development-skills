// The record of started calls on the command hosts (design D2): every hook event is its own process,
// so a call is recorded, and closed, in the git common dir. Nothing here throws into a hook.
import type { AdaptedEvent } from '../../../api/lib/handler.types.mts';
import { closeTurn, noteResult, noteStart, recordedKind, startedCall } from './started-calls.mts';

export interface CallHost {
  host: string;
  toEvent(payload: unknown, repoRoot: string): AdaptedEvent | null;
  // The session's own checkout, which a command may have left.
  home(payload: any, opts: { cwd: string; env: NodeJS.ProcessEnv }): string;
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
