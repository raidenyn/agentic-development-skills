// Codex CLI entry: one command for every hook event (design D1, D4). What is not specific to Codex is
// in lib/hook-entry.mts. The installed command starts the copy of the session's checkout.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { compareCheckouts, type Spawn, spelledAs } from './lib/checkout.mts';
import { ADAPTER, callOutcome, CODEX_EVENTS, HOST, toEvent } from './lib/codex-adapter.mts';
import { createHookEntry, type Location } from './lib/hook-entry.mts';
import type { EventPayload } from '../../api/lib/handler.types.mts';

const ENTRY = join('.agents', 'harness', 'hook-runtime', 'codex.mjs');

// The nearest folder at or above `from` that holds the runtime, else `from`: what stands for the
// checkout when git gives no answer.
function runtimeRoot(from: string): string {
  for (let dir = from; ; dir = dirname(dir)) {
    if (existsSync(join(dir, ENTRY))) return dir;
    if (dirname(dir) === dir) return from;
  }
}

// The process working directory is the session's; the payload `cwd` is the call's own. Another
// worktree of the same repository handles its calls with its own copy, other places are skipped.
async function locate(
  payload: any,
  { cwd, env, spawn, resolved }: { cwd: string; env: NodeJS.ProcessEnv; spawn: Spawn; resolved: boolean },
): Promise<Location> {
  if (resolved) return { root: cwd };
  const at = typeof payload?.cwd === 'string' && payload.cwd ? payload.cwd : cwd;
  const found = await compareCheckouts(at, cwd, spawn);
  if ('skip' in found) return found;
  if ('other' in found) {
    const root = found.other;
    return { root, delegate: { entry: join(root, ENTRY), cwd: root, env } };
  }
  return { root: found.top ? spelledAs(at, found.top) : runtimeRoot(cwd) };
}

// The exit code of a shell call is not in the payload, so it is read only when a handler wants the call.
function complete(event: EventPayload, payload: Record<string, unknown>): void {
  if (event.type !== 'tool.after') return;
  const ok = callOutcome(payload);
  if (ok !== undefined) event.ok = ok;
}

// The process working directory is the session's, wherever the call's `cwd` points.
const home = (_payload: unknown, { cwd }: { cwd: string }): string => cwd;

const entry = createHookEntry({
  host: HOST,
  adapter: ADAPTER,
  events: CODEX_EVENTS,
  toEvent,
  locate,
  home,
  complete,
});
export const { main, closeAll } = entry;
entry.start(import.meta.url);
