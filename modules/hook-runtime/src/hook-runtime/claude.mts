// Claude Code entry: one command for every hook event (design D3). What is not specific to Claude
// Code is in lib/hook-entry.mts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ADAPTER, CLAUDE_EVENTS, claudeReportsCall, HOST, toEvent } from './lib/claude-adapter.mts';
import { claudeUsage, pruneClaudeUsage } from './lib/claude-usage.mts';
import { compareCheckouts, defaultSpawn, findRepoRoot, type Spawn } from './lib/checkout.mts';
import { ARM_CHANNEL_NAME, createHookEntry, onSignal, type Location, type UsageTurn } from './lib/hook-entry.mts';
import type { Report } from '../../api/lib/handler.types.mts';

export type { MainResult } from './lib/hook-entry.mts';
export { ARM_CHANNEL_NAME, defaultSpawn, onSignal };

// The matching hook timeouts in one settings file: every command that runs `claude.mjs`, with its
// numeric timeout or the mapped fallback.
function hookTimeout(hook: any, fallback: number): number | undefined {
  if (typeof hook?.command !== 'string' || !hook.command.includes('claude.mjs')) return undefined;
  const value =
    typeof hook.timeout === 'number' && Number.isFinite(hook.timeout) && hook.timeout > 0 ? hook.timeout : fallback;
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function settingsTimeouts(file: string, name: string, fallback: number): number[] {
  let parsed: any;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
  const hooks = parsed?.hooks?.[name];
  if (!Array.isArray(hooks)) return [];
  const values: number[] = [];
  for (const entry of hooks) {
    if (!Array.isArray(entry?.hooks)) continue;
    for (const hook of entry.hooks) {
      const value = hookTimeout(hook, fallback);
      if (value !== undefined) values.push(value);
    }
  }
  return values;
}

// The smallest timeout the session project's `.claude/settings.json` or `.claude/settings.local.json`
// gives this runtime's own hook, or undefined when no such entry exists. A missing or invalid timeout
// counts as 10 s at PreToolUse (the older mapped value) and as the mapped timeout elsewhere.
function configuredTimeout(name: string, env: NodeJS.ProcessEnv): number | undefined {
  const project = env.CLAUDE_PROJECT_DIR;
  if (!project) return undefined;
  const fallback = name === 'PreToolUse' ? 10 : CLAUDE_EVENTS[name];
  let smallest: number | undefined;
  for (const file of ['settings.json', 'settings.local.json']) {
    for (const value of settingsTimeouts(join(project, '.claude', file), name, fallback)) {
      smallest = smallest === undefined ? value : Math.min(smallest, value);
    }
  }
  return smallest;
}

// The checkout this event belongs to (design D1): CLAUDE_PROJECT_DIR as given while the agent is in
// that checkout, the top level of payload.cwd when it is another worktree of the same repository,
// and `skip` when cwd is outside any checkout or in another repository. Whenever git cannot answer,
// CLAUDE_PROJECT_DIR is kept. Both git calls run in parallel, each bounded at GIT_TIMEOUT_MS.
async function resolveCheckout(
  payload: any,
  { cwd, env, spawn }: { cwd: string; env: NodeJS.ProcessEnv; spawn: Spawn },
): Promise<{ root: string } | { skip: true }> {
  const project = env.CLAUDE_PROJECT_DIR;
  if (!project) return { root: await findRepoRoot(payload, { cwd, spawn }) };
  const at = typeof payload?.cwd === 'string' && payload.cwd ? payload.cwd : '';
  if (!at || at === project) return { root: project };
  const found = await compareCheckouts(at, project, spawn);
  if ('skip' in found) return found;
  return { root: 'other' in found ? found.other : project };
}

// Where the session's records live, whatever folder its agent moved to.
function home(payload: any, { cwd, env }: { cwd: string; env: NodeJS.ProcessEnv }): string {
  if (env.CLAUDE_PROJECT_DIR) return env.CLAUDE_PROJECT_DIR;
  return typeof payload?.cwd === 'string' && payload.cwd ? payload.cwd : cwd;
}

// The session's checkout, or a delegation to another worktree's own copy. A delegated call already
// has CLAUDE_PROJECT_DIR set to the agent's checkout.
async function locate(
  payload: any,
  { cwd, env, spawn, resolved }: { cwd: string; env: NodeJS.ProcessEnv; spawn: Spawn; resolved: boolean },
): Promise<Location> {
  const project = env.CLAUDE_PROJECT_DIR;
  if (resolved && project) return { root: project };
  const found = await resolveCheckout(payload, { cwd, env, spawn });
  if ('skip' in found || !project || found.root === project) return found;
  const entry = join(found.root, '.agents', 'harness', 'hook-runtime', 'claude.mjs');
  return { root: found.root, delegate: { entry, cwd, env: { ...env, CLAUDE_PROJECT_DIR: found.root } } };
}

function usage({ mapped, ...turn }: UsageTurn): (() => Report[]) | undefined {
  if (!mapped) return undefined;
  const { event, sessionId, agentId } = mapped;
  if (event.type === 'turn.end') return () => claudeUsage({ ...turn, sessionId, agentId });
  if (event.type !== 'session.start' || agentId !== 'main' || event.afterCompact) return undefined;
  return () => pruneClaudeUsage(turn.repoRoot, sessionId, turn.now());
}

const entry = createHookEntry({
  host: HOST,
  adapter: ADAPTER,
  events: CLAUDE_EVENTS,
  toEvent,
  locate,
  home,
  reportsUnknownCall: claudeReportsCall,
  configuredTimeout,
  usage,
});
export const { main, closeAll } = entry;
entry.start(import.meta.url);
