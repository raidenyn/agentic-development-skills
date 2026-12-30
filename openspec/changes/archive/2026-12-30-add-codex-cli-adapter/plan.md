Planning: detailed

# Codex CLI Adapter Implementation Plan

> **For agentic workers:** the Execution line in `brainstorm.md` decides the executor. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The installed harness handlers run on Codex CLI as they do on Claude Code and OpenCode.

**Architecture:** The host-independent part of `claude.mts` becomes `lib/hook-entry.mts`, configured by a `HookHost`. `claude.mts` and the new `codex.mts` are thin hosts of it. The installer writes `.codex/hooks.json` with the merge it uses for `.claude/settings.json`.

**Tech Stack:** TypeScript with erasable syntax, Node built-ins, `node:test`, Biome.

**Spec:** `specs/` and `design.md` in this folder. Host evidence: `brainstorm.md`; live check: `probe/codex-probe.mjs`.

## Global Constraints

- Shipped code uses only Node built-ins and runs on Node 24.0.0; no new dependency.
- Paths below without a folder are under `modules/hook-runtime/src/hook-runtime/`.
- Never edit `dist/` or `.agents/harness/`. Never raise a Biome limit.
- Unit tests start no program; no test asserts on wall-clock time.
- Host id `codex`, verified version `0.180.0`.
- Codex timeouts in seconds: `PreToolUse` 30; `PostToolUse`, `Stop`, `SubagentStop` 1800; `UserPromptSubmit`, `PreCompact`, `SessionStart` 10.
- Codex command, exact: `test ! -f "$(git rev-parse --show-toplevel)/.agents/harness/hook-runtime/codex.mjs" || node "$(git rev-parse --show-toplevel)/.agents/harness/hook-runtime/codex.mjs"`
- Integration tests read the built tool, so run `pnpm run build` before them. Split long suites over parallel processes.
- One unit file: `node --import ./tests/support/unit-preload.mts --test <file>`. One integration file: `node --import ./tests/support/isolate-home.mts --test <file>`.

## Review Focus

1. A repository reached through a symlink: `git` prints the real path while the payload `cwd` has the link. `files` must still be repo-relative. (Task 4)
2. A transcript line cut by the 4 MiB window, or a huge transcript: the lookup returns the record or nothing, and never throws. (Task 3)
3. A command whose output or text contains another call's id: only an item whose `id` equals the call id counts. (Task 3)
4. `.codex/hooks.json` with a foreign entry in the same event: it stays first and unchanged, so its trust stays. (Task 5)
5. A Codex session started outside any git checkout with user-level hooks: the command stays silent and exits 0. (Task 5)

## Order and intermediate states

Tasks 1 and 2 only move code; after each, Claude Code and OpenCode behave as before. After Task 3 the adapter exists but nothing calls it. After Task 4 `codex.mjs` works when run by hand. Task 5 makes `install` write the entries. Task 6 changes the wire contract: until its acknowledgement `pnpm run contract:check` fails, so do it in one sitting. Task 7 documents what is then true, and Task 8 proves it on the real host. If Task 8 shows that a declared requirement is not met, correct the adapter and docs before the change is finished.

---

### Task 1: Shared output, checkout and patch helpers (tasks 1.1, 2.1)

**Files:**
- Create: `lib/hook-output.mts`, `lib/checkout.mts`, `lib/patch-paths.mts`, `lib/patch-paths.test.mts`
- Modify: `lib/claude-adapter.mts`, `claude.mts`, `lib/opencode-event.mts`, `biome.json`

**Interfaces:**
- Produces: `toOutput(hookEventName: string, merged?: Partial<DispatchResult>)` and `crashOutput(...)`, signatures unchanged, from `lib/hook-output.mts`; `GIT_TIMEOUT_MS`, `type Spawn`, `type SpawnRun`, `defaultSpawn`, `gitDirs(dir, spawn)`, `findRepoRoot` (unchanged), `compareCheckouts(at: string, home: string, spawn: Spawn): Promise<{ same: true; top?: string } | { other: string } | { skip: true }>`, `spelledAs(at: string, top: string): string` from `lib/checkout.mts`; `patchPaths(patchText: unknown): string[]` from `lib/patch-paths.mts`.

- [ ] **Step 1: Write `lib/patch-paths.test.mts`**

```ts
test('every header is listed in patch order', () => {
  const text = '*** Begin Patch\n*** Add File: a.txt\n+x\n*** Update File: b.txt\n*** Move to: c.txt\n@@\n-1\n+2\n*** Delete File: d.txt\n*** End Patch';
  assert.deepEqual(patchPaths(text), ['a.txt', 'b.txt', 'c.txt', 'd.txt']);
});
test('an indented header inside an update is file content', () => {
  assert.deepEqual(patchPaths('*** Update File: a.txt\n@@\n *** Add File: no.txt\n'), ['a.txt']);
});
test('a value that is not text has no paths', () => assert.deepEqual(patchPaths(undefined), []));
```

- [ ] **Step 2: Run it.** Expected: FAIL, the module does not exist.
- [ ] **Step 3: Move `PATCH_HEADER` and `patchPaths`** from `opencode-event.mts` and import them there. Run the new test and `lib/opencode-event.test.mts`. Expected: PASS.
- [ ] **Step 4: Move `toOutput` and `crashOutput`** to `lib/hook-output.mts` and re-export both from `claude-adapter.mts`. Split `toOutput` into `beforeOutput`, `contextOutput` and `turnEndOutput` behind the same switch.
- [ ] **Step 5: Move the git and spelling helpers and `defaultSpawn`** to `lib/checkout.mts`. `compareCheckouts` is the part of `resolveCheckout` that starts at its two parallel `gitDirs` calls: `other` is the spelled root of another worktree, and `same` has `top`, the real top level of `home`, unless git failed there. `resolveCheckout` keeps its early returns and maps `same` to `CLAUDE_PROJECT_DIR` as given. `claude.mts` still exports `defaultSpawn`.
- [ ] **Step 6: Lower the override** for `claude-adapter.mts` in `biome.json` to the highest complexity left, and remove it when that is 15 or less.
- [ ] **Step 7: Verify.** `pnpm run typecheck`, `pnpm run lint`, `pnpm run test:unit`, then after a build the integration files `modules/hook-runtime/tests/integration/{claude-adapter,failure,cli-runtime}.test.mts` and `tests/integrations/hook-runtime/*.test.mts`. Expected: PASS with no changed expectation.
- [ ] **Step 8: Commit** `refactor(hook-runtime): share the hook output, checkout and patch helpers`.

### Task 2: Shared entry (task 1.2)

**Files:**
- Create: `lib/hook-entry.mts`
- Modify: `claude.mts`

**Interfaces:**
- Produces: `HookHost`, `MainOptions`, `MainResult`, `UsageTurn`, `createHookEntry(host)` as in design D1, plus `onSignal` and `ARM_CHANNEL_NAME`.
- Consumes: Task 1's helpers.

- [ ] **Step 1: Take the baseline.** Build, then run the integration files of Task 1 Step 7 and `modules/hook-runtime/tests/integration/{contract,telemetry,capability-handler}.test.mts`, `modules/verify-gate/tests/integration/verify-hosts.test.mts`, and the unit file `claude.test.mts`. Expected: PASS. These are the tests of this task; it adds no behaviour.
- [ ] **Step 2: Move** `runtimes`, `delegate`, `signalled`, `pending`, the `SLOT` record, `emit`, `closeAll`, `onSignal`, `bounded`, `parse`, `hostDeadlines`, `skipUnsubscribed`, `dispatchEvent`, `toMainResult`, `failureResult`, `main`, `readStdin`, `sendAll` and `runAsScript` into `lib/hook-entry.mts`. Replace each use of `CLAUDE_EVENTS`, `HOST`, `ADAPTER`, `toEvent`, `configuredTimeout`, `resolveCheckout`, `withUsage` and the delegation condition with the `HookHost` member. Keep the first `now()` call of `main` first, and call `complete` right after `skipUnsubscribed`.
- [ ] **Step 3: Implement `start(entryUrl)`**: today's `isScript` test against `entryUrl`, then the crash listeners and `runAsScript`.
- [ ] **Step 4: Build Claude Code's `HookHost`** in `claude.mts`: `locate` adds `delegate`, with the worktree's `claude.mjs`, the unchanged `cwd` and an environment with `CLAUDE_PROJECT_DIR` set to the root, when `CLAUDE_PROJECT_DIR` is set and differs from the root. A missing file there still gives the empty result, and an entry without `main` still gives the failure notice. Export `main`, `closeAll`, `onSignal`, `defaultSpawn`, `ARM_CHANNEL_NAME`, and call `start(import.meta.url)` last.
- [ ] **Step 5: Verify** with Step 1's commands, typecheck and lint. Expected: PASS with no changed expectation.
- [ ] **Step 6: Commit** `refactor(hook-runtime): move the host-independent hook entry out of the Claude Code entry`.

### Task 3: Codex adapter and transcript (tasks 2.2, 2.3)

**Files:**
- Create: `lib/codex-adapter.mts`, `lib/codex-adapter.test.mts`, `lib/codex-transcript.mts`, `lib/codex-transcript.test.mts`, `tests/support/codex-payloads.mts`, `tests/support/fixtures/codex/*.json`
- Modify: `lib/skill-path.mts`, `modules/hook-runtime/api/lib/handler.types.mts`

**Interfaces:**
- Produces: `HOST = 'codex'`, `ADAPTER: AdapterDeclaration`, `CODEX_EVENTS: Readonly<Record<string, number>>`, `toEvent(payload: unknown, repoRoot: string): AdaptedEvent | null`, `callOutcome(payload: Record<string, unknown>): boolean | undefined` from the adapter; `commandExitCode(transcript: unknown, callId: unknown): number | undefined`; `skillFromCommand(command: string, base: string): string | null` from `skill-path.mts`; `codexPayload(name: string, root?: string)` from the test support file.

- [ ] **Step 1: Make the fixtures.** Take them from the four probe scenarios, one file per shape: `SessionStart-startup`, `SessionStart-compact`, `UserPromptSubmit`, `PreToolUse-Bash`, `PreToolUse-Bash-agent`, `PostToolUse-Bash`, `PreToolUse-apply_patch`, `PostToolUse-apply_patch`, `PostToolUse-spawn_agent`, `PreCompact`, `Stop`, `SubagentStop`. Replace the repository path with `/REPO` and the home path with `/HOME`.
- [ ] **Step 2: Write `lib/codex-adapter.test.mts`** with these cases:

```ts
test('each mapped event has its type', () => {
  const types = { 'SessionStart-startup': 'session.start', UserPromptSubmit: 'prompt', 'PreToolUse-Bash': 'tool.before', 'PostToolUse-Bash': 'tool.after', PreCompact: 'compact', Stop: 'turn.end', SubagentStop: 'turn.end' };
  for (const [name, type] of Object.entries(types)) {
    const mapped = toEvent(codexPayload(name), FIXTURE_REPO);
    assert.equal(mapped?.event.type, type, name);
    assert.equal(mapped?.event.host, 'codex', name);
  }
});
test('unmapped or broken payloads give null', () => {
  for (const p of [null, 'x', {}, { hook_event_name: 'PermissionRequest', session_id: 's' }, { hook_event_name: 'toString', session_id: 's' }, { hook_event_name: 'Stop' }]) assert.equal(toEvent(p, '/r'), null);
});
test('patch paths are relative to the payload cwd and stay inside the repo', () => {
  const command = '*** Begin Patch\n*** Add File: a.txt\n+x\n*** Update File: b.txt\n*** Move to: c.txt\n*** Delete File: ../../outside.txt\n*** End Patch';
  for (const hook_event_name of ['PreToolUse', 'PostToolUse']) {
    const mapped = toEvent({ hook_event_name, session_id: 's', cwd: '/r/pkg', tool_name: 'apply_patch', tool_input: { command }, tool_use_id: 'c' }, '/r');
    assert.equal(mapped?.event.tool?.kind, 'edit');
    assert.deepEqual(mapped?.event.files, ['pkg/a.txt', 'pkg/b.txt', 'pkg/c.txt']);
  }
});
test('a subagent has its own agent id and the root session', () => {
  const p = codexPayload('PreToolUse-Bash-agent');
  const mapped = toEvent(p, FIXTURE_REPO);
  assert.equal(mapped?.agentId, p.agent_id);
  assert.equal(mapped?.sessionId, p.session_id);
});
test('a turn end counts no background work and names no list', () => {
  const event = toEvent(codexPayload('Stop'), FIXTURE_REPO)?.event;
  assert.equal(event?.background, 0);
  assert.equal(event?.backgroundIds, undefined);
});
test('everything but background work is met', () => {
  assert.deepEqual(REQUIREMENTS.map((r) => r.id).filter((id) => !ADAPTER.meets.includes(id)), ['track-background-work']);
});
```

  Add cases for `afterCompact`, for `cat .agents/skills/demo/SKILL.md`, `sed -n '1,9p' "<absolute path>"` and a missing skill file (`fakeRepo` holds the file), and for `callOutcome`: an `mcp__x__y` response with `isError: true` is `false`, an `apply_patch` is `true`, a shell call without a transcript is `undefined`.
- [ ] **Step 3: Write `lib/codex-transcript.test.mts`** on temp files whose lines have the shape in design "Context": exit 0 and 3; two calls where the newer line holds the other id in its `aggregated_output`; no record; a line cut at the start of the window (file larger than 4 MiB with the record at its end); a missing path, a folder, and a value that is not a string. Each unknown is `undefined` and nothing throws.
- [ ] **Step 4: Run both.** Expected: FAIL, the modules do not exist.
- [ ] **Step 5: Implement.** `commandExitCode` checks `isRegularFile`, reads the last 4 MiB with `readSync` at an offset, and accepts a line only when `type` is `event_msg`, `payload.type` is `item_completed`, `payload.item.type` is `CommandExecution`, `payload.item.id` equals the call id and `exit_code` is an integer. `skillFromCommand` splits at `/[\s'"`;|&<>()]+/` and returns the first word for which `skillFromPath(word, base)` is not null. `HostName` gains `'codex'`, and the comment of `background` and `ok` says what Codex gives.
- [ ] **Step 6: Run both, typecheck and lint.** Expected: PASS.
- [ ] **Step 7: Commit** `feat(hook-runtime): map Codex CLI hook payloads to harness events`.

### Task 4: Codex entry (task 2.4)

**Files:**
- Create: `codex.mts`, `modules/hook-runtime/tests/integration/codex-entry.test.mts`

**Interfaces:**
- Consumes: `createHookEntry` (Task 2), the adapter (Task 3), `compareCheckouts`, `spelledAs`, `defaultSpawn` (Task 1).
- Produces: `codex.mjs` in the built tool, exporting `main` and `closeAll`.

- [ ] **Step 1: Write the integration tests**, spawning the built `codex.mjs` with `cwd` in a temp repo and inline handlers, as `claude-adapter.test.mts` does:
  - a `tool.before` handler that denies gives `permissionDecision: "deny"` with its text;
  - a `tool.after` handler that returns `` `${e.ok} ${e.command}` `` gives `false echo hi; exit 3` when the payload names a transcript with exit code 3, and `undefined echo hi; exit 3` without one;
  - a `turn.end` block prints exactly `{"decision":"block","reason":"fix it"}` for `Stop` and for `SubagentStop`, and its `ack` wrote its file;
  - `PermissionRequest`, invalid JSON and an empty stdin give code 0 and empty stdout;
  - `SessionStart` with a `turn.end` handler installed gives context containing `needs track-background-work for turn.end, which codex does not meet`;
  - SIGTERM while an armed `PreToolUse` handler waits (it writes a file once armed; poll that file with `until`) prints the armed deny and exits 0;
  - a process `cwd` in a subfolder of a linked worktree gives the worktree's top level as `repoRoot`;
  - with the process in the main checkout and the payload `cwd` in a subfolder of a linked worktree whose handler denies, the deny of that worktree comes back with its `repoRoot`, and the main checkout's handler is not called; without `codex.mjs` in that worktree, with `cwd` in another repository, and with `cwd` outside any checkout, stdout is empty and the code is 0;
  - `main` called in process with a `spawn` that rejects and a `cwd` in a subfolder still runs the repo's handler with the repo as `repoRoot`;
  - a payload `cwd` through a symlink to the repo gives repo-relative `files` for a patch.
- [ ] **Step 2: Build and run it.** Expected: FAIL, `codex.mjs` does not exist.
- [ ] **Step 3: Implement `codex.mts`.** `locate`: when `resolved`, `{ root: cwd }`. Else `at` is the payload `cwd` when it is a non-empty string, otherwise `cwd`, and `compareCheckouts(at, cwd, spawn)` decides: `skip` stays `skip`; `same` gives `spelledAs(at, top)`, or without a `top` the nearest ancestor of `cwd`, itself included, that holds `.agents/harness/hook-runtime/codex.mjs`, else `cwd`; `other` gives that root with `delegate: { entry: <root>/.agents/harness/hook-runtime/codex.mjs, cwd: <root>, env }`. `complete`: on `tool.after` set `event.ok` to `callOutcome(payload)` when it is not `undefined`. No `configuredTimeout` or `usage`.
- [ ] **Step 4: Build, run it and the Claude Code files of Task 1 Step 7.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(hook-runtime): add the Codex CLI hook entry`.

### Task 5: Install, check, capabilities (tasks 3.1 to 3.3)

**Files:**
- Modify: `modules/hook-runtime/api/lib/install.mts`, `modules/hook-runtime/api/lib/install.test.mts`, `cli.mts`, `cli.test.mts`, `modules/hook-runtime/tests/integration/install-cli.test.mts`, `modules/hook-runtime/tests/integration/cli-runtime.test.mts`

**Interfaces:**
- Produces: `DEFAULT_CODEX_COMMAND: string`; `mergeCodexHooks(repoRoot: string, command: string, events: HookEvents): { code: number; messages: string[] }`; `codexTimeoutIssues(repoRoot, command, events): string[]`; `installHookRuntime` options `codexEvents?: HookEvents`, `codexCommand?: string`.
- Consumes: `CODEX_EVENTS`, the Codex `ADAPTER`.

- [ ] **Step 1: Write the unit tests** in `install.test.mts`:
  - `mergeCodexHooks` in an empty repo creates `.codex/hooks.json` with one entry per event, no `matcher`, the command and the timeout;
  - with a foreign `Stop` entry and a top-level `description`, both stay, the foreign entry is `Stop[0]` and the runtime's is `Stop[1]`; a second run leaves the bytes as they are;
  - text with a comment is refused with code 1, the message names `codex.mjs`, and the bytes stay;
  - `installHookRuntime` with a refused `.codex/hooks.json` writes nothing to `.claude/settings.json`, and without `codexEvents` creates no `.codex`.
- [ ] **Step 2: Run them.** Expected: FAIL, `mergeCodexHooks` is not exported.
- [ ] **Step 3: Implement.** `planClaude` becomes `planHookFile({ file, command, events }: { file: string; command: string; events: HookEvents }): WritePlan`, and `claudeTimeoutIssues` becomes a wrapper of `hookTimeoutIssues(repoRoot, rel, command, events)`, whose messages start with the relative file name. Split `planHookFile` where it meets the lint limit.
- [ ] **Step 4: Write the CLI integration tests:** `install` prints a line with `.codex/hooks.json` and `/hooks`; a second `install`, and an `update` over an older copy with right entries, print no such line and keep the file's bytes; `check` fails on `Stop` with timeout 60 naming `.codex/hooks.json`, `Stop`, `60`, `1800` and the update command, fails on a file that is not JSON, and passes without the file; `capabilities` prints `codex adapter (verified on 0.180.0)` with `track-background-work` as `not met`. An update of only a Codex timeout prints the trust line and not the Claude Code restart line.
- [ ] **Step 5: Implement in `cli.mts`.** Pass `CODEX_EVENTS` and `DEFAULT_CODEX_COMMAND`. Trust line, when a message names `.codex/hooks.json` as added or updated: `Codex skips new and changed hooks until you trust them: open Codex in this repository and review .codex/hooks.json in /hooks`. Limit the Claude Code restart line to messages about `settings.json`.
- [ ] **Step 6: Prove the command in a shell** (integration): run `DEFAULT_CODEX_COMMAND` with `/bin/sh -c` and a `Stop` payload on stdin from a subfolder of an installed repo (a handler's block comes back), from a linked worktree with the runtime (its own `repoRoot`), from a worktree without it, and from a folder outside any checkout. The last two print nothing to stdout and exit 0.
- [ ] **Step 7: Run the changed test files, typecheck and lint.** Expected: PASS.
- [ ] **Step 8: Commit** `feat(hook-runtime): install and check the Codex hook file`.

### Task 6: Wire contract (task 4.1)

**Files:**
- Create: `agent.host-codex.json` in `contracts/harness-events/examples/harness.versions/`, `harness.verify_run/` and `harness.rule/`
- Modify: `contracts/harness-events/contract.json`, `contracts/harness-events/examples/index.json`, `contracts/harness-events/acknowledged.json`, `contracts/harness-events/README.md`, `modules/telemetry/skills/agent-harness-telemetry/references/events.md`
- Test: `tests/unit/harness-contract.test.mts`, `modules/hook-runtime/tests/integration/codex-entry.test.mts`

- [ ] **Step 1: Add the tests.** In `harness-contract.test.mts`, one case per event with the file `<event>/agent.host-codex.json` that proves `{ field: 'agent.host', value: 'codex' }`, built like the `opencode` cases with the host `codex`. In `codex-entry.test.mts`: a local receiver and a settings file in the isolated home, as `telemetry.test.mts` does; a `SessionStart` with `source: "startup"` posts one record with `event.name` `harness.versions`, `agent.host` `codex` and `event.version` 1; `source: "compact"` posts none; a `Stop` posts no `harness.usage`. Read the allowed `agent.host` values from `contract.json` and assert that they include the sent one.
- [ ] **Step 2: Run both.** Expected: FAIL, the contract does not allow `codex` and the examples are missing.
- [ ] **Step 3: Add `codex`** to `agent.host` `values` of `harness.versions`, `harness.verify_run` and `harness.rule` and to the same rows of `events.md`. In the contract's `README.md`, add it to the `agent.host` row of "All events" with "not sent in `harness.usage`", and name the `agent.host-codex` cases where "Examples" names the `opencode` ones. Leave `harness.usage` and every `eventVersion` alone.
- [ ] **Step 4: Generate the examples:** run `harness-contract.test.mts` once with `HARNESS_CONTRACT_WRITE=1`. Check that the diff only adds the three files and their index rows, then run the test without the variable. Expected: PASS.
- [ ] **Step 5: Acknowledge** last, because the examples and the test are part of the fingerprint, with the exact contract entry of "Decided without you" as the note: `node scripts/harness-contract.mts acknowledge --note "<text>"`. Then run `pnpm run contract:check` and `tests/unit/harness-contract.test.mts`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(hook-runtime): allow codex as a harness event host`.

### Task 7: Docs and release data (tasks 5.1 to 5.3)

**Files:**
- Modify: `modules/hook-runtime/skills/agent-harness-hook-runtime/SKILL.md`, `modules/onboarding/skills/harness-setup/SKILL.md`, `modules/onboarding/skills/harness-setup/references/hook-runtime.md`, the `SKILL.md` of `agent-harness-verify-gate`, `agent-harness-rule-engine`, `agent-harness-hooked-rules`, `agent-harness-conductor-guards`, `agent-harness-superspec-guards` and `agent-harness-telemetry`, `modules/hook-runtime/module.json`, `.claude-plugin/marketplace.json`, `README.md`, generated `AGENTS.md` files, eight `tool.json` files
- Test: `modules/hook-runtime/tests/unit/agent-harness-hook-runtime.test.mts`, `modules/onboarding/tests/unit/harness-setup.test.mts`

- [ ] **Step 1: Add the unit tests.** The hook runtime skill has a `## Trust on Codex` section naming `/hooks`, `.codex/hooks.json`, `hash`, `untrusted` and `worktree`. The setup reference names the same, `CODEX_HOME`, `--dangerously-bypass-hook-trust` and `isolated`. Every `SKILL.md` whose untrusted-checkout paragraph names `.claude/settings.json` also names `.codex/hooks.json` there.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Write the hook runtime skill:** the third adapter and its unmet requirement; the `.codex/hooks.json` row and timeouts; a Codex column in the three adapter tables, from design D2; the handler notes for `ok`, `files`, `skill` and `background`; the section `Trust on Codex` with the first four points of design D6; host notes for a failed `apply_patch`, a command that outlives its call, a subagent's compaction (no `session.start` follows), a call aimed at another checkout, and text over about 2,500 tokens. Name no setup skill.
- [ ] **Step 4: Write the setup reference:** the third host config in Onboard steps 1 and 4, a trust step before "Verify live", the trust check and the diff review in Update, the entries to delete in Remove, and the unattended-run text of design D6. In `harness-setup`'s `SKILL.md`, add `.codex/hooks.json` to the host configs only the runtime writes.
- [ ] **Step 5: Edit the other skills:** `.codex/hooks.json` in the warnings; in the verify gate skill, that on Codex a running subagent is not known at a turn end; in the telemetry skill, that Codex sends the harness events except `harness.usage`, and that Codex's own OpenTelemetry is not covered.
- [ ] **Step 6: Release data.** Name Codex CLI in the hook runtime's `module.json` description, its skill description, marketplace entry and README row; run `node scripts/modules.mts map`. Set `hook-runtime` to 0.13.0; add one patch step to `commits`, `conductor-guards`, `hooked-rules`, `instruction-files`, `rule-engine`, `superspec-guards` and `verify-gate`.
- [ ] **Step 7: Verify.** `pnpm run test:unit`, `pnpm run lint`, `pnpm run check:modules`, `node scripts/skills.mts validate`, `claude plugin validate .`. Expected: PASS.
- [ ] **Step 8: Commit** `docs(hook-runtime): explain Codex CLI hooks and their trust`.

### Task 8: Live proof (tasks 6.1, 6.2)

**Files:**
- Modify: `brainstorm.md` of this change (the assumption list gets the result)

- [ ] **Step 1: Prepare** a scratch repository outside this checkout: install Codex CLI 0.180.0 with the command in the probe's header, run `install` of the built `hook-runtime`, then of `verify-gate`, and set `verify-gate.command` to a script that fails with the text `PROBE-VERIFY` while `a.txt` exists.
- [ ] **Step 2: Run the four scenarios in parallel**, each on its own copy of that repository and its own work folder: `AGENT_HARNESS_TRACE=1 node probe/codex-probe.mjs <codex> <work> <scenario> --repo <copy>`.
- [ ] **Step 3: Check.** In `edit`, the model is sent a text with `PROBE-VERIFY`, and `trace.jsonl` lists `session.start`, `prompt`, `tool.after` and `turn.end`. In `shell`, no `hook ... failed` text reaches the model. In `subagent`, `trace.jsonl` has two `turn.end` lines or more. In `compact`, it has a `compact` line and a second `session.start`. Codex exits 0 in all four.
- [ ] **Step 4: Record** the version, the date and what was seen under the assumptions in `brainstorm.md`.
- [ ] **Step 5: Run the full checks**, the parts that do not depend on each other in parallel: `pnpm run check`, `node scripts/skills.mts validate`, `node scripts/skills.mts scan`, `claude plugin validate .`. Expected: PASS.
- [ ] **Step 6: Commit** `docs(hook-runtime): record the live Codex CLI check`.
