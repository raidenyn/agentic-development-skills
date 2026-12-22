// Foreground subagents in a conductor run (spec "Foreground subagents in a conductor run", its
// ": ownership" and ": order and failure"; design D2–D6): at `tool.before` a Claude Code main agent's
// background subagent call is denied while the conductor predicate is switched on and the checkout's
// run mark is not owned by another session, so the owner sees the subagent's work in T3. The deny is a
// fixed text and no rule needs to list the predicate. A run with no owner record matching the mark is
// the caller's own, as for the conductor stop, and any failure reading the mark returns no deny: the
// existing handling then decides the call. The call is pure apart from one mark and owner read.
import type { EventPayload } from '../../../../hook-runtime/api/lib/handler.types.mts';
import { ownedElsewhere, readRunMarkWithId } from './run-mark.mts';
import type { PluginContext } from '../../../api/lib/plugin.types.mts';

// Until conductor-guards has this check: the engine cannot import a module that uses it.
const SUBAGENT_TOOLS: Record<string, readonly string[]> = {
  'claude-code': ['Agent', 'Task'],
  opencode: ['subagent', 'task'],
};

/** Whether the call is the host's in-session subagent tool, not isolated in a worktree or remotely. */
function isChildTool(event: EventPayload): boolean {
  const tool = event.tool;
  if (tool === undefined || tool.kind !== 'other') return false;
  if (!(SUBAGENT_TOOLS[event.host] ?? []).includes(tool.name)) return false;
  const isolation = tool.input?.isolation;
  return isolation !== 'worktree' && isolation !== 'remote';
}

/** The stop that holds a conductor-run phase open until the run mark records its hand-off. */
export const CONDUCTOR_PHASE_OPEN = 'conductor-phase-open';

/** The deny text: Claude Code's `Agent` default is background, so only the boolean `false` passes. */
export const FOREGROUND_DENY =
  'rule-engine: a conductor run starts subagents in the foreground so the owner sees their work in T3. Make the same call again with run_in_background: false.';

/**
 * The deny for a Claude Code main agent's background subagent call in a conductor run, or null when
 * the check does not apply or the run is owned by another session. Only `run_in_background` of the
 * boolean `false` passes; a missing field, `true` or the string `"false"` is background. A damaged,
 * missing or unreadable mark returns no deny.
 */
export function foregroundDeny(event: EventPayload, ctx: PluginContext): { deny: string } | null {
  if (event.host !== 'claude-code') return null;
  if (ctx.agentId !== 'main') return null;
  if (!isChildTool(event)) return null;
  if (event.tool?.input?.run_in_background === false) return null;
  if (!ctx.stopOn(CONDUCTOR_PHASE_OPEN)) return null;
  try {
    const read = readRunMarkWithId(ctx.repoRoot);
    return read !== null && !ownedElsewhere(read, ctx) ? { deny: FOREGROUND_DENY } : null;
  } catch {
    return null;
  }
}
