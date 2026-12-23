// Which tool calls start a child agent, on each host.
import type { EventPayload } from '../../../hook-runtime/api/lib/handler.types.mts';

const SUBAGENT_TOOLS: Record<string, readonly string[]> = {
  'claude-code': ['Agent', 'Task'],
  opencode: ['subagent', 'task'],
};

/** Whether the call is the host's in-session subagent tool, not isolated in a worktree or remotely. */
export function isChildTool(event: EventPayload): boolean {
  const tool = event.tool;
  if (tool === undefined || tool.kind !== 'other') return false;
  if (!(SUBAGENT_TOOLS[event.host] ?? []).includes(tool.name)) return false;
  const isolation = tool.input?.isolation;
  return isolation !== 'worktree' && isolation !== 'remote';
}
