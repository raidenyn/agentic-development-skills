Planning: detailed

# Usage per run Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking. Tick the matching line of `tasks.md` when a task's outcome holds.

**Goal:** A settled task run reports its tokens in four disjoint buckets, per phase, model and host, with subagents attributed to their root session.

**Architecture:** The hook runtime copies the usage each host already recorded into a local ledger at every turn end, one line per model response, and sends what it added as the event `harness.usage`. The conductor reads the ledger of the task's worktree when it settles the thread and adds the roll-up to the tick's notes.

**Tech Stack:** Strict TypeScript (`.mts`, erasable syntax), Node built-ins only, `node:test`.

**Spec:** `openspec/changes/count-usage-per-run/design.md` (D1 to D8) and `specs/` beside it. Read both before a task.

## Global Constraints

- `eventVersion` stays 1 and `envelope` stays equal; the new event is an addition.
- Buckets: fresh input, cache read, cache write, output with thinking. They are disjoint and add up to the total. No count or cost is estimated.
- Contract attributes are `string` or `int`. Cost is `cost_microusd`, an int.
- Recording never changes a hook's result, output or notices, and never throws out of its entry point.
- Nothing is sent that was not appended to the ledger. Report deadline: `sendBudgetMs(env, SEND_TIMEOUT_MS)`, 900 ms without the test send budget.
- `modules/hook-runtime` must not name the conductor or its run mark. `modules/execution` imports only what `offers.api` lists.
- Functions: complexity at most 15, at most 80 lines, no suppression. Type-only declarations in `*.types.mts`.
- Unit tests start no process and use the file-system git lookup; no test asserts on wall-clock time.
- Never edit `dist/` or `.agents/harness/`. Bump `modules/hook-runtime/src/hook-runtime/tool.json` once: `0.11.1` to `0.12.0`.
- No new dependency.

## Review Focus

1. A transcript whose last line is cut off mid-write: the complete lines are recorded, and the last one at the next turn end (Task 1, Task 2).
2. A ledger file that ends in a partial line after a crash: the next append starts on a new line and no later entry is lost (Task 2).
3. A session or agent id with a path separator: it stays below the ledger folder (Task 2).
4. A task worktree that is a symlinked path: it still matches `session.json` (Task 2 writes the real path, Task 7 compares with git's top level).
5. A Claude Code session that was continued in the same worktree after a compaction: responses before it are not counted again (Task 1, same `message.id`).

## Order and intermediate states

Task 1 → 2 → 3 → 4 and 5 → 6; Task 7 needs 1; Task 8 needs 7; Task 9 needs 3 and 8; Task 10 is last.
From Task 3 on, `node scripts/harness-contract.mts check` fails until Task 10 acknowledges. That is expected at a turn end or a ticked task: when a full verify run blocks on the guard, acknowledge with the note of Task 10 then, and again only if a fingerprinted file changes later.

---

### Task 1: Shared usage format (tasks.md 1.1)

**Files:**
- Create: `modules/hook-runtime/api/lib/usage.mts`, `modules/hook-runtime/api/lib/usage.types.mts`
- Modify: `modules/hook-runtime/module.json` (`offers.api`: both files; `copy`: `hook-runtime/api/lib/usage.mts`), `modules/execution/module.json` (`conductor.copy`: `hook-runtime/api/lib/usage.mts`)
- Test: `modules/hook-runtime/api/lib/usage.test.mts`

**Interfaces — Produces:**

```ts
// usage.types.mts
export interface UsageEntry {
  v: 1; id: string; at: number; host: string; session: string; agent: string; model: string;
  input: number; cacheRead: number; cacheWrite: number; output: number; costMicroUsd?: number;
}
export interface UsageSession { v: 1; host: string; session: string; worktree: string; transcript?: string }
export interface UsageSum {
  responses: number; input: number; cacheRead: number; cacheWrite: number; output: number;
  costMicroUsd?: number; // only when every entry has one
}
export interface UsageOwner { host: string; session: string; agent: string }
export interface UsageCounts { input: unknown; cacheRead: unknown; cacheWrite: unknown; output: unknown }

// usage.mts
export function usageEntry(owner: UsageOwner, facts: { id: unknown; at: unknown; model: unknown; costUsd?: unknown }, counts: UsageCounts): UsageEntry | null;
export function parseLedger(text: string): UsageEntry[];
export function parseSession(text: string): UsageSession | null;
export function transcriptEntries(text: string, owner: UsageOwner): UsageEntry[];
export function transcriptCost(text: string, session: string): { microUsd: number; partial: boolean } | null;
export function sumUsage(entries: readonly UsageEntry[]): UsageSum;
export function totalTokens(sum: Pick<UsageSum, 'input' | 'cacheRead' | 'cacheWrite' | 'output'>): number;
```

- [ ] **Step 1: Write the failing tests** with a helper `line(over)` that builds an assistant transcript line `{type:'assistant', sessionId:'S', timestamp:'2026-12-30T10:00:00.000Z', message:{id:'m1', model:'claude-opus-5-6', usage:{input_tokens:2, cache_read_input_tokens:100, cache_creation_input_tokens:30, output_tokens:8}}}`:
  - `one entry per message id`: three lines of `m1` and one of `m2` give two entries; the first equals `{v:1,id:'m1',at:1798624800000,host:'claude-code',session:'S',agent:'main',model:'claude-opus-5-6',input:2,cacheRead:100,cacheWrite:30,output:8}`.
  - `copied and synthetic lines are left out`: a line with `forkedFrom: {sessionId:'T', messageUuid:'u'}` and one with `message.model` `<synthetic>` give `[]`.
  - `invalid counts`: `output_tokens` missing, `-1`, `1.5` or `'8'` give `[]`; missing cache counts give 0 for both.
  - `a cut-off last line is skipped`: `line() + '\n{"type":"assistant","mess'` gives one entry.
  - `parseLedger` returns the valid entries of a text that holds a broken line, `null` and an entry with `input: -1`.
  - `cost`: `usageEntry` with `costUsd: 0.0023023559999999998` has `costMicroUsd` 2302; with no `costUsd` the key is absent.
  - `sumUsage` of an entry with and one without a cost has no `costMicroUsd`; of two with a cost it has their sum; `totalTokens` of the first test's first entry is 140.
  - `transcriptCost`: with two `cost-state` lines of session `S` (`totalCostUSD` 1.5, then 2.25) it returns `{microUsd: 2250000, partial: false}`; a non-copied assistant line with usage after the last one, or `hasUnknownModelCost: true` on it, gives `partial: true`; lines of another `sessionId` do not count; none gives `null`.
- [ ] **Step 2: Run** `node --test modules/hook-runtime/api/lib/usage.test.mts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** `transcriptEntries` and `transcriptCost` skip a line that includes neither `"assistant"` nor `"cost-state"` before `JSON.parse`. An `at` that is no finite positive time makes `usageEntry` return null; an empty or non-string `model` becomes `unknown`.
- [ ] **Step 4:** Edit both `module.json` files, run `node scripts/modules.mts map`, then `pnpm run check:modules` and the test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(hook-runtime): read the usage a host recorded`.

### Task 2: Ledger writer (tasks.md 1.2)

**Files:**
- Create: `modules/hook-runtime/src/hook-runtime/lib/usage-ledger.mts`
- Test: `modules/hook-runtime/src/hook-runtime/lib/usage-ledger.test.mts`

**Interfaces — Consumes:** Task 1. **Produces:**

```ts
export const USAGE_MAX_AGE_MS: number; // 90 days
export function usageRoot(repoRoot: string): string; // <git common dir>/agent-harness/usage
export function agentLedger(repoRoot: string, owner: UsageOwner): string; // path of <agent>.jsonl
/** Appends the entries whose id the agent's file does not hold and returns them; [] when the append fails. */
export function recordUsage(repoRoot: string, owner: UsageOwner, entries: readonly UsageEntry[]): UsageEntry[];
/** Creates session.json once; never changes one and never throws. */
export function claimSession(repoRoot: string, owner: UsageOwner, transcript?: string): void;
/** Deletes session folders whose newest file is older than USAGE_MAX_AGE_MS, but not `starting`'s; never throws. */
export function pruneUsage(repoRoot: string, starting: Pick<UsageOwner, 'host' | 'session'>, now: number): void;
```

- [ ] **Step 1: Write the failing tests** on `fakeRepo()`:
  - `a second recording appends nothing`: the same two entries twice; the first call returns both, the second `[]`, the file has two lines.
  - `ids repeated inside one call are appended once`.
  - `a partial last line does not swallow the next entry`: write `{"v":1,"id":"x` to the file, record `m1`; `parseLedger` of the file returns `m1`.
  - `an unwritable ledger returns nothing`: a regular file stands at `<git dir>/agent-harness/usage`; `recordUsage` returns `[]` and does not throw.
  - `names stay below the ledger`: owner session `../../x` and agent `a/b`; the resolved path starts with `usageRoot`, and the folder is a direct child of it.
  - `session.json is written once`: a second `claimSession` with another transcript leaves the bytes unchanged; `worktree` is `realpathSync(repo.dir)` when called through a symlink to the repo, and also when `showToplevel` answers the repo for a subfolder that is passed as `repoRoot`.
  - `prune`: with `utimesSync`, a folder whose newest file is 91 days before `now` is deleted; one with a file of 91 and one of 89 days stays; the starting session's own folder stays with files of 91 days, its `session.json` then has the time `now` and unchanged bytes, and a prune for another session directly after keeps it; a symlink in `usage/` to a folder of old files stays, and so does its target.
- [ ] **Step 2: Run** the file. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** One `appendFileSync` call per recording, with all lines joined; put `\n` in front when the file does not end in one. Clean names with the rule of `clean` in `state.mts`, as a private copy; do not change `state.mts`, which other tools ship. `claimSession` uses `writeFileSync` with `flag: 'wx'` and the worktree `realpathSync(showToplevel(repoRoot) ?? repoRoot)`. `pruneUsage` uses `lstatSync` and skips what is no directory.
- [ ] **Step 4: Run** the file. Expected: PASS. **Commit** `feat(hook-runtime): keep a local usage ledger per session`.

### Task 3: The event and its contract (tasks.md 2.1)

**Files:**
- Create: `modules/hook-runtime/src/hook-runtime/lib/usage-event.mts`, `usage-event.test.mts` beside it
- Modify: `contracts/harness-events/contract.json`, `contracts/harness-events/README.md`, `tests/unit/harness-contract.test.mts`; generated: `contracts/harness-events/examples/harness.usage/*.json`, `examples/index.json`

**Interfaces — Produces:**

```ts
export type UsageSource = 'transcript' | 'events';
/** One record per model, sorted by model; all entries belong to `owner`. */
export function usageRecords(entries: readonly UsageEntry[], owner: UsageOwner, source: UsageSource): HarnessEventRecord[];
/** The report to send, or null for no entry. */
export function usageReport(entries: readonly UsageEntry[], owner: UsageOwner, source: UsageSource, clock: { now: number; env: NodeJS.ProcessEnv }): Report | null;
```

- [ ] **Step 1: Add failing contract cases.** Add `'harness.usage'` to `EVENT_DIRS` and a `usageCases` table built through `usageRecords` and `postRecords`, joined to `CASES`:
  - `harness.usage/default.json`: host `claude-code`, agent `main`, source `transcript`, two entries of model `example-model` with (2,100,30,8) and (1,200,0,4) at `FIXED_MS - 5` and `FIXED_MS`. It proves every always-present attribute: `responses` 2, `input_tokens` 3, `cache_read_tokens` 300, `cache_write_tokens` 30, `output_tokens` 12; `cost_microusd` absent; and the fixed values `agent.host` `claude-code` and `source` `transcript`.
  - `harness.usage/agent.host-opencode.json`: host `opencode`, source `events`, one entry with `costMicroUsd` 2302. It proves `agent.host`, `source` `events` and `cost_microusd` 2302.
  - `harness.usage/agent.id-agent-example.json`: proves `agent.id`.
  - A separate test: entries of two models give two records in model order, and a record whose entries do not all have a cost has no `cost_microusd`.
- [ ] **Step 2: Run** `node --test tests/unit/harness-contract.test.mts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `usage-event.mts`. `timeMs` is the newest `at`. `deadlineAt` is `now + sendBudgetMs(env, SEND_TIMEOUT_MS)`, truncated; test it in `lib/usage-event.test.mts` with an empty environment (900 ms) and with `AGENT_HARNESS_SEND_BUDGET_MS=20000`.
- [ ] **Step 4: Add the contract entry** `harness.usage` with `timeSource` `record`, the five common attributes as `harness.rule` declares them, the attributes of design D6 with their rules, `values` `["transcript","events"]` for `source`, `null` for `model` and the counts, and these `notSent` rules: no new response; a ledger that cannot be written; a response without a valid input or output count; no usable endpoint (same text as `harness.rule`); a passed deadline. Say in the rules of the four buckets that they are disjoint and add up to the total, and in `responses` that a record holds only what was added since the record before it.
- [ ] **Step 5:** Run the test with `HARNESS_CONTRACT_WRITE=1`, look at the three bodies, run it again without. Expected: PASS. Add the event to the README: the event count in its first paragraph, the time source list, an attribute table, "Never sent", the examples tree and the folders to copy for server-config.
- [ ] **Step 6: Commit** `feat(telemetry): add the harness.usage event`.

### Task 4: Capture on Claude Code (tasks.md 3.1)

**Files:**
- Create: `modules/hook-runtime/src/hook-runtime/lib/claude-usage.mts`
- Modify: `modules/hook-runtime/src/hook-runtime/claude.mts` (`MainResult`, `main`, `runAsScript`)
- Test: `modules/hook-runtime/src/hook-runtime/lib/claude-usage.test.mts`, `modules/hook-runtime/tests/integration/telemetry.test.mts`

**Interfaces — Consumes:** Tasks 1 to 3. **Produces:**

```ts
/** Records the usage of one mapped turn end and returns what to send; never throws. */
export function claudeUsage(turn: { payload: Record<string, unknown>; repoRoot: string; sessionId: string; agentId: string; now: () => number; env: NodeJS.ProcessEnv }): Report[];
// claude.mts
export interface MainResult { /* existing fields */ usage?: () => Report[] }
```

- [ ] **Step 1: Write the failing unit tests** with transcripts in a temp folder:
  - `Stop` records `main`, writes `session.json` with the transcript's path, and returns one report; the same payload again returns `[]`.
  - `SubagentStop` with `agent_id` `a1` and `agent_transcript_path` records `a1.jsonl` under the root session and writes no `session.json`.
  - `Stop` also records `<transcript without .jsonl>/subagents/agent-a2.jsonl` as `a2`, but not `agent-a3.jsonl` when `background_tasks` holds `{id:'a3', type:'subagent', status:'running'}`.
  - A subagent file whose mtime is not newer than its ledger file is not read: set equal times with `utimesSync`, add a response to it, and expect no new entry.
  - A missing transcript, a payload without paths, and a directory at the path return `[]`.
- [ ] **Step 2: Run** the file. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `claudeUsage`. Read a path only when `isRegularFile` (from `telemetry.mts`) says so.
- [ ] **Step 4: Wire it.** `env` is the `env` option of `main`, else `process.env`. `main` sets `usage` on the result for a mapped `turn.end`, on the success and the failure path, so a delegated copy returns it too. `runAsScript` calls it in both branches after `startSender(result.reports)`, only when not signalled, and hands its reports to a second `startSender` call, so a slow read cannot let a handler report's deadline pass.
- [ ] **Step 5: Add integration tests** with the built hook:
  - `claude: usage of a root turn reaches the ledger and the receiver`: payload fixture `Stop` with `transcript_path` set to a written transcript of two responses; the receiver gets one `harness.usage` with `responses` `2`, and the ledger has two lines.
  - `claude: a subagent's usage names the root session`: `SubagentStop`; `session.id` is the payload's and `agent.id` the subagent's.
  - `claude: an unwritable ledger sends nothing and keeps the output`: a regular file at `.git/agent-harness/usage`, and a handler that blocks; the output equals the run without a transcript, and no `harness.usage` arrives before the handler's own report has.
  - `claude: no endpoint still writes the ledger`.
  - `claude: a worktree delegation records in the common git dir`: `session.json` names the worktree.
- [ ] **Step 6: Run** `pnpm run build`, both test files and `pnpm run test:unit`. Expected: PASS. **Commit** `feat(hook-runtime): record usage at a Claude Code turn end`.

### Task 5: Capture on OpenCode (tasks.md 3.2)

**Files:**
- Create: `modules/hook-runtime/src/hook-runtime/lib/opencode-usage.mts`
- Modify: `lib/opencode.types.mts` (`State`: `steps: Map<string, string>`, `usage: Map<string, StepUsage[]>`; `Dispatch`: `recordUsage(sid: string): Promise<void>`), `lib/opencode-state.mts` (both maps, and `dropForeign` deletes the session's list), `lib/opencode-hooks.mts` (`onEvent`), `lib/opencode-dispatch.mts` (all in `modules/hook-runtime/src/hook-runtime/`)
- Test: `modules/hook-runtime/src/hook-runtime/lib/opencode-usage.test.mts`, `tests/integrations/hook-runtime/opencode-adapter.test.mts`

**Interfaces — Consumes:** Tasks 1 to 3. **Produces:**

```ts
export interface StepUsage { id: unknown; at: unknown; model: string; costUsd: unknown; counts: UsageCounts } // in opencode.types.mts
/** Keeps a step's model or usage; synchronous; ignores every other event. */
export function noteStep(state: State, ev: HostObject): void;
/** Takes the session's list, records it under `who` and returns the reports; never throws. */
export function takeUsage(host: Host, state: State, sid: string, who: Who): Report[];
```

- [ ] **Step 1: Write the failing unit tests**, with events shaped as probed on 2.6.7: `{id, created, type, data:{sessionID, assistantMessageID, model:{id, providerID}}}` for `session.step.started`, and `data:{sessionID, assistantMessageID, cost, tokens:{input, output, reasoning, cache:{read, write}}}` for `session.step.ended`:
  - `output` 58 with `reasoning` 66 gives the output 124, the model `ollama-cloud/deepseek-v4.1-flash:1214`, and `costMicroUsd` 2302 for `cost` 0.0023023559999999998.
  - A step whose start was not seen has the model `unknown`.
  - `session.step.failed` without `tokens` keeps nothing; with `tokens` it is kept.
  - `session.usage.recorded`, whose data is `{sessionID, source: 'title' | 'compaction' | 'generate', cost, tokens}` without a message id or model, is kept with the event's id and the model `unknown`; `session.usage.updated` (a running total) is ignored.
  - A session that `state.owned` marks `foreign` keeps nothing.
  - `takeUsage` empties the list: a second call returns `[]`.
- [ ] **Step 2: Run** the file. Expected: FAIL, module not found.
- [ ] **Step 3: Implement**, and call `noteStep` in `onEvent` before `applyLifecycle`, so the usage is there when the turn end is queued.
- [ ] **Step 4: Wire the recording.** In `dispatchTurnEnd`, after `run` returned a result, call `takeUsage` with the gate's identity and pass the reports to `sendReports` without waiting. When `begin` returns null or the session is foreign, delete the list. `Dispatch.recordUsage(sid)` does the same through `begin(..., 'event')` for `session.execution.failed` and `session.execution.interrupted`, called with `detached`, and for `session.usage.recorded` when `state.lifecycle.get(sid)` is not `running` after `applyLifecycle`. Read `process.env` at each call for the send budget. A root identity also calls `claimSession` with no transcript.
- [ ] **Step 5: Add adapter tests**: a root turn; a child turn, whose ledger file is `<child>.jsonl` in the root's folder; an interrupted execution after one ended step; a title's `session.usage.recorded` after the only turn end, recorded without another one; a session of another folder, for which no ledger folder exists.
- [ ] **Step 6: Run** both files and `pnpm run test:unit`. Expected: PASS. **Commit** `feat(hook-runtime): record usage at an OpenCode turn end`.

### Task 6: Prune and version (tasks.md 3.3)

**Files:**
- Modify: `modules/hook-runtime/src/hook-runtime/claude.mts`, `lib/opencode-dispatch.mts`, `tool.json`
- Test: `modules/hook-runtime/tests/integration/telemetry.test.mts`, `tests/integrations/hook-runtime/opencode-adapter.test.mts`

- [ ] **Step 1: Write the failing tests**, one per host: an old session folder is gone after a root start and still there after a start that follows a compaction or when it is the starting session's own. On Claude Code also: still there after a subagent's start.
- [ ] **Step 2: Implement.** Claude Code: call `pruneUsage(repoRoot, { host, session }, now())` where `usage` of Task 4 is called, through the same `usage` function, for a mapped `session.start` with `agentId` `main` and no `afterCompact`. OpenCode: beside `reportSessionStart` in `sessionStart`, when `afterCompact` is false.
- [ ] **Step 3:** Set `version` `0.12.0` in `tool.json`. Run the tests. Expected: PASS. **Commit** `feat(hook-runtime): delete usage ledgers unused for 90 days`.

### Task 7: Read and format the roll-up (tasks.md 4.1, 4.2)

**Files:**
- Create: `modules/execution/src/conductor/lib/usage-notes.mts` (not `usage.mts`: the build copies Task 1's file to that place)
- Modify: `modules/execution/skills/task-run/references/run-mark.md`, `modules/execution/tests/integration/run-mark.test.mts`, `modules/execution/src/conductor/lib/conductor.types.mts` (`Deps.readDir(path: string): Promise<string[]>`), `conductor.mts` and `cli.mts` (`readDir: (path) => readdir(path)`), and every test that builds a `Deps` literal (`tsc` names them)
- Test: `modules/execution/src/conductor/lib/usage-notes.test.mts`

**Interfaces — Consumes:** Task 1. **Produces:**

```ts
/** The notes on one item's usage; a failed read throws. */
export async function usageNotes(deps: Pick<Deps, 'git' | 'readFile' | 'readDir'>, run: { issue: string; launchKey: string; attempt: number; worktree: string }): Promise<string[]>;
```

- [ ] **Step 1: Run mark.** In the test that writes a whole mark, take `phaseStartedAt` out, assert it matches `/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/`, and compare the rest as before. In the hand-off test, start from a mark with `phaseStartedAt: '2026-12-30T10:00:00Z'` and expect it unchanged. Run the file: FAIL. Add `phaseStartedAt: (now | todate)` to the whole-mark command and to the field list ("the time this phase's mark was written, UTC; hand-offs keep it"). Run: PASS.
- [ ] **Step 2: Write the failing unit tests** with an in-memory `readFile` and `readDir`, and a `git` that answers `rev-parse --git-common-dir --show-toplevel --absolute-git-dir` with three lines:
  - The full output of design D8 for: thread session `S` (`main` and `a1`), reviewer session `R`, and session `X` of another worktree. Assert the five lines literally, and that `X` is not in them.
  - The same host and id in `S` and `R` counts once.
  - Phases: mark `implement` with `phaseStartedAt` 12:00 and entries at 11:00 and 13:00 give `plan …; implement …`; attempt 2 gives `before implement …; implement …`; no `phaseStartedAt`, another launch key, or no mark file give `by phase: not recorded`; mark `plan` gives only `plan`.
  - Cost: `cost-state` 1.23 with a later root response gives `claude-code $1.23 (partial)`; a transcript that cannot be read, beside one with a cost, gives `(partial)`; OpenCode entries of 2302 and 2000 µUSD give `opencode $0.0043`; OpenCode entries of which only one has a cost give `(partial)`; Claude Code without a cost beside those two OpenCode entries gives `native cost: claude-code none logged; opencode $0.0043`; no cost at all gives `native cost: none logged`. A cost under one dollar has four decimals, else two.
  - No `usage` folder (an `ENOENT` from `readDir`) and no matching session both give `['usage o/r#7: none recorded']`.
  - A common dir printed as `.git` is resolved against the worktree.
  - A git failure throws an error that names it.
- [ ] **Step 3: Run** the file. Expected: FAIL, module not found.
- [ ] **Step 4: Implement** as design D8, steps 2 to 5. `ENOENT` of the `usage` folder means none; any other failure of git, of that listing or of a `.jsonl` read is thrown. A missing or invalid mark counts as no mark, and a transcript that cannot be read as a session without a cost line. A `session.json` that is missing or invalid skips its folder. Groups print in descending token order, except phases, which print in time order.
- [ ] **Step 5: Run** the file, `pnpm exec tsc --noEmit` as `package.json` runs it, `pnpm run build` and `pnpm run test:unit`. Expected: PASS. **Commit** `feat(execution): sum the usage of a task's worktree`.

### Task 8: Print it at settle (tasks.md 4.3)

**Files:**
- Modify: `modules/execution/src/conductor/lib/settle.mts`, `conductor.types.mts` (`SettleResult.usage?: string[]`), `modules/execution/tests/support/conductor/fake-driver.mts` (`readDir`, and the `git` answer of Task 7)
- Test: `modules/execution/src/conductor/lib/settle.test.mts`

- [ ] **Step 1: Write the failing tests:**
  - A trusted merge and a closed issue each put the usage lines in `ctx.notes` after the `settle …` line; the step name starts with `settle o/r#7` and ends with ` usage`, and it comes before the `organize` step.
  - A helper turn that does not settle leaves no usage line; the next drive, where it does, adds them once.
  - A git failure gives the note `usage o/r#7: not read: <reason>`, the action stays `done` and the thread is settled.
  - A thread without a worktree path gives `usage o/r#7: not read: the thread has no worktree`.
  - `already-settled` and `wait` run no usage step.
- [ ] **Step 2: Run** the file. Expected: FAIL, no usage line.
- [ ] **Step 3: Implement.** In `settleItem`, after the `ready` checks, `yield* attempt(\`${settleSubject(ctx, item)} usage\`, …)` calls `usageNotes`; a failure becomes the "not read" line. Put the lines on the result only with `action`. `settle` adds `result.usage` to `ctx.notes` after the item's own line.
- [ ] **Step 4: Run** `pnpm run test:unit`. Expected: PASS, with the step-order assertions of `tick.test.mts` updated where they list Settle's steps. **Commit** `feat(execution): print a task's token usage when it settles`.

### Task 9: Documentation (tasks.md 5.1)

**Files:**
- Modify: `modules/telemetry/skills/agent-harness-telemetry/SKILL.md`, `references/events.md` and `references/metrics.md`, `modules/hook-runtime/skills/agent-harness-hook-runtime/SKILL.md`, `modules/execution/skills/project-conductor/references/board-thread.md`

- [ ] **Step 1:** Run `node --test modules/telemetry/tests/unit/agent-harness-telemetry.test.mts`. Expected: FAIL, `harness.usage` missing from `events.md`.
- [ ] **Step 2:** Add the section `` ## `harness.usage` `` to `events.md`, with the field table in the shape of the other events and its never-sent cases; name its time source in "Envelope". Run the test: PASS. In `SKILL.md` change the event count and list, the trigger for missing records, the not-sent cases and the line on `events.md`, and add token usage to the frontmatter `description` (at most 1024 characters).
- [ ] **Step 3:** Add `## Usage` to `metrics.md` after "Rule outcomes", covering the requirement "The skill tells how to read usage": sum records; the subagent share by `agent.id`; the source per host; why Claude Code has no cost per record; the conductor's roll-up; `agent-stats` does not show it yet. Limits: an interrupted last turn, a session of its own in another worktree, calls no transcript shows, and a receiver sum that is short when a send was lost.
- [ ] **Step 4:** In the hook-runtime skill's Telemetry section describe the ledger: its path, that it is kept without a receiver, that it holds no session text, the 90 days, that deleting it is safe (a session still in use then sends its history once more), and the host versions the formats were seen on (the ones Task 10 proves). In `board-thread.md` show the five usage lines and what `partial`, `none recorded` and `not recorded` mean.
- [ ] **Step 5:** Run `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run format`. Expected: PASS. **Commit** `docs: describe the usage event, ledger and roll-up`.

### Task 10: Proof and acknowledgement (tasks.md 5.2, 5.3)

- [ ] **Step 1: Prove Claude Code.** In a scratch repository outside this checkout, run `pnpm run build` here and install the built hook runtime there with its `install` command. Run one short `claude -p` on a small model that starts one subagent. Compare the ledger's sums per agent with the sums of the transcripts by `message.id`, computed apart from this code. Expected: equal.
- [ ] **Step 2: Prove OpenCode** the same way with `opencode run` on a cheap model, on 2.7.0, the version the adapter is verified on (installed in the scratch folder; the formats were probed on 2.6.7), comparing with the root's and the child's row in `session_v2` of OpenCode's database, opened read-only: `tokens_input`, `tokens_output` + `tokens_reasoning`, `tokens_cache_read`, `tokens_cache_write` and `cost`. These rows include the title, which the `session_message` rows do not. Expected: equal, cost within 1 µUSD per response.
- [ ] **Step 3:** Note both results and the host versions for `apply.md`. A mismatch is a bug to fix here, not a limit to document.
- [ ] **Step 4: Acknowledge.** Run `node scripts/harness-contract.mts acknowledge --note "<text>"` with the text of "Contract note" under "Decided without you" in `brainstorm.md`; the two texts stay equal.
- [ ] **Step 5:** Run `pnpm run check`. Expected: PASS. **Commit** `chore(telemetry): acknowledge the harness.usage event`.
