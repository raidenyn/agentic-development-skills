Planning: detailed

# Split the rule engine and give planning and execution a contract: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (Execution is `direct`, see `brainstorm.md` › Work decisions). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `modules/crossings.json` and every `misplaced` list are empty, because each guard lives in the module that owns it behind a plug-in contract, and `planning` and `execution` meet only at `contracts/board-tasks/`.

**Architecture:** First the present handler is refactored in place, so that it drives its two guards through the plug-in contract; the existing tests prove that nothing changed. Then the framework moves to the module `rule-engine`, a loader finds installed plug-in tools through `lock.json`, and the guards move out one by one. Then the skills follow the tools. Part B adds the contract, moves the milestone steps from `task-run` to the planning skills, and makes the conductor start the skill that a board item names.

**Tech Stack:** Node 26 running `.mts` directly (shipped tools run on Node 24.0.0), `node:test`, Biome, pnpm, GitHub Actions, git.

**Spec:** `openspec/changes/split-rule-engine-and-module-contracts/`: `proposal.md`, `design.md` (D1 to D16), `specs/*/spec.md`, `tasks.md`. Task numbers are those of `tasks.md`; tick its checkbox when a task's last step passes. A step that names a requirement means that its scenarios are the test cases.

## Global Constraints

- Shipped tools are strict erasable TypeScript under `modules/<module>/src/<tool>/` and `modules/<module>/api/`, with Node built-ins only. Type-only declarations go in `*.types.mts`.
- Never write under `.agents/harness/` or `dist/`, and never change `.agents/harness.json`. The paths `.agents/harness/hooked-rules/…` in `scripts/verify.mts`, `scripts/affected.mts` and `.github/workflows/validate.yml` name the installed release and stay.
- One `version` per tool for the whole pull request: `rule-engine` 0.1.0, `hooked-rules` 0.18.0, `superspec-guards` 0.1.0, `conductor-guards` 0.1.0, `commits` 0.2.0. No other tool changes; the tool `conductor` has no `tool.json`.
- No word of a deny, a stop line or a failure text changes, except a leading tool name (`hooked-rules:` becomes the tool that now says it). No check, guide paragraph or command is dropped by a move.
- Biome fails a function over cognitive complexity 15 or 80 lines. An override in `biome.json` follows its file with the same or a lower value; none is added.
- Move files with `git mv` in a commit that changes little else, so that git shows a rename.
- Unit tests start no outside program, read nothing under `dist/` and assert on no wall-clock time. Run them with `node scripts/unit-tests.mts <files>`. Integration tests: `node scripts/build.mts`, then `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test <files>`.
- A test that imports private code of two modules, or loads the tools of modules its own does not use, lives in `tests/unit/` or `tests/integrations/`.
- A manifest change is followed by `node scripts/modules.mts map`. `modules/crossings.json` and `misplaced` only shrink, and a stale entry fails `check:modules`: delete an entry in the task that resolves it.
- The event contract is not touched. If `contract:check` asks for an acknowledgement, stop and find out why; do not acknowledge.
- `README.md` and `AGENTS.md` say what and why, with no counts and no tool versions. The root `AGENTS.md` has a line cap.
- `pnpm run check` passes at the end of every task. Commit after each task with the message given, a Conventional Commit with the co-author line. The pull request title is `refactor!: split the rule engine from its rules and part planning from execution`.
- Run `pnpm install --frozen-lockfile` once before the first task. Add no dependency.

## Review Focus

- A repository that updates one tool and not the others: a `hooked-rules` 0.18 without the engine or with its old settings must refuse and change nothing, never open a gate silently. Pinned in tasks 2.2 and 3.2.
- A session that is open while its tools are updated: a session file or ledger in the old folder is not read and breaks nothing. Pinned in task 2.1.
- A damaged plug-in beside a healthy one: the healthy one still denies and blocks, and the report names the other. Pinned in tasks 1.2 and 2.2.
- A pull request that installs or repairs the head-review check, and one from a fork: the job reads the head's tree and runs nothing from it. Pinned in task 2.5.
- A board item whose second line is almost a run line (trailing space, upper case, two skills, CRLF): it is held with a notice, or read right for CRLF, and never starts another skill. Pinned in task 4.3.

---

### Task 1.1: The `plugin` key in the build

**Files:**
- Modify: `scripts/build.mts` (`readTools`, `ToolPlan`)
- Test: `scripts/build.test.mts`

**Interfaces:**
- Produces: `ToolPlan.plugin: boolean`, true when the tool's `tool.json` has a valid `plugin` key.

- [ ] **Step 1: Write the failing tests** with the fixture helpers of that file: `"plugin": 1` gives `plugin: true`; no key gives `false`; `"plugin": 0`, `1.5`, `"1"` and `true` each throw `BuildError` naming the tool; `"plugin": 1` with `"handler": true` throws `BuildError` naming the tool; with `tolerant` the invalid tool is skipped, as other invalid tools are.
- [ ] **Step 2: Run** `node scripts/unit-tests.mts scripts/build.test.mts`. Expected: the new tests fail.
- [ ] **Step 3: Implement**, run again (pass), and check that `node scripts/build.mts` twice ends with `build: 0 file(s) written or removed`.
- [ ] **Step 4: Commit** `feat(build): accept a plug-in tool`.

### Task 1.2: The handler drives its guards through the contract

The hardest task: behavior stays the same while the shape changes. Everything stays inside `modules/hooked-rules/src/hooked-rules/`. Read design D3, D4 and D5 and the requirements "Order of guards, gates and delivery", "Stops of plug-ins" and "Session data of plug-ins" first.

**Files:**
- Create: `lib/plugin.types.mts` (the code block of design D3, verbatim), `lib/plugin-set.mts`, `lib/plugin-calls.mts`, `lib/builtin.mts`, `plugins/conductor-guards.mts`, `plugins/superspec-guards.mts`, `plugins/superspec-state.{mts,types.mts}`
- Modify: `handler.mts`, `handler.types.mts`, `lib/session.{mts,types.mts}`, `lib/children-state.{mts,types.mts}`, `lib/children-close.mts`, `lib/foreground.mts`, `lib/head-review-proof.mts`, `lib/deliver.mts`, `modules/hooked-rules/module.json` (delete the `misplaced` entries whose marker leaves its file; a stale one fails `check:modules`)
- Test: `lib/plugin-set.test.mts`, `lib/plugin-calls.test.mts`, `tests/support/plugin-context.mts` with its test (create), every present test that builds the handler or reads the session file, `modules/onboarding/tests/integration/reminder.test.mts` when an export it loads from the built `lib/deliver.mjs` or `lib/stops.mjs` moves

**Interfaces** (later tasks move these files and keep the names):
- `lib/plugin-set.mts`:
  - `interface LoadedPlugin { tool: string; rules: { name: string; text: string }[]; plugin: RulePlugin | null }`, `interface PluginSet { plugins: LoadedPlugin[]; issues: RuleIssue[] }` (in `lib/plugin-set.types.mts`)
  - `offers(set: PluginSet): { stops: Map<string, { tool: string; stop: Stop<any> }>; proofs: Map<string, { tool: string; proof: Proof<any> }>; issues: RuleIssue[] }`; a name two plug-ins offer is in neither map and gives one issue with both tools.
- `lib/plugin-calls.mts`: `guardBefore`, `guardAfter`, `guardClose`, `guardUndo`, each `(calls: GuardCall[], event: EventPayload)`, with `interface GuardCall { tool: string; guard: Guard<any>; ctx: PluginContext<any> }`. `guardBefore` returns `{ deny } | null` and does the `undo` and `denied` calls of design D4. A hook that throws is no answer; `undo`, `denied` and `close` failures are dropped.
- `lib/session.mts`: `interface SessionFile { version: 1; stops: { stop: string; key: string; id: string }[]; plugins: Record<string, unknown> }`; `readSession`, `writeSession`, `withSession`, `sessionDir`, `SESSION_LOST` keep their signatures with `SessionFile` in place of `SessionState`; `readSlot<S>(part: SessionPart<S>, file: SessionFile, tool: string): { state: S; broken: boolean }`; `slotOf<S>(…): SessionSlot<S>` builds the slot a `PluginContext` carries.
- `plugins/superspec-state.types.mts`: `interface GuardState { changes: string[]; applied: boolean; children?: ChildEntry[]; known?: KnownChild[]; ended?: EndedChild[] }`. `recordSession` and the parse of these lists move to `superspec-state.mts` as `recordGuardState` and `parseGuardState`; the functions of `children-close.mts` and `children-state.mts` take a `GuardState`.
- `plugins/conductor-guards.mts`: `createConductorGuards(options?: { runner?: Runner; clock?: Clock }): RulePlugin`; `plugins/superspec-guards.mts`: `createSuperspecGuards(): RulePlugin<GuardState>`. Both files export the plug-in with no options as `default`.
- `tests/support/plugin-context.mts`: `pluginContext<S>(options: { part: SessionPart<S>; state?: S; clock?: Clock; stops?: { on: string[]; listed: string[] }; lost?: boolean } & Partial<PluginContext<S>>): { ctx: PluginContext<S>; state(): S; writes(): number }`. Its slot is in memory, queues its updates, runs `fn` with `owned` false and then rejects or resolves null as design D3 says when `lost` is true. A plug-in's unit tests use it, so that they need no private code of the engine.
- `lib/builtin.mts`: `BUILTIN: PluginSet` with the tools `conductor-guards` and `superspec-guards`, `rules: []`.
- `createHookedRulesHandler({ loadRules, withSession, ledgerHooks, clock, plugins })`: `plugins?: PluginSet`, default `BUILTIN`. The option `runner` goes; a test that used it passes a set with `createConductorGuards({ runner })`.

- [ ] **Step 1: Write the failing tests** with fake plug-ins that log their calls to an array:
  - `plugin-set.test.mts`: two owners of a stop name and of a proof name, as `offers` says; a third name of the same plug-ins stays offered.
  - `plugin-calls.test.mts`: with tools `a`, `b`, `c` where `b` denies, the log is `a.before, b.before, a.undo, c.denied` and the deny is `b`'s; when `a.before` throws, `b` still decides; `guardAfter` calls each guard also for `ok: false`, and joins two notices with one blank line; `guardClose` goes on after a throw.
  - `handler.test.mts`: a gate that denies calls `undo` on every guard; a prompt, a turn end and a session start call `close` first, `compact` calls nothing; a plug-in's proof is called once for two rules that require it, with one `GatedSegment` per applying segment of either rule, and `ctx.proof` is not called for its name; a pending proof with `timedOut` gives that text at the cutoff; the second stop of two still blocks when the first has a record; one release removes both records; a `peek` that throws rejects the turn end; a stop that is on and that no rule lists is not peeked.
  - `session.test.mts`: a slot that `parse` refuses reads as `empty()`, and the next locked write replaces it and keeps the other slots and `stops`; the slot of an unknown tool survives a write; a file with a bad `stops` entry is replaced whole; the newest 40 records of one stop are kept while another stop's records stay.
  - `handler.test.mts`, locks, with the injected `lock`: no change takes none; a change of the ledger alone asks only for the ledger lock and delivers when the session lock is held elsewhere; a changed slot takes session, then ledger; a lost session lock rejects.
- [ ] **Step 2: Run** them. Expected: fail.
- [ ] **Step 3: Implement the types, the session file and the calls.** `SessionSlot.update` maps `fn(slot, owned)` onto `withSession`; its three results are those design D3 lists. In `deliver`, replace `recordSession` by a loop over the plug-ins' `session.record`; a slot counts as changed when `record` returns another object, and a broken slot is repaired only by a write that some change causes.
- [ ] **Step 4: Make the two plug-ins.**
  - `conductor-guards`: `guard.before` is `foregroundDeny(event, ctx)` with `ctx.stopOn('conductor-phase-open')` in place of the `stops` argument; `guard.after` is `claimRun`, on a successful shell call of the main context with a session and `ctx.stopListed('conductor-phase-open')`; the stop `conductor-phase-open` reads the mark in `peek` (null for no mark, a hand-off, or a run owned elsewhere) and gives in `next` the key `<launchKey>\0<phase>` and the line `CONDUCTOR_LINE`; the proof `head-review` calls `resolveHeadReview` with the segments and the cutoff it is given, and its `timedOut` is today's text.
  - `superspec-guards`: `guard` maps `before`, `after`, `close`, `undo` to `childBefore`, `childAfter`, `childClose`, `childUndo` and `denied` to `applyFinished`; `undo` keeps today's condition (a string `callId` and a shell command with a child segment); the stop `superspec-finalize-pending` peeks `applied`, and `next` gives the first pending change whose key `<change>\0<iteration>\0<verify>` is not in `seen`, with the line `STOP_LINE(change)`.
  - Neither imports `handler.mts`, `lib/session.mts`, `lib/ledger.mts`, `lib/rules.mts` or `lib/deliver.mts`: only `plugin.types.mts`, and what design D7 puts into `api/` (`mask`, `clock.types`, the layout helpers, `promptSkill`). Move the constants and helpers they need out of `deliver.mts` and `stops.mts` now, into `lib/git-layout.mts` and `lib/prompt.mts`.
- [ ] **Step 5: Adapt the present tests.** Allowed changes:
  - Import paths; `createHookedRulesHandler({ plugins })` for `runner`; the session file's shape where a test writes or reads it (`stops[].change` becomes the key and `stop`, `runStops` becomes records of `conductor-phase-open`, the rest is under `plugins['superspec-guards']`).
  - The call shape of a plug-in's own functions: `children-state.test.mts`, `foreground.test.mts` and the change-set cases of `session.test.mts` build their context with `pluginContext`; `selector.test.mts` passes gate, masked and original text itself, and its cases about `segmentSpans` and `headReviewSegments` move to a test of `deliver.mts`. A case that needs the real lock file or two dispatches at once goes to a test that drives the handler.
  - One behavior changes on purpose: a defect inside one plug-in's slot (a bad change list, a bad child list) no longer makes the whole file corrupt. The slot reads as empty, the rest is kept, and the next write that some change causes replaces the slot; an event that records nothing repairs nothing. The cases of `session.test.mts` on a malformed change set and on bad child lists are rewritten to that. A bad stop record still makes the file corrupt, for either stop.

  No other expected deny, block, context, notice or lock count may change. If one does, the refactoring is wrong.
- [ ] **Step 6: Run** `node scripts/unit-tests.mts "modules/hooked-rules/**/*.test.mts"`, then `pnpm run check`. Expected: pass. Set the version of `hooked-rules` to 0.18.0.
- [ ] **Step 7: Commit** `refactor(hooked-rules): drive the guards through a plug-in contract`.

### Task 2.1: The module `rule-engine`

**Files:**
- Create: `modules/rule-engine/{module.json,AGENTS.md,CLAUDE.md}`
- Move: everything in `modules/hooked-rules/src/hooked-rules/` to `modules/rule-engine/src/rule-engine/`, except what goes to `modules/rule-engine/api/lib/`: `mask.{mts,types.mts,test.mts}`, `clock.types.mts`, `git-layout.mts`, `prompt.mts`, `plugin.types.mts`; `modules/hooked-rules/tests/integration/*` to `modules/rule-engine/tests/integration/`; `tests/integrations/hooked-rules/` to `tests/integrations/rule-engine/`
- Modify: `modules/{hooked-rules,superspec-guards,execution,commits,onboarding}/module.json`, `scripts/build.mts`, `scripts/affected.mts`, `scripts/modules/map.mts` (`MODULE_ORDER`: `rule-engine` after `verify-gate`), `biome.json`, `package.json` (`test:tools`), root `AGENTS.md`, `tests/support/{assets,source-tool}.mts`, `tests/unit/shipped-rules.test.mts`, and each test that names the old paths or installs the built tool (`modules/onboarding/tests/integration/reminder.test.mts` gets the engine and its section; the texts of `superspec-setup` follow in 3.4, so until then the test sets the tool's name itself)
- Test: `scripts/{build,affected}.test.mts`, `scripts/modules/{map,structure}.test.mts`

**Interfaces:**
- Produces: the tool `rule-engine` with `tool.json` `{ "name": "rule-engine", "version": "0.1.0", "handler": true, "tools": ["shell", "skill", "other"] }`; `createRuleEngineHandler` (the renamed factory, handler name `rule-engine`); `ASSETS.ruleEngine`; `sourceTool('verify-gate' | 'rule-engine')`; the settings section `rule-engine`; state in `<git common dir>/agent-harness/rule-engine/sessions/`.
- Manifests after this task: `rule-engine` as design D1 (`uses: ["hook-runtime"]`, `offers.api` the files above, extension point `plugins`, specs `hooked-rules-delivery` and `rule-plugin-contract`, `copy` with its own `api/` files and the four of `hooked-rules` today); `hooked-rules` with `uses: ["rule-engine", "hook-runtime"]`, `tools: {}`, no extension point, specs `["generic-rule-set"]`, `misplaced: []`; in `superspec-guards`, `execution` and `commits`, `rule-engine` in place of `hooked-rules`; `onboarding` adds `rule-engine`.

Between this task and 2.2, the build collects every module's rules into `rule-engine`: `scripts/build.mts` names `rule-engine` where it named `hooked-rules`.

- [ ] **Step 1: Write or change the tests:** `map` prints the new order; the build puts a rule into `rule-engine` and refuses one of a module that does not reach it; the planner selects `modules/rule-engine/src/rule-engine/lib/ledger.test.mts` for a change of `ledger.mts`, and the tests that use `source-tool.mts` for a change of the engine's `handler.mts`. A new case in `session.test.mts`: with a session file under `agent-harness/hooked-rules/sessions/`, the engine starts empty in its own folder and leaves the old file as it is. Expected: fail.
- [ ] **Step 2: Move** the files with `git mv`, fix the imports, and commit as `refactor(rule-engine): move the rules framework into its own module` once the type check passes. If the verify hook blocks in between, go on with step 3 and commit both together.
- [ ] **Step 3: Rename** in texts: the CLI's `TOOL`, `FIX`, usage and messages, the handler's name, manual and reports. These stay: the folder `.agents/hooked-rules/`, the two pointer markers, the heading, and the words "hooked-rules block" in the messages about that block.
- [ ] **Step 4: Update** the scripts, `biome.json`, `test:tools` (`modules/rule-engine/tests/integration/**` and `tests/integrations/rule-engine/**` in place of the old globs) and the root `AGENTS.md` list. Run `node scripts/modules.mts map`.
- [ ] **Step 5: Run** `pnpm run check`, `node .agents/harness/instruction-files/cli.mjs lint` and `git status --short .agents/harness .agents/harness.json` (prints nothing). Expected: pass.
- [ ] **Step 6: Commit** `refactor(rule-engine)!: deliver rules from the rule-engine tool`.

### Task 2.2: Installed plug-ins

**Files:**
- Create: `modules/rule-engine/src/rule-engine/lib/plugins.{mts,test.mts}`, `modules/rule-engine/api/lib/plugin-cli.{mts,types.mts,test.mts}`, `modules/{hooked-rules/src/hooked-rules,superspec-guards/src/superspec-guards,execution/src/conductor-guards}/{tool.json,cli.mts}`, `modules/rule-engine/tests/integration/plugins.test.mts`, `tests/integrations/rule-engine/install.test.mts`
- Modify: `modules/commits/src/commits/tool.json`, `modules/*/module.json` of the four, `scripts/build.mts` (`collectRules`, `outputSources`), `scripts/affected.mts` (`ruleTests`), the engine's `handler.mts`, `cli.mts`, `lib/{rules,stops-config}.mts`, `tests/support/assets.mts` (`hookedRules`, `superspecGuards`, `conductorGuards`), and the tests that switch a stop or a shipped rule on in a built copy, which now install its plug-in tool too, `modules/onboarding/tests/integration/reminder.test.mts` among them
- Test: also `scripts/{build,affected}.test.mts`, `lib/{rules,stops-config}.test.mts`, `tests/unit/shipped-rules.test.mts`

**Interfaces:**
- `loadPlugins(harnessDir: string, repoRoot: string): Promise<PluginSet>`, as design D2. No `lock.json` in `harnessDir` is an empty set without an issue; an unreadable one is one issue. The handler loads the set at its first event and keeps the promise; until 2.4 `withBuiltin(set: PluginSet): PluginSet` in `lib/builtin.mts` gives the guards that are still in the engine to the loaded tools of the same name, and both the handler and the CLI use it, so that `check` knows the two stops. A test that runs the handler from source has no lock and passes `plugins: BUILTIN` itself.
- `stopsConfig(section, offered?: { rules: readonly string[]; stops: readonly string[] }): { stops: string[]; rules: string[]; errors: string[]; unknown: string[] }`: a wrong shape is in `errors` and switches nothing on; a name nobody offers is in `unknown`, and the others stay on.
- `RuleOptions` becomes `{ stops: readonly string[]; offeredStops?: readonly string[]; shipped: { name: string; text: string; path: string }[]; enabled: readonly string[] }`. A repository rule that lists a stop which is off is invalid; one that lists a stop which is on and not offered loses that stop and gives an issue with the rule and the stop.
- `runPluginCli` and its options, as design D8. `cli.mts` of `hooked-rules`: `{ toolDir, tool: 'hooked-rules', minEngine: '0.1.0', legacySection: 'hooked-rules' }`; of the other two: the same without `legacySection`.
- `collectRules(root, set, tools: ToolPlan[], tolerant?): Map<string, string>`, output path to source.
- `ruleTests(graph, path)` selects the tests that load the plug-in tool of the rule's own module.

- [ ] **Step 1: Write the failing tests.** Unit: the requirement "Rule files are collected into the module's plug-in tool" (build, one test per scenario, and a module with two plug-in tools); the changed scenarios of `hooked-rules-delivery` "Config section and rules folder", "Rule files" and "Shipped rules"; the planner scenario of `code-quality-checks` for `modules/execution/rules/conductor-run.md`. Integration, on temporary repositories with built tools and with fixture plug-ins that the test writes and locks: every scenario of `rule-plugin-contract` "Finding plug-ins", "What a plug-in can offer" and "Install, update and check of plug-ins", of `generic-rule-set` "Refusal while the old settings stand", and of `commit-validation` "Commit rule for agents". Each refusal asserts that the bytes of all files in the repository are the same as before. Cover also: a rule whose proof nobody offers denies with `proof <name> is not registered`; with a rule that lists a lost stop, its gate still denies.
- [ ] **Step 2: Run** them. Expected: fail.
- [ ] **Step 3: Implement.** The path shown for a shipped rule is `.agents/harness/<tool>/rules/<name>.md`. `install` and `update` of the engine refuse only for a wrong shape, so that the engine can be installed before its plug-ins; `check` fails for `unknown` and for every issue of the set.
- [ ] **Step 4: Run** the tests and `pnpm run check`; list `dist/skills/harness-setup/assets/*/rules/` and compare with design D1: `commit-types` in `commits`, `conductor-run` and `head-review-ready` in `conductor-guards`, `superspec-finalize` in `superspec-guards`, the other three in `hooked-rules`, none in `rule-engine`.
- [ ] **Step 5: Commit** `feat(rule-engine)!: load rules and guards from installed plug-in tools`.

### Task 2.3: `superspec-guards` owns its code

**Files:**
- Move to `modules/superspec-guards/src/superspec-guards/`: `plugins/superspec-guards.mts` as `plugin.mts`, `plugins/superspec-state.*` as `lib/session.*` (not `lib/state.*`: the tool copies `lib/state.mts` of `hook-runtime`, and the build refuses two sources for one output path), `lib/children*`, and the finalize part of `lib/stops.{mts,types.mts}` as `lib/finalize.{mts,types.mts}`, with the unit tests of these files
- Test: `modules/onboarding/tests/integration/reminder.test.mts` (loads the finalize functions from the built `superspec-guards`)
- Create: `modules/superspec-guards/api/lib/child-tool.mts` (`isChildTool(event: EventPayload): boolean`)
- Modify: `modules/superspec-guards/module.json` (`offers.api: ["lib/child-tool.mts"]`, `copy`), `lib/builtin.mts`, `lib/foreground.mts`, `package.json` (`test:tools`), `biome.json`

- [ ] **Step 1: Move the tests first.** Unit tests of one file go with it; since 1.2 they use `pluginContext` and no private code of the engine. Those that drive the engine's handler with this plug-in go to `tests/unit/rule-engine/`, importing `createRuleEngineHandler` and the plug-in's default export from source. Those that use only the installed tools go to `modules/superspec-guards/tests/integration/`.
- [ ] **Step 2: Move the code.** `plugin.mts` imports from the engine only `modules/rule-engine/api/`. The foreground check, still in the engine, gets a private copy of `isChildTool` with the comment `// Until conductor-guards has this check: the engine cannot import a module that uses it.` The `biome.json` override of `lib/stops.mts` follows the part that needs it.
- [ ] **Step 3: Check** the end state: `grep -rnE "finalize|openspec/changes|childBefore|ChildEntry" modules/rule-engine/src modules/rule-engine/api` prints nothing outside comments that 2.4 removes, and `pnpm run check` passes.
- [ ] **Step 4: Commit** `refactor(superspec-guards)!: own the finalize stop and the writable-child guard`.

### Task 2.4: `conductor-guards` owns its code

**Files:**
- Move to `modules/execution/src/conductor-guards/`: `plugins/conductor-guards.mts` as `plugin.mts`; `lib/{run-mark,foreground,head-review,head-review-proof,selector,exec-runner}.*` with their unit tests
- Modify: `modules/execution/src/conductor-guards/cli.mts` (`commands: { 'head-review': … }` with today's `--pr`, `--ci`, `--repo` and `HEAD_REVIEW_MS`), the engine's `cli.mts` (without `head-review`), `modules/execution/module.json`, `tests/support/head-review-gate.mts` if it names an old path, `package.json`, `biome.json`
- Delete: the engine's `lib/builtin.mts`, `plugins/`, the private `isChildTool`
- Create: `modules/rule-engine/tests/unit/stands-alone.test.mts`

- [ ] **Step 1: Write** `stands-alone.test.mts`: no file under `modules/rule-engine/{src,api,tests}` contains `conductor`, `superspec`, `head-review`, `finalize`, `writable` or the name of a shipped rule, case ignored. The one exception, by file: the removed `opsx:` skill names in `lib/rules.mts` and their test. Its own word list is built from parts so that it does not match itself. Expected: fails with the list of what is left.
- [ ] **Step 2: Move** the tests and the code as in task 2.3; the engine's own integration tests that used a real rule or stop use a fixture plug-in instead, or move to `tests/integrations/rule-engine/`. No test case is lost: before the task run `node --test --test-reporter=tap` over the moved files and keep the list of test names; after it, every name is found again.
- [ ] **Step 3: Run** `stands-alone.test.mts` and `pnpm run check`. Then prove both guards end to end in `tests/integrations/rule-engine/guards.test.mts` with all four built tools installed: the scenarios "Foreground check before the child guard", "Two parts, one release" and "Two plug-ins and one is damaged".
- [ ] **Step 4: Commit** `refactor(execution)!: own the conductor stop, the foreground check and the head review`.

### Task 2.5: The head-review workflow

**Files:**
- Modify: `.github/workflows/head-review.yml`, `modules/hooked-rules/skills/agent-harness-hooked-rules/references/head-review.md` (the documented copy; task 3.1 moves it)
- Test: `scripts/head-review-workflow.test.mts`, `tests/integrations/scripts/head-review-workflow.test.mts` (create)

The `run` script of both copies:

```sh
for tool in conductor-guards hooked-rules; do
  if [ -f ".agents/harness/$tool/lib/head-review.mjs" ]; then
    gh auth setup-git
    node ".agents/harness/$tool/cli.mjs" head-review --pr "$PR" --ci
    exit 0
  fi
done
lock=.agents/harness/lock.json
engine=false
if [ -f "$lock" ]; then
  engine="$(jq '.tools | has("rule-engine") or has("conductor-guards")' "$lock")"
fi
if [ "$engine" != true ]; then
  echo "::notice::The base commit has no head-review check yet; skipping."
  exit 0
fi
# The base has the rule engine without the check. Read the head's tree; run nothing from it.
gh auth setup-git
git fetch --quiet origin "refs/pull/$PR/head"
brings="$(git show "FETCH_HEAD:$lock" | jq '.tools | has("conductor-guards")')" || brings=false
if [ "$brings" = true ] && git cat-file -e FETCH_HEAD:.agents/harness/conductor-guards/lib/head-review.mjs; then
  echo "::notice::This pull request brings the head-review check; skipping."
  exit 0
fi
echo "::error::This repository has the rule engine without the head-review check. Install conductor-guards with the harness-setup skill."
exit 1
```

GitHub runs it with `bash -e`, so a failing check ends the job with its own code, and a lock that is not JSON fails.

- [ ] **Step 1: Write the failing tests.** Unit: the script in the workflow equals the one in the guide; the steps before it (checkout of the base commit, `fetch-depth: 0`, no persisted credentials, Node from `.nvmrc`) are as today. Integration: run the script by `bash -e` in a clone of a fixture remote that has `refs/pull/7/head`, with stub `gh` and a stub `cli.mjs` that writes its argv to a file: one test per scenario of "Head-review workflow in this repository: steps", and: the check fails, so the script fails with the same code; both folders have the check, so `conductor-guards` runs; the lock is `{`, so it fails; the head's `cli.mjs` would write a file, and that file does not exist afterwards.
- [ ] **Step 2: Implement, run** (pass), and **commit** `ci: find the head-review check in the tool that has it`.

### Task 2.6: The pin

**Files:** Modify `scripts/harness-pin.mts` (`toolOrder`, header comment); Test `scripts/harness-pin.test.mts`, `tests/integrations/scripts/harness-pin.test.mts`

- [ ] **Step 1: Write the failing tests:** `toolOrder(['commits', 'hooked-rules', 'rule-engine', 'hook-runtime'])` is `['hook-runtime', 'rule-engine', 'commits', 'hooked-rules']`, and a lock without either keeps its order. Integration, by the changed scenarios of `harness-release-pin`: a repository with all eight tools is pinned to a newer fixture release; one with `hooked-rules` 0.17 and no engine is refused, names `rule-engine`, and its tree is unchanged.
- [ ] **Step 2: Implement, run** (pass), run `node scripts/harness-pin.mts --check` (passes on this tree) and **commit** `fix(scripts): update the rule engine before its plug-ins`.

### Task 3.1: Four day-to-day skills

**Files:**
- Create: `modules/rule-engine/skills/agent-harness-rule-engine/`, `modules/execution/skills/agent-harness-conductor-guards/`, `modules/superspec-guards/skills/agent-harness-superspec-guards/`, each with `SKILL.md` and `references/`
- Modify: `modules/hooked-rules/skills/agent-harness-hooked-rules/SKILL.md`, `modules/commits/skills/agent-harness-commits/SKILL.md` (the tool ships the rule `commit-types`; its delivery needs the rule engine installed and the rule's name in `rules` of the `rule-engine` settings), `modules/hooked-rules/rules/harness-read-only.md`, `.claude-plugin/marketplace.json`, `groups/harness-daily/.claude-plugin/plugin.json`, `README.md` (the table of `harness-daily`), `modules/crossings.json`, `modules/hooked-rules/tests/unit/agent-harness-hooked-rules.test.mts`, `modules/commits/tests/unit/agent-harness-commits.test.mts`, `scripts/head-review-workflow.test.mts` (the guide's new path), `tests/integrations/scripts/skills.test.mts` (its list of the members of `harness-daily`), `tests/integrations/rule-engine/delivery.test.mts` (it checks the patterns and copies in the guides: those of the rule format now in `agent-harness-rule-engine`, those of the head review and the conductor rule in `agent-harness-conductor-guards`)

| Part of today's skill | New home |
| --- | --- |
| Rule format, settings, delivery, ledger, `check`, `pointers`, masking, session-start report, handler failure, open paths, CI use of `check`; `references/function-size-rule.md` | `agent-harness-rule-engine` |
| Conductor stop, run mark, owner, foreground check, `head-review` proof and command; `references/head-review.md` | `agent-harness-conductor-guards` |
| Finalize stop, session arming; `references/writable-child-guard.md` | `agent-harness-superspec-guards` |
| `references/shipped-rules.md`, its rows split by the tool that ships each rule; what each generic rule needs | `agent-harness-hooked-rules`, and one table in each other skill |

- [ ] **Step 1: Save the old text** outside the repository (`git show HEAD:<path>` into the scratch directory) as the list to check against.
- [ ] **Step 2: Write the failing content tests,** one file per skill in its module's `tests/unit/`: the description starts with "Use when"; no setup heading and no `harness-setup` ("Day-to-day skills hold no setup"); each of the four says that setup, updates and removal belong to the onboarding module, and holds the untrusted-checkout warning, both asserted as `agent-harness-hooked-rules.test.mts` does today; the commits skill names the rule, the rule engine and the setting; the skill names `node .agents/harness/<tool>/cli.mjs check`; the engine's skill holds the handler-failure paragraph and how a shipped rule is enabled, and its list of open paths names a plug-in that is missing, differs from the lock or cannot be loaded, with CI as the backstop (a new entry, which step 4 cannot find missing); the generic skill names no other plug-in's rule, stop or guard as its own; the conductor's skill holds the workflow of task 2.5. In `tests/unit/shipped-rules.test.mts`: `harness-read-only` lists the nine skills of its requirement, plain and behind the prefix.
- [ ] **Step 3: Create** the skills with `node scripts/skills.mts new --module <module> --category harness-daily <name> "<description>"` (without the category it would take the one of the module's other skills, or the module's name), which also adds them to `groups/harness-daily/.claude-plugin/plugin.json`; take the count out of the description of the `harness-daily` entry in `.claude-plugin/marketplace.json` ("Installs the agent-harness-* skills."); move the references with `git mv`, and move the text by the table. A skill of another module is named only where `uses` allows it; in the engine's skill use "the plug-in that ships the rule".
- [ ] **Step 4: Compare** each paragraph and table row of the saved text with the new skills, and write the list of paragraphs that are in none. It must be empty except for sentences that said the one tool holds everything.
- [ ] **Step 5: Run** `node scripts/modules.mts map`, `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check`; delete the resolved entry of `agent-harness-hooked-rules/SKILL.md` in `modules/crossings.json`. **Commit** `docs!: give each harness tool its own day-to-day skill`.

### Task 3.2: Setup and migration

**Files:**
- Create: `modules/onboarding/skills/harness-setup/references/{rule-engine,conductor-guards,superspec-guards,migrate-hooked-rules}.md`, `modules/onboarding/tests/integration/migrate-hooked-rules.test.mts`
- Move: `modules/execution/tests/support/doc-fence.mts` to `tests/support/doc-fence.mts`, and its test `modules/execution/tests/integration/doc-fence.test.mts` to `tests/integrations/build/doc-fence.test.mts` (it starts `bash`, so it is no unit test); change the import in `care-auto-merge`, `worktree-sync`, `run-mark` and `onboarding.test.mts` of `modules/execution/tests/integration/`
- Modify: `harness-setup/SKILL.md`, `references/{hooked-rules,hook-runtime,commits,telemetry}.md`, the marketplace description when the frontmatter changes, `modules/onboarding/tests/unit/harness-setup.test.mts`

- [ ] **Step 1: Write the failing tests.** Unit: `TOOLS` holds the eight tools; `SKILL.md` links the nine references and `references/migrate-hooked-rules.md`; the order test asks for `hook-runtime` before `rule-engine`, and `rule-engine` before `hooked-rules`, `conductor-guards` and `superspec-guards`; the sentence `when any of `verify-gate`, `rule-engine` or telemetry is wanted`. Integration: the test extracts the migration's commands from the reference, with `tests/support/doc-fence.mts`, which this task moves there, and runs them on a fixture repository. The fixture holds a real built `hook-runtime` and a `hooked-rules` 0.17.0 folder that the test writes (a `tool.json`, a `cli.mjs`, the seven rule files) with a matching lock and the old settings section. The cases are the scenarios of "Migration from the single tool"; the skipped steps compare all files before and after.
- [ ] **Step 2: Write** the references from today's `hooked-rules.md` and design's Migration Plan. `hooked-rules.md` keeps Onboard, Update and Remove and links the migration.
- [ ] **Step 3: Run** the tests and `pnpm run check`; **commit** `docs(harness-setup)!: set up the rule engine and its plug-ins, and migrate to them`.

### Task 3.3: The audit's map

**Files:** Modify `modules/onboarding/skills/harness-audit/{SKILL.md,references/setup-modules.md,references/state-evaluation-automation.md}`; Test `modules/onboarding/tests/unit/harness-audit.test.mts`

- [ ] **Step 1: Change the test:** `TARGETS` is `hook-runtime, verify-gate, rule-engine, hooked-rules, conductor-guards, superspec-guards, instruction-files, telemetry, commits, Superspec`; "a target is a module" becomes "a target other than `telemetry` is a tool some `module.json` ships with the skill `harness-setup`". Expected: fail.
- [ ] **Step 2: Write the rows:** `rule-engine`: `C15` (the notice at the moment of writing a function) and `D2` (one denial before a gated command); `hooked-rules`: `D2` (the generic push rule); `conductor-guards`: `C16` (the agent-side gate); `superspec-guards`: `B4` (holds the turn end once while an applied change is not finalized). Replace the closing sentence that says superspec-guards is not offered, and the skill names in C15 (`agent-harness-rule-engine`) and C16 (`agent-harness-conductor-guards`).
- [ ] **Step 3: Run** the test (pass) and **commit** `docs(harness-audit): map the split harness tools`.

### Task 3.4: `superspec-setup` with the split tools

**Files:** Modify `modules/onboarding/skills/superspec-setup/SKILL.md` (the reminder steps), `references/migrate.md` (preflight `targets=`, the runtime test, commit and undo lists); Test `modules/onboarding/tests/integration/{reminder,onboard,migrate}.test.mts`

- [ ] **Step 1: Write the failing tests** by design D16's table and the changed requirements of `superspec-onboarding` and `superspec-migration`, on fixtures with the engine and `superspec-guards`, with the engine alone, with a `hooked-rules` whose `tool.json` has `"handler": true`, and with neither: the section that gets the stop, the CLI that writes the pointers, the install before the switch, the files that onboard shows, the one commit of migrate and its undo, and a preflight that stops on an uncommitted `.agents/harness/lock.json`.
- [ ] **Step 2: Change** the texts: one shell variable holds the tool's name for the section and the CLI.
- [ ] **Step 3: Run** the tests and `pnpm run check`; **commit** `feat(superspec-setup)!: switch the finalize stop on in the rule engine`.

### Task 4.1: The contract, and the lines the planning skills write

**Files:**
- Create: `contracts/board-tasks/{README.md,contract.json}`, `tests/unit/board-tasks.test.mts`, `tests/support/board-tasks.mts`
- Modify: `modules/{planning,execution}/module.json` (`offers.contracts`), `modules/repo.json` (spec `board-task-contract`), `scripts/affected.mts`, `modules/planning/skills/rfc-breakdown/references/outline-template.md`, `modules/planning/skills/task-publishing/{SKILL.md,references/github-project.md}`, `modules/planning/skills/milestone-breakdown/references/task-list-template.md`

**Interfaces:**
- `contract.json`: `{ version: 1, taskKey, planMarker, runLine, skillMaxLength: 128, kinds: [{ kind, tell, runLine }], status: ["Backlog", "Ready", "In progress", "Done"], startConditions: { label, none }, unattended: { heading, phrase, needs }, questionRecord, runs: { close: "milestone-breakdown", planning: "rfc-breakdown", outline: "task-publishing" }, examples: [{ name, phase, body, kind, skill }] }`. `taskKey`, `planMarker`, `runLine` and `needs` are regular expression sources, `^` to `$`. The values of the first two and of `none` are those of `modules/execution/src/conductor/lib/{claim,ready}.mts` today. `runs` is what `planning` writes; its README says that a runner must not read it.
- `tests/support/board-tasks.mts`: `planningProblems(contract, read: (path: string) => string): string[]` and, from 4.3 and 4.4, `runnerProblems(contract, read, conductor)`; each entry is `<side>: <file>: <value>`.

- [ ] **Step 1: Write the failing tests:** `planningProblems` is empty on this tree, and names the template and the run line on a copy with `<!-- runs: rfc-breakdown -->`; the Status names of `github-project.md` for a new board contain the contract's, exactly spelled; every example has the first and second line its kind asks for. Planner: `contracts/board-tasks/contract.json`, a file of `task-run`, a conductor template, a file of `rfc-breakdown` and `run-kind.mts` each select `tests/unit/board-tasks.test.mts`.
- [ ] **Step 2: Write** the contract and its README by design D11 and the spec `board-task-contract`, including both sides' duties.
- [ ] **Step 3: Change the planning skills** by the requirement "Published items name their skill": the templates' second lines; Publish, Update, Replace outlines and Restore; the missing run line that is no edit by someone else; the option `In progress` of a new board, renamed by its option id, while an existing board keeps its spelling.
- [ ] **Step 4: Run** the tests and `pnpm run check`; **commit** `feat(planning): write the skill that runs a board item into the item`.

### Task 4.2: Unattended mode in the planning skills

**Files:**
- Create: `rfc-breakdown/references/unattended-run.md`, `milestone-breakdown/references/unattended-close.md`, `task-publishing/references/unattended-outline.md` (all under `modules/planning/skills/`), `modules/planning/tests/integration/unattended.test.mts`
- Modify: the three `SKILL.md`, `rfc-breakdown/references/outline-template.md`, `task-publishing/references/github-project.md` and `milestone-breakdown/references/after-the-split.md` (each names the conductor today), `modules/planning/module.json` (spec `unattended-breakdown-runs`, `misplaced: []`), `modules/crossings.json`, `tests/support/board-tasks.mts`

| From `task-run`'s references | To |
| --- | --- |
| `item-run.md` step 5 (tasks folder, exclude file, restored items), 6, 7, 8 (which writes), 9 (state reads of the breakdown), 10 | `unattended-run.md` |
| `close-run.md` steps 2 to 7, and "Follow-up in a close run" with the commands of `follow-up-github.md` that it uses | `unattended-close.md` |
| `outline-run.md` steps 2 to 7 | `unattended-outline.md` |
| the three "In a conductor run" sections | `## Unattended mode` of the same skill |

`item-run.md` steps 1 to 4 (branch, skills, mark, default branch) are the runner's and stay in `task-run`. Task 4.4 removes the old copies, so both exist between the two tasks.

- [ ] **Step 1: Write the failing tests.** Contract: each of the three has the heading, and the `Needs:` line of its requirement is the section's first line. Content: no file under `modules/planning/skills/` contains `conductor`, except the file name `conductor-questions.md`, nor `task-run` or `run mark`. Commands: no test runs those of `close-run.md` and `follow-up-github.md` today (`task-run.test.mts` only matches their text), so these tests are new. Run the fences of `unattended-close.md` through `tests/support/doc-fence.mts` (moved in 3.2), with the follow-up's numbering, the read-back and the key collision (renumber once, then ask) on the fake `gh`.
- [ ] **Step 2: Move the text** and reword it: "the runner" for the conductor, "asks through the runner" for "Ask the owner", "the run ends" for the hand-off, "the accounts the runner trusts, or, when it names none, the account the run writes with and the owner of the item's repository" for the trust rule. The spec `unattended-breakdown-runs` is the measure of each sentence.
- [ ] **Step 3: Compare** each sentence of the old references and sections with the new files, as in task 3.1 step 4; what is left over must be the runner's part.
- [ ] **Step 4: Run** the tests and `pnpm run check`, delete the resolved crossings, and **commit** `feat(planning): run the breakdown skills unattended under any runner`.

### Task 4.3: The conductor starts the skill an item names

**Files:**
- Modify: `modules/execution/src/conductor/lib/{run-kind,messages,claim,ready,restart,restart-read,notices,conductor.types}.mts`, `start-run.mts`
- Create: `modules/execution/skills/project-conductor/templates/{item,restart-item}.md`
- Delete: `templates/{planning,close,outline,restart-planning,restart-close,restart-outline}.md`
- Modify: `project-conductor/SKILL.md`, `modules/crossings.json`
- Test: `lib/{run-kind,messages,claim-look,ready,restart,notices}.test.mts`, `start-run.test.mts`, `tick.test.mts`, `modules/execution/tests/support/conductor/fake-driver.mts` (`itemWorld` writes a run line), `modules/execution/tests/integration/task-run.test.mts` (its lists of templates name `item` for the three deleted ones)

**Interfaces:**
- `runLine(body: string): string | null` in `run-kind.mts`: the skill of the second line, whole line, one trailing `\r` dropped, `/^<!-- run: ([a-z0-9-]+(?::[a-z0-9-]+)?) -->$/`, at most 128 characters.
- `RUN_KINDS`: `planning`, `close` and `outline` have `template: 'item'`, `restart: 'restart-item'`.
- `ClaimFacts.skill?: string`, set exactly when `item` is. `itemBrief(t, b, plan, s, item, oldWorktree)` takes `item: { kind: ItemKind; skill: string }`.
- `judgeLook` refuses an item run without a run line with `no run line on the second line`, after the trust check.
- `NO_RUN_LINE = 'no-run-line'` in `ready.mts`; `runLineNeed(kind: ItemKind): string` in `notices.mts`: add `<!-- run: <skill> -->` as the second line, with the skill that runs this kind of item, or publish the plan again; the next tick then starts it. It names no skill, because the conductor knows none.

- [ ] **Step 1: Write the failing tests** by the scenarios of `conductor-rules` "The skill an item names", "Board items are started as item runs", "Item instruction" and "Owner's restart: item run", and the changed ones of `conductor-tick` and `conductor-workflow`. Run lines: valid, with a prefix, with CRLF, a trailing space, upper case, two skills, 129 characters, on the third line, on a task. The hold: the item takes no slot and the next one starts; two ticks send one notice; an untrusted item sends none; a line removed between the tick and the claim refuses the claim; a restart that needs a new thread refuses before any write, and one that continues a live thread goes on. In `runnerProblems`: the parser gives each contract example its kind and skill, and the conductor's Status names are the contract's.
- [ ] **Step 2: Implement.** In `startOne`, the hold comes after the trust check and before `localReason`; it calls `tellOwner(ctx, 'run-line', item, { attempt: 1, thread: null, key: 'no-run-line', reason, need, text })`. `item.md` starts with the first line of the requirement "Item instruction", then the message and field lines of `start.md` byte for byte, `{{restartParagraph}}` and the load sentence, and the three statements of the requirement.
- [ ] **Step 3: Check** that `grep -rnE "rfc-breakdown|milestone-breakdown|task-publishing" modules/execution/src modules/execution/skills/project-conductor --exclude=*.test.mts` prints nothing. Run `pnpm run check`, delete the resolved crossings, and **commit** `feat(execution)!: start the skill a board item names`.

### Task 4.4: `task-run` keeps the protocol

**Files:**
- Modify: `modules/execution/skills/task-run/{SKILL.md,references/item-run.md,references/follow-up-github.md,references/run-mark.md,references/ask-owner-github.md,references/care-github.md}`, `.claude-plugin/marketplace.json` (repeats the description of `task-run`), `modules/crossings.json`, `tests/support/board-tasks.mts`
- Delete: `references/{close-run,outline-run}.md`
- Test: `modules/execution/tests/integration/task-run.test.mts`, `modules/execution/tests/unit/project-conductor.test.mts`

- [ ] **Step 1: Change the tests** by the requirements of `task-run-thread` in the delta: the skill has the references that exist, every link resolves, and `SKILL.md` stays within its line limit; `item-run.md` has, in this order, the branch check, the check of the named skill and of each skill on its `Needs:` line, the mark, the default branch, the run, the item's state and `item-closed`; it says that an old copy without the section is a plain stop that names the skill; the trust rule is stated in full, without a link; `follow-up-github.md` names no planning skill and no close run. The tests that read `close-run.md` go to task 4.2's file, except those about the owner's yes, which stay as "an approval is given only in this thread". `runnerProblems` checks the heading, the phrase and the question record in `item-run.md` and `item.md`.
- [ ] **Step 2: Rewrite** `item-run.md` by design D13 and the delta's "Item run"; the description's trigger list in the frontmatter names "a board item's skill" and no planning skill. In `care-github.md` the check is "the repository's `head-review` check", without a tool's name.
- [ ] **Step 3: Run** `pnpm run check`; `modules/crossings.json` holds only the telemetry entry. **Commit** `refactor(execution)!: keep only the runner's protocol in task-run`.

### Task 4.5: Policy rows and board onboarding

**Files:**
- Create: `modules/execution/skills/project-conductor/references/decision-policy-rows.md`
- Modify: `modules/onboarding/skills/superspec-setup/references/decision-policy.md` (without the preamble sentence and the nine rows), `modules/onboarding/module.json` (`misplaced: []`), `project-conductor/{SKILL.md,references/onboarding-github.md}`, `openspec/decision-policy.md` (two rows)
- Test: `modules/onboarding/tests/integration/reminder.test.mts`, `modules/execution/tests/integration/onboarding.test.mts`, `tests/unit/decision-policy.test.mts` (create)

- [ ] **Step 1: Write the failing tests.** The template holds no text `conductor run`, and "No row fits" is its last row. `tests/unit/decision-policy.test.mts` compares cells, not padding: `openspec/decision-policy.md` holds every line of the template and of the rows file, with "No row fits" last. Seven of the nine rows equal those of `git show origin/main:modules/onboarding/skills/superspec-setup/references/decision-policy.md`; write their text into the test, since a unit test starts no git. The rows file gives the earlier wording of the other two, so that onboarding can recognize it.
- [ ] **Step 2: Move the rows** and write the two new wordings by design D14. In `onboarding-github.md` add the fifth repository check and the list of items without a run line, by the two added requirements of `board-onboarding`: compare whole rows; missing rows and the two earlier wordings go into one pull request the owner agrees to; any other difference is only reported; a repository without the file is reported; no run line is written.
- [ ] **Step 3: Run** the tests and `pnpm run check`; **commit** `refactor(execution): ship the conductor's policy rows with the conductor`.

### Task 5.1: Empty lists and instructions

**Files:** Modify `modules/telemetry/skills/agent-harness-telemetry/references/metrics.md` (line 72: "the verify gate's own skill" without the skill's name), `modules/crossings.json`, root `AGENTS.md`, `README.md`, `modules/{rule-engine,hooked-rules,superspec-guards,commits,execution,planning,onboarding}/AGENTS.md`, `.agents/hooked-rules/repo-harness-tools.md` if it names what moved; Test `scripts/modules/crossings.test.mts`

- [ ] **Step 1: Add a test** that this repository's `modules/crossings.json` is `{"crossings": []}` and that every `module.json` has `misplaced: []`. Expected: fails on the telemetry entry.
- [ ] **Step 2: Reword** the line, empty the list, and correct the scope texts: what each module owns now, with no sentence about code that belongs to another.
- [ ] **Step 3: Run** `node scripts/modules.mts map`, `pnpm run check`, `node .agents/harness/instruction-files/cli.mjs lint` and `node .agents/harness/hooked-rules/cli.mjs pointers --check`. **Commit** `docs: describe the modules without crossings`.

### Task 5.2: Purpose texts

**Files:** Modify `openspec/specs/{conductor-phase-stop,head-review-coverage,hooked-rules-delivery,harness-setup-skill,writable-child-guard}/spec.md`, the Purpose section only

- [ ] **Step 1: Correct** what is wrong: the stop and the guard are plug-ins of the rule engine (`conductor-guards`, `superspec-guards`); `conductor-guards` ships the `head-review` check; the rule engine, not "the tool", delivers, installs itself and keeps the pointer block; `harness-setup` ships "the harness tools' assets", with no count.
- [ ] **Step 2: Run** `openspec validate --specs` and `openspec validate split-rule-engine-and-module-contracts`: no error; warnings about long requirements are as on `main`. **Commit** `docs(openspec): correct the purpose of the specs the split moves`.

At finalize, `openspec archive` writes the four new specs with the Purpose of their deltas; read them once after the archive and check that `check:modules` still finds one owner for each spec.

### Task 5.3: Full checks

- [ ] **Step 1:** `rm -rf dist && pnpm run check`; `node scripts/skills.mts validate`; `claude plugin validate .`; `node scripts/harness-pin.mts --check`. Expected: all exit 0.
- [ ] **Step 2:** `git fetch origin main && git diff --stat origin/main -- .agents/harness .agents/harness.json` prints nothing, or only what `main` itself changed since the branch began.
- [ ] **Step 3:** The Node 24.0.0 run of `node --run test:tools`: locally when that version is installed, otherwise by the `harness-node24` job of the pull request; say which one gave the evidence.
- [ ] **Step 4:** Read `git diff origin/main --stat -M` and check that the moves show as renames and that no test file is gone without a new home. No commit when nothing changed.
