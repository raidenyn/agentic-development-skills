// OpenCode 2.4.1 adapter (design D2 tool kinds, D3 event mapping, child lifecycle, superseded
// results and notice channels, D5 turn-end queue). A V2 plugin `{id, setup(ctx)}`: tool hooks
// `execute.before`/`execute.after`, session hooks `prompt`/`context`, and the event stream. Handlers
// are loaded once at setup and run in workers under the supervisor (runtime.mjs, supervisor.mjs).
import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { capabilityNotice, HOST_CAPABILITIES } from './capabilities.mts';
import { readHarnessConfig } from '../../shared/lib/config.mts';
import { CLEANUP_MS, createRuntime, DEFAULT_DEADLINE_MS, failureNotice, loadHandlers, writeTrace } from './runtime.mts';
import { sessionStateDir, sessionStatePath } from '../../shared/lib/state.mts';
import { skillFromPath } from './skill-path.mts';
import type { DispatchResult, EventPayload, Handler, HarnessEvent, ToolKind } from '../../shared/lib/handler.types.mts';
import type { Runtime } from './runtime.mts';

type HostObject = any;
type Who = { sessionId: string; agentId: string };
type Bounded<T> = { value: T } | { error: unknown } | { timedOut: true };
type Received = { receivedAt?: number; hostCreatedAt?: number };
type PluginRuntime = Pick<Runtime, 'dispatch'> & { handlers?: (Handler & Record<string, any>)[]; problems?: string[] };
type Out = Partial<DispatchResult> & { notices: string[] };
type SlotEntry = { generation: number; received: Received };
type Slot = { busy: boolean; queue: SlotEntry[] };
type Rec = { parentID: string | null; directory: string | null };
type Miss = { error: unknown } | { timedOut: true };
type Entry = { promise: Promise<Rec | Miss>; result?: Rec | Miss; settle(r: Rec | Miss): void };
type Own = 'own' | 'foreign' | 'undecided';
// `real` is false only for a caller-local fallback identity: such a caller may dispatch its own
// handler, but it must not start a session or read/write a compaction mark. `gen` is the identity
// generation the real identity was resolved at: a mark must not be consumed under it once the
// identity has been corrected (a provisional identity resolved from a miss).
type Gate = { who: Who; real: boolean; gen?: number };
export interface PluginOptions {
  runtimeFactory?: (opts: { repoRoot: string; host: string }) => Promise<PluginRuntime>;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: any) => void;
  capabilities?: typeof HOST_CAPABILITIES;
  now?: () => number;
}

export const HOST = 'opencode';
export const PLUGIN_ID = 'agent-harness-hook-runtime';
export const DISPOSE_MS = 1000;
const LOOKUP_MS = 2000; // budget of one ctx.session.get call
const MAX_DEPTH = 16; // parentID walk cap
const CALLBACK_MS = CLEANUP_MS; // bound on synthetic, ack and release
// Streamed events never start a session from `onEvent`, so they never start a session record lookup.
// Every other event (a turn end, a compaction, the terminal failures) keeps the `knownOwn` start.
const STREAMED = /^session\.(?:text|step|tool)\./;
const JOIN = '\n\n';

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

const isObject = (v: unknown): v is Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v);
const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));
const isId = (v: unknown): v is string => typeof v === 'string' && v !== '';
const unique = (list: unknown[]): string[] =>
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

// Tool hook input to a normalized tool event. `patch` files come from the result's metadata,
// `edit` and `write` files from input.path (OpenCode 2.4.1's native tools, relative to the session
// directory) or input.filePath. A skill's name is the arguments' id, then name, never the call id;
// a `read` of a SKILL.md carries the skill, while grep and glob (the same kind) never do.
// `subPrefix` is the session folder below `repoRoot`: a relative native path joins it. `base` is the
// folder a relative `read` path resolves against for the skill check.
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
  if (kind === 'edit') {
    const meta = input?.result?.metadata;
    // A native edit's relative path is relative to the session folder; patch metadata and absolute
    // paths keep resolving against the repo root. An empty path is not a path, and a known folder
    // outside the checkout (a worktree-only instance) makes the resolved path outside it, never
    // repo-local.
    const inFolder = (p: unknown) => {
      if (name === 'patch' || !isId(p) || isAbsolute(p)) return p;
      if (subPrefix) return join(subPrefix, p);
      return base === repoRoot ? p : resolve(base, p);
    };
    const paths: unknown[] =
      name === 'patch'
        ? Array.isArray(meta?.files)
          ? meta.files.map((f: HostObject) => f?.file)
          : []
        : [toolInput.path ?? toolInput.filePath];
    event.files = [
      ...new Set(paths.map((p) => repoRelative(inFolder(p), repoRoot)).filter((p) => p !== null)),
    ] as string[];
  }
  if (kind === 'skill') {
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
  // A shell call also needs a zero exit code; any other tool's status is the whole answer.
  if (type === 'tool.after')
    event.ok = input?.status === 'completed' && (kind !== 'shell' || input?.result?.metadata?.exit === 0);
  return event;
}

function findRepoRoot(ctx: HostObject): string {
  const dir = [ctx?.location?.directory, ctx?.directory, ctx?.worktree].find(isId) ?? process.cwd();
  try {
    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2000,
    }).trim();
    if (top) return top;
  } catch {}
  return dir;
}

async function defaultRuntime({ repoRoot, host }: { repoRoot: string; host: string }): Promise<PluginRuntime> {
  const { handlers, problems } = await loadHandlers(repoRoot);
  // Load problems are reported once per session.start, not on every event.
  return { ...createRuntime({ repoRoot, host, handlers }), problems };
}

export function createOpencodePlugin({
  runtimeFactory = defaultRuntime,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  capabilities = HOST_CAPABILITIES,
  now = Date.now,
}: PluginOptions = {}): { id: string; setup: (ctx: HostObject) => Promise<() => Promise<void>> } {
  return {
    id: PLUGIN_ID,
    setup: (ctx: HostObject) => setup(ctx, { runtimeFactory, setTimer, clearTimer, capabilities, now }),
  };
}

async function setup(
  ctx: HostObject,
  { runtimeFactory, setTimer, clearTimer, capabilities, now }: Required<PluginOptions>,
): Promise<() => Promise<void>> {
  const repoRoot = findRepoRoot(ctx);
  // The folder OpenCode set this instance up for (design D2), never `ctx.worktree`, which is the
  // checkout root. Without one this instance serves every session, as before.
  const hostDir = [ctx?.location?.directory, ctx?.directory].find(isId) ?? null;
  // A native edit's relative path is relative to the session folder: the folder below the repo root.
  // Real paths, so a symlinked prefix cannot break the comparison; empty when it is the root or not
  // below it. A worktree-only host uses each session's record folder instead (looked up per call).
  const real = (path: string) => {
    try {
      return realpathSync(path);
    } catch {
      return resolve(path);
    }
  };
  const prefixes = new Map<string, string>();
  const prefixOf = (folder: string): string => {
    let prefix = prefixes.get(folder);
    if (prefix === undefined) {
      const rel = relative(real(repoRoot), real(folder));
      prefix = rel && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel) ? rel : '';
      prefixes.set(folder, prefix);
    }
    return prefix;
  };
  let runtime: PluginRuntime;
  try {
    runtime = await runtimeFactory({ repoRoot, host: HOST });
  } catch (err) {
    runtime = {
      handlers: [],
      problems: [failureNotice('hook-runtime', 'setup', errText(err))],
      dispatch: async () => ({ notices: [] }) as unknown as DispatchResult,
    };
  }
  const handlers = Array.isArray(runtime.handlers) ? runtime.handlers : [];
  const handlersLoadedAt = now();
  let deadlines: Record<string, unknown> = {};
  try {
    const d = (readHarnessConfig(repoRoot)['hook-runtime'] as HostObject)?.deadlines;
    if (isObject(d)) deadlines = d;
  } catch {}

  // The compaction mark lives in the session's state folder, so it survives a new plugin instance.
  // A provisional identity is always (sid, 'main'), so the mark path it used is known exactly. Only
  // a write creates the folder: every existence or removal check uses the non-creating path, so a
  // session that never had state leaves no directory behind.
  const markPath = (who: Who) =>
    join(sessionStatePath({ repoRoot, tool: 'hook-runtime', host: HOST, ...who }), 'compacted');
  const markFile = (who: Who) =>
    join(sessionStateDir({ repoRoot, tool: 'hook-runtime', host: HOST, ...who }), 'compacted');

  let disposed = false;
  const identities = new Map<string, Promise<Who>>(); // OpenCode session id -> Promise<{sessionId, agentId}>
  const identityValues = new Map<string, Who>(); // settled real identity; never a caller fallback
  const parents = new Map<string, string | null>(); // session id -> direct parent id, or null for a known root
  const lifecycle = new Map<string, 'running' | 'idle'>(); // session id -> 'running' | 'idle'
  const generations = new Map<string, number>(); // session id -> count of session.execution.started
  const slots = new Map<string, Slot>(); // session id -> {busy, queue: [{generation}]}
  const started = new Map<string, Promise<void>>(); // session id -> Promise of its first session.start
  const pending = new Map<string, string[]>(); // session id -> texts for `system` at the next context hook
  const compacted = new Set<string>(); // sessions marked by session.compaction.ended, not yet re-delivered
  const hooked = new Set<string>(); // session ids one of whose hooks reached this instance
  const owned = new Map<string, 'own' | 'foreign'>(); // rule 3 decisions (design D2), cached
  const pendingOwns = new Map<string, Promise<Own>>(); // one in-flight owns per (sid, retry)
  const unwritten = new Set<string>(); // undecided compaction marks waiting for an accepted begin
  const markWrites = new Map<string, Promise<void>>(); // session id -> the one in-flight mark write
  const staleMarks = new Map<string, string>(); // session id -> the mark path of a dropped (sid, 'main') identity
  const records = new Map<string, Entry>(); // session id -> the first read or last settled result
  const rereads = new Map<string, Entry>(); // session id -> the retry read, never awaited by a hook
  const provisional = new Map<string, string>(); // provisional session -> the session whose miss decided it
  const identityGen = new Map<string, number>(); // drops a stale walk's identity write after a reset

  // A miss-derived identity is provisional: when the missed record or its parent is later known, the
  // identity is dropped so the next walk follows it. This starts no lookup, so a hook never waits for
  // a retry (design D2).
  const forgetIdentity = (sid: string): void => {
    identities.delete(sid);
    identityValues.delete(sid);
    provisional.delete(sid);
    identityGen.set(sid, (identityGen.get(sid) ?? 0) + 1);
    // A provisional identity is always (sid, 'main'), so a mark written under it is known exactly.
    // Keep the file for now: a reload before the rewrite still delivers the compaction once, and the
    // next accepted path rewrites it under the new identity. The check never creates the folder.
    try {
      const stale = markPath({ sessionId: sid, agentId: 'main' });
      if (existsSync(stale)) {
        staleMarks.set(sid, stale);
        compacted.add(sid);
        unwritten.add(sid);
      }
    } catch {}
  };
  // Drops every identity whose provisional walk was decided by a miss at `id`: that record (or its
  // parent) is known now, so the next walk follows it. No lookup starts here.
  const resolveMiss = (id: string): void => {
    for (const [sid, missed] of [...provisional]) if (missed === id) forgetIdentity(sid);
  };
  const supplyParent = (sid: string, parentID: unknown): void => {
    if (!isId(parentID)) return;
    if (!parents.has(sid)) parents.set(sid, parentID);
    resolveMiss(sid);
  };

  // Resolves to {value} | {error} | {timedOut}, never rejects.
  const within = <T,>(fn: () => T | Promise<T>, ms: number): Promise<Bounded<T>> =>
    new Promise((done) => {
      const t = setTimer(() => done({ timedOut: true }), ms);
      Promise.resolve()
        .then(fn)
        .then(
          (value) => {
            clearTimer(t);
            done({ value });
          },
          (error) => {
            clearTimer(t);
            done({ error });
          },
        );
    });
  const callBounded = (fn: unknown) =>
    typeof fn === 'function' ? within(fn as () => unknown, CALLBACK_MS) : Promise.resolve();
  const detached = (p: unknown) => {
    Promise.resolve(p).catch(() => {});
  };

  // D1: one cached session record for the parentID walk and ownership. `result` is unset while the
  // host read is in flight; the first `settle` (host read, retry read or a `session.created` seed)
  // wins, so a later host result is ignored.
  const isRec = (r: Rec | Miss): r is Rec => !('error' in r) && !('timedOut' in r);
  // The folder precedence is by string type, so an empty `location.directory` does not fall through
  // to a different top-level `directory` (hostDir itself stays non-empty-only above).
  const folderOf = (v: HostObject): string | null => {
    if (typeof v?.location?.directory === 'string') return v.location.directory;
    if (typeof v?.directory === 'string') return v.directory;
    return null;
  };
  const toResult = (r: Bounded<HostObject>): Rec | Miss => {
    if ('value' in r) {
      // A non-object result counts as a folderless record (own), as the walk always treated a root.
      if (!isObject(r.value)) return { parentID: null, directory: null };
      return {
        parentID: isId(r.value.parentID) ? r.value.parentID : null,
        directory: folderOf(r.value),
      };
    }
    return 'timedOut' in r ? { timedOut: true } : { error: r.error };
  };
  const entry = (): Entry => {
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
  };
  const settledEntry = (r: Rec | Miss): Entry => {
    const e = entry();
    e.settle(r);
    return e;
  };
  // The shared read always lives for the full LOOKUP_MS: a caller's shorter allowance only bounds
  // how long that caller waits, never the record's lifetime or its cached result.
  const read = (sid: string): Entry => {
    const e = entry();
    within(() => ctx.session.get({ sessionID: sid }), LOOKUP_MS).then((r) => e.settle(toResult(r)));
    return e;
  };
  const record = (sid: string): Promise<Rec | Miss> => {
    let e = records.get(sid);
    if (!e) {
      e = read(sid);
      records.set(sid, e);
    }
    return e.promise;
  };
  // A retry read at the four dispatching events only: it settles into `records`, and never delays a
  // hook (`record` keeps returning the settled miss meanwhile).
  const reread = (sid: string): Promise<Rec | Miss> => {
    const cur = records.get(sid);
    if (!cur) return record(sid);
    if (!cur.result || isRec(cur.result)) return cur.promise;
    let e = rereads.get(sid);
    if (!e) {
      const created = read(sid);
      e = created;
      rereads.set(sid, created);
      created.promise.then((r) => {
        if (records.get(sid) === cur) records.set(sid, settledEntry(r));
        if (rereads.get(sid) === created) rereads.delete(sid);
        // Whatever the retry found is now known, even a record with no parent of its own: a miss at
        // this session no longer decides any identity.
        if (isRec(r)) {
          supplyParent(sid, r.parentID);
          resolveMiss(sid);
        }
      });
    }
    return e.promise;
  };
  // A hook's total wait is one LOOKUP_MS allowance: race the shared read against its remaining time
  // without settling, replacing or shortening the shared entry. `{ timedOut: true }` here means
  // "this caller's wait ended", not "the record settled". At zero remaining budget an already
  // settled promise still wins (its reaction is queued first), because the allowance bounds lookups,
  // not an identity that is already known.
  const waitFor = <T,>(
    p: Promise<T>,
    deadline?: number,
  ): Promise<{ value: T } | { error: unknown } | { timedOut: true }> => {
    if (deadline === undefined) return p.then((value) => ({ value }));
    const budget = Math.max(0, Math.min(LOOKUP_MS, deadline - now()));
    if (budget <= 0) {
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
    return new Promise((done) => {
      let settled = false;
      const t = setTimer(() => {
        settled = true;
        done({ timedOut: true });
      }, budget);
      p.then(
        (value) => {
          if (settled) return;
          settled = true;
          clearTimer(t);
          done({ value });
        },
        (error) => {
          if (settled) return;
          settled = true;
          clearTimer(t);
          done({ error });
        },
      );
    });
  };
  const recordWithin = async (sid: string, deadline?: number): Promise<Rec | Miss> => {
    const r = await waitFor(record(sid), deadline);
    if ('timedOut' in r) return { timedOut: true };
    return 'error' in r ? { error: r.error } : r.value;
  };
  const rereadWithin = async (sid: string, deadline?: number): Promise<Rec | Miss> => {
    const r = await waitFor(reread(sid), deadline);
    if ('timedOut' in r) return { timedOut: true };
    return 'error' in r ? { error: r.error } : r.value;
  };
  const same = (folder: string): boolean => resolve(folder) === resolve(hostDir as string);
  // The session then its known ancestors, bounded by a visited set and MAX_DEPTH (design D2).
  const chain = (sid: string): string[] => {
    const out = [sid];
    const visited = new Set([sid]);
    let cur = sid;
    for (let depth = 0; depth < MAX_DEPTH; depth++) {
      const parent = parents.get(cur);
      if (typeof parent !== 'string' || visited.has(parent)) break;
      visited.add(parent);
      out.push(parent);
      cur = parent;
    }
    return out;
  };
  // The last known ancestor, or null on a cycle or the depth cap.
  const knownRoot = (sid: string): string | null => {
    const c = chain(sid);
    const last = c[c.length - 1];
    return typeof parents.get(last) === 'string' ? null : last;
  };
  // Rule 4: hook evidence, for the session and every session on its known parent chain.
  const rule4 = (sid: string): Own => (chain(sid).some((id) => hooked.has(id)) ? 'own' : 'undecided');
  // Rule 3: the folder decides; a record without a folder is own. Cached.
  const decide = (sid: string, r: Rec | Miss): Own => {
    if (!isRec(r)) return rule4(sid);
    const decision: 'own' | 'foreign' = r.directory === null || !hostDir || same(r.directory) ? 'own' : 'foreign';
    owned.set(sid, decision);
    if (decision === 'foreign') {
      compacted.delete(sid);
      pending.delete(sid);
      unwritten.delete(sid);
    }
    return decision;
  };
  // Rules 0-4 in order (design D2). `retry` uses `reread` at the dispatching events, unless rule 4
  // already answers `own` from hook evidence. `deadline` is a hook's shared lookup allowance.
  function owns(sid: string, { retry = false, deadline }: { retry?: boolean; deadline?: number } = {}): Promise<Own> {
    if (!hostDir) return Promise.resolve('own'); // rule 0
    const cached = owned.get(sid); // rule 1
    if (cached) return Promise.resolve(cached);
    const key = `${sid}:${retry ? 1 : 0}`;
    const joined = pendingOwns.get(key);
    if (joined) {
      // While the first read is in flight, join it (it may still return a foreign Rec) only within
      // this caller's allowance. A pending retry read exists only on a settled miss, where a session
      // hooked since answers at once.
      const settled = records.get(sid)?.result;
      if (settled && !isRec(settled) && rule4(sid) === 'own') return Promise.resolve('own');
      return waitFor(joined, deadline).then((wait) =>
        'timedOut' in wait || 'error' in wait ? rule4(sid) : wait.value,
      );
    }
    let resolveOwn!: (o: Own) => void;
    const promise = new Promise<Own>((r) => {
      resolveOwn = r;
    });
    pendingOwns.set(key, promise);
    detached(
      (async () => {
        let answer: Own;
        try {
          answer = await decideOwn();
        } catch {
          answer = 'undecided';
        }
        pendingOwns.delete(key);
        resolveOwn(answer);
      })(),
    );
    return promise;

    async function decideOwn(): Promise<Own> {
      // Rule 2: a child whose parent is known takes its root's decision.
      if (typeof parents.get(sid) === 'string') {
        const own = records.get(sid)?.result;
        if (own && isRec(own) && own.directory !== null) return decide(sid, own); // rule 3
        const root = knownRoot(sid);
        if (root !== null && root !== sid) {
          if (retry) {
            const rootRec = records.get(root)?.result;
            if (rootRec && !isRec(rootRec) && rule4(sid) === 'own') return 'own';
            const wait = await waitFor(owns(root, { retry: true, deadline }), deadline);
            return settleChild('timedOut' in wait || 'error' in wait ? 'undecided' : wait.value);
          }
          const wait = await waitFor(owns(root, { deadline }), deadline);
          return settleChild('timedOut' in wait || 'error' in wait ? 'undecided' : wait.value);
        }
        // A cycle or the cap: decide on this session's own record.
      }
      const cur = records.get(sid)?.result;
      if (retry && cur && !isRec(cur) && rule4(sid) === 'own') return 'own';
      return decide(sid, await (retry ? rereadWithin(sid, deadline) : recordWithin(sid, deadline)));
    }
    // The child's own seed may have arrived while its root was read: its settled folder wins now.
    function settleChild(answer: Own): Own {
      const own = records.get(sid)?.result;
      if (own && isRec(own) && own.directory !== null) return decide(sid, own);
      return answer === 'undecided' && rule4(sid) === 'own' ? 'own' : answer;
    }
  }
  // Synchronous: rule 0, a cached `own` of the session, or (for a child without its own decision)
  // its root's. `hooked` alone does not count, so an event never starts a session before a hook.
  const knownOwn = (sid: string): boolean => {
    if (!hostDir) return true;
    if (owned.get(sid) === 'own') return true;
    if (owned.has(sid)) return false;
    // A settled folder of the session itself (a seed) decides it; the root's answer is inherited
    // only while the child's own folder is unknown.
    const own = records.get(sid)?.result;
    if (own && isRec(own) && own.directory !== null) return same(own.directory);
    if (typeof parents.get(sid) !== 'string') return false;
    const root = knownRoot(sid);
    return root !== null && root !== sid && owned.get(root) === 'own';
  };
  // Synchronous cached-only ownership recheck (no lookup): a session that turned foreign while an
  // earlier await ran (a `session.created` seed or another event decided it) must drop silently, with
  // no block, notice, trace or state write. Hook evidence is uncached and stays own.
  const foreignNow = (sid: string): boolean => {
    if (!hostDir) return false; // rule 0
    const decision = owned.get(sid);
    if (decision) return decision === 'foreign'; // rule 1
    const rec = records.get(sid)?.result;
    if (rec && isRec(rec) && rec.directory !== null) return !same(rec.directory); // rule 3
    if (typeof parents.get(sid) !== 'string') return false;
    const root = knownRoot(sid);
    if (root === null || root === sid) return false;
    if (owned.get(root) === 'foreign') return true;
    const rootRec = records.get(root)?.result;
    return !!(rootRec && isRec(rootRec) && rootRec.directory !== null && !same(rootRec.directory));
  };

  // The parentID walk. A lookup error or timeout, a cycle or the depth cap makes the session a root.
  // The walk always waits on the shared reads at their full budget: a caller's shorter allowance is
  // raced in `identityWithin`, never applied here, so a caller-local timeout cannot be cached.
  async function walk(sid: string): Promise<Who> {
    const root = { sessionId: sid, agentId: 'main' };
    const visited = new Set([sid]);
    let cur = sid;
    for (let depth = 0; depth < MAX_DEPTH; depth++) {
      let parent = parents.get(cur);
      if (parent === undefined) {
        const r = await record(cur);
        // The settled record wins over the read this walk joined: a `session.created` seed that
        // landed while the read was pending is authoritative.
        const settled = records.get(cur)?.result ?? r;
        // A parent supplied by `session.created` while the read was pending wins over the record.
        const known = parents.get(cur);
        if (known !== undefined) parent = known;
        else {
          if (!isRec(settled)) {
            // A miss makes the session a root; a parent or record supplied later by a retry read or
            // a seed invalidates this provisional identity.
            provisional.set(sid, cur);
            return root;
          }
          parent = settled.parentID;
          parents.set(cur, parent);
        }
      }
      if (!parent) return cur === sid ? root : { sessionId: cur, agentId: sid };
      if (visited.has(parent)) return root;
      visited.add(parent);
      cur = parent;
    }
    return root;
  }
  // A record that already settled as a miss (or as a root with no parent) needs no lookup: the walk's
  // result is a real identity, not a pending lookup. Deriving it synchronously lets a caller whose
  // allowance is spent use it (the allowance bounds lookups, not an identity that is already known),
  // so the first `context` call after a reload still starts the session and consumes the mark.
  const derivableIdentity = (sid: string): Who | undefined => {
    if (parents.has(sid)) return undefined;
    const r = records.get(sid)?.result;
    if (!r) return undefined;
    if (!isRec(r)) {
      provisional.set(sid, sid);
      return { sessionId: sid, agentId: 'main' };
    }
    return r.parentID === null ? { sessionId: sid, agentId: 'main' } : undefined;
  };
  // Only a real walk result (or one derivable from a settled record) is cached; a caller's local
  // timeout is expressed in `begin`, never stored.
  const identity = (sid: string): Promise<Who> => {
    if (!identities.has(sid)) {
      const gen = identityGen.get(sid) ?? 0;
      const settled = derivableIdentity(sid);
      if (settled) {
        identities.set(sid, Promise.resolve(settled));
        identityValues.set(sid, settled);
      } else {
        const p = walk(sid).catch(() => ({ sessionId: sid, agentId: 'main' }));
        identities.set(sid, p);
        // Track settlement synchronously enough for `begin` to reuse a known identity after an
        // exhausted allowance; this map never holds a caller-local fallback, and a reset identity
        // (a supplied parent) is never overwritten by the stale walk.
        p.then((who) => {
          if ((identityGen.get(sid) ?? 0) === gen) identityValues.set(sid, who);
        });
      }
    }
    return identities.get(sid) as Promise<Who>;
  };
  const identityWithin = async (sid: string, deadline?: number): Promise<Who> => {
    const r = await waitFor(identity(sid), deadline);
    return 'timedOut' in r || 'error' in r ? { sessionId: sid, agentId: 'main' } : r.value;
  };

  const background = (sid: string): number => {
    let n = 0;
    for (const [child, parent] of parents) if (parent === sid && lifecycle.get(child) === 'running') n++;
    return n;
  };

  function queueSystem(sid: string, ...texts: unknown[]): void {
    const list = pending.get(sid) ?? [];
    for (const t of unique(texts)) if (!list.includes(t)) list.push(t);
    if (list.length) pending.set(sid, list);
  }

  function flush(sid: string, input: HostObject): void {
    const list = pending.get(sid);
    pending.delete(sid);
    if (!list?.length) return;
    const items = list.map((text) => ({ type: 'text', text }));
    if (Array.isArray(input.system)) input.system.push(...items);
    else input.system = items;
  }

  // A synthetic message is a visible effect: `within` defers the host call by one microtask, so the
  // ownership check lives inside the callback, immediately before the call, and reports whether
  // anything was sent. Nothing is sent for a session another instance owns.
  async function sendSynthetic(
    sid: string,
    text: string,
    resume: boolean,
  ): Promise<{ r: Bounded<HostObject>; sent: boolean }> {
    let sent = false;
    const r = await within(() => {
      if (foreignNow(sid)) return undefined;
      sent = true;
      return ctx.session.synthetic({ sessionID: sid, text, resume });
    }, CALLBACK_MS);
    return { r, sent };
  }

  // `received` is {receivedAt, hostCreatedAt?} for the trace line; receipt defaults to the start.
  // The trace is a visible effect like any other: a session that turned foreign while the handler
  // ran drops the dispatch silently (`null`), so every caller must return early on it. A dispose is
  // not a drop: a superseded turn end still has to release its result.
  async function run(
    sid: string,
    event: EventPayload,
    who: Who,
    startedAt: number = now(),
    received: Received = {},
  ): Promise<Out | null> {
    const { workDeadline, hostDeadline } = eventDeadlines(handlers, event, startedAt, deadlines);
    // The arms of this event: a dispatch-level crash after an arm still denies instead of failing open.
    const armed = new Map<string, string>();
    let out: Out;
    try {
      const merged = await runtime.dispatch(event, {
        sessionId: who.sessionId,
        agentId: who.agentId,
        workDeadline,
        hostDeadline,
        onArm: (handler, text) => {
          if (text === null) armed.delete(handler);
          else armed.set(handler, text);
        },
      });
      out = { ...merged, notices: Array.isArray(merged?.notices) ? merged.notices : [] };
    } catch (err) {
      const names = [...armed.keys()].sort();
      const text = names.map((name) => armed.get(name)).join(JOIN);
      out = text
        ? { notices: [], deny: `${text}${JOIN}hook-runtime failed on ${event.type}: ${errText(err)}` }
        : { notices: [failureNotice('hook-runtime', event.type, errText(err))] };
    }
    if (foreignNow(sid)) return null;
    const trace: Record<string, unknown> = {
      event: event.type,
      processStart: performance.timeOrigin,
      receivedAt: received.receivedAt ?? startedAt,
      handlersLoadedAt,
      settledAt: now(),
      outcomes: out.outcomes ?? {},
    };
    if (typeof received.hostCreatedAt === 'number') trace.hostCreatedAt = received.hostCreatedAt;
    writeTrace(repoRoot, trace);
    return out;
  }

  // A mark write never throws into a hook: a deny must still reach the host even if the state
  // folder is unwritable. A successful write under the real identity removes the mark an earlier
  // provisional identity left behind, unless it is that same path: a correction that resolves to
  // (sid, 'main') again must keep the mark it just wrote. Every path and file operation stays inside
  // the guard.
  function writeMark(sid: string, who: Who): void {
    if (!compacted.has(sid)) return;
    try {
      writeFileSync(markFile(who), String(now()));
      const stale = staleMarks.get(sid);
      if (stale === undefined || stale === markPath(who)) return;
      rmSync(stale, { force: true });
      staleMarks.delete(sid);
    } catch {}
  }
  // An undecided mark stays in memory (`unwritten`) and is persisted by the first accepted path
  // (a hook, an event, an execution start, a turn end or `setMark`). Every caller shares one write
  // per session, so the mark is written exactly once no matter how many accepted paths arrive. The
  // identity lookup here is not bounded by a caller's allowance: a caller only races its own wait,
  // so a hook that runs out of its budget cannot lose the mark, and a later accepted path never
  // repeats the write. Nothing is written after a dispose, and a failed write never rejects.
  function persistDeferredMark(sid: string, deadline?: number): Promise<void> {
    let write = markWrites.get(sid);
    if (!write) {
      if (!unwritten.has(sid)) return Promise.resolve();
      write = (async () => {
        try {
          const who = await identity(sid);
          if (disposed) return;
          // Another instance owns the session now: write nothing, and drop every mark it held.
          if (foreignNow(sid)) {
            unwritten.delete(sid);
            compacted.delete(sid);
            staleMarks.delete(sid);
            return;
          }
          writeMark(sid, who);
          unwritten.delete(sid);
        } finally {
          markWrites.delete(sid);
        }
      })().catch(() => {});
      markWrites.set(sid, write);
    }
    return waitFor(write, deadline).then(() => undefined);
  }
  async function setMark(sid: string): Promise<void> {
    compacted.add(sid);
    const o = await owns(sid, { retry: true });
    if (disposed) return;
    if (o === 'foreign') {
      compacted.delete(sid);
      unwritten.delete(sid);
      return;
    }
    if (o === 'undecided') {
      unwritten.add(sid);
      return;
    }
    // Own: persist through the one path, joining a deferred write that is already in flight.
    unwritten.add(sid);
    await persistDeferredMark(sid);
  }
  // `persistedOnly`: a mark set in this instance waits for the context hook. A mark left under an
  // earlier provisional identity is consumed and removed too, unless it is this same path. `gen` is
  // the identity generation the caller resolved: when the identity was corrected since, the mark is
  // left for the corrected identity's next accepted path instead of being consumed under the stale
  // one. A blocked mark store never throws and never skips a startup or a context flush: on any
  // error the in-memory answer stands.
  function takeMark(
    sid: string,
    who: Who,
    { persistedOnly = false, gen }: { persistedOnly?: boolean; gen?: number } = {},
  ): boolean {
    if (gen !== undefined && (identityGen.get(sid) ?? 0) !== gen) return false;
    if (persistedOnly && compacted.has(sid)) return false;
    const marked = compacted.delete(sid);
    try {
      const own = markPath(who);
      const stale = staleMarks.get(sid);
      let found = marked;
      if (existsSync(own)) {
        found = true;
        rmSync(own, { force: true });
      }
      if (stale !== undefined && stale !== own) {
        if (existsSync(stale)) {
          found = true;
          rmSync(stale, { force: true });
        }
        staleMarks.delete(sid);
      }
      return found;
    } catch {
      return marked;
    }
  }

  async function sessionStart(sid: string, who: Who, afterCompact: boolean): Promise<void> {
    const merged = await run(sid, { type: 'session.start', host: HOST, afterCompact }, who);
    if (!merged) return; // the session turned foreign during the dispatch: nothing is queued
    // A seed can land after `run`'s check and before this caller resumes: queue nothing for a
    // session another instance owns.
    if (foreignNow(sid)) return;
    const problems = Array.isArray(runtime.problems) ? runtime.problems : [];
    queueSystem(sid, merged.context, merged.notices, problems, capabilityNotice(HOST, handlers, capabilities));
  }

  // session.start runs once per session id, from the first accepted path: a hook that passed the
  // gate, an event whose ownership answer was already `own`, or a retry read that answered `own`. A
  // caller passes the real identity it resolved so the startup context reaches that caller's first
  // context hook; when it does not, the full walk decides. A caller-local fallback identity never
  // reaches here: it may dispatch its own handler but must not start a session or touch the
  // compaction mark. A dispose during the identity wait suppresses the dispatch.
  function ensureStarted(sid: string, who?: Who, gen?: number): Promise<void> {
    let p = started.get(sid);
    if (!p) {
      p = (async () => {
        // Read the generation before the identity wait for the same reason as `begin`: a correction
        // during the wait makes the awaited identity stale, and a late read would hide it.
        const at = gen ?? identityGen.get(sid) ?? 0;
        const resolved = who ?? (await identityWithin(sid));
        if (disposed || foreignNow(sid)) return;
        // A caller's identity generation is passed through so a corrected identity does not consume
        // the mark here.
        await sessionStart(sid, resolved, takeMark(sid, resolved, { persistedOnly: true, gen: at }));
      })().catch(() => {});
      started.set(sid, p);
    }
    return p;
  }

  // The single ownership gate (design D3): decide, resolve the real identity, then start, then return
  // it. A hook is rejected only as `foreign`; an event must be `own`. `null` means nothing is
  // dispatched, including when any wait outlasted a dispose (disposal is final) or when the session
  // turned foreign while an await ran (a seed or another event decided it). A hook's allowance bounds
  // its ownership and identity lookups only, never a startup dispatch or an identity that is already
  // settled. When the identity is still in flight at the deadline the caller gets a local
  // `{sessionId, agentId: 'main'}` fallback to dispatch its own handler only: no session start and no
  // compaction mark read/write happens with it.
  async function begin(sid: string, from: 'hook' | 'event'): Promise<Gate | null> {
    const deadline = from === 'hook' ? now() + LOOKUP_MS : undefined;
    const o = from === 'hook' ? await owns(sid, { deadline }) : await owns(sid, { retry: true });
    if (disposed || foreignNow(sid)) return null;
    if (from === 'hook' ? o === 'foreign' : o !== 'own') return null;
    // The generation is read when the wait starts, not when it ends: a correction that lands after
    // the walk returned a provisional identity but before this caller resumes bumps the counter, and
    // a later read would pair that stale identity with the fresh generation. A correction always
    // drops the cached identity, so an identity resolved after it is covered by the fresh generation.
    const gen = identityGen.get(sid) ?? 0;
    // A settled real identity is used even when the caller's remaining budget is zero.
    const settled = identityValues.get(sid);
    const known = settled ? { value: settled } : await waitFor(identity(sid), deadline);
    if (disposed || foreignNow(sid)) return null;
    if (!('value' in known)) return { who: { sessionId: sid, agentId: 'main' }, real: false };
    const who = known.value;
    await persistDeferredMark(sid, deadline);
    if (disposed || foreignNow(sid)) return null;
    // A real identity lets this caller start the session. Await it so the first context hook carries
    // the startup text; only the lookups above are bounded by the allowance.
    await ensureStarted(sid, who, gen);
    if (disposed || foreignNow(sid)) return null;
    return { who, real: true, gen };
  }

  // Detached turn ends: one in flight per session, a FIFO behind it, every entry runs.
  function enqueueTurnEnd(sid: string, received: Received): void {
    let slot = slots.get(sid);
    if (!slot) {
      slot = { busy: false, queue: [] };
      slots.set(sid, slot);
    }
    slot.queue.push({ generation: generations.get(sid) ?? 0, received });
    if (!slot.busy) detached(drain(sid, slot));
  }

  async function drain(sid: string, slot: Slot): Promise<void> {
    slot.busy = true;
    try {
      while (slot.queue.length && !disposed) {
        const entry = slot.queue.shift() as SlotEntry;
        try {
          await turnEnd(sid, entry, slot);
        } catch {}
      }
    } finally {
      slot.busy = false;
    }
  }

  async function turnEnd(sid: string, entry: SlotEntry, slot: Slot): Promise<void> {
    const gate = await begin(sid, 'event');
    if (!gate || disposed) return;
    // A session that turned foreign while `begin` awaited must not dispatch its turn end: no trace
    // line, no state write, no synthetic message.
    if (foreignNow(sid)) return;
    const who = gate.who;
    const event: EventPayload = { type: 'turn.end', host: HOST, background: background(sid) };
    // The run owns the post-dispatch ownership check: the session can also turn foreign while the
    // handler runs, and then its result is dropped with no trace line and no delivery at all.
    const merged = await run(sid, event, who, now(), entry.received); // the budget starts at dequeue
    if (!merged) return;
    // A newer session.execution.started supersedes this result: not delivered as a block, its
    // release is called, and its stale text may still be shown as a notice.
    const superseded = disposed || (generations.get(sid) ?? 0) !== entry.generation;
    if (superseded) {
      // A session that turned foreign after `run`'s check sends its stale notice to nobody: drop it
      // without release (accepted).
      if (foreignNow(sid)) return;
      // The newest superseded result is shown as a notice: only with no later turn end queued.
      const stale = typeof merged.stale === 'string' ? merged.stale : '';
      if (!disposed && slot.queue.length === 0 && stale) {
        const { sent } = await sendSynthetic(sid, stale, false);
        if (!sent) return; // foreign at the host call: drop without release, as for a block
      }
      await callBounded(merged.release);
      return;
    }
    const text = unique([merged.block, merged.context, merged.notices]).join(JOIN);
    if (!text) return;
    let resume = typeof merged.block === 'string';
    // The root's background is checked again just before delivery.
    if (resume && event.background === 0 && background(sid) > 0) resume = false;
    // Ownership is checked again immediately before the delivery, and once more inside the deferred
    // host call itself: a seed can land after `run`'s check and before the caller resumes.
    if (foreignNow(sid)) return;
    const { r, sent } = await sendSynthetic(sid, text, resume);
    if (!sent) return; // the session turned foreign at the host call: no ack and no release
    if ('value' in r && resume) {
      await callBounded(merged.ack);
      // A release-only block has no ack: settle discards its worker callback without releasing it.
      await callBounded(merged.settle);
    } else if ('error' in r || !resume) await callBounded(merged.release); // a timeout leaves the charge
  }

  async function compact(sid: string): Promise<void> {
    const gate = await begin(sid, 'event');
    if (!gate || disposed) return;
    if (foreignNow(sid)) return;
    const merged = await run(sid, { type: 'compact', host: HOST }, gate.who);
    if (!merged || disposed) return;
    // A seed can land after `run`'s check and before this caller resumes: queue nothing then.
    if (foreignNow(sid)) return;
    queueSystem(sid, merged.notices);
  }

  // Applied in arrival order, synchronously, before any await.
  function onEvent(ev: HostObject): void {
    const type = ev?.type;
    const data = ev?.data;
    const sid = data?.sessionID;
    if (!isId(sid)) return;
    if (type === 'session.created') {
      // A parent supplied by the stream wins over a miss-derived provisional identity, so the next
      // walk uses it; an already known parent is kept as before.
      supplyParent(sid, data.parentID);
      // D1 seed: the host publishes a session's folder at creation, before it sets up the folder's
      // instance. It replaces anything but a successful read and settles reads in flight, so waiters
      // wake with the folder and the host's later result is ignored.
      const folder = folderOf(data);
      const cur = records.get(sid);
      if (folder !== null && !(cur?.result && isRec(cur.result))) {
        const seed: Rec = { parentID: isId(data.parentID) ? data.parentID : null, directory: folder };
        cur?.settle(seed);
        rereads.get(sid)?.settle(seed);
        records.set(sid, settledEntry(seed));
        rereads.delete(sid);
        // The record is known now, so a miss at this session no longer decides any identity.
        resolveMiss(sid);
      }
    }
    switch (type) {
      case 'session.execution.started':
        generations.set(sid, (generations.get(sid) ?? 0) + 1);
        lifecycle.set(sid, 'running');
        break;
      case 'session.execution.succeeded':
        lifecycle.set(sid, 'idle');
        enqueueTurnEnd(sid, {
          receivedAt: now(),
          hostCreatedAt: typeof ev.created === 'number' ? ev.created : undefined,
        });
        break;
      case 'session.execution.failed':
      case 'session.execution.interrupted':
        lifecycle.set(sid, 'idle');
        break;
      case 'session.compaction.started':
        detached(compact(sid));
        break;
      case 'session.compaction.ended':
        detached(setMark(sid));
        break;
      default:
    }
    // Only the dispatching events own the session. `session.execution.started` retries a miss and is
    // the only retry point here; a turn end or compaction starts a session only when rule 0 or a
    // cached decision already answers `own`. Streamed events and `session.created` never start one,
    // so they never start a session record lookup.
    if (type === 'session.execution.started') {
      detached(
        owns(sid, { retry: true }).then(async (o) => {
          if (o !== 'own' || disposed) return;
          await persistDeferredMark(sid);
          if (!disposed) await ensureStarted(sid);
        }),
      );
    } else if (typeof type === 'string' && type !== 'session.created' && !STREAMED.test(type) && knownOwn(sid)) {
      detached(ensureStarted(sid));
    }
  }

  // A subagent launch result marks the child running only if none of its own events was seen.
  function noteLaunch(input: HostObject): void {
    if (input.tool !== 'subagent' || input.status !== 'completed') return;
    const meta = input.result?.metadata;
    if (!isId(meta?.sessionID) || meta.status !== 'running') return;
    if (isId(input.sessionID)) supplyParent(meta.sessionID, input.sessionID);
    if (!lifecycle.has(meta.sessionID)) lifecycle.set(meta.sessionID, 'running');
  }

  // Native paths are relative to the session's folder: the instance's own folder, or (on a
  // worktree-only host) the folder from the session's record, also via a known parent. `patch`
  // metadata keeps resolving against the repo root inside `toToolEvent`.
  const sessionFolder = (sid: string): string | null => {
    if (hostDir) return hostDir;
    for (const id of chain(sid)) {
      const rec = records.get(id)?.result;
      if (rec && isRec(rec) && rec.directory !== null) return rec.directory;
    }
    return null;
  };
  const toolEvent = (type: HarnessEvent, input: HostObject, sid: string): EventPayload => {
    const folder = sessionFolder(sid);
    return toToolEvent(type, input, repoRoot, folder ? prefixOf(folder) : '', folder ?? repoRoot);
  };

  const register = async (target: HostObject, name: string, fn: (input: HostObject) => Promise<void>) => {
    try {
      await target.hook(name, fn);
    } catch {}
  };

  await register(ctx.tool, 'execute.before', async (input) => {
    let deny: string | undefined;
    const sid = input?.sessionID;
    try {
      if (!isObject(input) || !isId(input.sessionID)) return;
      hooked.add(input.sessionID);
      if (disposed) return;
      const gate = await begin(input.sessionID, 'hook');
      if (!gate) return;
      const merged = await run(input.sessionID, toolEvent('tool.before', input, input.sessionID), gate.who);
      if (!merged) return; // foreign since the handler ran: no deny, no notice
      // A seed can land after `run`'s check and before this caller resumes.
      if (foreignNow(input.sessionID)) return;
      queueSystem(input.sessionID, merged.notices);
      // A dispose during the call does not open an armed tool.before: the deny still reaches the host.
      if (typeof merged.deny === 'string') deny = merged.deny;
    } catch {}
    // The deny itself is a visible effect: check ownership once more immediately before throwing.
    if (deny !== undefined && !foreignNow(sid)) throw new Error(deny);
  });

  await register(ctx.tool, 'execute.after', async (input) => {
    try {
      if (!isObject(input) || !isId(input.sessionID)) return;
      hooked.add(input.sessionID);
      noteLaunch(input);
      if (disposed) return;
      const gate = await begin(input.sessionID, 'hook');
      if (!gate) return;
      const merged = await run(input.sessionID, toolEvent('tool.after', input, input.sessionID), gate.who);
      if (!merged || disposed) return; // foreign since the handler ran: nothing is appended or queued
      // A seed can land after `run`'s check and before this caller resumes: nothing is appended.
      if (foreignNow(input.sessionID)) return;
      if (input.status === 'completed' && isObject(input.result)) {
        if (!Array.isArray(input.result.content)) input.result.content = [];
        for (const text of unique([merged.context, merged.notices])) input.result.content.push({ type: 'text', text });
      } else {
        // A failed call's content cannot be appended: notices go to `system` at the next context
        // call, and context is reported as not delivered.
        const lost =
          typeof merged.context === 'string'
            ? `hook-runtime: the context from tool.after of the failed ${input.tool} call was not delivered.`
            : null;
        queueSystem(input.sessionID, merged.notices, lost);
      }
    } catch {}
  });

  await register(ctx.session, 'prompt', async (input) => {
    try {
      if (!isId(input?.sessionID)) return;
      hooked.add(input.sessionID);
      if (disposed) return;
      const gate = await begin(input.sessionID, 'hook');
      if (!gate) return;
      const text = input.prompt?.text ?? input.prompt;
      const merged = await run(
        input.sessionID,
        { type: 'prompt', host: HOST, prompt: typeof text === 'string' ? text : '' },
        gate.who,
      );
      if (!merged) return; // foreign since the handler ran: no text is queued
      // A seed can land after `run`'s check and before this caller resumes.
      if (foreignNow(input.sessionID)) return;
      queueSystem(input.sessionID, merged.context, merged.notices);
    } catch {}
  });

  await register(ctx.session, 'context', async (input) => {
    try {
      if (!isObject(input) || !isId(input.sessionID)) return;
      const sid = input.sessionID;
      hooked.add(sid);
      if (disposed) return;
      const gate = await begin(sid, 'hook');
      if (!gate) return;
      // A caller-local fallback identity never touches the mark: the next call with a real identity
      // delivers the compaction exactly once. The identity generation stops this call from consuming
      // the mark under an identity that was corrected after the gate resolved it.
      if (gate.real && takeMark(sid, gate.who, { gen: gate.gen })) await sessionStart(sid, gate.who, true);
      // Pending text belongs to the session's owner: a seed that made it foreign drops it instead.
      if (foreignNow(sid)) return;
      flush(sid, input);
    } catch {}
  });

  const controller = new AbortController();
  detached(
    (async () => {
      for await (const ev of ctx.event.subscribe({ signal: controller.signal })) {
        if (disposed) break;
        try {
          onEvent(ev);
        } catch {}
      }
    })(),
  );

  // Stops dispatching and returns within 1 s. The supervisor keeps killing the running events'
  // process groups in the background and releases their gate locks only once the groups are gone.
  return async function dispose() {
    if (disposed) return;
    disposed = true;
    controller.abort();
    const closing = Promise.allSettled(handlers.map((h: HostObject) => Promise.resolve().then(() => h.close?.())));
    await within(() => closing, DISPOSE_MS);
  };
}
