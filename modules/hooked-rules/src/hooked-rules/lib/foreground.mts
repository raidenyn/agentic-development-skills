// Foreground subagents in a conductor run (spec "Foreground subagents in a conductor run", its
// ": ownership" and ": order and failure"; design D2–D6): at `tool.before` a Claude Code main agent's
// background subagent call is denied while the conductor predicate is switched on and the checkout's
// run mark is not owned by another session, so the owner sees the subagent's work in T3. The deny is a
// fixed text and no rule needs to list the predicate. A run with no owner record matching the mark is
// the caller's own, as for the conductor stop, and any failure reading the mark returns no deny: the
// existing handling then decides the call. The call is pure apart from one mark and owner read.
import type { EventPayload, HandlerResult } from '../../../../hook-runtime/api/lib/handler.types.mts';
import { isChildTool } from './children.mts';
import { ownerMatches, readRunMarkWithId, readRunOwner } from './run-mark.mts';
import type { MarkRead } from './run-mark.types.mts';
import { CONDUCTOR_PHASE_OPEN } from './stops-config.mts';

/** The deny text: Claude Code's `Agent` default is background, so only the boolean `false` passes. */
export const FOREGROUND_DENY =
  'hooked-rules: a conductor run starts subagents in the foreground so the owner sees their work in T3. Make the same call again with run_in_background: false.';

interface ForegroundCtx {
  repoRoot: string;
  host: string;
  sessionId?: string;
  agentId?: string;
}

/**
 * The deny for a Claude Code main agent's background subagent call in a conductor run, or null when
 * the check does not apply or the run is owned by another session. Only `run_in_background` of the
 * boolean `false` passes; a missing field, `true` or the string `"false"` is background. A damaged,
 * missing or unreadable mark returns no deny.
 */
export function foregroundDeny(
  event: EventPayload,
  ctx: ForegroundCtx,
  stops: readonly string[],
): HandlerResult | null {
  if (event.host !== 'claude-code') return null;
  if ((ctx.agentId ?? 'main') !== 'main') return null;
  if (!isChildTool(event)) return null;
  if (event.tool?.input?.run_in_background === false) return null;
  if (!stops.includes(CONDUCTOR_PHASE_OPEN)) return null;
  try {
    const read = readRunMarkWithId(ctx.repoRoot);
    return read !== null && !ownedElsewhere(read, ctx) ? { deny: FOREGROUND_DENY } : null;
  } catch {
    return null;
  }
}

// Whether the run mark is owned by another host or session. A missing, unreadable, invalid or stale
// owner record matches no mark and is no owner, so the run is checked as the caller's own.
function ownedElsewhere(read: MarkRead, ctx: ForegroundCtx): boolean {
  const owner = readRunOwner(read.gitDir);
  if (owner === null || !ownerMatches(owner, read)) return false;
  return owner.host !== ctx.host || owner.sessionId !== ctx.sessionId;
}
