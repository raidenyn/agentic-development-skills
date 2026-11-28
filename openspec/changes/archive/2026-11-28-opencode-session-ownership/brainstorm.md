## Design Summary

Issue #74: one `opencode serve` process hosts several projects and worktrees. OpenCode runs `setup()` of a copy of the hook-runtime plugin per session folder, and every instance's event stream sees the sessions of **all** folders (Task 1 showed tool and prompt hooks are routed per folder; the event stream is not). `setup()` fixes `repoRoot` once from `ctx.location.directory`, and no hook checks that the triggering session belongs to it. An instance rooted in project B therefore runs B's handlers (B's verify command, cwd in B), writes B's `.git/agent-harness` state under A's session id, and blocks A's turn with B's failure.

Fix: each plugin instance serves only the sessions it owns. A session is owned when the folder OpenCode records for it (`location.directory` on the record `ctx.session.get` returns, the same lookup the parentID walk already makes, or on `session.created`) is the folder OpenCode set this instance up for. Sessions of other projects get no dispatch, no state, no trace and no message from this instance; the instance of their folder serves them.

The user asked for triage and a fix in one pass, so the calls below are mine and are stated as such.

## Alternatives Considered

### Alternative A: Ownership filter per instance (chosen)
- **Approach**: Look up the session's `directory` once per session id (cached, bounded at 2 s, shared with the parentID walk) and drop every hook and event of a session whose folder is not the folder OpenCode set this instance up for.
- **Pros**: Small, local to `opencode-adapter.mts`; each instance keeps its own handlers, config and revision, which is exactly what per-worktree plugin copies are for; no change to the handler interface or to the verify gate.
- **Cons**: One extra condition on every entry point; a cached lookup per session; relies on the host returning `directory`.
- **Why chosen**: Removes the bug at its source with the least moving parts, and matches the Claude Code rule that a checkout is served by its own copy of the runtime.

### Alternative B: One instance routes to a runtime per session directory
- **Approach**: The first instance creates a runtime per session directory on demand (load that checkout's handlers and config) and every other instance stays quiet.
- **Pros**: Works even for a session whose project has no plugin loaded.
- **Cons**: Runs project A's handlers from project B's copy of the runtime (two revisions mixed, the reason Claude Code hands off to the checkout's own `claude.mjs`); needs a cross-instance election in a shared process; much larger change.
- **Why not chosen**: Mixing revisions and coordinating instances is a bigger risk than the bug. 

### Alternative C: One OpenCode server per project in T3
- **Approach**: Restore the one-project-per-server assumption outside this repo.
- **Pros**: No code change here.
- **Cons**: Not in this repo's control; any user running `opencode serve` over several projects stays exposed.
- **Why not chosen**: The plugin must be correct on the host as it is.

## Agreed Approach

Alternative A. Ownership rule (design D2 has the exact rules):
1. A record without a folder: own (the host cannot tell; fail open, cached).
2. A lookup error or timeout: own if one of the session's hooks reached this instance (the host routes hooks per folder), else its stream events are skipped (undecided) and the next turn end, compaction or execution start reads again. Tool and prompt hooks are never skipped for a slow lookup.
3. The session's folder resolves to the instance's folder (resolved strings, no real-path compare): own. Anything else is foreign.

Revised after review round 1: rules 1 and 2 were one "unknown → own, retry" rule, which made a host without the field call `get` on every hook and let a timeout bring the bug back.

Revised after review round 1 of the folder rule: the fail-open state machine became hook evidence, a miss is retried only at dispatching events, and a hook no longer shares its start with an event that may reject it.

Revised after Task 1 (host facts, `apply.md`): the rule compared the session's folder with the checkout root (with a git top-level check for subfolders), and a process-wide leader election (former D6) kept one of several live copies of a checkout serving. Task 1 showed that OpenCode sets up one copy per session folder and routes hooks to it, so the folder rule covers both projects and several copies of one checkout, without git calls or shared state.

## Key Decisions

- The filter sits at every entry point (`execute.before`, `execute.after`, `session.prompt`, `session.context`, and the dispatching parts of the event handler: session start, turn end, compaction). Synchronous bookkeeping in `onEvent` (generations, lifecycle, parents) stays as is, so the ordering guarantees do not change.
- One cached session-record lookup serves both the parentID walk and ownership, so a single-project server makes no extra `session.get` calls.
- A child session with a known parent takes its root's decision (a subagent works in its parent's directory); one with an unknown parent is judged by its own record.
- Several live copies of one checkout (the issue log shows one worktree loaded four times) are in scope, at the user's request. Task 1 showed they are copies for different folders of the checkout, so the folder rule gives each session to one of them. The earlier leader election on `globalThis` was dropped: it needed a switch window that could serve an event twice or not at all, and it only helped for two live copies of the same folder, which Task 1 did not show (a reload disposes first).
- `tool.json` of `hook-runtime` goes 0.2.1 → 0.2.2; `verify-gate` is untouched.
- Out of scope: changing the `process.cwd()` fallback in `findRepoRoot` (an instance without a host folder keeps serving every session, as today); T3's server topology.

## Open Questions

None left from Task 1 (`apply.md`). Not probed: whether OpenCode evicts idle instances (design D5 covers it as the lazy case).
