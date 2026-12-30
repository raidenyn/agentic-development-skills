// The usage ledger on disk: one folder per root session in the git common dir, one file per agent.
// Nothing here throws into a hook.
import {
  appendFileSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { gitCommonDir, showToplevel } from '../../../api/lib/state.mts';
import { parseLedger } from '../../../api/lib/usage.mts';
import type { UsageEntry, UsageOwner } from '../../../api/lib/usage.types.mts';

type SessionName = Pick<UsageOwner, 'host' | 'session'>;

export const USAGE_MAX_AGE_MS = 90 * 24 * 3600 * 1000;

// The rule `state.mts` uses for session folders, kept here so that file, which every tool ships,
// does not change.
const clean = (id: string): string => {
  const s = id.replace(/[^A-Za-z0-9._-]/g, '_');
  return s === '' || /^\.+$/.test(s) ? `_${s}` : s;
};

const folderName = ({ host, session }: SessionName): string => `${clean(host)}-${clean(session)}`;

// Asked of git once per checkout: a turn end asks for the folder once for each agent it has seen.
const roots = new Map<string, string>();

export function usageRoot(repoRoot: string): string {
  const known = roots.get(repoRoot);
  if (known !== undefined) return known;
  const root = join(gitCommonDir(repoRoot), 'agent-harness', 'usage');
  roots.set(repoRoot, root);
  return root;
}

const sessionFolder = (repoRoot: string, name: SessionName): string => join(usageRoot(repoRoot), folderName(name));

export function agentLedger(repoRoot: string, owner: UsageOwner): string {
  return join(sessionFolder(repoRoot, owner), `${clean(owner.agent)}.jsonl`);
}

function readText(file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw err;
  }
}

/** Appends the entries whose id the agent's file does not hold and returns them; [] when the append fails. */
export function recordUsage(repoRoot: string, owner: UsageOwner, entries: readonly UsageEntry[]): UsageEntry[] {
  try {
    const file = agentLedger(repoRoot, owner);
    const held = readText(file);
    const seen = new Set(parseLedger(held).map((entry) => entry.id));
    const added = entries.filter((entry) => !seen.has(entry.id) && seen.add(entry.id));
    if (added.length === 0) return [];
    const lines = added.map((entry) => `${JSON.stringify(entry)}\n`).join('');
    mkdirSync(sessionFolder(repoRoot, owner), { recursive: true });
    appendFileSync(file, held === '' || held.endsWith('\n') ? lines : `\n${lines}`);
    return added;
  } catch {
    return [];
  }
}

/** Creates session.json once; never changes an existing one and never throws. */
export function claimSession(repoRoot: string, owner: SessionName, transcript?: string): void {
  try {
    const folder = sessionFolder(repoRoot, owner);
    const worktree = realpathSync(showToplevel(repoRoot) ?? repoRoot);
    const session = { v: 1, host: owner.host, session: owner.session, worktree, ...(transcript ? { transcript } : {}) };
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'session.json'), `${JSON.stringify(session)}\n`, { flag: 'wx' });
  } catch {}
}

function newestFileMs(folder: string): number {
  let newest = 0;
  for (const name of readdirSync(folder)) newest = Math.max(newest, lstatSync(join(folder, name)).mtimeMs);
  return newest;
}

// A link is not followed, and a folder that cannot be read stays.
function pruneFolder(folder: string, now: number): void {
  try {
    if (!lstatSync(folder).isDirectory()) return;
    if (now - newestFileMs(folder) <= USAGE_MAX_AGE_MS) return;
    rmSync(folder, { recursive: true, force: true });
  } catch {}
}

// The starting session counts as used from now on, so another session's start keeps it too.
function touchSession(folder: string, now: number): void {
  try {
    const at = new Date(now);
    utimesSync(join(folder, 'session.json'), at, at);
  } catch {}
}

/** Deletes session folders unused for USAGE_MAX_AGE_MS, but not `starting`'s; never throws. */
export function pruneUsage(repoRoot: string, starting: SessionName, now: number): void {
  try {
    const root = usageRoot(repoRoot);
    const own = folderName(starting);
    for (const name of readdirSync(root)) {
      if (name === own) touchSession(join(root, name), now);
      else pruneFolder(join(root, name), now);
    }
  } catch {}
}
