// The OpenCode adapter's one shared mutable store and the identity/parent bookkeeping that only
// touches it. Plain functions of (host, state): none of them starts a lookup.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { HOST, isId } from './opencode-event.mts';
import { sessionStateDir, sessionStatePath } from '../../../api/lib/state.mts';
import type { Host, State, Who } from './opencode.types.mts';

export function createState(): State {
  return {
    identities: new Map(), // OpenCode session id -> Promise<{sessionId, agentId}>
    identityValues: new Map(), // settled real identity; never a caller fallback
    identityGen: new Map(), // drops a stale walk's identity write after a reset
    provisional: new Map(), // provisional session -> the session whose miss decided it
    parents: new Map(), // session id -> direct parent id, or null for a known root
    lifecycle: new Map(), // session id -> 'running' | 'idle'
    settling: new Set(), // idle sessions whose own turn-end dispatch has not finished without a block
    jobs: new Set(), // child ids whose subagent job the host reports as running
    pendingFinished: new Map(), // root session id -> finished child id -> withheld | delivering
    generations: new Map(), // session id -> count of session.execution.started
    slots: new Map(), // session id -> {busy, queue: [{generation}]}
    started: new Map(), // session id -> Promise of its first session.start
    pending: new Map(), // session id -> texts for `system` at the next context hook
    compacted: new Set(), // sessions marked by session.compaction.ended, not yet re-delivered
    hooked: new Set(), // session ids one of whose hooks reached this instance
    owned: new Map(), // rule 3 decisions (design D2), cached
    pendingOwns: new Map(), // one in-flight owns per (sid, retry)
    unwritten: new Set(), // undecided compaction marks waiting for an accepted begin
    markWrites: new Map(), // session id -> the one in-flight mark write
    staleMarks: new Map(), // session id -> the mark path of a dropped (sid, 'main') identity
    records: new Map(), // session id -> the first read or last settled result
    rereads: new Map(), // session id -> the retry read, never awaited by a hook
    prefixes: new Map(), // session folder -> its prefix below the repo root
    steps: new Map(), // step message id -> the model of its start
    usage: new Map(), // session id -> usage not yet recorded
    totals: new Map(), // session id -> the running total the usage seen so far adds up to
    calls: new Map(), // `<sid>\0<call id>` of a recorded call -> the record it is filed under
    recovered: new Map(), // session id -> calls named at its start, not yet handed over
    disposed: false,
  };
}

// The compaction mark lives in the session's state folder, so it survives a new plugin instance.
// A provisional identity is always (sid, 'main'), so the mark path it used is known exactly. Only
// a write creates the folder: every existence or removal check uses the non-creating path, so a
// session that never had state leaves no directory behind.
export function markPath(host: Host, who: Who): string {
  return join(sessionStatePath({ repoRoot: host.repoRoot, tool: 'hook-runtime', host: HOST, ...who }), 'compacted');
}
export function markFile(host: Host, who: Who): string {
  return join(sessionStateDir({ repoRoot: host.repoRoot, tool: 'hook-runtime', host: HOST, ...who }), 'compacted');
}

// A miss-derived identity is provisional: when the missed record or its parent is later known, the
// identity is dropped so the next walk follows it. This starts no lookup, so a hook never waits for
// a retry (design D2).
export function forgetIdentity(host: Host, state: State, sid: string): void {
  state.identities.delete(sid);
  state.identityValues.delete(sid);
  state.provisional.delete(sid);
  state.identityGen.set(sid, (state.identityGen.get(sid) ?? 0) + 1);
  // A provisional identity is always (sid, 'main'), so a mark written under it is known exactly.
  // Keep the file for now: a reload before the rewrite still delivers the compaction once, and the
  // next accepted path rewrites it under the new identity. The check never creates the folder.
  try {
    const stale = markPath(host, { sessionId: sid, agentId: 'main' });
    if (existsSync(stale)) {
      state.staleMarks.set(sid, stale);
      state.compacted.add(sid);
      state.unwritten.add(sid);
    }
  } catch {}
}

// Drops every identity whose provisional walk was decided by a miss at `id`: that record (or its
// parent) is known now, so the next walk follows it. No lookup starts here.
export function resolveMiss(host: Host, state: State, id: string): void {
  for (const [sid, missed] of [...state.provisional]) if (missed === id) forgetIdentity(host, state, sid);
}

export function supplyParent(host: Host, state: State, sid: string, parentID: unknown): void {
  if (!isId(parentID)) return;
  if (!state.parents.has(sid)) state.parents.set(sid, parentID);
  resolveMiss(host, state, sid);
}

// The three deletes `decide` makes when a session's folder is foreign.
export function dropForeign(state: State, sid: string): void {
  state.compacted.delete(sid);
  state.pending.delete(sid);
  state.unwritten.delete(sid);
  state.usage.delete(sid);
  state.totals.delete(sid);
}
