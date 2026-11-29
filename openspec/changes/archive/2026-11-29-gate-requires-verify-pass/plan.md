# Gate Requires verify-pass Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A hooked rule gating a shell command can `require` the `verify-pass` proof, and no time cap or
handler failure after the gate matched can let the command through.

**Architecture:** The hook runtime gets `context.failClosed(text)`. After a handler arms at
`tool.before`, any failure of that handler (including a deadline or a dead worker) becomes a deny. The
hooked-rules handler parses `requires`/`exempt`, matches `requires` gates unlocked, arms, resolves proofs
in parallel under a cutoff 1.5 s before its deadline, and feeds the results into the pure `decide()`. The
Claude Code `PreToolUse` timeout rises to 30 s so the nested limits fit, and install/check keep
`.claude/settings.json` in line.

**Tech Stack:**
- Source: strict TypeScript, erasable syntax, in `src/`, built to `.mjs` by `pnpm run build`.
- Tests: `node:test` `.mjs` in `tests/agent-harness/`. They import the **built** assets, so run
  `pnpm run build` before every test run.

**Spec:** `openspec/changes/gate-requires-verify-pass/`. Read `design.md` (D1–D7) and
`specs/{hooked-rules-delivery,agent-hook-runtime,harness-tool-install}/spec.md`.

## Global Constraints

**Edits and builds**
- Never edit `skills/*/assets/` or `.agents/harness/` by hand. Run `pnpm run build` /
  `pnpm run harness:update`.
- `vendored.test.mjs` requires `.agents/harness/<tool>` to equal the built assets byte for byte. So every
  task that changes a tool ends with `pnpm run harness:update` before `pnpm test`. A same-version update
  is allowed: `planTool` skips only when the version and the hashes match.
- Type-only declarations go in `*.types.mts` or inside a type. A comment above a type ships orphaned.
- Tests stay `.mjs` and must not import `.mts`. CI also runs them on Node 22.0.0.

**Versions**
- hook-runtime 0.3.0 (Task 1), verify-gate 0.2.5 (Task 2, which changes the shared `install.mts` it bundles), hooked-rules 0.3.0 (Task 3). Bump each once in this PR.
- hooked-rules `MIN_RUNTIME = '0.3.0'`.

**Values the spec pins**
- Claude Code `PreToolUse` timeout: 30 s. Other events keep their values.
- hooked-rules `timeouts['tool.before']`: 20000 ms.
- Proof cutoff: `PROOF_RESERVE_MS = 1500` before the handler deadline (more than the ledger `WAIT_MS` of 1000 ms).

**Texts the spec pins**
- Proof timeout: `<name>: proof timed out`.
- A proof fails when its value is anything `!== null`. An empty string becomes `<name>: proof failed` (never a truthiness check).
- Armed rules-handler line: `hooked-rules could not check <names>; retry the command`, with the names joined by `, `.
- Armed deny text: `<armed text>\n\n<failure line>`, where the failure line is the existing
  `hook <name> failed on tool.before: <reason>` line from `failureNotice`.
- Requires deny text: the rule text, `\n\n`, then the failure texts in `requires` order joined by
  `\n\n`.

**Process**
- Commits follow Conventional Commits.

## Review Focus

1. **The proof resolves after the event ended.** A proof promise that settles after the cutoff must not
   throw into an unhandled rejection or write the ledger. Covered by Task 4 Step 1
   `slow proof denies at the cutoff and leaves no unhandled rejection`.
2. **Several segments, only one exempt.** For `git push --dry-run && git push`, the second segment still
   requires the proof. Covered by Task 3 Step 1 `exempt applies per segment`.
3. **A deny-once rule and a requires rule both match one command.** Both texts are joined under the
   cap, and only the deny-once rule is recorded pending. Covered by Task 3 Step 1
   `mixed deny-once and requires rules`.
4. **A settings file the user hand-edited.** A foreign `PreToolUse` entry with its own timeout keeps
   that timeout and its position. Covered by Task 2 Step 1 `update corrects only the runtime timeout`.
5. **Arming and then returning null.** The command must run, so arming never blocks a proof that held.
   Covered by Task 1 Step 1 `null after arming passes`.

---

### Task 1: Runtime fail-closed arming

**Files:**
- Modify: `src/shared/lib/handler.types.mts` (`HandlerContext`)
- Modify: `src/hook-runtime/lib/runtime.mts` (`runHandler`, `proof` ctx)
- Modify: `src/hook-runtime/lib/worker-entry.mts` (`buildContext`)
- Modify: `src/hook-runtime/lib/supervisor.mts` (message switch next to `trace`; the event-proxy ctx)
- Modify: `src/hook-runtime/lib/claude-adapter.mts` (`CLAUDE_EVENTS.PreToolUse: 30`)
- Modify: `src/hook-runtime/claude.mts` (`hostDeadline` from the smaller of `CLAUDE_EVENTS` and the configured timeout)
- Modify: `src/hook-runtime/tool.json` (version `0.3.0`)
- Test: `tests/agent-harness/runtime.test.mjs`, `supervisor.test.mjs`, `failure.test.mjs`, `opencode-adapter.test.mjs`, `claude-adapter.test.mjs`

**Interfaces:**
- Produces: `HandlerContext.failClosed(text: string): void`.
  - It is honored only when `event.type === 'tool.before'` and the call is still open.
  - An empty or non-string text is ignored, and a later call replaces the text.
- Produces: worker message `{type: 'fail-closed', requestId, text}`.

- [ ] **Step 1: Write the failing runtime tests** in `runtime.test.mjs`. Use `rt([...]).dispatch({type: 'tool.before', tool: {kind: 'shell'}, command: 'x'}, ids)`:
  - `armed handler that throws denies`: `handle(e, c) { c.failClosed('R'); throw new Error('boom'); }` → `out.deny` starts with `'R\n\nhook a failed on tool.before: boom'`.
  - `armed handler past its deadline denies`: `timeouts: {'tool.before': 50}`, arms, then `await new Promise(() => {})` → `out.deny` starts with `'R\n\n'` and contains `'timed out'`.
  - `armed invalid value denies`: arms, then returns `{context: 'x'}` → deny.
  - `null after arming passes`: arms, then returns `null` → `out.deny === undefined`.
  - `arming on tool.after is ignored`: arms at `tool.after`, then throws → no deny, and the notice is given as before.
  - `empty text does not arm`: `c.failClosed('')`, then throws → no deny.
  - `unarmed throw still fails open`: existing behavior → no deny.
- [ ] **Step 2: Write the failing worker tests** in `supervisor.test.mjs`. Use the existing worker-fixture pattern:
  - `fail-closed message arms the busy event`: the handler arms and never settles → the event result is a deny with the armed text.
  - `worker exit after arming denies`: arms, then `process.exit(1)` → deny.
  - `late fail-closed is dropped`: a message whose `requestId` belongs to an ended event does not arm the next one. The next event's handler throws, so arming would show: expected a fail-open notice and no deny.
  - `timer throw after arming denies`: arms, then `setTimeout(() => { throw new Error('late') }, 0)` and never settles → deny with the armed text and `late`.
  - `a proof cannot arm`: a proof check that calls `ctx.failClosed('x')` and returns null, and a requesting handler that throws after the proof answered → a fail-open notice and no deny. Add the same test to `runtime.test.mjs` (Step 1): in process, the proof's `ownerCtx = {...ctx}` copies the requesting event's `failClosed`, so only the no-op override prevents arming.
  - `replenish survives a Worker constructor failure`: `startWorker(toolDir, {loadBudgetMs, tool, createWorker})` gains a test-only `createWorker` option (default: the current `new Worker(ENTRY, …)` call). `HandlerPool` stores it, and the `WorkerRecord` constructor uses it instead of calling `new Worker` itself (`supervisor.mts:293`). A throw there happens after `generations.set(this.gen, this)` (`:292`), so `HandlerPool.spawnWorker` catches it and calls `generations.delete`. `spawnWorker` is called from `replenish` (`:687`), `acquire` (`:704`) and `runProof` (`:755`); all three must survive the throw. Pass one that throws on its second call; an armed worker exits → no unhandled rejection, and the event still denies.
- [ ] **Step 3: Write the failing host tests.**
  - `failure.test.mjs` (spawned `claude.mjs`): an armed throwing handler at `PreToolUse` prints `hookSpecificOutput.permissionDecision: "deny"` and exits 0.
  - `opencode-adapter.test.mjs`: the same handler makes `execute.before` throw the deny text.
  - `claude-adapter.test.mjs`: change the existing event table assert (`claude-adapter.test.mjs:25-35`, `PreToolUse: 10`) to `PreToolUse: 30`.
  - `failure.test.mjs` `stale settings timeout still denies`: the fixture handler declares `timeouts: {'tool.before': 20000}`. Settings give the runtime's `PreToolUse` entry `timeout: 10`, and the armed handler never settles → the deny is printed 3–4.5 s after spawn (work deadline 10 − 7 s).
  - `failure.test.mjs` `unparsable settings use the mapped timeout`: same handler, invalid JSON in `.claude/settings.json` → the handler sees `ctx.deadline - Date.now() > 15000`.
  - `failure.test.mjs` `delegated checkout uses the session timeout`: the session project's settings give 10 s, and the linked worktree's give 30 s with an armed never-settling handler → the deny is printed within 4.5 s.
  - `claude-adapter.test.mjs` `crashOutput`, a unit test of the exported pure function:
    - `{armed: {a: 'R'}, written: false, reason: 'x'}` → the `PreToolUse` deny JSON with `R\n\nhook-runtime failed on tool.before: x`.
    - `{armed: {b: 'B', a: 'A'}, …}` → the texts joined in name order (`A`, then `B`).
    - `{armed: {}, …}` → `null`.
    - `{armed: {a: 'R'}, written: true, …}` → `null`.
  - `runtime.test.mjs` `onArm clears after a null result`: a handler that arms and returns null → `onArm` is called with `('a', 'R', 'arm')` and then `('a', null, 'result')`.
  - `runtime.test.mjs` `onArm keeps a valid deny`: a handler that arms and returns `{deny: 'D'}` → the last `onArm` call is `('a', 'D', 'result')`, never `null`.
  - `failure.test.mjs` `two handlers armed`: in-process `main()` with handlers `a` (arms `A`, returns null) and `b` (runs after `a`, arms `B`, never settles), and a `now` stub that throws once `slot.armed` has `b` and no `a` → the returned deny holds `B`.
  - `failure.test.mjs` `main catch returns the armed deny`: call the exported `main()` in-process with a fixture handler that arms and returns `{deny: 'D'}`, and a `now` stub that throws on its first call while `slot.armed.a === 'D'` (that is, after the `'result'` `onArm`). Expected: the returned text is the `PreToolUse` deny JSON containing `D`.
  - `failure.test.mjs` `crash after a valid deny before output`: the same fixture run as a script, plus a second handler sorted after it that awaits a 50 ms timer and returns null, with `HOOK_RUNTIME_TEST_REJECT_AFTER_ARM=result`. The timer puts a macrotask between the `'result'` `onArm` and the stdout write, so the rejection listener runs first → stdout holds exactly one deny JSON containing `D` and `hook-runtime failed on tool.before: test`. The second assertion proves the crash listener wrote it, so the test fails if the `'result'` `onArm` clears the slot. Without the second handler the normal write would win the race and the test could not fail.
  - `claude-signals.test.mjs` `signal after arming prints the deny`: a fixture handler arms and never settles; send SIGTERM after the arm → stdout holds the armed deny, and the exit code is 0.
  - `failure.test.mjs` `slot resets between in-process runs`: an armed event whose handler never settles, ended by its deadline, then a second in-process `main()` with an unarmed handler and a `now` stub that returns normally on its first call (`const start = now()` sits outside the `try`) and throws from the second call on, so it reaches `main`'s catch → the second run returns the fail-open notice, not a deny. Without the reset, the first run's armed text would deny.
  - `failure.test.mjs` `missing PreToolUse timeout counts as 10`: the fixture handler declares `timeouts: {'tool.before': 20000, 'turn.end': 1800000}`, since the default budget is 5 s. Settings have the runtime's `PreToolUse` and `Stop` hooks without `timeout` → at `PreToolUse` the handler sees `ctx.deadline - Date.now() < 3500`; at `Stop` it sees more than 1000 s.
  - `failure.test.mjs` `older delegator at turn end`: the same fixture handler; `main({resolved: true})` for `Stop` without `hostDeadline` → the handler sees more than 1000 s. For `PreToolUse` → less than 3500 ms.
  - `failure.test.mjs` `local settings with permissions only`: `settings.local.json` is `{"permissions": {}}` → the fixture handler sees `ctx.deadline - Date.now() > 15000`.
  - `claude-signals.test.mjs` `delegated crash after arming prints the deny`: an entry delegates to a linked worktree's built `claude.mjs`, whose fixture handler arms and never settles, with `HOOK_RUNTIME_TEST_REJECT_AFTER_ARM=arm`. This env-gated test switch is shipped in `claude.mts`: when its value equals the `onArm` phase and the text is non-null, `onArm` schedules `Promise.reject(new Error('test'))` on the main thread. Expected: stdout holds one deny JSON with the armed text, and the exit code is 0.
  - `opencode-adapter.test.mjs` `run catch returns the armed deny`: pass the plugin's existing `runtimeFactory` option a runtime whose `dispatch(event, opts)` calls `opts.onArm('a', 'R', 'arm')` and then throws, so `run()`'s own `catch` runs (a throw inside a handler would instead go through `runHandler`'s armed path) → `execute.before` throws a deny starting with `R`.
  - `opencode-adapter.test.mjs` `armed deny survives dispose`: arm, dispose the plugin, then settle with a failure → `execute.before` throws the deny.
- [ ] **Step 4: Run them to verify they fail.** Run `pnpm run build && node --test tests/agent-harness/runtime.test.mjs tests/agent-harness/supervisor.test.mjs tests/agent-harness/failure.test.mjs tests/agent-harness/opencode-adapter.test.mjs tests/agent-harness/claude-adapter.test.mjs tests/agent-harness/claude-signals.test.mjs`. Expected: the new tests FAIL, with `c.failClosed is not a function` or no deny.
- [ ] **Step 5: Implement.**
  - `runHandler` keeps `let armed: string | null = null` and sets it in `ctx.failClosed` when `open && type === 'tool.before' && typeof text === 'string' && text !== ''`.
  - The `fail(reason)` helper returns `{result: {kind: 'deny', text: armed + '\n\n' + <failure line>}, outcome: 'failed-closed'}` when armed. That is the `{kind, text}` shape `validate` builds and `dispatch` merges (`texts[r.result.kind].push(r.result.text)`). It returns the notice otherwise.
  - The deadline branch and the error branches already call `fail`.
  - The runtime's proof ctx and `runProof` in `worker-entry.mts` (after `buildContext`, next to the `trace` override) get a no-op `failClosed`.
  - `worker-entry.mts`: `runEvent` sets a module-level `current` requestId at start and clears it in `finally`. `process.on('uncaughtException')` and `process.on('unhandledRejection')` listeners post `{type: 'result', requestId: current, ok: false, error}` when `current` is set (also for an exception raised by a concurrent proof). They always end with `process.exit(1)`, so a `fail-closed` posted earlier is processed first and the supervisor still replaces the worker.
  - `claude.mts`:
    - Read `join(env.CLAUDE_PROJECT_DIR, '.claude/settings.json')` and `settings.local.json` synchronously, before checkout resolution.
      - For each file, look at every hook under `hook_event_name` whose `command` contains `claude.mjs`. A positive finite `timeout` counts as itself. A missing or invalid one counts as 10 at `PreToolUse` and as `CLAUDE_EVENTS[name]` elsewhere.
      - A file without such a hook, one that does not parse, or a missing file counts as nothing.
      - `configured` is the smallest of these.
    - Set `hostDeadline = base + Math.min(CLAUDE_EVENTS[name], configured ?? Infinity) * 1000`.
      - `base = processStart === undefined ? start : Math.min(start, processStart)`.
      - `runAsScript` passes `processStart: performance.timeOrigin` into `main()`.
      - In-process callers pass nothing.
    - `main()` gains `hostDeadline?: number` (epoch ms). The delegating call (`claude.mts:263-284`) passes the value it computed. A call with `resolved: true` and no `hostDeadline` uses `start + 10000` at `PreToolUse` and `start + CLAUDE_EVENTS[name] * 1000` elsewhere.
    - A `main()` with `resolved` false resets the slot to `{armed: {}, written: false}` at its top, before any `now()` call.
    - `const slot = (globalThis[Symbol.for('agent-harness.hook-output')] ??= {armed: {}, written: false})`; `armed` maps handler name to text. Both a delegating and a delegated module instance use it.
    - `dispatch` gets `onArm: (name, text, phase) => { if (text === null) delete slot.armed[name]; else slot.armed[name] = text; }`, plus the test switch.
    - Every stdout write goes through `emit(text)`, which sets `slot.written = true`.
    - Export `crashOutput({armed, written, reason}): string | null`. The `uncaughtException` / `unhandledRejection` listeners `fs.writeSync(1, out)` when it returns a string, then exit 0.
    - `main()`'s `catch` returns the merged deny when one exists. Otherwise, when `slot.armed` has entries, it returns `toOutput(name, {deny: <armed texts in name order joined by \n\n> + '\n\nhook-runtime failed on tool.before: ' + reason})`.
    - `runAsScript`'s `catch` around `main()` (`claude.mts:367-369`) writes `crashOutput(slot)` through `emit`.
    - The signal path writes `crashOutput(slot)` when it returns a string, as soon as the first signal arrives, before the `release` and `closeAll` steps.
    - The test switch `HOOK_RUNTIME_TEST_REJECT_AFTER_ARM` lives in `onArm` and fires only when `text !== null` and its value equals `phase` (`arm` or `result`). A comment states that it can only turn a call into a deny.
  - `runtime.mts`: `DispatchOptions.onArm?: (handler: string, text: string | null, phase: 'arm' | 'result') => void`. It is called with `'arm'` from `ctx.failClosed` when the handler arms. When that armed handler's call ends with a valid result, it is called with `'result'` and the result's deny text if it has one, or `null` otherwise. A failed armed call keeps the armed text (`'result'`, the fail-closed deny text).
  - `opencode-adapter.mts` `run()`: track the event's armed text through `onArm`. Its `catch` returns the armed deny instead of the fail-open notice when the event armed.
  - `supervisor.mts`: the `createWorker` option of `startWorker` (see Step 2), stored on `HandlerPool`, builds every worker in `WorkerRecord`. Wrap the call in `replenish` in a `try`; a failure leaves the pool short and is reported on the next acquire.
  - `opencode-adapter.mts`: throw the merged deny in `execute.before` even when `disposed` became true during the call (`:1105`). Keep the `foreignNow(sid)` drops (`:734`, `:1101`, `:1103`, `:1108`) unchanged (design D4, Foreign sessions), and add `foreign session drops an armed deny` to `opencode-adapter.test.mjs` to pin that.
  - Worker: `failClosed: (text) => { if (typeof text === 'string' && text !== '') post({type: 'fail-closed', requestId, text}); }`.
  - Supervisor: `case 'fail-closed'` mirrors `trace`, with `if (p && this.busy === requestId) p.ctx!.failClosed?.(msg.text)`.
  - A worker error on an armed event surfaces through the same reject → `fail` path.
- [ ] **Step 6: Run the Step 4 command.** Expected: PASS. Then run `pnpm run harness:update` and `pnpm test`: the whole suite passes.
- [ ] **Step 7: Commit.** `git commit -m "feat: let a tool.before handler arm fail-closed in the hook runtime"`

### Task 2: Host timeouts in install and check

**Files:**
- Modify: `src/shared/lib/install.mts` (`planClaude`)
- Modify: `src/hook-runtime/cli.mts` (`check`, and `update`'s restart message)
- Modify: `src/verify-gate/tool.json` (version `0.2.5`, because its build bundles `install.mts`)
- Test: `tests/agent-harness/host-config.test.mjs`, `install.test.mjs`

**Interfaces:**
- Consumes: `CLAUDE_EVENTS` (Task 1, `PreToolUse: 30`).
- Produces: `export function claudeTimeoutIssues(repoRoot: string, command: string, events: Record<string, number>): string[]` in `install.mts`.
  - It returns one issue per mapped event whose runtime entry is missing or has another timeout.
  - Message: `.claude/settings.json: hooks.<Event> timeout is <found|missing>, expected <n>; run node .agents/harness/hook-runtime/cli.mjs update`.

- [ ] **Step 1: Write the failing tests.**
  - `update corrects only the runtime timeout`. Start from settings with `PreToolUse: [{hooks: [{command: 'other', timeout: 5}]}, {hooks: [{command: <runtime cmd>, timeout: 10}]}]`. After `update`, the runtime entry has `timeout: 30` at index 1, and the foreign entry is deep-equal to before.
  - `fresh install writes 30 for PreToolUse`: a new test in `host-config.test.mjs` (the spec scenario "Entries and timeouts"); also change that file's local `EVENTS` table to `PreToolUse: 30`. It expects 30 for `PreToolUse` and 10 for `UserPromptSubmit`, `PreCompact` and `SessionStart`.
  - `check fails on an old PreToolUse timeout`: hook-runtime `check` exits 1, and the output contains `PreToolUse`, `10`, `30` and `cli.mjs update`.
  - `check passes after update`: exit 0.
  - `check passes without Claude Code settings`: no `.claude/settings.json` → no timeout issue, exit 0.
  - `check fails on unparsable settings`: `.claude/settings.json` holds `{` → exit 1 with `cannot parse`.
  - `update asks for a session restart`: when it changed a timeout, the output contains `restart Claude Code sessions`.
- [ ] **Step 2: Run them to verify they fail.** Run `pnpm run build && node --test tests/agent-harness/host-config.test.mjs tests/agent-harness/install.test.mjs`. Expected: FAIL, because the timeout stays 10 and check exits 0.
- [ ] **Step 3: Implement.**
  - In `planClaude`, map over each event's list, replacing `timeout` inside the runtime's own hook object when it differs. Count it as a change, so `write` is set, with the message `updated N hook timeouts in <file>`.
  - Add `claudeTimeoutIssues` (it returns `[]` when `.claude/settings.json` is missing, and one issue `.claude/settings.json: cannot parse; fix it or add the runtime's entries by hand` when it does not parse), and append its issues to hook-runtime `check`'s issues.
  - When `update` changed a timeout, print `restart Claude Code sessions, or review the hooks in /hooks, so the new timeouts apply`.
  - Bump `src/verify-gate/tool.json` to `0.2.5`.
- [ ] **Step 4: Run the Step 2 command.** Expected: PASS. Then run `pnpm run harness:update` and `pnpm test`.
- [ ] **Step 5: Commit.** `git commit -m "feat: keep the runtime's Claude Code hook timeouts current and check them"`

### Task 3: hooked-rules grammar and pure gate with proofs

**Files:**
- Modify: `src/hooked-rules/lib/rules.mts`, `src/hooked-rules/lib/rules.types.mts` (`Rule.requires: string[]`, `Rule.exempt: Pattern[]`)
- Modify: `src/hooked-rules/lib/deliver.mts`, `src/hooked-rules/lib/deliver.types.mts`
- Modify: `src/hooked-rules/cli.mts` (`MIN_RUNTIME = '0.3.0'`), `src/hooked-rules/tool.json` (version `0.3.0`)
- Test: `tests/agent-harness/hooked-rules-grammar.test.mjs`, `hooked-rules-delivery.test.mjs`, `hooked-rules-cli.test.mjs`

**Interfaces:**
- Produces, in `deliver.mts`:
  - `export function segments(command: string): string[]`, which splits on `/[;&|\n]/`.
  - `export function requiredRules(rules: Rule[], command: string): Rule[]`: the rules with `requires` where some segment matches a gate and no exempt pattern, in name order.
  - `export function requiresDenial(rules: Rule[], proofs: ReadonlyMap<string, string | null>): string | null`: the capped denial text of the failing applied `requires` rules, or null when all hold. Callers pass only rules from `requiredRules`. Each text is the rule text, `\n\n`, then the failures in `requires` order joined by `\n\n`. The joined text is cut to `CONTEXT_CAP` bytes on a UTF-8 boundary, ending with `…`.
  - `decide(rules, ledger, event, proofs?: ReadonlyMap<string, string | null>)`. A `requires` name missing from `proofs` counts as failed with `<name>: proof was not resolved`.
- Produces: `PROOF_RESERVE_MS = 1500`, exported from `deliver.mts` for Task 4.

- [ ] **Step 1: Write the failing tests.**
  - **Grammar** (`hooked-rules-grammar.test.mjs`):
    - `requires needs gates`: the error contains ``\`requires\` needs a non-empty \`gates\` list``.
    - `exempt needs requires`: the error contains ``\`exempt\` needs a non-empty \`requires\` list``.
    - `duplicate proof name`: an error naming `requires`.
    - `unknown proof name parses`: `requires: ["nope"]` with gates parses.
    - `invalid exempt regex`: an error naming `exempt`.
    - `no key unsupported`: a rule with `requires`, `exempt` and a switched-on `stops` entry parses; the existing `stops` tests (Stop entries) still pass.
    - The existing test `requires and exempt are not supported by this hooked-rules version` (`hooked-rules-grammar.test.mjs:153`) is replaced: its `requires` case now parses, and its `exempt`-only case now fails with ``\`exempt\` needs a non-empty \`requires\` list``.
  - **Delivery** (`hooked-rules-delivery.test.mjs`). Use `decide` with `ruleOf('p.md', 'gates: ["^\\\\s*git(?:\\\\s+(?:-[Cc]\\\\s+[^-\\\\s]\\\\S*|--?\\\\w[\\\\w-]*(?:=\\\\S+)?))*\\\\s+push\\\\b"]\nrequires: ["verify-pass"]\nexempt: ["--dry-run"]', 'Push rule.')`:
    - `requires rule passes when the proof holds`: proofs `{verify-pass: null}` → `result === null` and the ledger is the same object.
    - `requires rule denies with failures and repeats`: proofs `{verify-pass: 'verify-pass: the content changed since the last pass'}`, twice on the threaded ledger → both results `{deny: 'Push rule.\n\nverify-pass: the content changed since the last pass'}`, and the entry state is `delivered`.
    - `exempt applies per segment`: `requiredRules` on `git push --dry-run` → `[]`. On `git push --dry-run && git push` → `[rule]`.
    - `mixed deny-once and requires rules`: a deny-once commit rule plus the push rule on `git commit -m x && git push`, with a failing proof → one deny holding both texts in name order. The commit rule is `pending` and the push rule is `delivered`.
    - `empty proof text fails`: proofs `{verify-pass: ''}` → deny containing `verify-pass: proof failed`.
    - `missing proof entry fails`: no map → deny contains `verify-pass: proof was not resolved`.
    - `requires denial is truncated, never dropped`: a 4096-byte body with a 6000-byte failure text → `decide` returns a deny of at most 9000 bytes ending with `…`. `requiresDenial` returns the same text.
    - `gate pattern has no backtracking blow-up`: build `requiredRules` with the repository rule's gate (copied from Task 5 Step 2) on `git` followed by 26 × `--git-dir=a`, 26 × `--git-dir --git-dir`, and 26 × `-C -C`, then `status`, and on 60,000 leading spaces then `x` → each returns `[]` in under 100 ms. The exempt pattern on `git push` followed by 80,000 ` push` words also answers in under 100 ms.
    - `requires rule wins the cap over a deny-once rule`: a deny-once rule of 4000 bytes plus that requires rule → the deny holds the requires text, and the deny-once rule is not recorded.
  - **CLI** (`hooked-rules-cli.test.mjs`): the old-runtime cases now use lock version `0.2.2` (today's runtime) and expect `0.3.0` in the message. The hooked-rules version asserts (`'0.2.0'` at lines 67, 117 and 132) become `'0.3.0'`, and every `0.2.0 or newer` match (lines 102, 109, 383, 388, 401 and 407) becomes `0.3.0 or newer`.
- [ ] **Step 2: Run them to verify they fail.** Run `pnpm run build && node --test tests/agent-harness/hooked-rules-grammar.test.mjs tests/agent-harness/hooked-rules-delivery.test.mjs tests/agent-harness/hooked-rules-cli.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement the grammar.**
  - Empty `UNSUPPORTED_KEYS` (remove the check, or keep the empty list); `stops` keeps its current parsing.
  - Parse `requires` as trimmed non-empty names, rejecting duplicates.
  - Compile `exempt` through `patterns('exempt', …)`.
  - Add the two dependency checks after compiling.
  - Store both fields on `Rule`.
- [ ] **Step 4: Implement the gate.** In `gate()`, a rule with `requires` follows veles `_gate`'s requires branch:
  - It is skipped unless `requiredRules` includes it.
  - Its failures are collected from `proofs` in `requires` order.
  - It is denied with `ruleText(body) + '\n\n' + failures.join('\n\n')` and state `delivered`.
  - It is not touched when everything holds.
  
  Rules without `requires` keep the current branch. Inclusion picks the failing requires rules first, truncating through `requiresDenial`'s cut instead of dropping. The deny-once rules then fit into the remaining budget through `capped()`. The included texts are emitted in rule-name order. Recording follows inclusion as today, and a failing requires rule is always recorded `delivered`.
- [ ] **Step 5: Run the Step 2 command.** Expected: PASS. Then run `pnpm run harness:update` and `pnpm test`.
- [ ] **Step 6: Commit.** `git commit -m "feat: support requires and exempt in hooked rules"`

### Task 4: hooked-rules handler resolves proofs and fails closed

**Files:**
- Modify: `src/hooked-rules/handler.mts`
- Modify: `src/hooked-rules/lib/ledger.mts`, test seam only: `LedgerOptions` gains `hooks?: {afterRead?(): void}`. `withLedger` threads it into both `runLedger` calls (`ledger.mts:511` and `:519`), and `runLedger` calls it after `fn(ledger, owned)` and before its `live()` and `held.owned()` checks. Today `runLedger` returns `null` on a takeover before the write (`:477`) or `!live()`; a lock that was never won calls `fn` with `owned = false` and returns its value (`:470`), and the handler's `operation` throws `LOST` there on a deny.
- Test: `tests/agent-harness/opencode-adapter.test.mjs` (push gate through OpenCode)
- Test: `tests/agent-harness/hooked-rules-delivery.test.mjs`

**Interfaces:**
- Consumes: `requiredRules`, `requiresDenial` and `PROOF_RESERVE_MS` (Task 3), `ctx.failClosed` (Task 1), `ctx.proof(name)`.
- Produces: the handler sets `timeouts: {'tool.before': 20000}`.

- [ ] **Step 1: Write the failing handler tests.** Call `createHookedRulesHandler({loadRules: () => ({rules: [pushRule], errors: []})}).handle(event, ctx)` with a ctx built by the existing `context(r, …)` helper (its `r.dir` is a git repo, so `sessionDir` resolves), extended to record `failClosed` calls and stub `proof`. Each failure-path test also runs a control: the same setup without the injected fault (no held lock, no file in place of the state folder), with a deny-once rule, writes `ledger.json`, which proves the setup reaches the ledger and the deny did not come from an unrelated throw:
  - `arms before resolving`: the `failClosed` call happens before the first `proof` call, and its text contains `Push rule.` and `hooked-rules could not check verify-pass`.
  - `slow proof denies at the cutoff and leaves no unhandled rejection`:
    - Setup: `deadline: Date.now() + 2500`, and a `proof` that resolves after 4000 ms.
    - Result: `{deny}` containing `verify-pass: proof timed out`, returned in about 1000 ms and under 2500 ms.
    - Snapshot the ledger file right after `handle` returns. It is byte-identical after the late proof settles, and no `unhandledRejection` fires (listen on `process` during the test).
  - `rejected proof denies with its error`: a `proof` that rejects `new Error('x')` → deny containing `verify-pass: x`.
  - `one resolution per name`: two push rules → the `proof` stub is called once.
  - `lost lock still denies a failing proof`: hold the ledger lock with `acquireLedgerLock`, and fail the proof → deny returned, and the state file is unchanged.
  - `takeover before the write still denies`: `createHookedRulesHandler` gains a test-only option `ledgerHooks`, passed to `withLedger` as `hooks`. Its `afterRead` takes the lock over the way the existing `beforeTakeOver` ledger tests do, so `held.owned()` is false at the write. With a failing proof → deny returned with the rule and failure text.
  - `expired call still returns the denial`: a proof that fails at once, with a ctx whose `signal` is already aborted when `withLedger` runs → the handler returns `{deny}` (not `null`), and no state file is written.
  - `state write error still denies`: make the state folder read-only, with a failing proof → deny. Skip it when running as root (`process.getuid?.() === 0`), where the folder stays writable; `throw while recording` covers the same path reliably.
  - `session lock lost still denies`: a corrupt `session.json` (so `deliver` takes the session lock), the session lock held past the wait with `holdLock`, and a failing proof → deny with the rule and failure text, and the session file is unchanged.
  - `held proof passes without a lock write`: proof `null` → `null`, and no state file is created.
  - `ledger failure after the proofs held passes`: proof `null`, and the state folder path is an existing regular file → `null`, not a deny.
  - `proof not registered denies`: a `proof` that resolves `proof verify-pass is not registered` → deny containing that text.
  - `opencode-adapter.test.mjs` `push gate on OpenCode`: the built hooked-rules handler with the push rule and a `verify-pass` proof that fails → `execute.before` of a `bash` `git push` throws the rule text and the failure.
  - `throw while recording still denies`: the state folder path given to the handler is an existing regular file, so reading or writing the ledger throws (`ENOTDIR` from `effectiveGeneration` reading `<dir>/compactions.log` inside `readLedgerState`, already in the unlocked peek). With a failing proof, the handler returns `{deny: 'Push rule.\n\n<failure>'}`.
  - `worker exit after arming denies through the runtime`: through `startWorker` and a fixture handler that wraps the built hooked-rules handler and calls `process.exit(1)` from its `proof` stub, after the handler armed → `out.deny` starts with the armed text (`Push rule.` … `hooked-rules could not check verify-pass`).
- [ ] **Step 2: Run them to verify they fail.** Run `pnpm run build && node --test tests/agent-harness/hooked-rules-delivery.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement**, at `tool.before` shell in `handler.mts`:
  1. Run `loadChecked`, then `requiredRules`. If none apply, follow the 0.2.0 path unchanged, including `throw new Error(LOST)`.
  2. Call `ctx.failClosed?.(texts + '\n\nhooked-rules could not check ' + names.join(', ') + '; retry the command')`.
  3. Resolve each distinct name: `Promise.race([Promise.resolve().then(() => ctx.proof(n)).then(v => v ?? null, e => \`${n}: ${errText(e)}\`), cutoff])`. Wrapping in `Promise.resolve().then` catches a synchronous throw.
     - The cutoff is one timer at `ctx.deadline - PROOF_RESERVE_MS` that resolves `` `${n}: proof timed out` `` for each name still pending.
     - The `.then` handlers make sure a late result can never reject unhandled.
     - Clear the timer once the race settles.
  4. `const denial = requiresDenial(applied, proofs)`.
  5. Wrap the **whole** `deliver(stateDir, event, ctx, options)` call (`handler.mts:88-147`, with the session peek, the session lock and `withLedger`) in one `try`, with `decide` given the proof map.
     - Pass the step-1 rules into `decide` (through `check`); do not reload them inside `deliver`. A rule edited between two loads can then not drop the denial.
     - If it yields a deny, return it. It already holds the denial, because `decide` builds it the same way.
     - While `denial !== null`, any other outcome returns `{deny: denial}` unrecorded: a `null` from any `expired(ctx)` return (`:122`, `:141`, inside `operation` or `skip`), a throw (`sessionDir`, `readSession`, `SESSION_LOST` at `:132`/`:140`, `LOST` from `operation` on an unlocked deny, `ENOTDIR` from the ledger read), or `runLedger`'s `null` on a takeover. No early return inside `deliver` changes.
     - While `denial === null` and a `requires` rule applied, a throw (including `LOST` and `SESSION_LOST`) returns `null` (spec "Ledger failure after the proofs held").
  6. Add `timeouts: {'tool.before': 20000}` to the returned handler, and update the header comment (`handler.mts:4-5`, "the event budget stays the runtime default").
- [ ] **Step 4: Run the Step 2 command** plus `tests/agent-harness/opencode-adapter.test.mjs`. Expected: PASS. Then run `pnpm run harness:update` and `pnpm test`: all tests pass.
- [ ] **Step 5: Commit.** `git commit -m "feat: let a hooked-rules gate require a proof and fail closed"`

### Task 5: Versions, this repository's rule, docs and end-to-end check

**Files:**
- No version bump: hook-runtime, verify-gate and hooked-rules were bumped in Tasks 1, 2 and 3.
- Test: `tests/agent-harness/hooked-rules-delivery.test.mjs` (the real rule file)
- Create: `.agents/hooked-rules/repo-push-verified.md`
- Modify: `skills/agent-harness-hooked-rules/SKILL.md`, and the hook-runtime skill's handler-interface section (`skills/agent-harness-hook-runtime/SKILL.md` or its `references/`)
- Generated: `skills/*/assets/`, `.agents/harness/`, `.agents/harness/lock.json`, `.claude/settings.json`, `AGENTS.md` pointer block

- [ ] **Step 1: Refresh this repo's copy.** Run `pnpm run harness:update`. Expected:
  - `.claude/settings.json` `PreToolUse` timeout is `30`.
  - The lock lists hook-runtime 0.3.0, verify-gate 0.2.5 and hooked-rules 0.3.0.
  - `node .agents/harness/hook-runtime/cli.mjs check` exits 0.
- [ ] **Step 2: Write the rule file.**

```markdown
---
pointer: "Push only after verify passed for the current tree"
gates: ["^\\s*(?:\\(\\s*)?(?:(?:[A-Za-z_]\\w*=\\S*|env|command|sudo|time|nohup|exec|nice(?:\\s+-n\\s*[^-\\s]\\S*|\\s+-\\d+)?|then|do|else|\\{|!|timeout\\s+\\S+)\\s+)*(?:\\S*/)?git(?:\\s+(?:-[Cc]\\s+(?:\"[^\"]*\"|'[^']*'|[^-\\s\"']\\S*)|--(?:git-dir|work-tree|namespace)\\s+[^-\\s]\\S*|--?\\w[\\w-]*(?:=\\S+)?))*\\s+push\\b"]
requires: ["verify-pass"]
exempt: ["^(?:(?!\\bpush\\b).)*\\bpush\\b.*\\s(?:--dry-run|-n)(?:\\s|=|$)"]
---
Push only what verify passed. Run `node .agents/harness/verify-gate/cli.mjs run`, fix what it reports, then push again.
```

  Then run `node .agents/harness/hooked-rules/cli.mjs pointers`, then `pointers --check`. Expected: exit 0, and AGENTS.md has four pointer lines; pointers sort by file name (`pointers.mts:17`), so `repo-push-verified.md` is the third, before `repo-superspec-finalize.md`.

  Add `repository push rule` to `hooked-rules-delivery.test.mjs`: load `.agents/hooked-rules/` with `loadRules`, take `repo-push-verified.md`, and check `requiredRules`:
  - applies: `git push`, `sudo git push`, `git -C "my dir" push`, `nice -n 10 git push`, `timeout 60 git push`, `x && git push`;
  - does not apply: the commit-message case and `git stash push -m x` (spec "Push mentioned but not run"), `git log --grep push`, `git push --dry-run`, `git push -n`.
  Write the commit-message string from parts in the test, so no shell command line contains it.
- [ ] **Step 3: Update the docs.**
  - **hooked-rules SKILL.md:**
    - The key table gains `requires` and `exempt`.
    - The "parse but are rejected" paragraph is removed: no key is rejected any more.
    - The runtime prerequisite "0.2.0 or newer" (SKILL.md lines 30 and 216) becomes 0.3.0.
    - A "Gate with a proof" section covers the repeat-deny, the 1.5 s proof cutoff, the 20 s budget, fail-closed, and a "Paths that open before arming" list: a runtime crash, a hook killed before it starts, a broken `.agents/harness.json`, an event budget used up by an earlier handler, a copy that differs from the lock or loads in over 2 s, no free worker or a disposed plugin on OpenCode, an unreadable rules folder, an invalid rule file, a `git rev-parse` timeout while resolving the checkout, a command in a linked worktree whose copy has no hook runtime or an older one, a session runtime older than 0.3.0 delegating to a newer worktree, a settings timeout so low that resolution and loading use the whole budget, and a session started before the update whose hook snapshot keeps 10 s, a runtime hook in user or managed settings with a lower timeout, a state folder the runtime cannot create, command forms the gate pattern misses (`sudo -E git push`, `$(git push)`, aliases, `sh -c`, scripts, `gh` and MCP pull-request tools), a push of another checkout, whose tree the proof does not check, and an OpenCode session owned by another folder (only that folder's instance gates it). CI is the backstop for all of them. It also says that a settings timeout lower than the mapped one makes gated commands deny (not open), and that `check` reports it. It also says that the `exempt` pattern does not parse shell comments.
  - **hook-runtime docs:** `failClosed(text)`: honored only at `tool.before`, and what turns into a deny. In `skills/agent-harness-hook-runtime/SKILL.md`, line 32 (PreToolUse 10 s) becomes 30 s and line 90 (about 3 s of work) becomes about 23 s; also document that `claude.mjs` reads the configured timeout from the project settings, the new `check` failure on a wrong timeout, and `update`'s restart hint.
  - Keep each SKILL.md under about 500 lines.
- [ ] **Step 4: Run the end-to-end check on Claude Code** in this worktree, **in a Claude Code session started after Step 1** (for example a headless `claude -p` run with these steps as its prompt), because a running session can keep its hook snapshot with the old 10 s timeout. Use a scratch bare repo:
  `git init --bare <scratchpad>/bare.git`. Never push to `origin`.
  1. Edit a tracked file, then run `git push <scratchpad>/bare.git HEAD:refs/heads/probe`. Expected: denied with `Push only what verify passed…` and `verify-pass: the content changed since the last pass` (or "no full pass yet").
  2. Run `git push --dry-run <scratchpad>/bare.git HEAD:refs/heads/probe`. Expected: not denied.
  3. Revert the edit, run `node .agents/harness/verify-gate/cli.mjs run` (exit 0), then push again. Expected: succeeds.
  4. Note the denial's wall time from the hook trace in `apply.md`.
- [ ] **Step 5: Run the full gate.** Run `python3 scripts/skills.py validate`, `claude plugin validate .`, `python3 -m unittest discover -s scripts -p 'test_*.py'` and `pnpm run check`. Expected: all exit 0.
- [ ] **Step 6: Commit.** `git commit -m "feat: gate git push on verify-pass in this repository"`
