// Codex CLI adapter (design D2): hook payload to normalized event. Its hooks answer with the same
// JSON as Claude Code's, so the output side is lib/hook-output.mts.
import { commandExitCode } from './codex-transcript.mts';
import { patchPaths, repoRelative } from './patch-paths.mts';
import { skillFromCommand } from './skill-path.mts';
import type { AdaptedEvent, EventPayload, HarnessEvent, ToolKind } from '../../../api/lib/handler.types.mts';
import type { AdapterDeclaration } from './requirements.types.mts';

export const HOST = 'codex';

// The environment requirements (requirements.mts) this adapter meets, live-verified on this version.
export const ADAPTER: AdapterDeclaration = Object.freeze({
  host: HOST,
  verified: '0.180.0',
  meets: Object.freeze([
    'deny-tool-call', // PreToolUse permissionDecision "deny"
    'identify-tool-calls', // tool_name, tool_input, tool_use_id; ok from the transcript
    'context-after-tool', // PostToolUse additionalContext
    'context-on-prompt', // UserPromptSubmit additionalContext
    'block-turn-end', // Stop and SubagentStop decision "block"
    'report-compaction', // PreCompact
    'context-at-session-start', // SessionStart additionalContext
    'redeliver-after-compaction', // SessionStart source "compact", for the root agent
    'identify-subagents', // agent_id
  ]),
});

// Event -> host timeout in seconds, written by install into .codex/hooks.json.
export const CODEX_EVENTS: Readonly<Record<string, number>> = Object.freeze({
  PreToolUse: 30,
  PostToolUse: 1800,
  UserPromptSubmit: 10,
  Stop: 1800,
  SubagentStop: 1800,
  PreCompact: 10,
  SessionStart: 10,
});

const TYPES: Record<string, HarnessEvent> = {
  PreToolUse: 'tool.before',
  PostToolUse: 'tool.after',
  UserPromptSubmit: 'prompt',
  Stop: 'turn.end',
  SubagentStop: 'turn.end',
  PreCompact: 'compact',
  SessionStart: 'session.start',
};

const KINDS: Record<string, ToolKind> = { Bash: 'shell', apply_patch: 'edit' };

type Payload = Record<string, any>;

const isObject = (v: unknown): v is Payload => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

function patchFiles(patch: unknown, repoRoot: string, base: string): string[] {
  const files = patchPaths(patch).map((path) => repoRelative(path, repoRoot, base));
  return [...new Set(files.filter((path) => path !== null))];
}

function shellFields(command: string, event: EventPayload, base: string): void {
  event.command = command;
  const skill = skillFromCommand(command, base);
  if (skill) {
    event.skill = skill;
    event.skillVia = 'read';
  }
}

function toolFields(payload: Payload, event: EventPayload, repoRoot: string): void {
  const name = String(payload.tool_name ?? '');
  const input = isObject(payload.tool_input) ? payload.tool_input : {};
  const kind: ToolKind = Object.hasOwn(KINDS, name) ? (KINDS[name] as ToolKind) : 'other';
  const base = text(payload.cwd) || repoRoot;
  event.tool = { name, kind, input, callId: payload.tool_use_id };
  if (kind === 'shell' && typeof input.command === 'string') shellFields(input.command, event, base);
  if (kind === 'edit') event.files = patchFiles(input.command, repoRoot, base);
}

function fields(payload: Payload, event: EventPayload, repoRoot: string): void {
  if (event.type === 'tool.before' || event.type === 'tool.after') toolFields(payload, event, repoRoot);
  else if (event.type === 'prompt') event.prompt = text(payload.prompt);
  else if (event.type === 'session.start') event.afterCompact = payload.source === 'compact';
  // No payload lists running subagents or background commands.
  else if (event.type === 'turn.end') event.background = 0;
}

export function toEvent(payload: unknown, repoRoot: string): AdaptedEvent | null {
  if (!isObject(payload) || !Object.hasOwn(TYPES, payload.hook_event_name)) return null;
  const sessionId = text(payload.session_id);
  if (!sessionId) return null;
  const event: EventPayload = { type: TYPES[payload.hook_event_name] as HarnessEvent, host: HOST };
  fields(payload, event, repoRoot);
  return { event, sessionId, agentId: text(payload.agent_id) || 'main' };
}

// Whether a finished call succeeded, or undefined when that is not known. Codex sends no PostToolUse
// for a call that failed, except a shell call, whose exit code only the transcript has, and an MCP
// tool that reports its own error.
export function callOutcome(payload: Payload): boolean | undefined {
  const name = String(payload.tool_name ?? '');
  if (name === 'Bash') {
    const code = commandExitCode(payload.transcript_path, payload.tool_use_id);
    return code === undefined ? undefined : code === 0;
  }
  return !(name.startsWith('mcp__') && isObject(payload.tool_response) && payload.tool_response.isError === true);
}
