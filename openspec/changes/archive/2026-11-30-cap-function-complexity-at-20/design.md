## Context

See `brainstorm.md` for the measurements and the user's choices. The code to change is mostly the
shipped harness tools, whose installed copy under `.agents/harness/` runs the hooks of the agent that
edits them. `pnpm run check` includes `tests/integrations/build/vendored.test.mts`, which compares the
installed copy with the built assets.

Functions over a limit at `3386c96` (C = complexity, L = lines):

| File | Functions |
|---|---|
| `src/hook-runtime/lib/opencode-adapter.mts` | `setup` L864; `decideOwn` C45; `turnEnd` C40; `toToolEvent` C27; `begin` C26; `execute.after` hook C26; `onEvent` C24; `walk` C23 |
| `src/hook-runtime/lib/runtime.mts` | `dispatch` C69; `runHandler` C27; `createRuntime` L203 |
| `src/hook-runtime/claude.mts` | `main` C52 L127; `configuredTimeout` C35 |
| `src/hook-runtime/lib/claude-adapter.mts` | `toEvent` C45 |
| `src/hook-runtime/lib/supervisor.mts` | `onMessage` C44; `resolveCommand` C22 |
| `src/hooked-rules/handler.mts` | `createHookedRulesHandler` L201 |
| `src/hooked-rules/lib/rules.mts` | `split` C46 |
| `src/hooked-rules/lib/deliver.mts` | `gate` C28; `momentMatches` C22 |
| `src/hooked-rules/lib/stops-config.mts` | `stopsConfig` C26 |
| `src/hooked-rules/lib/ledger.mts` | `acquireLedgerLock` C25 |
| `src/hooked-rules/lib/pointers.mts` | `applyBlock` C23 |
| `src/verify-gate/handler.mts` | `walk` (in `listTaskFiles`) C38; `afterTool` C36 |
| `src/verify-gate/lib/gate.mts` | `runGate` C21 |
| `src/verify-gate/lib/run.mts` | `runCommand` C21 |
| `src/shared/lib/install.mts` | `claudeTimeoutIssues` C29 |
| `scripts/build.mts` | `planBuild` C32 |
| `scripts/project-ready.mts` | `main` C22 |
| `scripts/verify.mts` | `run` C21 |
| `tests/support/opencode.mts` | `fakeOpencodeServer` L81 |

## Goals / Non-Goals

**Goals:**

- No function over complexity 20 or 80 lines, enforced by `biome.json`.
- Identical behaviour of the tools and scripts.

**Non-Goals:**

- Lowering the general limits, or clearing the remaining overrides of 16 to 20.
- Fixing bugs found on the way (report them instead), or changing any message text.
- A file length limit.

## Decisions

### Extract along responsibilities

Each oversized function is split into named functions that each do one thing: parse, decide, perform.
A branch chain on a type (`toEvent`, `onMessage`, `onEvent`) becomes one handler per case behind a
lookup or a short dispatch. Nested loops (`listTaskFiles`, `configuredTimeout`) become a function per
level. Every function this change creates is at most 15 and 80 lines, so a file keeps an override only
for an untouched function of 16 to 20.

### Shared closure state becomes a typed object

`createRuntime`, `createHookedRulesHandler` and `setup` hold long functions only because their inner
functions close over shared values. Those values move into a typed environment object passed to
module-level functions (or to factories of at most 80 lines). Types go in a `*.types.mts` file or
inside a type, as the repository's Node rules require.

### The OpenCode adapter is split by responsibility

`setup` holds about twenty maps and sets and five concerns. It becomes a thin composition over new
sibling modules in `src/hook-runtime/lib/`. The concerns share and clear each other's maps (a foreign
decision drops pending text and marks; a parent learned by a re-read drops a provisional identity), so
the state lives in one object and the modules hold behaviour:

| Module (each may import only those above it) | Holds |
|---|---|
| `opencode-event.mts` | `toToolEvent`, `repoRelative`, `eventDeadlines`, tool kinds, shared pure helpers and constants |
| `opencode-state.mts` | `createState()`: every map and set plus `disposed`; the state-only operations used across modules (`supplyParent`, `resolveMiss`, `forgetIdentity`, `dropForeign`, the mark paths) |
| `opencode-records.mts` | bounded waits, session record read, re-read and seed, the parent chain |
| `opencode-identity.mts` | ownership rules 0-4, the identity walk |
| `opencode-marks.mts` | compaction marks: write, defer, take |
| `opencode-dispatch.mts` | pending text, run and trace, session start, the gate, turn end queue, compaction |
| `opencode-hooks.mts` | the four host hooks and the per-event handler `onEvent` |

`opencode-adapter.mts` keeps `createOpencodePlugin`, `HOST`, `PLUGIN_ID`, `DISPOSE_MS`, `setup` (with the event subscribe loop and `dispose`) and
re-exports `toToolEvent` and `eventDeadlines`, so importers do not change. The module names may be
adjusted where the real dependencies ask for it; a cycle between them is not allowed. No new module,
here or elsewhere, gets a `biome.json` override. The new modules
are used by `hook-runtime` only, so they stay out of `src/shared/`.

This is not the "split a file to shorten it" that the repository rule forbids: the function limit
forces `setup` apart, and the modules follow the state each part owns.

### Async ordering is part of the behaviour

The adapter, runtime, supervisor and hooked-rules handler depend on microtask order: an ownership
check immediately before a host call, a settled promise winning at a zero budget, a generation read
before an await. Rules for every extraction:

- An extracted helper is `async` only when it holds an `await` that was already there, and its caller
  awaits it directly at the old spot; the one extra microtask when it returns is accepted only there.
  A helper that only passes a promise on is synchronous and returns that promise. A promise passed to
  `waitFor`, `within` or `Promise.race` stays the same promise, never an `async` wrapper of it.
- A check that sits immediately before an effect stays in the same synchronous block as the effect.
- A value read before an await is still read before it.
- Order of writes, locks and releases stays.
- A variable that a callback changes, or that a `catch` reads, becomes a field of one mutable record
  created before the `try`, and is never copied into a local that is read later. This covers `open`,
  `armed` and `traced` in `runHandler`, `merged`, `type` and `orphaned` in `claude.mts` `main`, and
  `disposed` in the adapter.
- Comments that explain these constraints move with the code they explain.

### Tests are the safety net, and gaps are filled first

Existing tests are not edited, except where a test reaches into something that moves (none is expected,
because exports stay). Before a function is refactored, a coverage run
(`node --experimental-test-coverage`) shows whether its branches run; an uncovered branch gets a
characterization test that passes on the old code. Many integration tests run the built
`skills/*/assets/**/*.mjs` or child processes, so coverage is read for the asset paths too. Two tests pin
the `catch` of `claude.mts` `main`. The existing `main catch returns the armed deny` covers a deny
already merged before a later throw. A new one covers the release of a merged turn-end block (only a
`turn.end` block carries a release); it makes the throw with an `env` whose `AGENT_HARNESS_TRACE` read
fails. The trace write and its `now()` read therefore stay after the merge. `scripts/project-ready.mts` `main` has no test and
talks to GitHub: its per-item decision loop moves into a function that takes the update call as a
parameter, and is unit tested.

### Rollout order and the live hooks

Order: scripts and test support, then `hooked-rules`, `verify-gate`, `src/shared`, and `hook-runtime`
last, with the OpenCode adapter at the end. Per tool: bump `version` once, refactor file by file with
its tests, lower that file's override in the same commit, and run `pnpm run harness:update` only after
the tool's tests pass, so a broken refactor does not replace the hooks of the running session. The
edit check rewrites `skills/*/assets/` on each edit under `src/`; the installed copy changes only with
`harness:update`.

`src/shared/lib/install.mts` ships in all three tools and runs when the live hooks load, so its change
bumps `hook-runtime` too and runs all three tools' tests before `harness:update`. From the first `src/`
edit of a tool until its `harness:update`, the vendored test fails, so `pnpm run check` and the
turn-end verify block; nothing is pushed in between.

`AGENTS.md` and `.agents/hooked-rules/repo-function-size.md` stay true as written; the `AGENTS.md`
sentence on overrides gains the ceiling of 20.

## Risks / Trade-offs

- [A reordered microtask changes OpenCode adapter behaviour that no test pins] → The ordering rules
  above, the adapter last in its own commits, and a review of that diff against the old code path by
  path.
- [A broken installed copy breaks this repository's hooks mid-change] → `harness:update` only after
  tests pass; `git checkout -- .agents/harness` restores the last good copy.
- [Large diff, hard to review] → One commit per file or file group, no unrelated edits.
- [A new module is missing from a tool's installed copy] → The build, the vendored test and the smoke
  test import every shipped module.
- [Threading state makes code more verbose] → Accepted; keep environment objects small and local to
  their module.

## Migration Plan

One pull request. Consumers receive the new copies by running the tool's `update`; state files,
configuration and lock format do not change. Rollback is a revert followed by `pnpm run harness:update`
with a bumped version.

## Open Questions

None.
