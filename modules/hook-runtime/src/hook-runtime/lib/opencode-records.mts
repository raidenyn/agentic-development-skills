// The session record cache: the shared host read, the hook-scoped wait, the retry read and the
// `session.created` seed. `result` is unset while the host read is in flight; the first `settle`
// (host read, retry read or a seed) wins, so a later host result is ignored.
import { resolve } from 'node:path';
import { CALLBACK_MS, LOOKUP_MS, MAX_DEPTH, isId, isObject } from './opencode-event.mts';
import { resolveMiss, supplyParent } from './opencode-state.mts';
import type { Bounded, Entry, Host, HostObject, Miss, Rec, Records, State, Waited, Within } from './opencode.types.mts';

export const isRec = (r: Rec | Miss): r is Rec => !('error' in r) && !('timedOut' in r);

export const detached = (p: unknown) => {
  Promise.resolve(p).catch(() => {});
};

// Resolves to {value} | {error} | {timedOut}, never rejects.
export function within<T>(host: Host, fn: () => T | Promise<T>, ms: number): Promise<Bounded<T>> {
  return new Promise((done) => {
    const t = host.setTimer(() => done({ timedOut: true }), ms);
    Promise.resolve()
      .then(fn)
      .then(
        (value) => {
          host.clearTimer(t);
          done({ value });
        },
        (error) => {
          host.clearTimer(t);
          done({ error });
        },
      );
  });
}

// A zero-budget wait: the shared promise still wins if its reaction is queued first.
function waitImmediate<T>(p: Promise<T>): Promise<Waited<T>> {
  return new Promise((done) => {
    let settled = false;
    p.then(
      (value) => {
        if (settled) return;
        settled = true;
        done({ value });
      },
      (error) => {
        if (settled) return;
        settled = true;
        done({ error });
      },
    );
    Promise.resolve().then(() => {
      if (settled) return;
      settled = true;
      done({ timedOut: true });
    });
  });
}

function waitBounded<T>(host: Host, p: Promise<T>, budget: number): Promise<Waited<T>> {
  return new Promise((done) => {
    let settled = false;
    const t = host.setTimer(() => {
      settled = true;
      done({ timedOut: true });
    }, budget);
    p.then(
      (value) => {
        if (settled) return;
        settled = true;
        host.clearTimer(t);
        done({ value });
      },
      (error) => {
        if (settled) return;
        settled = true;
        host.clearTimer(t);
        done({ error });
      },
    );
  });
}

// A hook's total wait is one LOOKUP_MS allowance: race the shared read against its remaining time
// without settling, replacing or shortening the shared entry. `{ timedOut: true }` here means
// "this caller's wait ended", not "the record settled". At zero remaining budget an already
// settled promise still wins (its reaction is queued first), because the allowance bounds lookups,
// not an identity that is already known.
export function waitFor<T>(host: Host, p: Promise<T>, deadline?: number): Promise<Waited<T>> {
  if (deadline === undefined) return p.then((value) => ({ value }));
  const budget = Math.max(0, Math.min(LOOKUP_MS, deadline - host.now()));
  return budget <= 0 ? waitImmediate(p) : waitBounded(host, p, budget);
}

export const callBounded = (fn: unknown, run: Within) =>
  typeof fn === 'function' ? run(fn as () => unknown, CALLBACK_MS) : Promise.resolve();

export function entry(): Entry {
  const e = {} as Entry;
  let done = false;
  let resolveEntry!: (r: Rec | Miss) => void;
  e.promise = new Promise<Rec | Miss>((r) => {
    resolveEntry = r;
  });
  e.settle = (r: Rec | Miss) => {
    if (done) return;
    done = true;
    e.result = r;
    resolveEntry(r);
  };
  return e;
}

function settledEntry(r: Rec | Miss): Entry {
  const e = entry();
  e.settle(r);
  return e;
}

// The folder precedence is by string type, so an empty `location.directory` does not fall through
// to a different top-level `directory` (hostDir itself stays non-empty-only above).
export function folderOf(v: HostObject): string | null {
  if (typeof v?.location?.directory === 'string') return v.location.directory;
  if (typeof v?.directory === 'string') return v.directory;
  return null;
}

function toResult(r: Bounded<HostObject>): Rec | Miss {
  if ('value' in r) {
    // A non-object result counts as a folderless record (own), as the walk always treated a root.
    if (!isObject(r.value)) return { parentID: null, directory: null };
    return {
      parentID: isId(r.value.parentID) ? r.value.parentID : null,
      directory: folderOf(r.value),
    };
  }
  return 'timedOut' in r ? { timedOut: true } : { error: r.error };
}

// The shared read always lives for the full LOOKUP_MS: a caller's shorter allowance only bounds
// how long that caller waits, never the record's lifetime or its cached result.
function read(host: Host, sid: string): Entry {
  const e = entry();
  within(host, () => host.ctx.session.get({ sessionID: sid }), LOOKUP_MS).then((r) => e.settle(toResult(r)));
  return e;
}

function record(host: Host, state: State, sid: string): Promise<Rec | Miss> {
  let e = state.records.get(sid);
  if (!e) {
    e = read(host, sid);
    state.records.set(sid, e);
  }
  return e.promise;
}

// A retry read at the four dispatching events only: it settles into `records`, and never delays a
// hook (`record` keeps returning the settled miss meanwhile).
function reread(host: Host, state: State, sid: string): Promise<Rec | Miss> {
  const cur = state.records.get(sid);
  if (!cur) return record(host, state, sid);
  if (!cur.result || isRec(cur.result)) return cur.promise;
  let e = state.rereads.get(sid);
  if (!e) {
    const created = read(host, sid);
    e = created;
    state.rereads.set(sid, created);
    created.promise.then((r) => {
      if (state.records.get(sid) === cur) state.records.set(sid, settledEntry(r));
      if (state.rereads.get(sid) === created) state.rereads.delete(sid);
      // Whatever the retry found is now known, even a record with no parent of its own: a miss at
      // this session no longer decides any identity.
      if (isRec(r)) {
        supplyParent(host, state, sid, r.parentID);
        resolveMiss(host, state, sid);
      }
    });
  }
  return e.promise;
}

export async function recordWithin(host: Host, state: State, sid: string, deadline?: number): Promise<Rec | Miss> {
  const r = await waitFor(host, record(host, state, sid), deadline);
  if ('timedOut' in r) return { timedOut: true };
  return 'error' in r ? { error: r.error } : r.value;
}

export async function rereadWithin(host: Host, state: State, sid: string, deadline?: number): Promise<Rec | Miss> {
  const r = await waitFor(host, reread(host, state, sid), deadline);
  if ('timedOut' in r) return { timedOut: true };
  return 'error' in r ? { error: r.error } : r.value;
}

export function same(host: Host, folder: string): boolean {
  return resolve(folder) === resolve(host.hostDir as string);
}

// The session then its known ancestors, bounded by a visited set and MAX_DEPTH (design D2).
export function chain(state: State, sid: string): string[] {
  const out = [sid];
  const visited = new Set([sid]);
  let cur = sid;
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    const parent = state.parents.get(cur);
    if (typeof parent !== 'string' || visited.has(parent)) break;
    visited.add(parent);
    out.push(parent);
    cur = parent;
  }
  return out;
}

// The last known ancestor, or null on a cycle or the depth cap.
export function knownRoot(state: State, sid: string): string | null {
  const c = chain(state, sid);
  const last = c[c.length - 1];
  return typeof state.parents.get(last) === 'string' ? null : last;
}

// D1 seed: the host publishes a session's folder at creation, before it sets up the folder's
// instance. It replaces anything but a successful read and settles reads in flight, so waiters
// wake with the folder and the host's later result is ignored.
export function seed(host: Host, state: State, sid: string, data: HostObject): void {
  const folder = folderOf(data);
  const cur = state.records.get(sid);
  if (folder === null || (cur?.result && isRec(cur.result))) return;
  const seeded: Rec = { parentID: isId(data.parentID) ? data.parentID : null, directory: folder };
  cur?.settle(seeded);
  state.rereads.get(sid)?.settle(seeded);
  state.records.set(sid, settledEntry(seeded));
  state.rereads.delete(sid);
  // The record is known now, so a miss at this session no longer decides any identity.
  resolveMiss(host, state, sid);
}

// Native paths are relative to the session's folder: the instance's own folder, or (on a
// worktree-only host) the folder from the session's record, also via a known parent.
export function sessionFolder(host: Host, state: State, sid: string): string | null {
  if (host.hostDir) return host.hostDir;
  for (const id of chain(state, sid)) {
    const rec = state.records.get(id)?.result;
    if (rec && isRec(rec) && rec.directory !== null) return rec.directory;
  }
  return null;
}

export function createRecords(host: Host, state: State): Records {
  return {
    within: (fn, ms) => within(host, fn, ms),
    waitFor: (p, deadline) => waitFor(host, p, deadline),
    record: (sid) => record(host, state, sid),
    recordWithin: (sid, deadline) => recordWithin(host, state, sid, deadline),
    rereadWithin: (sid, deadline) => rereadWithin(host, state, sid, deadline),
    seed: (sid, data) => seed(host, state, sid, data),
    chain: (sid) => chain(state, sid),
    knownRoot: (sid) => knownRoot(state, sid),
    folderOf: (v) => folderOf(v),
    sessionFolder: (sid) => sessionFolder(host, state, sid),
    same: (folder) => same(host, folder),
  };
}
