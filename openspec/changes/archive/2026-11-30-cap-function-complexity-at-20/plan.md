# Cap Function Complexity at 20 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No function over cognitive complexity 20 or 80 lines, with `biome.json` enforcing it and behaviour unchanged.

**Architecture:** Extract oversized functions along responsibilities; shared closure state becomes typed environment objects. The OpenCode adapter's `setup` is split into sibling modules that each own their state.

**Tech Stack:** Strict erasable TypeScript (`.mts`), Node test runner, Biome 2.6.6, pnpm.

**Spec:** `openspec/changes/cap-function-complexity-at-20/specs/code-quality-checks/spec.md`, with `design.md` beside it.

## Global Constraints

- Limits: complexity 15 general, overrides at most 20; length 80, no override.
- Every function created here is at most 15 and 80 lines.
- No behaviour change: same exports and signatures, output, message text, exit codes, order of writes, locks and releases.
- Async ordering: an extracted helper is `async` only when it holds an `await` that was already there, and its caller awaits it directly at the old spot (the one extra hop when it returns is accepted only there). A pure pass-through stays synchronous and returns the promise. A promise passed to `waitFor`, `within` or `Promise.race` is the same promise as today (`identity(sid)`, `owns(...)`, `record(sid)`), never an `async` wrapper of it. A check next to an effect stays in the same synchronous block. A value read before an await is still read before it.
- A variable that a callback changes or a `catch` reads becomes a field of one mutable record created before the `try`; never copy it into a local read later.
- No new `biome.json` override entry, for new modules included. A function moved to a new module is already at most 15 when it lands there, or the edit check fails.
- Comments move with the code they explain.
- Existing tests are not edited. No `biome-ignore`. No override is raised.
- Never hand-edit `skills/*/assets/` or `.agents/harness/`. Types go in `*.types.mts` or inside a type.
- Bump each tool's `version` once; run `pnpm run harness:update` only after that tool's tests pass.
- Conventional Commits (`refactor:` / `test:` / `chore:`).

## Review Focus

- An OpenCode session turns foreign (a `session.created` seed) while a dispatch or lookup is awaited: no deny, notice, trace, state write or synthetic message.
- A hook with a spent lookup budget still gets an already settled identity and does not start a session on the fallback identity.
- A handler times out or crashes after `failClosed`: the call is still denied.
- A superseded or failed turn end releases (not acks) its block; a delivery timeout leaves the charge.
- A lost or taken-over session or ledger lock writes nothing and a failing gate still denies.

Existing tests are expected to pin these. In Task 1, for each line name the test that does; where none does, write it against the old code before touching the owning function.

## Per-function cycle

Used by every refactor step below:

1. `node --disable-warning=ExperimentalWarning --test --experimental-test-coverage <the file's tests>` (unit tests also need `--import ./tests/support/unit-preload.mts`); read coverage for the `skills/*/assets/**/*.mjs` paths too, which many integration tests run. Add a characterization test for each uncovered branch in the function and see it pass on the old code.
2. Refactor into the listed functions.
3. Set the file's override in `biome.json` to its worst remaining score, or delete the entry if that is 15 or less. Find the score with the entry deleted: `node_modules/.bin/biome lint <file>`.
4. For a file under `src/`, `pnpm run build` first (integration tests import the built assets). Then `node_modules/.bin/biome check <file> biome.json && pnpm run typecheck && pnpm run test:unit`, then the integration tests named by the task. Expected: all pass.
5. Commit the source, `biome.json` and the rebuilt assets.

Helper names below are the intended decomposition; adjust one if the code asks for it, not the limits.

---

## Task 1: Baseline

**Files:** Modify: `openspec/changes/cap-function-complexity-at-20/design.md` (only if measurements moved)

- [ ] **Step 1:** `pnpm install --frozen-lockfile && pip install -r requirements-dev.txt && pnpm run check` — expected: pass.
- [ ] **Step 2:** Copy `biome.json` to the scratchpad, delete `overrides`, run `node_modules/.bin/biome lint src scripts tests`, restore. Expected: the functions in the design table.
- [ ] **Step 3:** Run both suites with `--experimental-test-coverage`; record uncovered branches per target function, and the test behind each Review Focus line.
- [ ] **Step 4:** Run `node tests/integrations/bench/no-change.mts` and keep the numbers in the scratchpad.

## Task 2: Scripts and test support

**Files:** Modify: `scripts/build.mts`, `scripts/verify.mts`, `scripts/project-ready.mts`, `tests/support/opencode.mts`, `biome.json`. Tests: `tests/integrations/scripts/{build,verify}.test.mts`, `scripts/{build,verify,project-ready}.test.mts`, `tests/support/opencode.test.mts`.

- [ ] **Step 1:** `planBuild` → `checkToolFolders(srcDir, manifest)`, `toolSources(root, tool, entry): Map<string, string>`, `emitTool(...)` that fills the plan and calls `checkSpecifiers`.
- [ ] **Step 2:** `run` → `spawnCheck(argv, quiet)`, `replayOutput(result): string` (returns the captured text, handles the newline rules), `failureReason(result): string`.
- [ ] **Step 3:** Write the failing test in `scripts/project-ready.test.mts` for `applyDecisions(items, options: { dryRun: boolean; log: (line: string) => void; update: (item: Item, status: string) => void }): number`: with one item `decide` changes and one it does not, returns 1, logs one `set` line, calls `update` once; with `dryRun`, logs `would set` and never calls `update`.
- [ ] **Step 4:** Implement `applyDecisions` and `processProject(owner, number, dryRun): boolean` (false when Backlog or Ready is missing); `main` keeps the env checks and exit codes. If `GH_TOKEN` is available, compare `--dry-run` output before and after.
- [ ] **Step 5:** `fakeOpencodeServer` → module-level `fakeSubscription(subscribers, signal)` and `fakeLookup(...)`; return shape unchanged.
- [ ] **Step 6:** Apply the per-function cycle and commit once per file: `refactor: simplify <function>`.

## Task 3: hooked-rules

**Files:** Modify: `src/hooked-rules/tool.json` (0.4.1), `handler.mts`, `lib/{rules,stops-config,deliver,pointers,ledger}.mts`, `biome.json`; Create if needed: `src/hooked-rules/handler.types.mts`. Tests: `src/hooked-rules/**/*.test.mts`, `tests/integrations/hooked-rules/`.

**Interfaces:** `createHookedRulesHandler` keeps its options and return value.

- [ ] **Step 1:** Bump the version; commit with the first refactor.
- [ ] **Step 2:** First add a characterization test: a frontmatter with a tab error and no closing line reports the tab error. `split` → `frontmatterStart(lines)`, then `parseFrontmatter(lines, start): { values, close }`, one pass with a per-line helper over a `{ blockKey, block }` record that throws "missing its closing" only after the loop (finding the closing line first would change which error wins); rebuild `body` and `originalBody` from `close`. `stopsConfig` → one validator per key, each appending to `errors` in the current order.
- [ ] **Step 3:** `gate` and `momentMatches` → one matcher per trigger kind and one result builder per outcome; `applyBlock` → find the block, then replace or append; `acquireLedgerLock` → one attempt, stale takeover, retry loop.
- [ ] **Step 4:** `createHookedRulesHandler` → module-level `deliver(env, ...)`, `gatedCommand(env, ...)`, `stop(env, ...)` (with `releaseStop(env, session, id, lock)`), `report(env, ...)`, where `env = { load, useSession, ledgerHooks }`; the factory keeps the event switch in `handleEvent(env, event, ctx)`.
- [ ] **Step 5:** Apply the per-function cycle per file; then `pnpm run build`, the hooked-rules integration tests, `pnpm run harness:update`, `node .agents/harness/hooked-rules/cli.mjs check`; commit.

## Task 4: verify-gate and shared

**Files:** Modify: `src/verify-gate/tool.json` (0.3.1), `src/hook-runtime/tool.json` (0.4.1, because `install.mts` ships in it), `src/verify-gate/{handler,lib/gate,lib/run}.mts`, `src/shared/lib/install.mts`, `biome.json`. Tests: `src/verify-gate/**/*.test.mts`, `src/shared/lib/install.test.mts`, `tests/integrations/verify-gate/`, `tests/integrations/hook-runtime/install-cli.test.mts`.

**Interfaces:** `createVerifyHandler`, `runGate`, `runCommand`, `claudeTimeoutIssues` keep their signatures.

- [ ] **Step 1:** `listTaskFiles` walk → module-level `walkPattern(walk: { root, segs, out }, dir, i, rel)` with `addIfFile`, `walkGlobstar`, `walkSegment`.
- [ ] **Step 2:** `afterTool` → `taskTickResult(...)`, `editResult(...)`, `editTargets(event, cfg)`; keep every `trace` call and its value.
- [ ] **Step 3:** `runGate`, `runCommand`, `claudeTimeoutIssues` → extract per phase; `claudeTimeoutIssues` reads one settings file, so split it per event with an `ownHooks(list, command)` helper. `runGate` keeps lock acquisition and release in one function.
- [ ] **Step 4:** Apply the per-function cycle per file; then `pnpm run build && pnpm run test:tools` (all three tools; only the vendored test may fail), `pnpm run harness:update`, each installed tool's `check`; commit.

## Task 5: hook-runtime adapters, supervisor, runtime, Claude entry

**Files:** Modify: `src/hook-runtime/claude.mts`, `lib/{claude-adapter,supervisor,runtime}.mts`, `biome.json`; Create if needed: `lib/runtime.types.mts`. Tests: `src/hook-runtime/**/*.test.mts`, `tests/integrations/hook-runtime/`.

**Interfaces:** `toEvent`, `createRuntime`, `loadHandlers`, `resolveCommand`, `main` keep their signatures.

- [ ] **Step 1:** `toEvent` → `payloadIdentity(payload)` and one filler per event type (`toolFields`, `promptFields`, `sessionFields`, `turnEndFields`).
- [ ] **Step 2:** `onMessage` → `onResult`, `onCallbackDone`, `onHandlerSignal` (trace, fail-closed), `onKill`; the switch only dispatches and returns what it returns today. `resolveCommand` → `argumentError`, `candidatePaths`, `probe`.
- [ ] **Step 3:** `createRuntime` → module-level `runProof(env, name, ctx)`, `runHandler(env, handler, event, opts)`, `dispatch(env, event, opts)`, with `env = { repoRoot, host, sorted, problems, now, clock, budgetMs }`. `run.open = false` and `t.clear()` stay in the same synchronous block right after the `Promise.race` await, inside `awaitHandler`. `open`, `traced` and `armed` go in one `run` record that `ctx.trace`, `ctx.failClosed` and the code after the race all read; `ctx.proof` still sees the finished `ctx`. `runHandler` → `handlerContext`, `failResult`, `awaitHandler`, `timedOutResult`. `dispatch` → `loadConfig`, `collect(acc, outcome)`, `mergeResult(acc)`.
- [ ] **Step 4:** The deny path of the `catch` in `main` is already pinned by `main catch returns the armed deny` in `tests/integrations/hook-runtime/failure.test.mts`. Before changing `main`, add its release counterpart there and see it pass on the old code: `env` is a `Proxy` over a plain copy whose `get` throws for `AGENT_HARNESS_TRACE` only (`writeTrace` reads it outside its `try`), a `Stop` handler returns `{ block: 'B', release }`, and `release` writes a marker. Assert the marker exists, the output is the `hook-runtime` failure notice, and there is no block. In the refactor, the trace write and its `settledAt: now()` read stay after `merged` is assigned, so both tests keep reaching the `catch`.
- [ ] **Step 5:** The `try` keeps `return await delegateToWorktree(...)` and `await dispatchEvent(...)`: a bare returned promise would skip the `catch`, which holds the release, armed-deny and notice paths. `main` keeps `merged`, `type` and `orphaned` in one record created before the `try`, assigned as soon as each value exists, and keeps `start = now()` as the first `now()` call. `main` → `hostDeadlines`, `delegateToWorktree`, `skipUnsubscribed`, `dispatchEvent`, `toMainResult`, `failureResult`; `slot`, `delegate` and the orphaned-handler cleanup behave as now. `configuredTimeout` → `settingsTimeouts(file, name, fallback)`.
- [ ] **Step 6:** Apply the per-function cycle, one commit per file; then `pnpm run build && pnpm run test:tools` (only the vendored test may fail), `pnpm run harness:update`, `node .agents/harness/hook-runtime/cli.mjs check`; commit.

## Task 6: OpenCode adapter

**Files:** Modify: `src/hook-runtime/lib/opencode-adapter.mts`, `biome.json`; Create: `lib/opencode-{event,state,records,identity,marks,dispatch,hooks}.mts` (and `opencode.types.mts`). Tests: `tests/integrations/hook-runtime/{opencode-adapter,opencode-process,capability-handler,cli-runtime}.test.mts`, `tests/integrations/verify-gate/{verify-hosts,verify-handler}.test.mts`, `tests/integrations/bench/no-change.mts` (after `pnpm run build`; these import the built adapter).

**Interfaces — Produces.** Build order, each module importing only earlier ones: event, state, records, identity, marks, dispatch, hooks. `host` is the fixed environment `{ ctx, repoRoot, hostDir, runtime, handlers, handlersLoadedAt, capabilities, deadlines, setTimer, clearTimer, now }`. `state = createState()` holds all of `identities`, `identityValues`, `identityGen`, `provisional`, `parents`, `lifecycle`, `generations`, `slots`, `started`, `pending`, `compacted`, `hooked`, `owned`, `pendingOwns`, `unwritten`, `markWrites`, `staleMarks`, `records`, `rereads`, `prefixes` and the flag `disposed`. Every module reads and writes it directly and synchronously; none keeps its own copy.

| Factory | Functions |
|---|---|
| `opencode-state.mts` (plain functions of `(host, state)`) | `supplyParent`, `resolveMiss`, `forgetIdentity`, `dropForeign` (the three deletes in `decide`), `markPath`, `markFile` |
| `createRecords(host, state)` | `within`, `waitFor`, `record`, `recordWithin`, `rereadWithin`, `seed` (the `session.created` branch of `onEvent`), `chain`, `knownRoot`, `folderOf`, `sessionFolder` |
| `createIdentity(host, state, records)` | `owns`, `knownOwn`, `foreignNow`, `identity`, `identityWithin` |
| `createMarks(host, state, records, identity)` | `persistDeferredMark`, `setMark`, `takeMark` |
| `createDispatch(host, state, records, identity, marks)` | `begin`, `run`, `sessionStart`, `ensureStarted`, `enqueueTurnEnd`, `compact`, `queueSystem`, `flush` |
| `createHooks(host, state, records, identity, marks, dispatch)` | `register()`, `onEvent` |

Homes of the rest: pure helpers and constants (`isId`, `isObject`, `unique`, `errText`, `LOOKUP_MS`, `CALLBACK_MS`, `JOIN`, `STREAMED`, `MAX_DEPTH`, `HOST`, tool kinds) in event; `isRec`, `detached`, `callBounded` in records beside `within`; `sendSynthetic`, `background`, `drain`, `turnEnd` in dispatch; `noteLaunch`, `toolEvent`, `prefixOf`, `real` in hooks.

`setup` keeps the `AbortController`, the event subscribe loop (calling `hooks.onEvent`) and `dispose`. `register()` awaits the four hooks in today's order, and the subscription starts after it.

Behaviour lives in module-level functions; a factory only binds them and stays within 80 lines. A function a later module turns out to need is added to its owner's row, never imported backwards.

Public exports of `opencode-adapter.mts` stay: `HOST`, `PLUGIN_ID`, `DISPOSE_MS`, `PluginOptions`, `createOpencodePlugin`, and re-exported `toToolEvent`, `eventDeadlines`; `HOST` is defined in `opencode-event.mts` and re-exported, since the new modules use it.

- [ ] **Step 1:** Create `opencode-event.mts` with `toToolEvent` already split into `editPaths` and `addSkill`. Cycle, commit.
- [ ] **Step 2:** Extract state, then records, then identity. `decideOwn` → `childDecision`, `ownRecordDecision`; `walk` → `parentOf`. `waitFor`'s two branches become two functions with the same settle-once order. Cycle, commit after each module.
- [ ] **Step 3:** Extract marks, then dispatch. `begin` → `gateOwnership`, `resolveIdentity`; `turnEnd` → `deliverSuperseded`, `deliverCurrent`, each keeping its `foreignNow` checks next to the send; `takeMark` (17 today) → `removeMarks(own, stale)`. Cycle, commit after each.
- [ ] **Step 4:** Extract hooks. `onEvent` → `seedSession`, `applyLifecycle`, `startIfOwn`; `execute.after` → `appendResult`; both tool hooks (`execute.before` is 18 today) share a synchronous guard, with no added await. `setup` is composition, the subscribe loop and `dispose`. Delete the length override. Cycle, commit.
- [ ] **Step 5:** Read `git diff 3386c96 -- src/hook-runtime/lib` next to the old adapter, path by path, against Global Constraints and Review Focus.
- [ ] **Step 6:** `pnpm run build && pnpm run test:tools` (the vendored test fails until the next step; nothing else may), `pnpm run harness:update`, `node .agents/harness/hook-runtime/cli.mjs check`; commit.

## Task 7: Close out

**Files:** Modify: `biome.json`, `AGENTS.md`.

- [ ] **Step 1:** Check every `overrides` entry: complexity only, 16 to 20, equal to the file's worst score. `grep -rn "biome-ignore.*noExcessive" src scripts tests` — expected: nothing.
- [ ] **Step 2:** In `AGENTS.md`, extend the override sentence: "an override is at most 20, and there is no length override".
- [ ] **Step 3:** `python3 scripts/skills.py validate && claude plugin validate . && python3 -m unittest discover -s scripts -p 'test_*.py' && pnpm run check`, then each installed tool's `check` and `node .agents/harness/verify-gate/cli.mjs run`. Expected: all pass.
- [ ] **Step 4:** Rerun the no-change benchmark and report the difference from Task 1.
- [ ] **Step 5:** Commit: `refactor: cap function complexity at 20`.
