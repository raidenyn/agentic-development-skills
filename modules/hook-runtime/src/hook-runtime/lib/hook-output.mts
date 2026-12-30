// The hook JSON of the command-hook hosts (Claude Code and Codex CLI accept the same shapes) for a
// merged dispatch result.
import type { DispatchResult } from '../../../api/lib/handler.types.mts';

const JOIN = '\n\n';

const unique = (list: unknown[]): string[] => [...new Set(list.filter((t) => typeof t === 'string' && t))] as string[];
const text = (...parts: unknown[]): string => unique(parts.flat()).join(JOIN);

type Output = Record<string, any> | null;
type Merged = Partial<DispatchResult>;

const specific = (hookEventName: string, fields: Record<string, unknown>): Record<string, any> => ({
  hookSpecificOutput: { hookEventName, ...fields },
});

function beforeOutput(hookEventName: string, merged: Merged): Output {
  const notices = unique(merged.notices ?? []);
  if (typeof merged.deny === 'string') {
    const out = specific(hookEventName, { permissionDecision: 'deny', permissionDecisionReason: merged.deny });
    if (notices.length) out.hookSpecificOutput.additionalContext = text(notices);
    return out;
  }
  // A failure notice goes out without a permissionDecision, so the command still runs.
  return notices.length ? specific(hookEventName, { additionalContext: text(notices) }) : null;
}

function contextOutput(hookEventName: string, merged: Merged): Output {
  const all = text(merged.context ?? [], unique(merged.notices ?? []));
  return all ? specific(hookEventName, { additionalContext: all }) : null;
}

function turnEndOutput(merged: Merged): Output {
  // systemMessage reaches the user only; a block's reason reaches the model.
  const message = text(merged.context ?? [], unique(merged.notices ?? []));
  if (typeof merged.block === 'string') {
    const out: Record<string, string> = { decision: 'block', reason: merged.block };
    if (message) out.systemMessage = message;
    return out;
  }
  return message ? { systemMessage: message } : null;
}

// The host's hook JSON for a merged dispatch result, or null for no output.
export function toOutput(hookEventName: string, merged: Merged = {}): Output {
  switch (hookEventName) {
    case 'PreToolUse':
      return beforeOutput(hookEventName, merged);
    case 'PostToolUse':
    case 'PostToolUseFailure':
    case 'UserPromptSubmit':
    case 'SessionStart':
      return contextOutput(hookEventName, merged);
    case 'Stop':
    case 'SubagentStop':
      return turnEndOutput(merged);
    default:
      return null; // PreCompact has no channel; its notices are dropped.
  }
}

// The deny JSON a crash writes when a handler armed a tool.before call but the entry never wrote the
// merged result. `armed` maps handler name to its armed text; order follows the name.
export function crashOutput({
  armed,
  written,
  reason = 'unknown error',
}: {
  armed: Record<string, string>;
  written: boolean;
  reason?: unknown;
}): string | null {
  if (written) return null;
  const texts = Object.keys(armed)
    .sort()
    .map((name) => armed[name])
    .filter((entry) => typeof entry === 'string' && entry !== '');
  if (!texts.length) return null;
  const denial = `${texts.join(JOIN)}${JOIN}hook-runtime failed on tool.before: ${String(reason)}`;
  const out = toOutput('PreToolUse', { deny: denial });
  return out ? JSON.stringify(out) : null;
}
