// Pure OpenCode adapter helpers: the identifier/event constants, the deadline rule, and the tool
// input to normalized tool event mapping. Everything here is a plain function of its arguments.
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { skillFromPath } from './skill-path.mts';
import { CLEANUP_MS, DEFAULT_DEADLINE_MS } from './runtime.mts';
import type { EventPayload, Handler, HarnessEvent, ToolKind } from '../../shared/lib/handler.types.mts';
import type { HostObject } from './opencode.types.mts';

export const HOST = 'opencode';
export const LOOKUP_MS = 2000; // budget of one ctx.session.get call
export const MAX_DEPTH = 16; // parentID walk cap
export const CALLBACK_MS = CLEANUP_MS; // bound on synthetic, ack and release
// Streamed events never start a session from `onEvent`, so they never start a session record lookup.
// Every other event (a turn end, a compaction, the terminal failures) keeps the `knownOwn` start.
export const STREAMED = /^session\.(?:text|step|tool)\./;
export const JOIN = '\n\n';

const KINDS: Record<string, ToolKind> = {
  shell: 'shell',
  bash: 'shell',
  patch: 'edit',
  edit: 'edit',
  write: 'edit',
  read: 'read',
  glob: 'read',
  grep: 'read',
  skill: 'skill',
};

export const isObject = (v: unknown): v is Record<string, any> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
export const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));
export const isId = (v: unknown): v is string => typeof v === 'string' && v !== '';
export const unique = (list: unknown[]): string[] =>
  [...new Set(list.flat().filter((t) => typeof t === 'string' && t))] as string[];
const positive = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined;

// One deadline rule for every OpenCode event: the work budget is the largest declared budget of the
// subscribed handlers (timeouts[event], else hook-runtime.deadlines[event], else 5000 ms), and the
// host deadline adds the 6 s cleanup budget. `startedAt` is receipt, or dequeue for a turn end.
export function eventDeadlines(
  handlers: readonly (Partial<Handler> | null | undefined)[] | null | undefined,
  event: string | { type?: string } | null | undefined,
  startedAt: number,
  deadlines: Record<string, unknown> = {},
): { workDeadline: number; hostDeadline: number } {
  const type = (typeof event === 'string' ? event : event?.type) as HarnessEvent;
  let work = 0;
  for (const h of handlers ?? []) {
    if (!Array.isArray(h?.events) || !h.events.includes(type)) continue;
    work = Math.max(work, positive(h!.timeouts?.[type]) ?? positive(deadlines?.[type]) ?? DEFAULT_DEADLINE_MS);
  }
  if (!work) work = DEFAULT_DEADLINE_MS;
  return { workDeadline: startedAt + work, hostDeadline: startedAt + work + CLEANUP_MS };
}

function repoRelative(path: unknown, repoRoot: string): string | null {
  if (!isId(path)) return null;
  const rel = relative(repoRoot, resolve(repoRoot, path));
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null;
  return rel.split(sep).join('/');
}

// A native edit's relative path is relative to the session folder; patch metadata and absolute
// paths keep resolving against the repo root. An empty path is not a path, and a known folder
// outside the checkout (a worktree-only instance) makes the resolved path outside it, never
// repo-local.
function inFolder(name: string, p: unknown, subPrefix: string, base: string, repoRoot: string): unknown {
  if (name === 'patch' || !isId(p) || isAbsolute(p)) return p;
  if (subPrefix) return join(subPrefix, p);
  return base === repoRoot ? p : resolve(base, p);
}

// `patch` files come from the result's metadata, `edit` and `write` files from input.path
// (OpenCode 2.4.1's native tools, relative to the session directory) or input.filePath.
function editPaths(
  name: string,
  input: HostObject,
  toolInput: Record<string, any>,
  repoRoot: string,
  subPrefix: string,
  base: string,
): string[] {
  const meta = input?.result?.metadata;
  const paths: unknown[] =
    name === 'patch'
      ? Array.isArray(meta?.files)
        ? meta.files.map((f: HostObject) => f?.file)
        : []
      : [toolInput.path ?? toolInput.filePath];
  return [
    ...new Set(
      paths.map((p) => repoRelative(inFolder(name, p, subPrefix, base, repoRoot), repoRoot)).filter((p) => p !== null),
    ),
  ] as string[];
}

// A skill's name is the arguments' id, then name, never the call id; a `read` of a SKILL.md carries
// the skill, while grep and glob (the same kind) never do. `base` is the folder a relative `read`
// path resolves against for the skill check.
function addSkill(event: EventPayload, toolInput: Record<string, any>, name: string, base: string): void {
  if (name === 'skill') {
    event.skillVia = 'call';
    const skill = isId(toolInput.id) ? toolInput.id : isId(toolInput.name) ? toolInput.name : null;
    if (skill) event.skill = skill;
  }
  if (name === 'read') {
    const skill = skillFromPath(toolInput.path ?? toolInput.filePath, base);
    if (skill) {
      event.skill = skill;
      event.skillVia = 'read';
    }
  }
}

// Tool hook input to a normalized tool event. `subPrefix` is the session folder below `repoRoot`: a
// relative native path joins it.
export function toToolEvent(
  type: HarnessEvent,
  input: HostObject,
  repoRoot: string,
  subPrefix = '',
  base = repoRoot,
): EventPayload {
  const name = String(input?.tool ?? '');
  const toolInput = isObject(input?.input) ? input.input : {};
  const kind: ToolKind = Object.hasOwn(KINDS, name) ? (KINDS[name] as ToolKind) : 'other';
  const event: EventPayload = { type, host: HOST, tool: { name, kind, input: toolInput, callId: input?.id } };
  if (kind === 'shell' && typeof toolInput.command === 'string') event.command = toolInput.command;
  if (kind === 'edit') event.files = editPaths(name, input, toolInput, repoRoot, subPrefix, base);
  if (kind === 'skill' || name === 'read') addSkill(event, toolInput, name, base);
  // A shell call also needs a zero exit code; any other tool's status is the whole answer.
  if (type === 'tool.after')
    event.ok = input?.status === 'completed' && (kind !== 'shell' || input?.result?.metadata?.exit === 0);
  return event;
}
