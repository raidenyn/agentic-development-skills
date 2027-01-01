Planning: detailed

# Report unknown tool calls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking. Tick the matching line of `tasks.md` when a task's outcome holds.

**Goal:** A session resumed after a crash or stop names the tool calls whose outcome is unknown, once, and counts them in telemetry.

**Architecture:** The hook runtime writes one file per started call in the git common dir and deletes it on the result or the agent's turn end. At a root session start the files that are left become a notice and `harness.unknown_call` records. Claude Code and Codex share `hook-entry.mts`; OpenCode does the same in its plugin.

**Tech Stack:** Strict TypeScript (`.mts`, erasable syntax), Node built-ins only, `node:test`.

**Spec:** `openspec/changes/report-unknown-tool-calls/design.md` (D1 to D6) and `specs/` beside it. Read both before a task.

## Global Constraints

- `eventVersion` stays 1 and `envelope` stays equal; the new event is an addition.
- Recorded kinds: `shell`, `edit`, `other`. Input: one line, at most 200 characters. Notice: at most 10 calls. Send: at most 32 records (`MAX_MERGED_RECORDS`). Old folders: 90 days.
- No function of `started-calls.mts` throws. Recording never changes a hook's result, output or notices.
- `MainResult.usage` keeps its name and meaning (work after the output, returning reports): another release's entry may call it.
- Do not change `modules/hook-runtime/api/lib/state.mts`.
- Functions: complexity at most 15, at most 80 lines, no suppression. Type-only declarations in `*.types.mts`.
- Unit tests start no process and use the file-system git lookup; no test asserts on wall-clock time.
- Never edit `dist/` or `.agents/harness/`. Bump `modules/hook-runtime/src/hook-runtime/tool.json` once: `0.13.0` to `0.14.0`.
- No new dependency.

## Review Focus

1. A `tool.after` handler (the verify gate) is killed with the host while it runs: the finished call is not reported (Task 5).
2. Two sessions or two calls whose ids differ only in characters that are not file-safe: each call keeps its own file (Task 2).
3. The session moved to a linked worktree before the crash: the start in the main checkout still finds the call (Task 5).
4. An input with newlines, a lone surrogate or 1 MB of JSON: one short line, no throw (Task 2).
5. An OpenCode call whose session identity was corrected between start and result: its file is removed (Task 7).

## Order and intermediate states

Task 1 → 2 → 3 → 4; 5 needs 2; 6 needs 3 and 5; 7 needs 3; 8 and 9 are last.
After Task 5 and before Task 6 records are kept but not reported, which harms nothing. From Task 4 on, `node scripts/harness-contract.mts check` fails until the change is acknowledged: when a full verify run blocks on the guard, acknowledge with the note of Task 9 then, and again only if a fingerprinted file changes later.

All paths below without a folder are in `modules/hook-runtime/src/hook-runtime/lib/`.

---

### Task 1: Shared session folder (tasks.md 1.1)

**Files:** Create `session-folder.mts`. Modify `usage-ledger.mts`.

**Interfaces — Produces:**

```ts
export type SessionName = { host: string; session: string };
export const cleanName: (id: string) => string; // the ledger's `clean`, moved
export const sessionFolderName: (name: SessionName) => string; // `<host>-<session>`, both cleaned
/** <git common dir>/agent-harness/<area>; git is asked once per checkout. */
export function commonArea(repoRoot: string, area: string): string;
```

- [ ] **Step 1:** Move the code, with `usageRoot(repoRoot)` staying exported from `usage-ledger.mts` as `commonArea(repoRoot, 'usage')`. The cache holds the common dir per `repoRoot`.
- [ ] **Step 2: Run** `node --import ./tests/support/unit-preload.mts --test modules/hook-runtime/src/hook-runtime/lib/usage-ledger.test.mts modules/hook-runtime/src/hook-runtime/lib/claude-usage.test.mts modules/hook-runtime/src/hook-runtime/lib/opencode-usage.test.mts`. Expected: PASS with unchanged tests.
- [ ] **Step 3: Commit** `refactor(hook-runtime): share the session folder rule`.

### Task 2: The record of started calls (tasks.md 1.2)

**Files:** Create `started-calls.mts`, `started-calls.types.mts`, `started-calls.test.mts`.

**Interfaces — Consumes:** Task 1. **Produces:**

```ts
// started-calls.types.mts
export type CallKind = 'shell' | 'edit' | 'other';
export interface StartedCall {
  v: 1; id: string; agent: string; tool: string; kind: CallKind; input: string; at: number; owner?: string;
}
// started-calls.mts
export const CALLS_MAX_AGE_MS: number; // 90 days
export const INPUT_LIMIT = 200;
/** The call of a tool.before event, or null for a kind or id that is not recorded. */
export function startedCall(event: EventPayload, who: { agent: string; at: number; owner?: string }): StartedCall | null;
export function noteStart(repoRoot: string, session: SessionName, call: StartedCall): void;
export function noteResult(repoRoot: string, session: SessionName, call: { agent: string; id: unknown }): void;
/** Removes the agent's calls with `at` < `before` and the same `owner` (none on the command hosts). */
export function closeTurn(repoRoot: string, session: SessionName, turn: { agent: string; before: number; owner?: string }): void;
/** The recorded calls, oldest first. */
export function openCalls(repoRoot: string, session: SessionName): StartedCall[];
/** Removes the calls and returns those whose file this process removed. */
export function takeCalls(repoRoot: string, session: SessionName, calls: readonly StartedCall[]): StartedCall[];
export function pruneCalls(repoRoot: string, starting: SessionName, now: number): void;
```

- [ ] **Step 1: Write the failing tests** on `fakeRepo()`:
  - `recorded kinds`: events of kind `shell`, `edit` and `other` with `callId: 't1'` give a call; `read`, `skill`, `callId: undefined` and `''` give null.
  - `input`: command `'a\n  b'` gives `a b`; 5000 × `x` gives 200 code points ending in `…`; a 1 MB JSON input and one with a lone surrogate (`'\ud800'`) give at most 200 and no throw; an edit with `files: ['a.ts','b.ts']` gives `a.ts, b.ts`; an edit with `files: []` gives `a file outside the repository`; kind `other` with input `{to:'team'}` gives `{"to":"team"}`.
  - `write, read, remove`: after `noteStart` of two calls `openCalls` returns both in `at` order; `noteResult` of one leaves the other; the file's mode is `0o600`.
  - `ids that clean to the same name`: ids `a/b` and `a_b` of one agent, and id `t` of agents `a/b` and `a_b`, give four files; a session `../../x` stays a direct child of `commonArea(dir, 'calls')`.
  - `closeTurn`: for agent `main` and `before: 100`, a `main` call at 99 goes; a `main` call at 100 and an `a1` call at 50 stay. With `owner: 'p2'` a `main` call at 50 of owner `p2` goes and one of `p1` stays.
  - `broken files are ignored`: `{"v":1,"id":` and `{}` in the folder leave `openCalls` with the valid call only.
  - `takeCalls counts once`: with both calls read twice, the first `takeCalls` returns both, the second `[]`.
  - `pruneCalls`: folders with `utimesSync` 91 and 89 days before `now`: the first goes, the second stays; the starting session's folder of 91 days stays; a symlink in `calls/` stays and so does its target.
  - `nothing throws`: with a regular file at `<git dir>/agent-harness/calls`, every function returns (`[]` where it returns a list).
- [ ] **Step 2: Run** `node --import ./tests/support/unit-preload.mts --test modules/hook-runtime/src/hook-runtime/lib/started-calls.test.mts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** by design D1. Cut the text before collapsing whitespace to a few thousand characters, so a large input costs little. `takeCalls` uses `unlinkSync` and keeps a call only when that succeeded. `pruneCalls` uses `lstatSync(folder).mtimeMs` and skips what is no directory.
- [ ] **Step 4: Run** the file. Expected: PASS. **Commit** `feat(hook-runtime): record started tool calls`.

### Task 3: Notice and records (tasks.md 1.3)

**Files:** Create `unknown-calls.mts`, `unknown-calls.test.mts`.

**Interfaces — Consumes:** Task 2, `usageDeadline` (`usage-event.mts`), `MAX_MERGED_RECORDS` (`reports.mts`). **Produces:**

```ts
export const NOTICE_LIMIT = 10;
export type ReportsCall = (call: StartedCall) => boolean; // the host reports this call itself
/** The notice for the calls, oldest first, or null for none. */
export function unknownNotice(calls: readonly StartedCall[]): string | null;
export function unknownRecords(calls: readonly StartedCall[], session: SessionName, hostReports: ReportsCall, now: number): HarnessEventRecord[];
/** The records in reports of at most MAX_MERGED_RECORDS; [] for no call. */
export function unknownReports(calls: readonly StartedCall[], session: SessionName, hostReports: ReportsCall, clock: { now: number; env: NodeJS.ProcessEnv }): Report[];
```

- [ ] **Step 1: Write the failing tests:**
  - `two calls`: the calls of design D4 give exactly the text of D4.
  - `one call` starts with `hook-runtime: 1 tool call of this session had started when it was interrupted, and no result was recorded. Its outcome is unknown: it may have finished, failed, or still be running as a local process or a remote job.` and ends with `Before you repeat it, check the state: running processes, changed files, job status, the pull request and its checks. If the conversation shows it as aborted, rejected or failed, that is not known either.`
  - `twelve calls` lists the 10 newest, oldest of them first, then `- and 2 earlier calls`; eleven give `- and 1 earlier call`; none gives null.
  - `records`: a `Bash` call at 1000 of agent `a1` and now 5000 gives `{name:'harness.unknown_call', sessionId:'S', agentId:'a1', host:'codex', timeMs:5000, fields:{tool:'Bash', kind:'shell', age_ms:4000, reported_by:'runtime'}}`; with `hostReports` true it has `host`; a call later than now has `age_ms` 0; no field holds the input.
  - `reports`: 33 calls give reports of 32 and 1; `deadlineAt` is now + 900 with an empty environment and now + 20000 with `AGENT_HARNESS_SEND_BUDGET_MS=20000`.
- [ ] **Step 2: Run** the file. Expected: FAIL. **Step 3: Implement.** Times are `new Date(at).toISOString()` without the milliseconds.
- [ ] **Step 4: Run.** Expected: PASS. **Commit** `feat(hook-runtime): build the notice for unknown tool calls`.

### Task 4: Event contract (tasks.md 2.1)

**Files:** Modify `contracts/harness-events/contract.json`, `contracts/harness-events/README.md`, `tests/unit/harness-contract.test.mts`; generated: `contracts/harness-events/examples/harness.unknown_call/*.json`, `examples/index.json`.

- [ ] **Step 1: Add failing cases.** Add `'harness.unknown_call'` to `EVENT_DIRS`, assert its `timeSource` `record` beside that of `harness.usage`, and add a table `unknownCases` built through `unknownRecords` and `postRecords`, with the call's `at` `FIXED_MS - 1234` and now `FIXED_MS`, joined to `CASES`:
  - `harness.unknown_call/default.json`: Claude Code, `main`, `Bash`, `shell`, `reported_by` `host`. It proves every attribute, `age_ms` `1234` included.
  - `harness.unknown_call/agent.host-opencode.json`: tool `edit`, `kind` `edit`, `reported_by` `runtime`.
  - `harness.unknown_call/agent.host-codex.json`: tool `mcp__mail__send`, `kind` `other`.
  - `harness.unknown_call/agent.id-agent-example.json`: proves `agent.id`, on Claude Code with `reported_by` `runtime`.
- [ ] **Step 2: Run** `node --test tests/unit/harness-contract.test.mts`. Expected: FAIL, the event is not in the contract.
- [ ] **Step 3: Add the contract entry** by design D6, with the common attributes as `harness.usage` declares them, all `always`, and these `notSent` rules: a session start without a recorded call; a session start after a compaction on Claude Code and Codex, or the start of a subagent; a call of kind `read` or `skill`, or one that was denied; a call whose result arrived or whose agent's turn ended; a session that is never resumed; no usable endpoint (same text as `harness.usage`); a passed deadline.
- [ ] **Step 4:** Run the test with `HARNESS_CONTRACT_WRITE=1`, look at the four bodies, run it again without. Expected: PASS. In the README change the event count and list in the first paragraph, the time source list, the common `agent.host` row, and add an attribute table, "Never sent", the examples tree and the folder to copy for server-config.
- [ ] **Step 5: Commit** `feat(telemetry): add the harness.unknown_call event`.

### Task 5: Record calls on Claude Code and Codex (tasks.md 3.1)

**Files:** Modify `hook-entry.mts`, `../claude.mts`, `../codex.mts`. Test: create `modules/hook-runtime/tests/integration/unknown-calls.test.mts`.

**Interfaces — Consumes:** Task 2.

- [ ] **Step 1: Write the failing integration tests** on the built entries, with the helpers and payloads `codex-entry.test.mts` and `telemetry.test.mts` use. `calls(repo, folder)` reads the JSON files of `.git/agent-harness/calls/<folder>`:
  - `an allowed call is recorded without a handler`: Claude Code `PreToolUse-Bash` in a repo with no handler: one record with the payload's `tool_use_id`, `tool` `Bash`, `agent` `main` and the command; stdout is empty. The same on Codex.
  - `an allowed call is recorded with a handler` whose `tool.before` returns null.
  - `no record`: a handler that denies; one that calls `c.failClosed('x')` and throws; `PreToolUse-Read`. A handler that only throws (fail open) leaves a record.
  - `a result removes the record before handlers run`: a `tool.after` handler returns the number of files in the calls folder as context; the answer to `PostToolUse` is `0`. The same for `PostToolUseFailure`.
  - `a turn end closes the agent's calls`: records of `main` and, from `PreToolUse-Bash-agent`, of a subagent; after `Stop` only the subagent's stays, after its `SubagentStop` none.
  - `a command that leaves the repository`: after `PreToolUse-Bash` in the repo, a `PostToolUse` whose `cwd` is another repository, with `CLAUDE_PROJECT_DIR` the first one, leaves no record and an empty stdout. The same for a `Stop` with a `cwd` outside any checkout, for a `cwd` in a linked worktree without the runtime, and on Codex with the process started in the repo and the payload's `cwd` elsewhere.
  - `a linked worktree shares the folder`: a `PreToolUse` with `cwd` in a linked worktree that has the runtime installed leaves the record in the main checkout's git dir.
  - `a folder that cannot be written changes nothing`: a regular file at `.git/agent-harness/calls`; exit 0 and empty stdout.
- [ ] **Step 2: Run** `pnpm run build && node --import ./tests/support/isolate-home.mts --test modules/hook-runtime/tests/integration/unknown-calls.test.mts`. Expected: FAIL, no record.
- [ ] **Step 3: Implement** in `runMain`:
  - `closeCalls(host, payload, {cwd, env, start})`, before `host.locate`, in every copy: `HookHost` gets `home(payload, {cwd, env}): string`, the session's own checkout: on Claude Code `CLAUDE_PROJECT_DIR`, else the payload's `cwd`, else `cwd`; on Codex `cwd`. It maps the payload with `host.toEvent(payload, home)` and calls `noteResult` on `tool.after` and `closeTurn` with `before: start` on `turn.end`. It never throws.
  - `recordStart(...)`, after the delegation check, so the copy that handles the event records it, and after the result exists on all three paths (skipped, done, failed): on `tool.before`, and only when the call may run. It is denied when `state.merged?.deny` is a string or, on the failure path, when `slot.armed` holds a text.
- [ ] **Step 4: Run** the file and `codex-entry.test.mts`, `claude-adapter.test.mts`, `failure.test.mts` of the same folder. Expected: PASS. **Commit** `feat(hook-runtime): record calls on Claude Code and Codex`.

### Task 6: Recover on Claude Code and Codex (tasks.md 3.2)

**Files:** Modify `hook-entry.mts`, `claude-adapter.mts`, `../claude.mts`. Test: `claude.test.mts` beside `claude.mts`, `unknown-calls.test.mts` of Task 5.

**Interfaces — Consumes:** Tasks 2, 3, 5. **Produces:**

```ts
// claude-adapter.mts
export function claudeReportsCall(call: Pick<StartedCall, 'agent'>, env: NodeJS.ProcessEnv): boolean;
// hook-entry.mts, HookHost
reportsUnknownCall?(call: StartedCall, env: NodeJS.ProcessEnv): boolean;
```

- [ ] **Step 1: Write the failing unit test** `claudeReportsCall`, by `AI_AGENT`, `CLAUDE_CODE_REMOTE` and agent:

  | `AI_AGENT` | remote | agent | result |
  |---|---|---|---|
  | `claude-code_2-1-332_harness` | – | `main` | true |
  | `claude-code_2-1-331_harness` | – | `main` | false |
  | `claude-code_2-1-353_harness` | `true` | `main` | false |
  | `claude-code_2-1-354_harness` | `true` | `main` | true |
  | `claude-code_2-2-0_harness` | `true` | `main` | true |
  | `claude-code_2-1-358_harness` | – | `a1` | false |
  | unset, or `other_2-1-358_x` | – | `main` | false |

- [ ] **Step 2: Write the failing integration tests.** Each records a call through `PreToolUse` first:
  - `codex names the call`: `SessionStart` with `source: 'resume'` answers a context that starts with `hook-runtime: 1 tool call` and holds the command; a handler's own context follows it; the calls folder is empty afterwards; a second start answers without it.
  - `claude code with no version names the call`; with `AI_AGENT=claude-code_2-1-358_harness` a root call gives an empty stdout and no file is left, and a subagent's call is named.
  - `a compaction reports nothing`: `SessionStart-compact` leaves the record.
  - `a failed start still names the call`: call the built Codex entry's `main()` in process with an `env` whose `AGENT_HARNESS_TRACE` getter throws, as `failure.test.mts` does for a merged block; the text holds the notice and the failure notice, and the record is gone after `usage()` of the result.
  - `an output that was not written keeps the record`: call `main()` in process and not its `usage()`; the record stays and the next start names the call.
  - `the receiver gets one record per call`: two calls and a receiver give two `harness.unknown_call` requests or records with the attributes of D6, `reported_by` `host` for the root call on 2.1.358 and `runtime` for the subagent's; with no endpoint there is no request and the notice is the same.
  - `old folders go`: a folder of 91 days is deleted at a root start and not at `SessionStart-compact`.
- [ ] **Step 3: Implement.** `recoverCalls(host, mapped, {repoRoot, env, now})` returns null, or `{ notice: string | null; finish: () => Report[] }`, for a root `session.start` with `afterCompact` false. Call it before the dispatch. On success put `notice` in front of `merged.context` with `\n\n`. When the dispatch throws, give `failureResult` the notice as the `context` of its output beside the failure notice. On both paths compose `finish` (take, prune, report) in front of the host's `usage` in the result's `usage`. `finish` runs also when there is no call, for the pruning. `claude.mts` passes `claudeReportsCall`.
- [ ] **Step 4: Run** both files and `telemetry.test.mts`. Expected: PASS. **Commit** `feat(hook-runtime): name unknown calls at a resumed session`.

### Task 7: OpenCode (tasks.md 3.3)

**Files:** Create `opencode-calls.mts`. Modify `opencode-hooks.mts`, `opencode-dispatch.mts`, `opencode-state.mts`, `opencode.types.mts`. Test: `tests/integrations/hook-runtime/opencode-adapter.test.mts`.

**Interfaces — Consumes:** Tasks 2, 3, `sendReports` (`opencode-send.mts`). **Produces:**

```ts
// opencode-calls.mts
export function callsOwner(): string; // the token under Symbol.for('agent-harness.calls-owner')
export function noteCall(host: Host, state: State, sid: string, event: EventPayload, who: Who, at: number): void;
/** Removes the call of a finished tool; `who` is the fallback when this plugin did not record it. */
export function settleCall(host: Host, state: State, sid: string, callId: unknown, who?: Who): void;
/** The notice for calls of an earlier process, or null; remembers them for `finishRecovery`. */
export function recoverCalls(host: Host, state: State, sid: string, who: Who): string | null;
export function finishRecovery(host: Host, state: State, sid: string): void;
// State
calls: Map<string, { session: string; agent: string }>; // `<sid>\0<call id>` of a recorded call
recovered: Map<string, StartedCall[]>; // session id -> calls named at its start, not yet handed over
```

- [ ] **Step 1: Write the failing adapter tests** with `plugin({handlers: []})` and a second plugin on the same `dir` for a restart. A helper replaces the token on `globalThis` to stand for a new process:
  - `a started call is recorded and removed`: `execute.before` of `shell` leaves one record with `owner`; `execute.after` with status `completed` removes it, and so does one with status `error`.
  - `a denied call is not recorded`.
  - `a restart names the call`: new token, new plugin, the first `session.context` of the root puts the notice first in `system`; the record is gone after that hook; the next `context` has no notice.
  - `a restart after a compaction`: as above with a compaction mark persisted by the first plugin: the notice is given.
  - `the record stays until the context hook`: new token, then only `session.execution.started`: the record is still there.
  - `a reload does not name a running call`: same token, second plugin: no notice; `execute.after` on the second plugin, which did not record the call, removes the record; so does `execute.after` on a disposed first plugin.
  - `a corrected identity`: the call starts while the session's record cannot be read, so it is filed under the session itself; then `session.created` names a parent; `execute.after` leaves no file.
  - `a queued turn end`: two executions end while a `turn.end` handler is held; a call that starts after the second completion stays recorded when both turn ends were dispatched.
  - `a turn end does not close calls of an earlier process`: new token, new plugin; the session starts through its `session.execution.succeeded` before any `context` hook; after that turn end the record is still there, and the next `context` has the notice, sends the event and leaves no record.
  - `a child's call` is filed under the root session and named with the child's id after a restart.
  - `the event`: with a receiver, one `harness.unknown_call` with `agent.host` `opencode` and `reported_by` `runtime`.
- [ ] **Step 2: Run** the build and the file with `--test-name-pattern='call'`. Expected: FAIL.
- [ ] **Step 3: Implement** by design D5. In `toolBefore` call `noteCall` last, only without a deny. In `toolAfter` call `settleCall` right after `toolGuard` and before the `disposed` check, and with the gate's `who` when the call was not in `state.calls`; when the plugin is disposed and did not record the call, leave the file. In `dispatchTurnEnd`, after the gate, call `closeTurn` with `before` `entry.received.receivedAt` (else `host.now()`) and `owner` `callsOwner()`. In `sessionStart`, inside the `isSettledRoot` branch, call `recoverCalls` whatever `afterCompact` says and queue its text before `merged.context`; prune only when `afterCompact` is false. `contextHook` calls `finishRecovery` after `dispatch.flush`.
- [ ] **Step 4: Run** the whole file. Expected: PASS. **Commit** `feat(hook-runtime): name unknown calls on OpenCode`.

### Task 8: Documentation and version (tasks.md 4.1)

**Files:** Modify `modules/telemetry/skills/agent-harness-telemetry/SKILL.md`, its `references/events.md` and `references/metrics.md`, `modules/hook-runtime/skills/agent-harness-hook-runtime/SKILL.md`, `modules/hook-runtime/src/hook-runtime/tool.json`.

- [ ] **Step 1:** Run `node --test modules/telemetry/tests/unit/agent-harness-telemetry.test.mts`. Expected: FAIL, `harness.unknown_call` missing from `events.md`.
- [ ] **Step 2:** Add the section `` ## `harness.unknown_call` `` to `events.md` in the shape of the others, with its never-sent cases; name its time source in "Envelope". In `SKILL.md` change the event count and lists, the trigger for missing records and the not-sent cases. Run the test: PASS.
- [ ] **Step 3:** Add `## Unknown calls` to `metrics.md` after "Usage", covering the requirement "The skill tells how to read unknown calls"; `agent-stats` does not show them yet.
- [ ] **Step 4:** In the hook-runtime skill add a section "Calls with an unknown outcome": what is recorded and where, that files are removed with the result or the turn end, what the notice says and what the agent does then, the Claude Code versions that report root calls themselves, the 90 days, and the limits of the design's Non-Goals and Risks. Name the event in "Telemetry". Keep the file under 500 lines.
- [ ] **Step 5:** Set `tool.json` to `0.14.0`. Run `pnpm run format`, `pnpm run build`, `node scripts/skills.mts validate`, `node scripts/skills.mts scan` and `claude plugin validate .`. Expected: PASS. **Commit** `docs: describe the unknown-call notice and event`.

### Task 9: Proof and acknowledgement (tasks.md 4.2, 4.3)

Work in a scratch repository outside this checkout with the built hook runtime installed by its `install` command, and a small local HTTP server as the receiver, set in `telemetry.json` of a scratch home folder. Start each agent in the foreground.

- [ ] **Step 1: Claude Code.** `timeout -s KILL 14 claude -p --model haiku --session-id <uuid> --permission-mode bypassPermissions "..."` with a prompt that runs `python3 -c 'import time; time.sleep(33)'` once, then `--resume <uuid>` asking which notices it sees. Expected: a record after the kill; after the resume no record, no notice of the runtime, the host's own text in the tool result, and one event with `reported_by` `host`. Repeat with `-s TERM`: the host's "cut off" text in the result, otherwise the same. If a scratch home has no login, keep the real home and check the record and output instead, and prove the event with Task 6's test.
- [ ] **Step 2: OpenCode.** Set `XDG_DATA_HOME`, `XDG_STATE_HOME`, `XDG_CONFIG_HOME`, `XDG_CACHE_HOME` and `HOME` to scratch folders, so its background server is a separate one. During the same command kill the server whose environment names the scratch folder, never another `opencode` process. Resume with `opencode run --session <id>` and ask it to quote the notice. Expected: it quotes the command and "outcome is unknown"; one event with `reported_by` `runtime`; no record left.
- [ ] **Step 3:** Codex is not installed on this host. Note in `apply.md` that it is proved by the built entry with recorded payloads. Note both results and the host versions. A mismatch is a bug to fix here.
- [ ] **Step 4: Acknowledge** with `node scripts/harness-contract.mts acknowledge --note "<text>"`, the text being the "Contract note" under "Decided without you" in `brainstorm.md`; the two stay equal.
- [ ] **Step 5:** Run `pnpm run check`. Expected: PASS. **Commit** `chore(telemetry): acknowledge the harness.unknown_call event`.
