## Context

`src/hook-runtime/lib/opencode-adapter.mts` builds a V2 plugin. `setup(ctx)` resolves `repoRoot` once (`findRepoRoot`: git top level of `ctx.location.directory` / `ctx.directory` / `ctx.worktree`, else `process.cwd()`), loads that checkout's handlers and `.agents/harness.json`, then registers `execute.before`, `execute.after`, `session.prompt`, `session.context` and an event-stream loop. None of them checks the session.

Task 1 probed OpenCode 2.4.1 on one `opencode serve` hosting two projects, a linked worktree, subfolders and a symlinked path of one project (`apply.md`):

- OpenCode sets up one plugin instance per **session folder** (`ctx.location.directory`), lazily, at the first request for that folder, all in one process and one JavaScript realm. A checkout used from a subfolder gets a second live instance of the same checkout's plugin; the first is not disposed. A symlinked path is resolved first and gets no instance of its own.
- All four hooks (`execute.before`, `execute.after`, `session.prompt`, `session.context`) of a session reach only the instance of the session's stored folder, also when the session is continued from another folder.
- The event stream is not routed: every instance receives every session's events, including `session.execution.succeeded`. So every instance runs `turn.end` (and `session.start` and compaction) for every session on the server (issue #74): project B's verify command blocks a session of project A and writes its ledger under B's `.git`, and a checkout used from two folders runs verify twice per turn end.
- The session record (`ctx.session.get`) has the folder at `location.directory`, the same string as the owning instance's `ctx.location.directory`; `session.created` carries it too. Any instance can read any session's record. A subagent has its parent's folder and its hooks reach the parent's instance.

`ctx.session.get({sessionID})` is already called by the parentID walk (`walk`, bounded at `LOOKUP_MS` = 2 s); the result's `parentID` is cached in `parents`.

## Goals / Non-Goals

**Goals:**
- A plugin instance dispatches no handler, writes no state or trace, and sends no synthetic message or system text for a session whose folder is not the instance's own folder.
- A session is still served by the instance OpenCode set up for its folder, with that checkout's handlers, config and state.
- A checkout used from several folders on one server runs a session's turn end once.
- A single-folder server behaves as today, with no extra `session.get` calls and no extra waits.

**Non-Goals:**
- Serving a session whose folder has no plugin loaded (Alternative B in `brainstorm.md`).
- Changing `findRepoRoot`, the handler interface, or the verify gate.
- Changing how T3 starts OpenCode servers.

## Decisions

### D1. One cached session record for walk and ownership

Replace the per-step `ctx.session.get` in `walk` with `record(sid)`: a `Map<string, Promise<Rec | Miss>>` where `Rec = { parentID: string | null, directory: string | null }` and `Miss = { error: unknown } | { timedOut: true }` (the `within` result shapes). `directory` is the record's `location.directory` if it is a string, else a top-level string `directory`, else `null`. A `get` that resolves to a non-object counts as a folderless `Rec` (own), as today's walk treats it as a root; only a throw or the timeout is a miss. One read per session id is in flight at a time. Each entry is `{ promise, result?, settle }`: `promise` is made with `new Promise` and its resolver kept as `settle` (first call wins, sets `result`), so the host read and a seed can both settle it; `result` is unset while the read is in flight.

- **A miss stays cached** until a retry read succeeds. `record(sid)` returns the entry in `records` (the first read, or the last settled result). `reread(sid)` (called only by the retry points of D2; with no entry yet it is `record(sid)`) starts a retry read in a separate `rereads` map, or joins the one in flight there, and moves its result into `records` when it settles. So a hook, `walk` and `identity` never wait on a retry read: after the first read they always get a settled result at once. `walk` treats a miss as a root, as today.
- **Seed.** `onEvent` takes `session.created`: when the data has a string `location.directory` (or `directory`), it stores a resolved `Rec` with that folder and `data.parentID`, replacing any entry that is not already a successful read (absent, in flight or a miss). It settles the replaced in-flight entry, and any retry read in flight, with the seed, so callers waiting on them (and pending `owns` calls) wake at once with the seed; the host read's later result is ignored. So an instance that saw a session's creation decides it with no further `get` once the seed is applied (a hook that arrived before the stream delivered `session.created` may already have started one read, which the seed then settles); an instance set up after the creation (the lazy case Task 1 showed) reads the record once, as the walk does today.

### D2. Ownership rule

`hostDir` is the first non-empty string of `ctx.location.directory`, `ctx.directory`; it is `null` when neither is a string, even if `findRepoRoot` still finds `repoRoot` from `ctx.worktree` or `process.cwd()`. `ctx.worktree` is the checkout root, not the session folder, so using it would make every subfolder session foreign and drop its hooks, denies included; without a session folder the instance serves every session, as today. `same(d)` is `resolve(d) === resolve(hostDir)`. Real paths are not compared: OpenCode resolves a symlinked path before it picks the instance (Task 1), so two spellings of one real folder never both have an instance, and a real-path match could only make two instances serve one session.

`hooked: Set<string>` holds every session id one of whose hooks reached this instance (added synchronously when the hook is called). Task 1 showed OpenCode calls a session's hooks only on the instance of its stored folder, so a hook is evidence that the session is this instance's.

`owns(sid): Promise<'own' | 'foreign' | 'undecided'>`, in order:

0. No `hostDir`: `own`, as today. No lookup.
1. A cached decision (from a `Rec`, rule 3): that decision.
2. A child for which `records` already holds a settled `Rec` with a folder (a seed or an earlier read; no read is started for this check) is decided by rule 3. Otherwise, a child whose parent is known (`parents`, from `session.created`, `noteLaunch` or the walk) takes its root's answer and makes no lookup of its own. Every walk of `parents` (this rule, rule 4's chain and `knownOwn`) goes through one helper, `chain(sid)`, bounded by a visited set and `MAX_DEPTH`; on a cycle or the cap, the session is decided on its own record. A child's answer is never cached for the child, so a root decided later carries its children with it.
3. The record (seed or read) is a `Rec`: no folder → `own` (the host cannot tell us); `same(directory)` → `own`; otherwise `foreign` (another project, a linked worktree, a nested checkout, or another folder of the same checkout that OpenCode serves with its own instance). Cached.
4. The record is a miss: `own` when `hooked` has the session or any session on its known parent chain (a subagent's hooks reach its parent's instance), else `undecided`. Neither is cached, so a later successful read decides. Rule 4 is evaluated after the read settles, and, when the cached record is a settled miss, a caller checks it synchronously before joining a pending `owns` call (while the first read is in flight it joins, since that read may return a foreign `Rec`), so a session hooked meanwhile is answered `own` at once. For a child under rule 2 whose root answers `undecided`, this rule applies to the child's own evidence too.

**Retry points.** Only the dispatching stream events retry a miss: `session.execution.started`, `session.execution.succeeded` (the turn end), `session.compaction.started` and `session.compaction.ended` call `owns(sid, { retry: true })`, which calls `reread(sid)` (for a child decided by its root under rule 2: the root's `reread`) when the cached record is a miss and rule 4 would not already answer `own` (for a rule-2 child whose root's record is a settled miss, rule 4 is checked on the child's own chain, the child and its ancestors, before the root is asked with `retry`) (a hooked session, or one with a hooked parent chain, is not retried: its answer cannot change to anything the event needs). Only the event that asked for the retry waits on it. Other events (the many `session.step.*`, `session.text.*` and `session.tool.*` events) and hooks never start a read after a miss. So a failing host costs at most one `get` per dispatching event per instance, and a hanging one at most one 2 s wait per dispatching event, never one per streamed token.

Why the exact folder rather than the checkout: OpenCode itself routes a session's hooks to the instance of the session's folder, and it sets up that instance before the session's first request. Comparing folders applies the host's routing to the event stream. Comparing checkouts would let the instance of `A` and the instance of `A/sub` both serve a session in `A/sub` (both have `repoRoot` A), which is the double run.

Why hook evidence rather than failing open: a session's turn end always follows its `session.prompt` hook in the same instance, so an instance that cannot read a record still serves every session that is really its own, and never serves a session that only reached it through the fanned-out stream. The earlier fail-open state machine (serve while no folder was seen, re-read in the background) let a fresh instance serve foreign sessions whenever its first reads failed.

### D3. Where the filter applies

- `begin(sid, from)` with `from` = `'hook'` or `'event'` is the single gate. It decides acceptance first, then starts the session, then returns its identity:
  - From a hook: the caller has added `sid` to `hooked` synchronously. `begin` awaits `record(sid)` (one shared read, no retry; the same read `walk` makes today) and rejects only when `owns` is `foreign`. A slow lookup therefore costs a hook the one wait it costs today, and never a deny or a prompt context.
  - From an event (`turnEnd`, `compact`): accepted only when `owns(sid, { retry: true })` is `own`. An `undecided` event is skipped.
  - Accepted: `await ensureStarted(sid)`, then `return identity(sid)`.
  - When `disposed` is set after `begin`'s await, it returns `null` (nothing is dispatched); the `session.execution.started` path checks `disposed` in its `.then` before `ensureStarted`. A retry read can outlast dispose.
- `ensureStarted(sid): Promise<void>` runs `session.start` once per session id, as today (the `started` map, unconditional once called; errors swallowed). Only accepted callers call it, so it carries no ownership logic and a hook never inherits an event's rejection. `onEvent` starts a session in two places only: at `session.execution.started` it calls `detached(owns(sid, { retry: true }).then((o) => o === 'own' && ensureStarted(sid)))` (the retry point of D2), and at any other event it calls `detached(ensureStarted(sid))` only when `owns` already answers `own` from a cached decision or rule 0 (`knownOwn`, synchronous, no read; `hooked` alone does not count, so an event never starts a session a hook has not accepted yet). Otherwise the first accepted `begin` starts the session. `onEvent` applies a `session.created` seed before this check, but `knownOwn` reads only cached decisions, so a root seeded own starts at its `session.execution.started` or first hook, not at `session.created`; that delay is harmless, since nothing is dispatched in between. `session.start` still runs before the handlers of the event that started it, because `begin` awaits it.
- Every caller of `begin` returns early on `null`: `execute.before` (no deny), `execute.after` (after `noteLaunch`, which is plain bookkeeping), `session.prompt`, `session.context` (no `takeMark`, no `flush`), `turnEnd` (the queue entry is dropped, so `run` and `writeTrace` are never reached), `compact`.
- `setMark(sid)` keeps today's synchronous `compacted.add`, then awaits `owns(sid, { retry: true })`. `own`: write the mark file, as today. `foreign`: `compacted.delete(sid)` (the first cached `foreign` also clears the session's `pending` and `unwritten` entries). `undecided`: keep the in-memory mark and write nothing; the next accepted `begin` for the session writes the mark file if `compacted` still has it (it removes the session from the pending-write set synchronously before any await and checks `compacted` again right before writing, as `setMark` does today, so two concurrent `begin` calls write once and never after `takeMark` removed the mark), so the mark survives a reload from then on, and the session's next `context` hook takes it as today. Whenever `owns` first decides a session `foreign`, it also deletes any in-memory mark and `pending` texts for it.
- `onEvent` keeps its synchronous updates (`parents`, `generations`, `lifecycle`, and the D1 seed) for every session, so arrival order and supersession stay exact; only the detached work is gated. `enqueueTurnEnd` still queues.
- Tool paths: a relative `input.path` / `input.filePath` of the native `edit` and `write` tools is relative to the session folder (`hostDir`, per the comment at `toToolEvent`). At setup the adapter computes `subPrefix = relative(real(repoRoot), real(hostDir))` once (real paths, so a symlinked prefix such as macOS `/var` vs `/private/var` cannot break it; `resolve` when `realpathSync` throws; empty when `hostDir` is the root or absent, or when the result is absolute or starts with `..`), and `toToolEvent` joins a relative path onto `subPrefix` before its usual repo-relative check; absolute paths are handled as today. A session in `A/sub` editing `x.ts` reports `sub/x.ts`. The skill-file check of the native `read` tool (`skillFromPath`, from main) resolves a relative path against `hostDir` (else `repoRoot`) for the same reason, so a `read` of `../skills/x/SKILL.md` from `A/sub` still carries `skill: "x"`. `patch` metadata paths keep resolving against `repoRoot`, as today: Task 1 did not probe a patch from a subfolder session, so their base is unknown and today's behaviour is kept.
- Code compiles with the repo's `tsc` target (`es2023`): no `Promise.withResolvers`.

On a single-folder server a root session costs at most the one `get` it costs today (none when its `session.created` was seen), and no wait the walk does not already make. A child with a known parent costs nothing.

### D4. Tests and docs

- `tests/agent-harness/helpers.mjs`: `fakeOpencodeServer` (one session table, one `emit` fanned out to every subscribed ctx's stream, as the host does; hooks are per ctx; each ctx registers its subscriber inside `subscribe()`), on which `fakeOpencodeCtx` is rebuilt. New fake records use the host shape (existing folderless records stay unchanged) `{ id, location: { directory }, parentID? }`. The server counts started and settled `get` calls so tests can wait on a settled read.
- `tests/agent-harness/opencode-adapter.test.mjs`: foreign session gets nothing; folder rules; seed; hook evidence; retry points; hook waits; compaction mark; tool paths; `session.get` counts.
- `tests/agent-harness/verify-hosts.test.mjs`: the cross-project regression (two repos, B failing) and the two-folder regression (A's plugin at `a.dir` and at `a.dir/sub`, a session in `a.dir/sub`, one verify run).
- `skills/agent-harness-hook-runtime/SKILL.md`: Host behaviour bullet for OpenCode; `repoRoot` line for OpenCode.

### D5. Host facts (Task 1, done)

Recorded in `apply.md`. The ones this design rests on: one instance per session folder; all four hooks routed to the instance of the session's stored folder; events fanned out to all; the folder at `location.directory` in both the record and `session.created`; symlinked paths resolved before an instance is picked; cross-project reads succeed; a subagent shares its parent's folder; a reload disposes the old instance before the new `setup`. Not probed: whether OpenCode evicts idle instances (a session whose instance was evicted and set up again behaves like the lazy case: no seed, one read, hook evidence from its next prompt).

### D6. Several copies of one checkout

The issue log shows one worktree's plugin set up four times on one server. Task 1 shows two ways this happens: OpenCode sets up an instance per session folder, so a checkout used from several folders (T3 reopening a worktree from a subfolder, a session started in `src/`) has several live instances, all receiving every event; and a reload (for example `harness:update` rewriting the plugin files) disposes the old instance and sets up a new one. The issue's timestamps fit either. D2's folder rule gives each session to exactly one live instance in both cases, so one turn end runs verify once. No coordination between instances is needed.

The shared-store leader election of the earlier draft is dropped: it only helped for two live instances of the *same* folder, which Task 1 did not show, at the cost of a switch window that could serve an event twice or not at all.

## Risks / Trade-offs

- [A lookup that fails or times out for a session that never sent a hook to this instance] → its stream events are skipped (`undecided`) until a retry point reads the record. Such a session is almost always another folder's; one of this instance's own would have sent its `prompt` first.
- [A host whose `get` always fails] → sessions are served by hook evidence only: every turn end that follows a prompt in this instance runs; a turn end of a session whose prompt went to an earlier, reloaded instance is skipped until its next prompt. Each dispatching event retries once.
- [Two live instances of the same folder] (for example the plugin listed twice in the config chain) → both serve, as today. Not seen in Task 1.
- [A session that changes folder after its record was cached] → it keeps its first decision. OpenCode's `worktree.resolved` event has a `previous` field, but Task 1 saw no session move; a continued session kept its stored folder.
- [A host that starts routing a session's hooks to an instance of another folder] → that instance drops them as foreign, silently (a foreign session gets no trace). Task 1 is the check to repeat on a new OpenCode version.
- [A session in a subfolder of a checkout] → served by the instance OpenCode set up for that subfolder, which loads the same checkout's handlers and state; the root's instance no longer serves it.
- [A submodule or nested clone] → served by its own folder's instance, which loads whatever runtime that checkout has; the outer checkout's instance no longer serves it. Same as the Claude Code entry; documented in SKILL.md.
- [An `undecided` compaction followed by a reload before the session is accepted] → the in-memory mark is lost, so that one re-delivery after compaction does not happen. Because the skipped `compact` and that `afterCompact` `session.start` are the only bumps of the hooked-rules ledger (`src/hooked-rules/handler.mts:108-115`), rules already delivered in that session are also not re-delivered after that compaction. Accepted.
- [Checkouts on one server still running 0.2.1] → their instances keep serving every session, whatever this checkout runs. The fix is complete only when every checkout on the server runs 0.2.2.
- [`patch` metadata paths from a subfolder session] → still resolved against `repoRoot`. If OpenCode gives them relative to the session folder, the changed-files list of such a patch is wrong, as it is today. Not probed; a follow-up probe can settle it.
- [Sessions are tracked in maps by every instance] → same as today; only the bookkeeping maps and one seeded record per session, no work.

## Migration Plan

Bump `src/hook-runtime/tool.json` to 0.2.2 and run `pnpm run harness:update`. OpenCode reloads a plugin when its files change (Task 1) and loads the new one at its next start otherwise. The fix takes full effect on a server only once every checkout it hosts runs 0.2.2: an instance of 0.2.1 still serves every session, including those of other checkouts. Rollback: revert the version.
