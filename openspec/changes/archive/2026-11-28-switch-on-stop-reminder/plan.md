# Switch On the OpenSpec Stop Reminder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** hooked-rules 0.2.0 gains the `superspec-finalize-pending` stop reminder. It is switched on in `.agents/harness.json`, and `opsx:` skill names are reported as errors that name their OpenSpec 2 replacement. This repository switches the reminder on.

**Architecture:** The rule parser learns `stops`, validated against the predicates the config switches on. A new session-wide state file in the repository's Git-common session directory holds the change set, the apply flag and the stop records, while the per-agent delivery ledgers stay checkout-local; both use the same lock scheme. A new `lib/stops.mts` ports veles's receipt predicate and exports the filesystem-only common-directory helper. The handler subscribes to `turn.end` and returns one `{block, release}` per pending phase.

**Tech Stack:** strict TypeScript in `src/hooked-rules/` (erasable syntax only, type-only declarations in `*.types.mts`), built to `.mjs` by `pnpm run build`; tests are `.mjs` under `tests/agent-harness/` on `node:test`, importing the built assets.

**Spec:** `openspec/changes/switch-on-stop-reminder/specs/openspec-stop-reminder/spec.md`, `openspec/changes/switch-on-stop-reminder/specs/hooked-rules-delivery/spec.md`; design rationale in `brainstorm.md` of the same folder. Reference port: `~/repos/veles-android/scripts/agent_rules.py` (`record_changes`, `change_roots`, `finalize_pending`, `_stop_gate`).

## Global Constraints

- Predicate name: `superspec-finalize-pending`. The arming skill is `openspec-apply-change`.
- Config: `"hooked-rules": {"stops": ["superspec-finalize-pending"]}`. `stops` is the section's only key.
- Change name: `[a-z0-9][a-z0-9-]{0,63}`, not followed by `[a-z0-9-]`. The change-arg regex is `--change(?:=|\s+)["']?([a-z0-9][a-z0-9-]{0,63})(?![a-z0-9-])`, and the command must match `\bopenspec\b`.
- Limits:

  | Item | Limit |
  |---|---|
  | Change set | 20 newest |
  | Stop records | 40 newest |
  | One receipt | 65,536 bytes |
  | Linked worktrees | 32 |
  | Text cap | 9000 UTF-8 bytes (`CONTEXT_CAP`) |

- Receipt patterns:
  - `ITERATION_RE = /^\*\*Iteration\*\*:\s*`?(\d+)`?/m`
  - `FAIL_TICKED_RE = /^- \[[xX]\] ❌ FAIL/m`
  - `PASS_TICKED_RE = /^- \[[xX]\] (✅ PASS|⚠️? PASS WITH WARNINGS)/m`
  - Archive entries: `/^\d{4}-\d{2}-\d{2}-/` followed by exactly the name.
- Stop line (exact copy):
  `Change \`{name}\` has an apply receipt and no finalize receipt. Run verify if it has not run, then finalize now. If a rule requires you to ask the user, or the user told you to stop, say which and end your turn; the next stop is not blocked.`
- OpenSpec 2 map:

  | `opsx:` name | OpenSpec 2 skill |
  |---|---|
  | `sync` | `openspec-sync-specs` |
  | `propose` | `openspec-propose` |
  | `explore` | `openspec-explore` |
  | `onboard` | `openspec-onboard` |
  | `apply` | `openspec-apply-change` |
  | `update` | `openspec-update-change` |
  | `archive` | `openspec-archive-change` |
  | `new` | `openspec-new-change` |
  | `continue` | `openspec-continue-change` |
  | `ff` | `openspec-ff-change` |
  | `verify` | `openspec-verify-change` |
  | `bulk-archive` | `openspec-bulk-archive-change` |

- No process spawns in the handler. Read git layout from the filesystem.
- Never edit `skills/*/assets/` or `.agents/harness/` by hand. Run `pnpm run build` before each test run, because the tests import the built assets.
- Commits follow Conventional Commits (`feat:`, `test:`, `docs:`).

## Review Focus

- **A worktree checkout (`.git` is a file).** The common directory comes from `<gitdir>/commondir`, and the main tree is found. Pinned in Task 3 (`roots from a linked worktree`).
- **A nested `CLAUDE_PROJECT_DIR` under a checkout.** Claude keeps it as given, so the session and the predicate resolve the nearest ancestor that has a `.git` link; ordinary delivery must still work. Pinned in Task 3 (`nested project dir`).
- **A session whose apply ran in a subagent and whose main context then stops.** It must block. Pinned in Task 2 (`subagent apply arms the session`) and Task 4.
- **An apply in a linked worktree and a stop in the main checkout.** The session file and its lock are in the Git-common session directory, so they must be shared; the ledgers stay checkout-local. Pinned in Task 2 (`apply in a linked worktree arms the main checkout`).
- **The verify gate and hooked-rules both blocking one turn end, then the user continuing.** On the next turn end the same phase must not block again. Pinned in Task 4 (`same phase passes after a block`).
- **A rule file with `stops` checked by `check` while the config is `{}`.** It must fail with the switch-on hint, not crash. Pinned in Task 1 (`stops not switched on`).
- **A non-shell event with no rule match.** It must not take the session lock (the skip path). Pinned in Task 2 (`unrelated event writes no session file`).

---

### Task 1: Config switch, `stops` and `opsx:` errors in rule parsing

**Files:**
- Create: `src/hooked-rules/lib/config.mts`. It is tool-local and holds `STOP_PREDICATES` and `stopsConfig`; the shared `lib/config.mts` keeps reading the file.
- Modify: `src/hooked-rules/lib/rules.mts` (`UNSUPPORTED_KEYS`, `parseRule`, `loadRules`)
- Modify: `src/hooked-rules/lib/rules.types.mts` (`Rule.stops`)
- Modify: `src/hooked-rules/cli.mts` (`configErrors`, `check`, `pointers`)
- Modify: `src/hooked-rules/handler.mts`
  - Pass `stopsConfig(ctx.config).stops` to `loadRules`.
  - Widen the injected test seam to `type LoadRules = (repoRoot: string, options?: { stops?: readonly string[] }) => RuleLoad`, so injected loaders receive the config.
- Test: `tests/agent-harness/hooked-rules-grammar.test.mjs`, `tests/agent-harness/hooked-rules-cli.test.mjs`

**Interfaces:**
- Produces:
  - `export const STOP_PREDICATES: readonly string[] = ['superspec-finalize-pending']`, in `lib/config.mts`
  - `export function stopsConfig(section: unknown): { stops: string[]; errors: string[] }`, in `lib/config.mts`
  - `parseRule(name: string, text: string, options?: { stops?: readonly string[] }): Rule`
  - `loadRules(repoRoot: string, options?: { stops?: readonly string[] }): RuleLoad`
  - `Rule.stops: string[]`

- [ ] **Step 1: Write the failing tests.** In grammar:
  - `stops switched on`: `parseRule('a.md', RULE('stops: ["superspec-finalize-pending"]'), {stops: ['superspec-finalize-pending']}).stops` deep-equals `['superspec-finalize-pending']`.
  - `stops not switched on`: without options, it throws, and the message includes `"hooked-rules": {"stops": ["superspec-finalize-pending"]}`.
  - `unknown predicate`: `stops: ["x"]` throws a message naming `x`.
  - `requires still unsupported`: unchanged.
  - `opsx apply`: `skills: ["opsx:apply"]` throws a message including `openspec-apply-change` and `/opsx:*`.
  - `opsx sync`: the message includes `openspec-sync-specs`.
  - `opsx unknown`: `opsx:zzz` throws a message without a replacement name.

  In CLI:
  - `check` with section `{"stops": ["nope"]}` exits non-zero naming `nope`.
  - `check` with `{"x": 1}` names `x`.
  - `update` keeps `{"stops": ["superspec-finalize-pending"]}` byte-for-byte.
  - `check` with a stops rule and `{}` fails, naming the rule file.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `pnpm run build && node --test tests/agent-harness/hooked-rules-grammar.test.mjs tests/agent-harness/hooked-rules-cli.test.mjs`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - `stopsConfig`: the errors are an unknown key, a non-array or non-string entry, a duplicate, and an unknown predicate (listing `STOP_PREDICATES`).
  - In `parseRule`, check `stops` against `options.stops`, and check `skills` entries for `opsx:`, using a `const OPSX: Record<string, string>` built from the map in Global Constraints.
  - Add `stops.length === 0` to the empty-entry check in `parseRule`. Today it tests only `skills`, `commands` and `gates`, although its message already names `stops`.
  - Add a grammar test, `stop-only rule loads`.
  - `cli.mts` calls `stopsConfig` instead of rejecting every key, and passes `stops` into `loadRules`.
  - The handler passes `stopsConfig(ctx.config).stops`. When `stopsConfig` returns errors, the main context's session-start report lists them as `.agents/harness.json: <error>`, keyed like rule errors so they are reported once. The handler then treats no predicate as switched on.
  - Add a handler test, `invalid config reported at session start`: section `{"stops": "superspec-finalize-pending"}` gives a session-start context naming `.agents/harness.json`.
- [ ] **Step 4: Run the tests and confirm they pass.** Same command. Expected: PASS. Then run `pnpm test`; the existing suites still pass.
- [ ] **Step 5: Commit.** `git commit -m "feat(hooked-rules): switch stops on by config and reject opsx names"`

### Task 2: Session state file and recording at moments

**Files:**
- Create: `src/hooked-rules/lib/session.mts`, `src/hooked-rules/lib/session.types.mts`
- Modify: `src/hooked-rules/lib/stops.mts` (export the filesystem-only `commonGitDir` layout helper; Task 3 adds the predicate on top of it)
- Modify: `src/hooked-rules/lib/ledger.mts`. Extract the async `holdLock` primitive from `withLedgerLocked`; `withLedger` is rebuilt on it, and the ledger's behaviour and its tests are unchanged.
- Modify: `src/hooked-rules/handler.mts` (`deliver` also updates the session; `turn.end` reads it)
- Test: `tests/agent-harness/hooked-rules-session.test.mjs` (new)

**Interfaces:**
- Consumes: `Rule`, the `skillVia` field on `EventPayload`, `promptSkill` from `deliver.mts`, and the `commonGitDir` helper from `stops.mts`
- Produces:
  - `interface SessionKey { repoRoot: string; host: string; sessionId?: unknown }`, in `session.types.mts`
  - `interface SessionState { version: 1; changes: string[]; applied: boolean; stops: StopRecord[] }`
  - `interface StopRecord { change: string; iteration: number; verify: 'none' | 'pass'; id: string }`
  - `export const SESSION_FILE = 'session.json'`
  - `export function sessionDir({ repoRoot, host, sessionId }: SessionKey): string`, which returns the Git-common session directory `<common git dir>/agent-harness/hooked-rules/sessions/<host>-<session>/`, with `host` and `sessionId` cleaned exactly as the runtime's private `clean` does. `commonGitDir(repoRoot)` (Task 3) supplies the directory from the filesystem, walking up to the nearest ancestor with a `.git` link when `repoRoot` is a subdirectory (Claude's nested `CLAUDE_PROJECT_DIR`); the handler never runs git. The delivery ledgers stay in the runtime's checkout-local `stateDir`.
  - `export function recordSession(state: SessionState, event: EventPayload): SessionState`. It is pure, and returns the same object when nothing changes.
  - Async lock primitive in `ledger.mts`, extracted from `withLedgerLocked`:
    `holdLock(dir: string, options: { live?: () => boolean; lock?: LedgerRuntimeLock | null }): Promise<{ locked: boolean; owned(): boolean; release(): Promise<void> }>`.
    It takes the runtime lock, or the in-process file lock, with the existing 1 s wait. `live()` is checked after the in-process queue turn, before each acquisition attempt, and on each local-lock retry; a call that turns not-live gives its queue turn back and returns `locked: false`, whose `release()` is a no-op. `locked: false` means the lock was not won. In process it first enqueues on `processLocks` for `resolve(dir)`, as `withProcessLock` does, and dequeues on `release()` when it never acquired. Calls in one process are therefore serialized, never raced through the file lock's retry.
  - `withLedger` is rebuilt on `holdLock`, with unchanged behaviour and signature.
  - `export function readSession(dir: string): { state: SessionState; corrupt: boolean }`, where `dir` is a `sessionDir` result.
  - `export function writeSession(dir: string, state: SessionState): void`. It writes atomically to `join(dir, SESSION_FILE)`. Call it only while holding the lock from `holdLock(dir, …)`, and only after `owned()` is true.
  - `export function withSession<T>(dir: string, fn: (s: SessionState, locked: boolean) => { state: SessionState; value: T } | null, options?: { live?: () => boolean; lock?: LedgerRuntimeLock | null }): Promise<T | null>`. It is a convenience wrapper over `holdLock`, `readSession`, `fn` and `writeSession`, used by the `turn.end` path and `release`. When the lock is lost it calls `fn(state, false)` and writes nothing; when `live()` is false immediately before the write it writes nothing and resolves null; a lost ownership throws.
  - The `UseSession` type (in `session.types.mts`) is the injectable seam over `withSession`.

- [ ] **Step 1: Write the failing tests:**
  - `status call records the change`: `openspec status --change "add-x" --json` with `ok: true` gives `changes: ['add-x']`.
  - `--change=add-y` and `'add-z'` are recorded.
  - `failed call`: `ok: false` returns the same object.
  - `name too long`: a 65-character name is not recorded.
  - `newest 20`: after 21 names the first is dropped, and re-recording a name moves it last.
  - `subagent apply arms the session`: run the handler with agent `sub` on a skill event (`skill: 'openspec-apply-change'`, `skillVia: 'call'`, `ok: true`). Then the session under the Git-common directory has `applied: true`.
  - `prompt arms the session`: the prompt `/openspec-apply-change add-x` gives `applied: true` and `changes: []`. A prompt is never a `--change` source.
  - `namespaced prompt arms`: `/superspec:openspec-apply-change` gives `applied: true`.
  - `SKILL.md read does not arm`: `skillVia: 'read'` gives `applied: false`.
  - `broken session file`: write `{` to it; a successful status call rewrites valid JSON holding `add-x`.
  - `compaction keeps session`: a `compact` event leaves `session.json` byte-identical.
  - `unrelated event writes no session file`: an `ls` shell `tool.after`, with no rules, creates no `session.json`.
  - `namespaced apply call arms`: `skill: 'superspec:openspec-apply-change'` with `skillVia: 'call'` gives `applied: true`.
  - `apply in a linked worktree arms the main checkout`: with two real `repoRoot`s (a `tempRepo` and its `linkedWorktree`, same sessionId), dispatch the apply skill and `openspec status --change add-x` through a runtime in the linked worktree, then a `turn.end` through a runtime in the main checkout. The main turn end blocks, the session file is in `<main>/.git/agent-harness/hooked-rules/sessions/<host>-<session>/`, and the linked checkout's Git directory has none. This must fail while the session path is `dirname(stateDir)`.
  - `lost session lock rejects arming`: with a rule that lists `openspec-apply-change`, hold the session directory's lock and send an apply skill event. The handler rejects, and both `session.json` and that context's `ledger.json` are unchanged. The next apply event, with the lock free, delivers the rule and arms the session.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `pnpm run build && node --test tests/agent-harness/hooked-rules-session.test.mjs tests/agent-harness/hooked-rules-stop-gate.test.mjs`. Expected: FAIL (the module is missing, then the cross-worktree block).
- [ ] **Step 3: Implement** `session.mts` and the `holdLock` extraction. In the handler's `deliver`:
  1. Compute the ledger decision and `recordSession` on the unlocked read.
  2. Skip both locks when neither changes.
  3. When the session changes, `await holdLock(sessionDir(key), …)` and keep holding it.
  4. If it reports `locked: false`, write nothing (neither file) and reject with `the session lock could not be won in time`. The runtime shows the manual notice, the ledger keeps the rules undelivered, and they deliver at the next matching event.
  5. Under the session lock, re-read the session with `readSession` and recompute `recordSession` on it. The unlocked result only decides whether to lock, so parallel `--change` calls never lose a name.
  6. Check `expired(ctx)`. If it has expired, release the lock and return null.
  7. Write the session file first (`writeSession`, after `owned()` is true).
  8. Then run `withLedger` for the moment as today, still holding the session lock, and release the session lock in a `finally`.

  Order matters. The session holds the facts that cannot be recovered (arming, change names). A ledger write lost after it, to a deadline or a killed worker, only means the rule is delivered again, which is harmless. So the guarantee is that the session is never behind the ledger, not that both writes are atomic.

  An event that changes only the ledger keeps today's lost-lock behaviour.

  The lock order is always session, then ledger, which rules out deadlock with the `turn.end` path, since that one takes only the session lock.

  Arming compares the part after the last `:` of `event.skill`, and of `promptSkill(prompt)`, so a namespaced call such as `superspec:openspec-apply-change` arms too. `opsx:` names never reach here, because rules reject them and events never carry them.
- [ ] **Step 4: Run the tests and confirm they pass.** Same command, plus `node --test tests/agent-harness/hooked-rules-delivery.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(hooked-rules): keep the session change set and apply flag"`

### Task 3: Finalize-pending predicate

**Files:**
- Create: `src/hooked-rules/lib/stops.mts`
- Test: `tests/agent-harness/hooked-rules-stops.test.mjs` (new)

**Interfaces:**
- Produces:
  - `export class StopError extends Error {}`, for unreadable state; the caller fails open.
  - `export function commonGitDir(repoRoot: string): string | null`, the filesystem-only Git-common directory reader for the session path (it is already wired in Task 2).
  - `export function changeRoots(repoRoot: string): string[]`
  - `interface PendingChange { name: string; iteration: number; verify: 'none' | 'pass' }`, in `stops.types.mts`
  - `export function finalizePending(roots: string[], changes: string[]): PendingChange[]`, sorted by name

- [ ] **Step 1: Write the failing tests.** Use throwaway repos made with `git init`, plus `git worktree add`:
  - `roots of a plain checkout` deep-equals `[realpath(repo)]`.
  - `nested project dir`: from a subdirectory of a checkout, the roots start at the checkout, not the subdirectory.
  - `roots from a linked worktree`: from the worktree, `[worktree, main]`.
  - `bare main repository`: from a worktree of a `git init --bare` repo, `[worktree]`.
  - `common dir not named .git`: a checkout whose `.git` file points to a common directory named `modules/x` gives `[checkout]`.
  - `relative gitdir`: a worktree made with `git -c worktree.useRelativePaths=true worktree add` still finds the main tree.
  - `applied, not finalized` gives `[{name:'add-x', iteration:1, verify:'none'}]` for an `apply.md` holding `**Iteration**: 1`.
  - `finalized in another worktree` gives `[]`.
  - `archived exact name` gives `[]`, and `archive/2026-11-28-hook-add-x` still leaves `add-x` pending.
  - `verify FAIL same iteration` gives `[]`; FAIL at iteration 1 with apply at iteration 2 is pending.
  - `PASS gives verify pass`: `- [x] ✅ PASS` gives `verify: 'pass'`.
  - `oversized receipt`: a 70,000-byte `apply.md` gives `[]`.
  - `unreadable receipt`: `apply.md` as a directory throws `StopError`.
  - `invalid change name ignored`: `'Bad_Name'` is skipped.
- [ ] **Step 2: Run the tests and confirm they fail.** Run `pnpm run build && node --test tests/agent-harness/hooked-rules-stops.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** `changeRoots` and `finalizePending`, porting veles's `change_roots`, `_change_pending` and `finalize_pending`. Rules for `changeRoots`:
  - Resolve `repoRoot` to its checkout first: the directory itself, or its nearest ancestor with a `.git` directory or file, because Claude keeps a nested `CLAUDE_PROJECT_DIR` as given.
  - If `.git` is a file, read `gitdir:`, then `<gitdir>/commondir`, resolved relative to the gitdir.
  - Resolve a relative `gitdir:` path against the worktree root, which is where `worktree.useRelativePaths` writes it from.
  - The main tree is the parent of the common directory only when the common directory's basename is `.git` and `<common>/config` does not set `core.bare` (veles's skim rules). A submodule's `.git/modules/x` has no main tree.
  - Read linked worktrees from `<common>/worktrees/*/gitdir`, sorted, at most 32.

  Receipts are read with `openSync(path, O_RDONLY | O_NONBLOCK)` and at most 65,537 bytes, and decoded with a fatal `TextDecoder`.
- [ ] **Step 4: Run the tests and confirm they pass.** Same command. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(hooked-rules): port the superspec finalize-pending predicate"`

### Task 4: Turn-end block with release

**Files:**
- Modify: `src/hooked-rules/handler.mts`. Add `'turn.end'` to `EVENTS`, and add a `stop(stateDir, event, ctx)` path.
- Modify: `src/hooked-rules/lib/deliver.mts`
  - Change `capped(items, prefix = '')`. The prefix's bytes, and the separator after it when a rule follows, count against `CONTEXT_CAP`. When no rule fits, the text is the prefix alone, with no trailing blank line. Existing callers are unchanged.
  - Export `STOP_LINE` and `stopText(rules: Rule[], change: string): string`, which is `capped(items, STOP_LINE with the name).text`.
- Test: `tests/agent-harness/hooked-rules-stop-gate.test.mjs` (new). Also `tests/agent-harness/runtime.test.mjs`, for the coexistence case.

**Interfaces:**
- Consumes: `withSession` and `SessionState` (Task 2), `changeRoots`, `finalizePending` and `StopError` (Task 3), and `Rule.stops` and `stopsConfig` (Task 1)
- Produces: the handler result `{ block: string; release: () => Promise<void> }` at `turn.end`

- [ ] **Step 1: Write the failing tests.** Each starts from a repo with the predicate switched on, a stop rule `z-stop.md` (`stops` plus `skills: ["openspec-verify-change"]`), an armed session holding `add-x`, and `add-x/apply.md`:
  - `first stop blocks`: the result's `block` starts with the stop line for `add-x` and contains the rule body.
  - `same phase passes after a block`: the second `turn.end` gives `null`.
  - `verify pass blocks again`: add `verify.md` with iteration 1 and `- [x] ✅ PASS`; the next turn end blocks.
  - `subagent passes`: an agent other than `main` gives `null` and writes no record.
  - `background passes`: `background: 1` gives `null`.
  - `unarmed passes`: `applied: false` gives `null`.
  - `not switched on passes`: config `{}` with no stops rule gives `null`.
  - `release re-arms`: after `await result.release()`, the next turn end blocks again.
  - `release after the deadline`: give the context `deadline: Date.now() + 50` and an aborted signal, then call `release()` 100 ms later. The record is still removed.
  - `release held past its window`: get a block, hold the session lock/queue, call `release()`, and assert it resolves within its own 1 s window while the holder is still held and the record is still in `session.json`.
  - `nothing fits under the cap`: a 9000-byte rule text gives a block equal to the stop line alone.
  - `block does not mark delivered`: after a block, invoking `openspec-verify-change` delivers `z-stop.md` as context.
  - `unreadable receipt fails open`: the handler rejects, which the runtime turns into its notice; nothing is recorded.
  - `stop-only rule never delivered at moments`.
  - `lost session lock at turn end`: holding the session lock gives a rejection, no block, and no record.

  In runtime: `verify gate and hooked-rules both block`. Two stub handlers named `verify-gate` (registered first) and `hooked-rules` return blocks `B` and `A`. The merged `block` is `'A\n\nB'`. The runtime's private `JOIN = '\n\n'` (`runtime.mts:78`) and its `byName` sort put `hooked-rules` first; the test hard-codes the separator.

  In the supervisor: `settling a delivered release-only block discards its worker callback`. An installed worker returns a block with a `release` but no `ack`; `dispatch` exposes `settle`; `settle` then `release` writes no marker, showing the worker dropped the callback without invoking release. A second, superseded block's `release` still writes its marker. In OpenCode, confirmed delivery calls `settle` after the synthetic message, so a long-lived worker retains no release-only closure per delivered reminder.

- [ ] **Step 2: Run the tests and confirm they fail.** Run `pnpm run build && node --test tests/agent-harness/hooked-rules-stop-gate.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement the stop path.** Run these checks in order, and pass early whenever one gives nothing:
  1. Root context.
  2. `background` is 0.
  3. Switched-on stops.
  4. At least one rule lists them.
  5. The session is armed.

  Then:
  - Under `withSession`, when `locked` is false, throw `the session lock could not be won in time`, so no block is returned and no record is written. Otherwise call `finalizePending(changeRoots(ctx.repoRoot), state.changes)` and take the first change without a matching record.
  - Append `{change, iteration, verify, id}`, with a unique `id`, trimmed to 40.
  - Return `{block: stopText(gated, name), release}`. `release` removes the record by `id` under the session lock, and a failure leaves it in place.
  - Accepted leak: a result that reaches the runtime after the deadline is aborted without `release`, so its record stays. That phase then gets no reminder, the same trade-off as below.
  - When `release` cannot win the lock, it keeps the record and resolves. The phase then stays recorded, which errs toward one missed reminder over a repeated one.
  - `release` runs after the event's deadline, on OpenCode when a newer run overtakes the turn end. So it never uses `ctx.deadline` or `ctx.signal`. It takes its own bound, `until = Date.now() + 1000`, captured when `release` is called, and passes `live: () => Date.now() < until` to `withSession`, and still uses `ctx.lock`, which the supervisor grants during a pending release. The worker passes no `extra.cleanupDeadline`, so do not rely on it.
  - `live` bounds the release end to end: `holdLock` waits for its in-process queue turn for at most the same 1 s and only while live, gives the turn back without acquiring when it cannot start, the local file lock retries only while live, and `withSession` reads ownership and then liveness once more immediately before the write. So a release whose queue turn begins after its window keeps the record and resolves without waiting for the holder to leave.
  - Test the ordering: hold the session lock/queue, call `release()`, and assert it resolves within its own window while the holder is still held, and the record stays.
  - Check `expired(ctx)` before the write, as `deliver` does.
  - The block carries no `ack`. On a confirmed delivery OpenCode settles a release-only worker callback (discards it without invoking `release`); on a superseded or failed delivery it still calls `release`. The handler does not see that mechanism.
- [ ] **Step 4: Run the tests and confirm they pass.** Same command, plus `node --test tests/agent-harness/runtime.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(hooked-rules): block once per pending finalize phase at turn end"`

### Task 5: Release 0.2.0, docs and this repository

**Files:**
- Modify: `src/hooked-rules/tool.json`, which goes to `"version": "0.2.0"`
- Modify: `skills/agent-harness-hooked-rules/SKILL.md`
  - Sections: "Keys not supported yet", "Config", "Onboard" and "Update"
  - New: "Stop reminder"
  - Create `references/stop-reminder.md` if `SKILL.md` would pass about 500 lines.
- Modify: `.agents/harness.json`, `AGENTS.md` (generated pointer block)
- Create: `.agents/hooked-rules/repo-superspec-finalize.md`
- Generated: `skills/agent-harness-hooked-rules/assets/`, `.agents/harness/hooked-rules/`, the lock

- [ ] **Step 1:** Bump the version. Write the rule file:
  - pointer: `"After apply, run verify then finalize; delivered at apply, verify and archive and at a stop before finalize; read this file then if it was not."`
  - `skills`: `openspec-apply-change`, `openspec-verify-change` and `openspec-archive-change`
  - `stops: ["superspec-finalize-pending"]`
  - body: after the last apply task, run `openspec-verify-change`, then the finalize artifact (`openspec instructions finalize --change <name>`), in the same turn. Stop only when verify fails or the user said to stop.

  Set `.agents/harness.json` `"hooked-rules"` to `{"stops": ["superspec-finalize-pending"]}`.
- [ ] **Step 2:** Run `pnpm run harness:update`, then `node .agents/harness/hooked-rules/cli.mjs pointers`. Expected: the lock shows hooked-rules 0.2.0, and `AGENTS.md` gains the line `- After apply, run verify then finalize… — .agents/hooked-rules/repo-superspec-finalize.md`.
- [ ] **Step 3:** Update `SKILL.md`:
  - "Keys not supported yet" lists only `requires` and `exempt`.
  - "Stop reminder" covers the predicate and its receipts, arming by the apply skill only, `--change` names, phases, subagents and background work, joining with the verify gate, and that store-scoped changes are not seen.
  - "Config" shows the `stops` switch.
  - "Onboard" and "Update" say: replace `opsx:` entries with the OpenSpec 2 names (link the table), and switch `stops` on only in a Superspec repo.
- [ ] **Step 4:** Run `node .agents/harness/hooked-rules/cli.mjs check && node .agents/harness/hooked-rules/cli.mjs pointers --check`. Expected: exit 0.
- [ ] **Step 5:** Run `python3 scripts/skills.py validate && claude plugin validate . && python3 -m unittest discover -s scripts -p 'test_*.py' && pnpm run check`. Expected: all pass.
- [ ] **Step 6: Commit.** `git commit -m "feat(hooked-rules): release 0.2.0 with the stop reminder and switch it on here"`
- [ ] **Step 7:** After the owner confirms the wording, comment on #18 with the plan amendment ("`opsx:` names dropped: OpenSpec 2 removed `/opsx:*`; listed names are rule errors naming the 2.x skill"). Add the same line to the "Changes to the plan" sections of #10 and #23, and note in #23 that veles's rules must list OpenSpec 2 names.
