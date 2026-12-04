# Harness Event Contract Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Write down the wire contract of `harness.versions`, `harness.verify_run` and the Verify phase report, prove every field and value against the real sending code, publish example bodies, and guard the contract against silent change.

**Architecture:** A checked-in `contracts/harness-events/` folder (contract, examples, acknowledged fingerprint) is the single source. Unit tests post each example case through the real builders and `postRecords` and compare with the example file; integration tests post through the built hook entries for values only a real run yields. `scripts/harness-contract.mts` fingerprints the contract set and diffs the contract against the merge base; `pnpm run check` and the verify command run it; a hooked rule states the duty to tell the user.

**Tech Stack:** Node 26 for repo scripts (`.mts`, no build), Node 24 built-ins for shipped-tool tests, `node:test`, `node:assert/strict`, Biome.

**Spec:** `openspec/changes/prove-harness-event-contract/specs/harness-event-contract/spec.md`, `design.md` (D1–D4), `brainstorm.md`, task #108.

## Global Constraints

- Do not change what any tool sends. If a test shows the code differs from the contract written from it, stop and report (task "If it does not fit"); never edit `src/shared/lib/telemetry.mts`, `src/verify-gate/lib/*.mts` (non-test) or `src/hook-runtime/**` (non-test) in this change.
- No new dependency. No `tool.json` bump, no `pnpm run harness:update` (no shipped file changes).
- Never change or delete existing tests to make them pass.
- After Task 5, any change to a fingerprinted file (even a lint fix in a contract test) needs a new `acknowledge` with a note naming the change; list each such note in `evidence.md` and the PR as what the user is told.
- `src/**/*.test.mts` use only Node built-ins and run on Node 24.0.0; unit tests start no outside program.
- Biome: functions ≤ 15 cognitive complexity and ≤ 80 lines; no override.
- Conventional Commits (`test:`, `feat:`, `docs:`, `chore:`).
- Example fixed inputs (design D2): time 1767225600000 ms, session `ses-example`, agent `main` (subagent case `agent-example`), host `claude-code` (`opencode` for the `time_source` `host`/`receipt-late` cases and `versions/all-fields`), `duration_ms` 1234, verify-run time from `receivedAt` (→ `receipt`) by default.
- Run one unit test file with `node scripts/unit-tests.mts <file>` (`pnpm run test:unit <file>` runs every unit test); one integration file with `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test <file>`.
- The check's warning text is exactly the one in design D4 (`harness event contract changed: <files>. Tell the user before going on: ...`).

## Review Focus

- A `phases` value with more than 32 entries or `ms` above 86 400 000 → contract states the caps; Task 2 adds a case `harness.verify_run/phases-capped.json` from 33 lines with one `ms` 90 000 000.
- An untimed result (non-finite `durationMs`) is never sent → `runRecord` returns null; Task 1 lists it under `notSent` and Task 2 asserts `runRecord` returns null for `durationMs: NaN`.
- `harness.versions` for a subagent or after compact is not sent → contract `notSent` entry; Task 4 asserts no record for `SessionStart-compact`.
- An OpenCode host gives `agent.host` `opencode` and `receipt-late` on turn end → Task 2 case `time_source-receipt-late` uses host `opencode`.
- `acknowledged.json` missing or malformed → `check` fails with the same warning (Task 5 test).

---

### Task 1: Contract file and README (tasks 1.1)

**Files:**
- Create: `contracts/harness-events/contract.json`, `contracts/harness-events/README.md`
- Create: `openspec/changes/prove-harness-event-contract/rfc-differences.md`, `openspec/changes/prove-harness-event-contract/coverage-gap.md`

**Interfaces:**
- Produces: `contract.json` with the shape of design D1: `eventVersion: 1`, `envelope`, `events["harness.versions"|"harness.verify_run"].attributes[key] = {type: "string"|"int", presence: "always"|"optional", values: string[]|null, rule: string}`, `events[...].notSent: {rule: string, values?: Record<string,string[]>}[]` (always an array), `envelope.timeUnixNano` per event (`harness.verify_run`: trigger time; `harness.versions`: send time), `phaseReport`.

- [ ] **Step 1:** Read `logRecordEntry` (`src/shared/lib/telemetry.mts`), `runRecord`/`timeOf`/`blockFields` (`src/verify-gate/lib/report.mts`), `versionFields`/`reportSessionStart` (`src/hook-runtime/lib/versions.mts`), `parseLine`/`formatLine`/`encodePhases` (`src/verify-gate/lib/phases.mts`), `exitKindOf` (`src/verify-gate/lib/run.mts`), `scripts/verify-phases.mts`.
- [ ] **Step 2:** Write `contract.json`. Attributes: both events `event.name` (string, always, the event's name), `event.version` (int, always, `["1"]`), `session.id`, `agent.id` (string, always, rule), `agent.host` (string, always, `["claude-code","opencode"]`). Verify run: `trigger` `["edit","task","turn-end"]`, `status` `["passed","failed"]`, `exit_kind` `["exit","timeout","signal","spawn-error"]` (with `aborted` under `notSent`), `duration_ms` int always, `block_n`/`block_limit` int optional (rules from `blockFields`), `phases` string optional, `time_source` `["host","receipt","receipt-late"]`. Versions: `harness.tools`, `harness.config`, `harness.skills`, `build.config` string optional with their rules. `notSent`: status `skipped`/`contended`, untimed result, `exit_kind` `aborted`, versions for a non-`main` agent or after compact, no endpoint.
- [ ] **Step 3:** Write `README.md`: what the folder is, the attribute tables, the example layout and `index.json`, how server-config copies them, and the acknowledge procedure (tell the user what it may break, then `node scripts/harness-contract.mts acknowledge --note "..."`).
- [ ] **Step 4:** Write `rfc-differences.md`: each difference between `contract.json` and the RFC Field reference (at least: `time_source` not in RFC; `aborted` never sent; `phases` entry format with optional cached flag and the `other` fallback; envelope `body`/scope/`timeUnixNano` not in RFC; `build.config` added; `harness.skills` absent rule).
- [ ] **Step 5:** Copy the 19 unproved cells from the attempt-1 matrix (`$(git rev-parse --git-common-dir)/worktrees/fix-108-freeze-the-harn-1ec4055c23896d00/agent-harness/evidence-108/matrix.md`, else the table in issue #108's first comment) into `coverage-gap.md`, one row per field, value and level, each marked `producer` (this change proves it) or `receiver` (server-config#17).
- [ ] **Step 6:** `node -e "JSON.parse(require('fs').readFileSync('contracts/harness-events/contract.json','utf8'))"` exits 0. Commit `docs(contracts): write the harness event contract`.

### Task 2: Unit contract tests and examples (tasks 1.2)

**Files:**
- Create: `src/shared/lib/harness-contract.test.mts`
- Create: `contracts/harness-events/examples/harness.verify_run/*.json`, `contracts/harness-events/examples/harness.versions/*.json`, `contracts/harness-events/examples/index.json`

**Interfaces:**
- Consumes: `contract.json` (Task 1); `runRecord`, `encodePhases`, `versionFields`, `postRecords` as on `main`.
- Produces: `index.json` = `[{file: string|null, event: string, field: string, value?: string, absent?: true, note?: string}]` (`value` omitted when `absent`), files relative to `examples/`; one `file: null, note: "never sent"` row per value of each `notSent.values` (`skipped`, `contended`, `aborted`).

- [ ] **Step 1: Write the test with a case table.** `const CASES: {file, event, proves: {field: string, value?: string, absent?: true}[], body: () => Promise<unknown>}[]`, where `body` returns the parsed JSON the real code posted and each `proves` item becomes one `index.json` row. Required rows are listed in design D2 (`harness.verify_run/default.json`, `harness.versions/all-fields.json`, `harness.versions/no-optional-fields.json`); every other case proves its one value. A `phases` row's `value` is the whole posted string. Verify-run cases call `runRecord(gateResult, trigger, ctx, charge)` with a `ctx` like `report.test.mts` but `sessionId: 'ses-example'`, `receivedAt: 1767225600000`, no `hostCreatedAt` (→ `time_source` `receipt`), then `postRecords('http://example.invalid', [record], capture)`. Time cases: `time_source-host` (host `opencode`, `hostCreatedAt` 1767225600000), `time_source-receipt-late` (host `opencode`, trigger `turn-end`, `receivedAt`). One case per: trigger ×3, status ×2, exit_kind `exit`/`timeout`/`signal`/`spawn-error`, `block_n` (trigger `turn-end`, charge `{charged:true,n:2}`), `block_limit` (trigger `turn-end`, charge `{charged:false,limit:10}`), `phases` absent (`absent: true`, no `phases` on the result), host `opencode`, `agent.id` `agent-example`, phases: `encodePhases` of lines for each of `build`,`test`,`lint`,`typecheck`, an unknown name (→`other`), `cached:false` (→`:0`), `cached:true` (→`:1`), and `phases-capped` (33 lines, one `ms` 90000000). File names follow design D2: `<field>-<value>.json`. Versions cases call `reportSessionStart({repoRoot, host, agentId: 'main', sessionId: 'ses-example', env: {HOME: tmpHome}, send: capture})` with `tmpHome/.config/agent-harness/telemetry.json` = `{"endpoint":"http://example.invalid"}` and `mock.method(Date, 'now', () => 1767225600000)` restored after the case. `all-fields`: host `opencode`; repo from fixed strings (`.agents/harness.json` `{"hook-runtime":{"buildFiles":["build.txt"]}}`, `build.txt` `build\n`, `.agents/harness/lock.json` with two tools at fixed versions); `tmpHome/.cache/opencode/skills/c1/demo/SKILL.md` = the `STAMPED_SKILL` text of `tests/integrations/hook-runtime/telemetry.test.mts` (release `0.9.0`). `no-optional-fields`: host `claude-code`, empty repo, empty home besides the settings. Read the `SessionStartReport` type in `src/hook-runtime/lib/versions.types.mts` for the exact field names. Find `contracts/` from `import.meta.dirname`.
- [ ] **Step 2: Assertions.** For each case: `assert.deepEqual(await body(), JSON.parse(readFileSync(example)), DUTY)` where `DUTY` is the constant warning text of design D4. Then: the `(file, field, value)` rows from `CASES` equal the `index.json` rows with a file, in both directions (rows with `file: null` are compared with the contract's `notSent.values` instead); every `phaseReport.names` entry and both `:0`/`:1` cached flags occur in some `phases` row; every attribute key in every posted body is in `contract.json` for its event with matching type (`intValue` ↔ `int`); every attribute and fixed value of `contract.json` has an `index.json` entry (file or `note: "never sent"`); `runRecord` returns null for `status` `skipped`, `contended` and `durationMs: NaN`; every index row with a file has `field` = `value` (as `stringValue` or `intValue`) in its example body, every `absent` row lacks `field`; every posted `event.version` deepEquals `{intValue: String(contract.eventVersion)}` and the contract's `event.version.values` equal `[String(contract.eventVersion)]`.
- [ ] **Step 3: Generate examples.** With `HARNESS_CONTRACT_WRITE=1` the test writes each posted body as `JSON.stringify(parsed, null, 2) + '\n'` and `index.json` instead of comparing (the write mode stays in the test; the Task 5 fingerprint makes any regeneration loud). Run `HARNESS_CONTRACT_WRITE=1 node scripts/unit-tests.mts src/shared/lib/harness-contract.test.mts`, then inspect each file against `contract.json`. A mismatch with the contract is a stop (Global Constraints), not an edit.
- [ ] **Step 4:** `node scripts/unit-tests.mts src/shared/lib/harness-contract.test.mts` passes without the variable. Commit `test(telemetry): prove the harness event contract with example bodies`.

### Task 3: Real-run verify contract tests (tasks 2.1)

**Files:**
- Create: `tests/integrations/verify-gate/contract.test.mts`

**Interfaces:**
- Consumes: helpers copied into this file from `tests/integrations/verify-gate/telemetry.test.mts` (`installed`, `homeDir`, `withAddress`, `recordingReceiver`, `claude`, `verifyRecords`, `valuesOf`, `taskTrigger`). Keep them local: no new shared helper module, so the guard's fingerprint covers all the contract tests run.

- [ ] **Step 1:** Test `exit_kind signal`: command `sh -c 'kill -KILL $$'`; Stop payload; assert `valuesOf(record).exit_kind` deepEquals `{stringValue:'signal'}` and `status` `{stringValue:'failed'}`.
- [ ] **Step 2:** Test `exit_kind spawn-error`: command `[join(r.dir,'missing-command')]`; assert `{stringValue:'spawn-error'}`.
- [ ] **Step 2b:** Test `exit_kind timeout`: the slow-script setup of the existing timeout test (`timeoutSeconds: 1`, `sleep 3`); assert `valuesOf(record).exit_kind` deepEquals `{stringValue:'timeout'}`.
- [ ] **Step 3:** Test `trigger task` via `taskTrigger`; assert `{stringValue:'task'}` and `time_source` deepEquals `{stringValue:'receipt'}` (Claude gives no host time).
- [ ] **Step 4:** Test subagent: `PreToolUse-Write-agent`, then write `notes2.md` with `from-subagent\n` (the fixtures' file, as `editTrigger` writes `README.md`), then `PostToolUse-Write-agent`; assert `agent.id` is a `stringValue` not equal to `'main'` and equal to the fixture's `agent_id`.
- [ ] **Step 5:** Test phases: command writes to `$VERIFY_PHASES_FILE` lines `{"phase":"build","ms":5,"ok":true}`, `{"phase":"typecheck","ms":6,"ok":true,"cached":false}`, `{"phase":"weird","ms":7,"ok":false}`; assert `phases` deepEquals `{stringValue:'build:5:1,typecheck:6:1:0,other:7:0'}`.
- [ ] **Step 6:** Test aborted: reuse the "worker retired at the hook deadline" setup; assert `verifyRecords(receiver).length === 0` after the hook returns plus 2 s.
- [ ] **Step 7:** The file passes (`node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/verify-gate/contract.test.mts`). Commit `test(verify-gate): prove verify run values through the built hooks`.

### Task 4: Real-run versions contract test (tasks 2.2)

**Files:**
- Create: `tests/integrations/hook-runtime/contract.test.mts`

**Interfaces:**
- Consumes: helpers copied into this file from `tests/integrations/hook-runtime/telemetry.test.mts` (its repo setup such as `runtimeRepo`, `homeDir`, `withAddress`, `recordingReceiver`, the `claude.mjs` runner and the attribute readers), kept local like Task 3's.

- [ ] **Step 1:** Test: installed repo with `.agents/harness.json` `hook-runtime.buildFiles: ["build.txt"]` and `build.txt`; run `SessionStart-startup`; assert `build.config` deepEquals `{stringValue: <first 12 hex of sha256("build.txt\n" + sha256hex(content) + "\n")>}` and `harness.config` equals the first 12 hex of sha256 of the raw config bytes.
- [ ] **Step 2:** Test: `SessionStart-compact` sends no `harness.versions` record, and a `SessionStart` whose agent is not `main` (call `reportSessionStart` from the built `lib/versions.mjs` with `agentId: 'agent-example'` and a capturing `send`) sends nothing.
- [ ] **Step 3:** Run the file; passes. Commit `test(hook-runtime): prove build.config through the built hook`.

### Task 5: Guard script (tasks 3.1)

**Files:**
- Create: `scripts/harness-contract.mts`, `scripts/harness-contract.test.mts`, `contracts/harness-events/acknowledged.json`

**Interfaces:**
- Produces: `CONTRACT_FILES: string[]` (the three test paths, `scripts/harness-contract.mts`, and `tests/support/fixtures/claude/{PreToolUse-Write-agent,PostToolUse-Write-agent,PreToolUse-Bash,PostToolUse-Bash,PreToolUse-Edit,PostToolUse-Edit,SessionStart-compact,SessionStart-startup,Stop}.json` plus any other fixture Tasks 3–4 read), `acknowledged.json` = `{fingerprint: string, files: Record<string,string>, note: string}`, `fingerprint(entries: {path: string; content: Buffer}[]): string`, `contractBreaks(base: Contract, head: Contract): string[]` (one message per removed event/attribute/value, changed type, `always`→`optional`; empty when `head.eventVersion > base.eventVersion`), `checkMessage(changed: string[]): string`, `parseArgs(argv: string[]): {command: 'check'|'acknowledge', base?: string, note?: string}`, `main(argv: string[], deps?: {root?: string, git?: (args: string[]) => string}): number`.

- [ ] **Step 1: Failing tests** in `scripts/harness-contract.test.mts`: `fingerprint` is order-independent and changes with any byte; `contractBreaks` reports a renamed attribute (`exit_kind`→`exitKind` gives a "removed exit_kind" message), a removed value, `int`→`string`, `always`→`optional`; returns `[]` for an added attribute or value and for any change with a raised `eventVersion`; `checkMessage(['a'])` contains `Tell the user before going on`, `agent-stats`, `acknowledge --note`; the `DUTY` constant of `src/shared/lib/harness-contract.test.mts` (read as text) contains the same duty sentence; every `fixtures/claude/<name>.json` named in the two integration contract test files (read as text) is in `CONTRACT_FILES`; `contractBreaks` reports a removed `phaseReport.names` entry and a changed `envelope` key; `parseArgs(['check','--base','abc'])` gives `{command:'check', base:'abc'}`; `parseArgs(['acknowledge'])` gives no note; `main(['check'])` against a temp root with no or malformed `acknowledged.json` returns 1 and prints the warning (make `main` take an optional root for this).
- [ ] **Step 2:** Implement `main(argv: string[], deps: {root?: string, git?: (args: string[]) => string} = {}): number`; the default `git` uses `execFileSync`; tests pass a fake. `main(['check'])`: read files, compare fingerprint with `acknowledged.json` (missing/malformed counts as changed); base = `--base` or `git merge-base HEAD origin/main`, then `git show <base>:contracts/harness-events/contract.json`; any failed or throwing `git` call or absent file → skip the diff with `harness-contract: base comparison skipped (<reason>)` on stderr; print and return 1 on either failure. `main(['acknowledge','--note',text])`: empty note → 1, no write; else write `{fingerprint, files, note}` with a final newline. Changed-file list: compare per-file hashes with `acknowledged.json.files`.
- [ ] **Step 3:** Run `node scripts/harness-contract.mts acknowledge --note "Initial contract written from main at f599df7e; no change to what is sent."`, then `check` exits 0. Tests pass. Commit `feat(scripts): guard the harness event contract`.

### Task 6: Wiring (tasks 3.2)

**Files:**
- Modify: `package.json` (`"contract:check": "node scripts/harness-contract.mts check"`, `check` appends `&& pnpm run contract:check`)
- Modify: `scripts/affected.mts` (`CONTRACT_CHECK = ['node','scripts/harness-contract.mts','check']`, added in `staticChecks` when a path is one of the contract test files or `scripts/harness-contract.mts` (fixtures are global paths and fall back to the full checks, which include the guard); in edit mode a path under `contracts/harness-events/` adds `CONTRACT_CHECK` and the unit runner on `src/shared/lib/harness-contract.test.mts`. Leave `contracts/harness-events/` unknown to `isKnown`, so full mode falls back to the full checks for it)
- Modify: `scripts/verify.mts` (`fullUnits()` includes `CONTRACT_CHECK`, after the tests)
- Test: `scripts/affected.test.mts`, `scripts/verify.test.mts`

- [ ] **Step 1:** Failing tests: `planChecks(['scripts/harness-contract.mts'], 'edit')` includes `CONTRACT_CHECK`; `planChecks(['contracts/harness-events/contract.json'], 'edit')` includes it and the unit runner on `src/shared/lib/harness-contract.test.mts`; `planChecks(['contracts/harness-events/contract.json'], 'full')` is `null`; `planChecks(['README.md'], 'edit')` does not; `fullUnits(planner)` contains `CONTRACT_CHECK`.
- [ ] **Step 2:** Implement; tests pass. Commit `build(verify): run the contract guard in the checks`.

### Task 7: Hooked rule (tasks 3.3)

**Files:**
- Create: `.agents/hooked-rules/repo-harness-event-contract.md`; Modify: `AGENTS.md` (pointer block, by the CLI)

- [ ] **Step 1:** Rule: `pointer: "Harness event contract: tell the user what a change may break before acknowledging; non-additive changes raise event.version"`, no `skills` (gate-only: a rule delivered at a skill never denies), `gates` with the command-position prefix from `repo-harness-tools.md` followed by `node\\s+(?:\\S*/)?scripts/harness-contract\\.mts\\s+acknowledge\\b` (a gate denies the first call with the rule text; the retry passes). No `commands`. Body (< 4096 bytes): the duty, the files covered, the compatibility rule.
- [ ] **Step 2:** `node .agents/harness/hooked-rules/cli.mjs pointers` then `pointers --check` exit 0; `node .agents/harness/hooked-rules/cli.mjs check` exit 0. Commit `docs(hooked-rules): deliver the harness event contract duty`.

### Task 8: Evidence and checks (tasks 4.1)

**Files:**
- Create: `openspec/changes/prove-harness-event-contract/evidence.md`

- [ ] **Step 1:** Coverage table: every attribute and value of `contract.json` → test file and test name; mark each producer row of `coverage-gap.md` (Task 1) with the test that now proves it, and leave receiver rows to server-config#17.
- [ ] **Step 2:** Demonstration in a scratch worktree (`git worktree add --detach` of the current HEAD under the session scratchpad, removed after): rename `exit_kind` to `exitKind` in `contract.json` and one example; capture `node scripts/harness-contract.mts check --base HEAD` output (fingerprint warning plus "removed exit_kind") and the failing unit test; then run `acknowledge` and capture the gate's denial text (this must be the first `acknowledge` call of the session after Task 7, so in Task 5 Step 3 the initial acknowledgement runs before the rule exists; if the gate was already used, capture it in a fresh session, which works because the rule is gate-only); then, after restoring, rename `exit_kind` to `exitKind` in `src/verify-gate/lib/report.mts` in the scratch worktree only and capture the failing unit contract test with its duty message; paste all four into `evidence.md`.
- [ ] **Step 3:** `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check` pass. Commit `docs(openspec): record the contract evidence`.
