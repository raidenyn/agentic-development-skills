# Verify Gate: Block Only Editing Agents — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A failing turn end is blocked only for an agent that edited files in this worktree. The root
counts its whole session. Every other agent gets an uncharged "edited no files" notice.

**Architecture:** A new module, `src/verify-gate/lib/edits.mts`, owns the per-agent `edited` marker and
a HEAD + `git status` + `lstat` worktree fingerprint. `handler.mts` marks the agent on edit-kind `tool.after`
calls with files. For shell calls it compares fingerprints taken at `tool.before` and `tool.after`,
skipping both once the agent is marked. `turnEnd` reads the marker before it decides whether to charge.

**Tech Stack:** Strict TypeScript (erasable syntax) in `src/verify-gate/`, built to
`skills/agent-harness-verify-gate/assets/verify-gate/*.mjs` by `pnpm run build`. Tests run on `node:test`.
Unit tests sit next to the source and start no programs. Integration tests live in
`tests/integrations/verify-gate/` and use the built assets.

**Spec:** `openspec/changes/verify-gate-block-only-editing-sessions/specs/verify-gate-triggers/spec.md`,
`.../specs/verify-run-events/spec.md`, and the design `.../design.md` (D1–D7).

## Global Constraints

- Notice text, exact: `verify: <cmd> fails, but this agent edited no files, so this turn end is not blocked. <body>`, where `<cmd>` is `cfg.command.join(' ')` and `<body>` is `body(r)` as in `handler.mts`.
- The notice carries no `stale`, charges no block, and so the run record has no `block_n` or `block_limit`.
- The background notice (root, `background > 0`) takes precedence over the read-only notice.
- Fingerprint commands, exact argv, in this order: `git rev-parse -q --verify HEAD` (exit 1 with empty output on an unborn branch is not an error) and `git status --porcelain=v1 -z --untracked-files=all --no-renames`, each with env `GIT_OPTIONAL_LOCKS=0`, cwd the repo root, through `ctx.spawn ?? localSpawn`, never under the gate lock.
- Marker: an empty file named `edited` in `ctx.stateDir` (`.../sessions/<host>-<session>/<agent>/edited`). It is never deleted by the handler.
- A fingerprint error (non-zero exit, spawn throw, abort, missing before-file) counts as a change.
- An edit outside `editFiles` still marks the agent.
- Biome limits: functions of at most 80 lines and cognitive complexity 15. Never raise or suppress a limit.
- Bump `src/verify-gate/tool.json` `version` to `0.6.0` once, in Task 2. Never edit `skills/*/assets/` or `.agents/harness/` by hand: run `pnpm run harness:update` after each code task, and commit `.agents/harness` with it (`tests/integrations/build/vendored.test.mts` compares it with the assets byte for byte).
- Commits follow Conventional Commits (`feat(verify-gate): …`, `test(verify-gate): …`, `docs(verify-gate): …`).

## Review Focus

1. A second write to a file that was already dirty before the shell call (same porcelain line). Expect a change, because the `lstat` mtime, ctime or size differs. Tested in Task 1 (`second write to a dirty file changes the fingerprint`).
2. A shell call whose `tool.before` never recorded (a hook timeout or a crashed worker), so no `.fp` file exists at `tool.after`. Expect the agent to be marked (fail closed). Tested in Task 2 (`a shell after without a before-file marks the agent`).
3. The root ending its turn while only a subagent edited. Expect a block, not a notice. Tested in Task 3 (`root answers for its subagent's edits`).
4. A read-only agent's turn end on a failing tree still deletes the pass record, so `verify-pass` does not hold. Tested in Task 3 (`read-only session is not blocked`).
5. Existing tests that expect a block now need a marked agent. Every one of them must be updated, not dropped. Covered in Task 3, Step 1 (`markAgentEdited` test helper) and Step 6 (full integration run).

---

### Task 1: Edit tracking module

**Files:**
- Create: `src/verify-gate/lib/edits.mts`
- Test: `src/verify-gate/lib/edits.test.mts`

**Interfaces:**
- Consumes: `Spawn` type from `src/verify-gate/lib/gate.mts` (`WorkerContext['spawn']`); `SpawnResult` has `code`, `stdout`, `stderr`, `signal`.
- Produces:
  - `export const EDITED_FILE = 'edited'`
  - `export function isEdited(stateDir: string): boolean`: whether `<stateDir>/edited` exists.
  - `export function markEdited(stateDir: string): void`: creates the folder and writes the empty file. Idempotent.
  - `export function sessionEdited(stateDir: string): boolean`: whether any sibling agent folder of `stateDir` (the children of `dirname(stateDir)`), `stateDir` included, holds `edited`. Markers only; pending `.fp` files do not count.
  - `export function pendingFingerprints(stateDir: string): string[]`: the absolute paths of the `.fp` files in `<stateDir>/calls/`, sorted.
  - `export async function worktreeFingerprint(o: { repoRoot: string; spawn: Spawn; signal?: AbortSignal }): Promise<string | null>`: sha256 hex, or `null` on any error.
  - `export function fingerprintFile(stateDir: string, callId: unknown): string`: `<stateDir>/calls/<sanitized callId>.fp`. Sanitize it the way `callFile` in `handler.mts` does (`/[^A-Za-z0-9._-]/g` → `_`).

- [ ] **Step 1: Write the failing tests** in `edits.test.mts`, with a fake `spawn` (unit tests may start no program) and temp folders from `mkdtempSync(join(tmpdir(), …))`:
  - `markEdited then isEdited is true; a fresh folder is false`
  - `sessionEdited sees a sibling agent's marker`: mark `<tmp>/s/agent-1`; `sessionEdited('<tmp>/s/main')` is `true`, while `isEdited('<tmp>/s/main')` stays `false`.
  - `fingerprint runs rev-parse and git status with the exact argv and GIT_OPTIONAL_LOCKS=0`: assert that the fake spawn got `['git','rev-parse','-q','--verify','HEAD']` and then `['git','status','--porcelain=v1','-z','--untracked-files=all','--no-renames']`, each with `cwd` the repo root and `env.GIT_OPTIONAL_LOCKS === '0'`.
  - `a moved HEAD on a clean tree changes the fingerprint`: status output empty both times, rev-parse returns two different ids. Expect unequal results.
  - `an unborn HEAD is not an error`: rev-parse exits 1 with empty output and status succeeds. Expect a non-null fingerprint.
  - `second write to a dirty file changes the fingerprint`: the fake returns the same ` M a.txt\0` both times, and the test rewrites `a.txt` with a different size between the calls. Expect unequal results.
  - `same status and unchanged files give the same fingerprint`
  - `a listed path that is gone is hashed as missing, without throwing`
  - `non-zero exit, a throwing spawn and an aborted signal each return null`
  - `fingerprintFile sanitizes the call id` (`'a/b:c'` → ends with `calls/a_b_c.fp`)
  - `pendingFingerprints lists leftover .fp files and ignores other call files`

- [ ] **Step 2: Run them and confirm they fail**
  Run: `node --disable-warning=ExperimentalWarning --import ./tests/support/unit-preload.mts --test src/verify-gate/lib/edits.test.mts`
  Expected: FAIL, because the module does not exist.

- [ ] **Step 3: Implement `edits.mts`.** Hash the rev-parse stdout first. Parse the `-z` output into records. With `--no-renames`, each record is `XY path`, so take the path from index 3. Hash the raw stdout, then one line `path\tsize\tmtimeMs\tctimeMs` per path from `lstatSync`, or `path\tmissing`. Catch every error and return `null`.

- [ ] **Step 4: Run the tests and confirm they pass** with the same command. Expected: PASS.

- [ ] **Step 5: Commit**
  ```bash
  git add src/verify-gate/lib/edits.mts src/verify-gate/lib/edits.test.mts
  git commit -m "feat(verify-gate): track per-agent edits with a worktree fingerprint"
  ```

### Task 2: Mark edits in the handler

**Files:**
- Modify: `src/verify-gate/handler.mts`: the `tool.before` case in `handle`, `afterTool`, and `pruneCalls`, which already prunes every file under `calls/`, so `.fp` files are covered.
- Modify: `src/verify-gate/tool.json` (`"version": "0.6.0"`)
- Generated: `skills/agent-harness-verify-gate/assets/**`, `.agents/harness/**` and the lock, through `pnpm run harness:update`
- Test: `tests/integrations/verify-gate/verify-handler.test.mts` (new section `// ---- edit tracking`)

**Interfaces:**
- Consumes: Task 1's exports.
- Produces: `async function recordShellBefore(event: EventPayload, ctx: Ctx): Promise<void>` and `async function settleShellAfter(event: EventPayload, ctx: Ctx): Promise<void>`, both in `handler.mts` and not exported. The marker semantics later tasks rely on: after any repo edit, `isEdited(ctx.stateDir)` is true.

- [ ] **Step 1: Write the failing integration tests.** They use the real git through `fire`, `edit`, `shellBefore` and `shellAfter` from `tests/support/verify.mts`. The marker path is `join(ctx.stateDir, 'edited')`, where `ctx` comes from `fire`'s result:
  - `an edit with files marks the agent`
  - `an edit outside editFiles still marks the agent` (`editFiles: ["**/*.ts"]`, edit `docs/notes.md`; the trace stays `['edit-skipped']`)
  - `an edit with no files does not mark`
  - `a shell call that writes a dirty file marks the agent`: dirty `src/a.js` first, then run `shellBefore('c9')`, write `src/a.js` again with new content, then `shellAfter('c9')`.
  - `a read-only shell call does not mark`
  - `a shell after without a before-file marks the agent`
  - `a marked agent takes no fingerprint`: mark first, then fire `shellBefore` with a counting `spawn` wrapper that delegates to `directSpawn`. Expect no `git status` argv, and no `.fp` file in `calls/`.
  - `marks are per agent`: subagent `agentId: 'a1'` edits, so `main` is not marked by `isEdited`.
  - `another agent's write during a shell call marks the agent`: `rev` fires `shellBefore('c7')`, then the test writes `src/a.js` as if another agent did, then `rev` fires `shellAfter('c7')`. Expect `rev` marked.
  - `a shell merge on a clean tree marks the agent`: commit a change on a side branch with `git` in the test, go back, and between `shellBefore` and `shellAfter` run `git merge --ff-only side`. Expect the agent marked.
  - `a fingerprint leaves the real index untouched`: record the mtime and bytes of `.git/index`, run a shell before and after on a read-only call, and expect both unchanged.

- [ ] **Step 2: Run `pnpm run build` and the tests; confirm the new tests fail**
  Run: `pnpm run build && node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test --test-name-pattern="mark|fingerprint" tests/integrations/verify-gate/verify-handler.test.mts`
  Expected: FAIL on the new tests.

- [ ] **Step 3: Implement.**
  - In the `tool.before` case, write the existing task-file before-image first. Then, for `kind === 'shell'` with a `callId`, `await recordShellBefore`, so a timeout in the fingerprint cannot lose tick detection. It returns at once when `isEdited`. Otherwise it writes `{ version: 1, fp }` (with `fp` possibly `null`) to `fingerprintFile` through `writeJsonAtomic`.
  - In `afterTool`, first thing for `kind === 'edit'` with `event.files?.length`, call `markEdited(ctx.stateDir)`.
  - For `kind === 'shell'`, `await settleShellAfter` before `detect`. When not `isEdited`, it reads the `.fp` file, computes the current fingerprint and marks when either one is `null`, the file is missing, or the two differ. In every case it then removes the `.fp` file.
  - Keep each function within the Biome limits.

- [ ] **Step 4: Bump `src/verify-gate/tool.json` to `0.6.0`, update the harness and run the whole verify-handler file; all tests pass**
  Run: `pnpm run harness:update && node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/verify-gate/verify-handler.test.mts`
  Expected: PASS. Turn-end tests are unaffected so far.

- [ ] **Step 5: Commit**
  ```bash
  git add src/verify-gate/handler.mts src/verify-gate/tool.json tests/integrations/verify-gate/verify-handler.test.mts skills/agent-harness-verify-gate/assets .agents/harness
  git commit -m "feat(verify-gate): mark an agent that edits through an edit tool or a shell call"
  ```

### Task 3: Block only an editing agent at turn end

**Files:**
- Modify: `src/verify-gate/handler.mts` `turnEnd`
- Modify: `tests/support/verify.mts`: add a `markAgentEdited` helper
- Modify: every integration test that expects a turn-end block, a limit notice, a busy notice or a `block_n`/`block_limit` field: `tests/integrations/verify-gate/*.test.mts`, `tests/integrations/hooked-rules/ledger-worktree.test.mts`, `tests/integrations/hook-runtime/claude-checkout.test.mts`, and any other the full run in Step 6 turns up.
- Test: `tests/integrations/verify-gate/verify-handler.test.mts`

**Interfaces:**
- Consumes: `isEdited`, `sessionEdited`, `markEdited`, `pendingFingerprints`, `worktreeFingerprint` (Task 1).
- Produces: test helper `export function markAgentEdited(r: { dir: string }, { host = 'claude-code', sessionId = 's1', agentId = 'main' } = {}): void` in `tests/support/verify.mts`. It writes the marker into `sessionStateDir({ repoRoot: r.dir, tool: 'verify-gate', host, sessionId, agentId })`.

- [ ] **Step 1: Add `markAgentEdited`** to `tests/support/verify.mts`.

- [ ] **Step 2: Write the failing tests:**
  - `read-only session is not blocked`: the root is not marked and `r.fail()`. Expect `result.context` to match `/^verify: sh .*verify\.sh fails, but this agent edited no files, so this turn end is not blocked\. /` and `/E101 something broke/`. Also `result.block === undefined`, `result.stale === undefined`, `r.blocks()?.charges ?? []` empty (`blocks()` returns `null` without a ledger file), the turn-end log entry present, and `verify-pass` failing through `h.proofs['verify-pass'](proofCtx(r))`.
  - `read-only subagent is not blocked`: `agentId: 'rev'` is unmarked, while `markAgentEdited(r, { agentId: 'impl' })` marks another subagent. Expect the notice.
  - `root answers for its subagent's edits`: mark `agentId: 'impl'`, fire the root `turnEnd()`, and expect `result.block` to match `/attempt 1 of 3/`.
  - `an editing subagent is blocked`: mark `agentId: 'a1'`, fire the turn end as `a1`, and expect a block.
  - `background notice wins over the read-only notice`: the root is unmarked, `turnEnd(1)`, and the context matches `/subagent\(s\) still run/`.
  - `an interrupted shell call that wrote counts as an edit`: the agent fires `shellBefore('c5')`, the test writes `src/a.js`, and no `shellAfter` follows. A failing turn end is blocked, and `edited` exists afterwards.
  - `a denied shell call does not mark`: the agent fires `shellBefore('c6')` and nothing changes. A failing turn end gets the notice, `edited` does not exist, and no `.fp` file is left in `calls/`.
  - `the edited-no-files notice carries no stale`: covered by the assertion `result.stale === undefined` in `read-only session is not blocked`.
  - `a read-only notice adds no block fields to the run record`: assert on the reported `harness.verify_run` record the way existing record tests in that directory do. `fields.block_n` and `fields.block_limit` are both `undefined`.

- [ ] **Step 3: Rebuild and run; the new tests fail.** Same command as Task 2 Step 4. Expected: FAIL on the new tests.

- [ ] **Step 4: Implement** in `turnEnd`. First, `await settlePending(ctx)` (new, not exported, in `handler.mts`). When `pendingFingerprints(ctx.stateDir!)` is not empty and the agent is not marked, it takes one fresh `worktreeFingerprint` and marks the agent if any recorded `fp` is `null`, unreadable or different from it. It deletes every listed file either way. Then `const edits = root ? sessionEdited(ctx.stateDir!) : isEdited(ctx.stateDir!)`. Charging becomes `!(root && background > 0) && edits`. After the run, on a failure that is not charged, return the background notice when `root && background > 0`, else the read-only notice of the Global Constraints. Extract a small helper if `turnEnd` exceeds the Biome limits.

- [ ] **Step 5: Fix the existing tests.** Call `markAgentEdited(r, …)` with the agent and session ids the test fires with, before the first turn end of every existing test that expects a block, the limit or busy notice, `stale`, or `block_n`/`block_limit`. Tests that run the installed hooks through a host adapter also use `markAgentEdited` with the session and agent ids the adapter derives: it writes the marker file directly, so no extra edit run disturbs log counts. In `ledger-worktree.test.mts`, mark the session in each worktree where the spec scenario "Limit follows a move between worktrees" now says it edits. Do not delete or weaken any assertion.

- [ ] **Step 6: Run the full suites; everything passes**
  Run: `pnpm run harness:update && pnpm run test:unit && pnpm run test:integration`. `harness:update` builds and refreshes `.agents/harness/`, so tests that run the installed copy see the new code.
  Expected: PASS.

- [ ] **Step 7: Commit**
  ```bash
  git add src/verify-gate tests skills/agent-harness-verify-gate/assets .agents/harness
  git commit -m "feat(verify-gate): block a failing turn end only for an agent that edited"
  ```

### Task 4: Docs and release checks

**Files:**
- Modify: `skills/agent-harness-verify-gate/SKILL.md`: the Turn end bullets and Limits

- [ ] **Step 1: Update `SKILL.md`.**
  - Under **Turn end**, add a bullet **The read-only notice** with the exact notice text. It says who counts as editing: an edit tool call on a repo file, or a shell call that changed `git status` or the listed files' size or times; a subagent counts its own edits and the root its whole session. It also says that the notice is not counted and carries no stale text, and that on Claude Code a root's notice is a `systemMessage` the user sees and the model does not, as for the background notice. A shell call that never reached `tool.after` (interrupted or denied) is settled at the agent's turn end: it counts as an edit only when the worktree changed since it started.
  - Under **Limits**, add these bullets. Another agent writing during a read-only agent's shell call marks the read-only agent too. A background process started by a shell call and writing after the call returns is not seen. Writes by a tool that is neither the edit nor the shell kind are not seen. A shell event without a call id marks the agent. Writes to ignored files (`node_modules` after `pnpm install`) are not seen. A command that rewrites an already-modified file with the same bytes marks the agent. A failed edit call that reports a repo path marks the agent. An unfinished call is compared at the turn end, so writes until then mark the agent; one never settled (a subagent that died, or a file pruned after an hour) is not seen. An agent that edited before this version was installed counts as read-only until its next edit.
  - Keep the file under 500 lines.

- [ ] **Step 2: Confirm the installed copy is current**
  Run: `pnpm run harness:update && git status --short .agents/harness`
  Expected: it exits 0 and prints nothing, because Tasks 2 and 3 already committed the updated copy.

- [ ] **Step 3: Run the release checks**
  Run: `node scripts/skills.mts validate && claude plugin validate . && pnpm run check && node .agents/harness/verify-gate/cli.mjs run`
  Expected: all exit 0.

- [ ] **Step 4: Commit**
  ```bash
  git add skills/agent-harness-verify-gate
  git commit -m "docs(verify-gate): document the read-only turn-end notice"
  ```
