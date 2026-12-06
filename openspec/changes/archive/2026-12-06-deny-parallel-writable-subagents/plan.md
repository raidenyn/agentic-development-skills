# Writable-Child Guard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The hooked-rules handler denies starting a writable child (implementer, fixer) while another writer or a review of the same session is open, and a review while a writer is open, on Claude Code and OpenCode (issue #148).

**Architecture:** The hook runtime adds four optional normalized event fields (`launch` on `tool.after`, `backgroundIds` on a root `turn.end`, `finishedIds` on root events, `waitingIds` on a Claude Code root `prompt`). Host facts come from `spike.md` (Task 1, done). The hooked-rules handler classifies each tool call (`lib/children.mts`), records open `writer`/`review` children in its existing Git-common session file (`children` key, under `withSession`), denies at `tool.before`, and closes entries at `tool.after`, `turn.end` and `session.start` (`lib/children-state.mts`).

**Tech Stack:** TypeScript (`.mts`, erasable syntax only), Node built-in test runner, Biome; builds with `pnpm run build`, refreshed with `pnpm run harness:update`.

**Spec:** `openspec/changes/deny-parallel-writable-subagents/specs/writable-child-guard/spec.md`, `specs/agent-hook-runtime/spec.md`, and `design.md` (D1–D8) in the same folder. Read both before each task.

## Global Constraints

- Never edit `skills/*/assets/` or `.agents/harness/` by hand; `pnpm run harness:update` regenerates them.
- Bump `version` once in `src/hook-runtime/tool.json` and once in `src/hooked-rules/tool.json` for this PR.
- Type-only declarations go in `*.types.mts`; source uses erasable syntax only.
- Functions stay under Biome's cognitive complexity 15 and 80 lines; no new override in `biome.json`.
- Shipped tools' tests use only Node built-ins; unit tests start no outside program.
- No new dependency; the telemetry wire contract (`contracts/harness-events/`) is not touched; never overwrite a fixture listed in `FIXTURES` of `scripts/harness-contract.mts`.
- Maximum entry age: `10_800_000` ms (3 h); at most `32` items in each of `children`, `known`, `ended`.
- Deny texts, verbatim:
  - `hooked-rules: <role> <tool> started <hh:mm:ss> (<age> ago) is still running in this session; wait until it finishes before starting another <writable child|review>.`
  - writer suffix: ` A search (an Explore agent) may still start.`
  - `hooked-rules: a child started with a trailing & cannot be tracked; run it in the foreground or with the host's background option (run_in_background on Claude Code).`
  - fail-open notice: `hooked-rules: the writable-child guard could not run (<reason>); start one writable child at a time by hand.`
- `<hh:mm:ss>` local time; `<age>` `4m12s` under one hour, `1h05m` from one hour.

## Review Focus

- A finished child that keeps denying (lost `tool.after`, id mismatch, missing `backgroundIds`): every close rule and every exclusion has a test in Task 5.
- An ordinary Bash command mentioning `claude -p` or using `2>&1` being treated as a child or as backgrounded: Task 3 tests `grep -r "claude -p" docs` and `claude -p r --permission-mode plan 2>&1 | tee out`.
- Every MCP or unrelated `other` tool call now reaching the handler: Task 6 tests it returns without taking the session lock.
- Other session writes (`deliver` recording a change name, stop records) wiping open entries: Task 4 tests a `recordSession` write keeps `children`.
- A writer subagent starting its own helper being denied by its own root entry: Task 5 tests starter scoping.

---

### Task 1: Spike — record the remaining host payloads

**Files:**
- Create: `openspec/changes/deny-parallel-writable-subagents/spike.md`
- Create: new fixtures in `tests/support/fixtures/claude/` (e.g. `PostToolUse-Bash-background.json`, `Stop-shell-task.json`, `SubagentStop-nested.json`) and `tests/support/fixtures/opencode/` (e.g. `execute.after-subagent-idle.json`, a child `turn.end` record) — new names only.
- Reuse: `tests/support/fixtures/spike/claude-hook.mjs`, `claude-settings.json`, `opencode-plugin.mjs`, `opencode.json` (the hook loggers of the earlier spike).

**Interfaces:**
- Produces: in `spike.md`, one section per D7 item with the observed field path and the D7 branch taken. Later tasks read exactly these names: Claude backgrounded `Bash` task id field (`tool_response.<field>`), its `background_tasks[].type` value, whether nested agents are listed, OpenCode child `turn.end` identity, whether an OpenCode `subagent` can return with the child idle, the completion-notice text forms (Claude `<task-notification>` task id, OpenCode `<background-result kind="subagent">` session id) and that they reach the prompt hook, `background_tasks: []` on an idle `Stop`, `SubagentStop` for a killed agent, whether a subagent's background children outlive it, `PostToolUse` after a permission refusal, the continuation tools and inputs and the continuation result (sync or async), the task-output tool's name, input and terminal status values, the task-stop tool, whether OpenCode sends `execute.after` after a thrown `execute.before`, the OpenCode agent folders, the `PreToolUse` ordering of two `Agent` calls in one message.

Already known from recorded fixtures (write them into `spike.md` first, do not re-record): Claude `PostToolUse-Agent.json` `tool_response.status: "async_launched"`, `tool_response.agentId` = `Stop.json` `background_tasks[].id` = `SubagentStop-agent.json` `agent_id`; OpenCode `execute.after-subagent-completed.json` tool `subagent`, input `agent`, `result.metadata.sessionID`, `result.metadata.status: "running"`.

- [ ] **Step 1:** Write the known facts above into `spike.md`.
- [ ] **Step 2:** In a scratch repo (never this worktree), install the spike hook logger for Claude Code; run `claude -p` with a prompt that runs `sleep 20` with `run_in_background`, starts two `general-purpose` `Agent` calls in one message, has one of them start its own `Agent`, then waits for the background task's notification; kill one agent; send `SendMessage` to a finished agent (by id and by the launch `name`); start a background `Bash` review and keep the root busy with other calls until it ends, then read it with the task-output tool; let a hook block one subagent's `SubagentStop` and note when the task notification comes; refuse one tool call at the permission prompt (or with a deny hook). Save the logged payloads as the new Claude fixtures (paths and ids normalized like the existing ones: `/REPO`, `/HOME`, `/SCRATCH`).
- [ ] **Step 3:** Same for OpenCode with the spike plugin (record the tool name and input field by which OpenCode continues a child; the adapter's drop at the continuing `tool.before` depends on it): a `subagent` call whose child finishes fast, and the child's turn end; then with `tests/support/fixtures/spike/opencode-child-block.mjs` blocking the child's first turn end, record the order of `session.execution.succeeded`, the `<background-result>` notice, the turn-end dispatch and the resume; and a continuation of a finished child (sync or async, second notice or not). Save as the new OpenCode fixtures.
- [ ] **Step 4:** Record in `spike.md` each D7 outcome and its branch. A host that cannot be run here (CLI missing or not signed in): try the home devices; if that fails too, record its items as "not observed" and take D7's no-field branch for each, except the Claude Code completion signal: an unobserved notice and task-output result is a stop and report. If no hook saw the Claude Code background completion before the next tool call of the new turn, stop and report to the owner (D7). If the two `PreToolUse` hooks ran so that neither could see the other's lock-held write (overlapping in a way a lock cannot order), stop and report to the owner (D7).
- [ ] **Step 5: Commit**

```bash
git add openspec/changes/deny-parallel-writable-subagents/spike.md tests/support/fixtures/claude tests/support/fixtures/opencode
git commit -m "docs(hooked-rules): record subagent launch and end payloads for the child guard"
```

### Task 2: Hook runtime — `launch`, `backgroundIds`, `finishedIds` and `waitingIds`

**Files:**
- Modify: `src/shared/lib/handler.types.mts` (`EventPayload`)
- Modify: `src/hook-runtime/lib/claude-adapter.mts` (`toolFields`, `turnEndFields`, `promptFields`); the OpenCode prompt hook in `opencode-hooks.mts`
- Modify: `src/hook-runtime/lib/opencode-hooks.mts` (tool.after builder near `noteLaunch`, `applyLifecycle`), `src/hook-runtime/lib/opencode-dispatch.mts` (`run` takes `state`; `turnEnd` early returns and resume outcome end settling; the root `turn.end` event at line ~362), `src/hook-runtime/lib/opencode.types.mts` and `src/hook-runtime/lib/opencode-state.mts` (`State` gains the settling set and `pendingFinished`)
- Modify: `src/hook-runtime/tool.json` (version bump)
- Test: `tests/integrations/hook-runtime/claude-adapter.test.mts` (the `expected` table must list every fixture), `tests/integrations/hook-runtime/opencode-adapter.test.mts`
- Move: the spike's Claude Code fixtures these tests read, from `tests/support/fixtures/claude-spike/` into `tests/support/fixtures/claude/` (`git mv`), each with an `expected` row; the others stay in `claude-spike/`.

**Interfaces:**
- Consumes: field names from `spike.md`.
- Produces (in `EventPayload`):
  - `launch?: { background: boolean; id?: string }` — only on `tool.after` of Claude `Agent`/`Task`, Claude `Bash` with `tool_input.run_in_background === true`, OpenCode `subagent`/`task`.
  - `backgroundIds?: string[]` — only on root `turn.end`: Claude `Stop` with an array `background_tasks` (ids of entries with `status === 'running'`, any type), never `SubagentStop`; OpenCode always.
  - `finishedIds?: string[]` — Claude Code: only on a root `prompt` that is a non-interim `<task-notification>` (id from `<task-id>…</task-id>`); OpenCode: the notice is the root's `session.inbox.enqueued` event with `data.item.type: "synthetic"` and `data.item.payload.metadata.source: "subagent"` (id `metadata.childID`; it never reaches the prompt hook), queued in adapter state (`pendingFinished`, keyed by the root `who.sessionId`) and attached to every root event from the child's settling (at once when it already settled) up to and including the root's next `turn.end`; on the child's `session.execution.failed`/`interrupted` settling ends and the id is delivered; on the child's next `session.execution.started` dropped if being delivered and kept withheld if still withheld, and dropped after the root `tool.before` that continues it; `turnEnd` ends settling in a `finally` unless a resume was sent successfully; a launch result built while settling queues the id itself. Ids parsed in the spike's text forms.
  - `waitingIds?: string[]` — Claude Code only, on a root `prompt` that is a `<task-notification>` whose `<summary>` ends with `is waiting on its own background work` (interim); that prompt has no `finishedIds`.
  - OpenCode helper `listedChildren(state: State, sid: string): string[]` in `opencode-dispatch.mts` (running or settling children, for `backgroundIds`); `background()` stays on lifecycle `running` only.

- [ ] **Step 1: Write failing adapter tests** — extend `expected` in `claude-adapter.test.mts` for the new fixtures and add:
  - `'PostToolUse-Agent'` → `launch: { background: true, id: 'acce120c0d6e8559b' }`
  - `'Stop'` → `backgroundIds: ['acce120c0d6e8559b']`, `background: 1`
  - a `Stop` payload without `background_tasks` → no `backgroundIds` key (`assert.equal('backgroundIds' in event, false)`)
  - `'SubagentStop-agent'` (its recorded `background_tasks` array) → no `backgroundIds`; `'Stop-active'` → `backgroundIds: ['acce120c0d6e8559b']` in its `expected` row
  - the spike's task-notification prompt fixture → `finishedIds: [<its task id>]`; `'UserPromptSubmit'` → no `finishedIds`; the spike's `UserPromptSubmit-task-notification-waiting` → `waitingIds: [<its task id>]` and no `finishedIds`; its `…-resumed` → `finishedIds`
  - backgrounded `Bash` fixture → `launch.background === true`, `launch.id` = the spike's task id; `'PostToolUse-Bash'` → no `launch`
  - a foreground `Agent` result (fixture copy without `status: "async_launched"`) → `launch.background === false`
  - OpenCode: `execute.after-subagent-completed.json` with the child still `running` in state → `launch: { background: true, id: 'ses_dedfe4625ffe7X3k5Q6cF7eOyd' }`; after the child's turn-end dispatch finished without a block → `launch.background === false`; with `session.execution.succeeded` processed and the turn end still queued → `launch.background === true`; a `session.inbox.enqueued` subagent item (fixture `event.inbox-background-result.json`) for `c1` during settling → no root event before settling carries `c1`, and every root event after settling up to and including the next root `turn.end` carries `finishedIds: ['c1']` (attached in `run` of `opencode-dispatch.mts` for `who.agentId === 'main'`); each early return of `turnEnd` (no gate, disposed, foreign, `run` null) and a resume that fails or times out also settle it; the child's next `session.execution.started` drops an id being delivered (no `finishedIds` on the root's next event, `c1` still in the next `backgroundIds`) and keeps a withheld one (launch-queued `c2`, turn end blocked, restart, next dispatch unblocked → the root's next event carries `c2`); a child settling at a root turn end → `background: 0`, `backgroundIds: [child]`; a `PostToolUseFailure` for a backgrounded `Bash` → `launch.background === false`; `c1` withheld while settling + `session.execution.failed` for `c1` → the root's next event carries `finishedIds: ['c1']` and the next root `turn.end` does not list `c1` (in `applyLifecycle`, `failed`/`interrupted` end settling and release the id); a launch result for `c2` built while `c2` settles, no notice, dispatch returns unblocked → the root's next event carries `finishedIds: ['c2']`; `c1` being delivered + a root `tool.before` of a `subagent` call continuing `c1` → that event carries `c1`, the next does not; a root turn end with that child running → `backgroundIds: ['ses_dedfe4625ffe7X3k5Q6cF7eOyd']`.
- [ ] **Step 2:** Run `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/hook-runtime/claude-adapter.test.mts tests/integrations/hook-runtime/opencode-adapter.test.mts`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement: `launchFields(payload, event)` in the Claude adapter called from `toolFields` for `tool.after` (`tool_response.agentId` for `Agent`/`Task`, foreground results too; `tool_response.backgroundTaskId` for a backgrounded `Bash`); the notice parser in `promptFields` (`finishedIds`, or `waitingIds` for an interim notice); on OpenCode read the inbox notice in the event hook of `opencode-hooks.mts` next to `applyLifecycle`; `backgroundIds` in `turnEndFields` only when `name === 'Stop' && Array.isArray(payload.background_tasks)`; on OpenCode set `event.launch` in the `toolEvent` wrapper of `opencode-hooks.mts` (called after `noteLaunch`), for tool `subagent` or `task`: with `status === 'completed'`, `id` from `input.result.metadata.sessionID` and `background` true while the child is running or settling; any other status → `{ background: false }` without `id`. Widen `noteLaunch` to `task` as well. Track a child as settling from `session.execution.succeeded` until its own turn-end dispatch finishes without a block (queued, in flight, or resumed counts as settling); `listedChildren` includes settling children (the `background` count does not), a launch result for a settling child has `background: true`, and its id is withheld from `finishedIds` (test: "OpenCode child idle with a pending block stays listed"). Set `backgroundIds: listedChildren(state, sid)` only on a turn end of a session with no parent (a root); child turn ends get none — add an adapter test for a child turn end without `backgroundIds`. A missing or non-string id leaves `id` out. Bump `src/hook-runtime/tool.json` `version` (minor).
- [ ] **Step 4:** Run the two files again and `pnpm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** — `feat(hook-runtime): add launch, backgroundIds and finishedIds to normalized events`.

### Task 3: Classification — `lib/children.mts`

**Files:**
- Create: `src/hooked-rules/lib/children.mts`, `src/hooked-rules/lib/children.types.mts`
- Test: `src/hooked-rules/lib/children.test.mts`

**Interfaces:**
- Consumes: `maskCommand` from `lib/mask.mts`; `EventPayload`.
- Produces:
  - `type ChildRole = 'search' | 'review' | 'writer'`
  - `type KnownChild = { callId?: string; id?: string; role: 'writer' | 'review' }` (this task adds it to `session.types.mts`, ledger ruling R1; Task 4 adds the rest)
  - `interface ChildStart { role: ChildRole; tool: string; ampersand: boolean }`
  - `classifyChild(event: EventPayload, repoRoot: string, known: KnownChild[], home?: string): (ChildStart & { target?: string }) | null` — a continuation (Claude Code `SendMessage` input `to`; OpenCode `subagent`/`task` input `sessionID`) whose target is a `known` id returns that role with `target` — `null` for anything that is not a child start; `home` defaults to `os.homedir()` (tests pass a temp dir).
  - `isChildTool(event: EventPayload): boolean` — subagent tool by name (`Agent`, `Task` on `claude-code`; `subagent`, `task` on `opencode`) without `isolation` `'worktree'` or `'remote'`.
  - `shellChildRole(command: string): { role: 'review' | 'writer'; ampersand: boolean } | null` — no file reads.
  - `splitSegments(masked: string): { text: string; start: number; end: number; backgrounded: boolean }[]` — offsets index the unmasked command too.

- [ ] **Step 1: Write the failing tests** (`children.test.mts`), one `test()` per spec scenario of "Calls that start a child" and "Child roles", with these exact expectations:
  - `shellChildRole('grep -r "claude -p" docs')` → `null`
  - `shellChildRole('claude -p "review" --model claude-opus-5-5 --permission-mode plan')` → `{ role: 'review', ampersand: false }`; same with `--permission-mode=plan`
  - `shellChildRole('claude -p "fix" --permission-mode acceptEdits')` → `{ role: 'writer', ampersand: false }`
  - the OpenCode probe-reviewer command from the spec → `review`; with `--agent=probe-reviewer` → `review`; `opencode run --agent probe-fixer …` with an edit-allow config → `writer`
  - `claude -p a --permission-mode plan && claude -p b --permission-mode plan` → `review`, `ampersand: false`
  - `claude -p r --permission-mode plan 2>&1 | tee out` → `review`, `ampersand: false`
  - `claude -p a --permission-mode plan &` → `ampersand: true`
  - `FOO=1 timeout 600 claude -p x --permission-mode plan` → `review`; `echo claude -p` → `null`; `out=$(claude -p r --permission-mode plan)` → `review`; `if true; then /usr/local/bin/claude -p x; fi` → `writer`; `sudo claude -p x --permission-mode plan` → `review`
  - `bash <<'EOF'\nclaude -p r --permission-mode acceptEdits > /tmp/o\nEOF` → `writer`; the INTEGRATION.md reviewer capture snippet (Claude Code read-only form) run directly and fed through `bash <<'EOF'` → `review` both times
  - `classifyChild` on a Claude `Agent` with `subagent_type: 'Explore'` → `search`; `'general-purpose'` → `writer`; no type → `writer`; `isolation: 'worktree'` or `'remote'` → `null`; `subagent_type: 'web-fetch'` → `search`; type `reader` with `<repo>/.claude/agents/reader.md` frontmatter `tools: Read, Grep, Glob, Bash` → `search`; a `disallowedTools` naming all four edit tools → `search`; a type with an unreadable file (a directory at that path) → `writer`; user file used only when the project file is absent.
  - OpenCode `subagent` with `input.agent: 'explore'` → `search`; `'general'` → `writer`; an agent in `<repo>/opencode.json` with `permission.edit: 'deny'` → `search`; the same in `<repo>/.opencode/agents/<name>.md` → `search`; in `.opencode/agent/<name>.md` with `tools: { edit: false, write: false, patch: false }` → `search`.
  - An `other` call named `mcp__x__y` → `null`; `SendMessage` with `to: 'a1'` and `known: [{ id: 'a1', role: 'writer' }]` → `{ role: 'writer', target: 'a1' }`; `to: 'x'` → `null`; an OpenCode `subagent` with `input.sessionID: 'c1'`, `agent: 'general'` and `known: [{ id: 'c1', role: 'review' }]` → `{ role: 'review', target: 'c1' }` (known target wins); the same `sessionID` not in `known` → classified by its agent (`writer`).
- [ ] **Step 2:** Run `pnpm run test:unit`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement. Separator-keeping split on the masked text: `;`, `\n`, `&&`, `||`, `|&`, `|` are separators; separators split at every depth (track `$(`/`)`, backtick and `(`/`)` depth); a program is looked for after every separator and after `(`, `$(`, backtick; a child segment's words run to the next separator at its own depth or the close of its group (tests: `(cd sub; claude -p r --permission-mode acceptEdits)` → `writer`; `x=$(true; claude -p r --permission-mode plan)` → `review`; `(claude -p r --permission-mode plan) &` and `{ claude -p r; } &` → `ampersand: true`; `bash -c 'claude -p r'` → `null` (known limit); `claude -p "$(cat a; cat b)" --permission-mode plan` → `review`); a lone `&` (not part of `&&`, `>&`, `<&`, `&>`, `&>>`) separates and marks the segment before it `backgrounded`. Program = first word at a command position: after `(`, backtick, `$(`, `{`, `!`, `if`/`elif`/`while`/`until`/`then`/`do`/`else`, `NAME=value` assignments, and the wrappers `env`, `command`, `sudo`, `time`, `nohup`, `exec`, `nice` (with `-n <k>` / `-<k>`), `timeout <n>`; basename compared. A segment whose program is `bash` or `sh` with a `<<` heredoc: its unmasked body (between the delimiter lines) is classified again, one level deep. The `OPENCODE_CONFIG_CONTENT=` assignment is located in the masked text and its value read at the same offsets in the original; review only when `agent.<a>.permission.edit === 'deny'`. `OPENCODE_CONFIG_CONTENT` is read from the unmasked segment slice, unquoted, `JSON.parse`d inside a try (failure → `writer`). Frontmatter parsing: a small reader for `tools:` / `disallowedTools:` as a comma list or a YAML `- item` list; OpenCode `.jsonc` comments stripped before `JSON.parse`. Keep each function under the size limits.
- [ ] **Step 4:** Run the tests. Expected: PASS. Run `pnpm run lint`. Expected: clean.
- [ ] **Step 5: Commit** — `feat(hooked-rules): classify child starts as search, review or writer`.

### Task 4: Session file — `children`, `known`, `ended`

**Files:**
- Modify: `src/hooked-rules/lib/session.types.mts`, `src/hooked-rules/lib/session.mts` (`parseSession`, `writeSession`)
- Test: `src/hooked-rules/lib/session.test.mts`

**Interfaces:**
- Produces in `session.types.mts`:
  ```ts
  export interface ChildEntry {
    callId: string; role: 'writer' | 'review'; tool: string; starter: string;
    startedAt: number; background?: boolean; id?: string; shell?: boolean; continued?: boolean; waiting?: boolean;
  }
  export type KnownChild = { callId?: string; id?: string; role: 'writer' | 'review' }; // added by Task 3
  ```
  and `SessionState.children?: ChildEntry[]`, `known?: KnownChild[]`, `ended?: { id: string; by: 'turn' | 'notice' }[]`; `CHILD_CAP = 32` exported from `session.mts`, applying to each list.

- [ ] **Step 1: Write failing tests:** a file with a valid `children` list parses back equal; `children: "x"` or an entry with a numeric `callId` or more than 32 entries → `readSession(...).corrupt === true`; `writeSession` with `children: []`, `known: []`, `ended: []` writes none of those keys; an invalid `known` or `ended` → corrupt; `recordSession(state, <successful openspec tool.after>)` keeps `state.children` unchanged.
- [ ] **Step 2:** Run `pnpm run test:unit`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement `readChildren(value)` like `readRunStops` (undefined when absent, null when invalid) and wire it into `parseSession`; drop an empty list in `writeSession`.
- [ ] **Step 4:** Run tests. Expected: PASS.
- [ ] **Step 5: Commit** — `feat(hooked-rules): keep open child entries in the session file`.

### Task 5: Guard state — `lib/children-state.mts`

**Files:**
- Create: `src/hooked-rules/lib/children-state.mts` (types in `children-state.types.mts` if any)
- Test: `src/hooked-rules/lib/children-state.test.mts`

**Interfaces:**
- Consumes: `classifyChild`, `isChildTool`, `shellChildRole` (Task 3); `ChildEntry`, `withSession`/`UseSession`, `sessionDir` (Task 4 and existing); `launch`, `backgroundIds` (Task 2).
- Produces:
  - `MAX_CHILD_AGE_MS = 10_800_000`
  - `childBefore(env: { useSession: UseSession }, event: EventPayload, ctx: Ctx, now?: () => number): Promise<HandlerResult | null>` — `{ deny }` or `null`.
  - `childAfter(env, event, ctx, now?): Promise<HandlerResult | null>` — `null` or the fail-open notice.
  - `applyFinished(env, event, ctx): Promise<void>` — marks entries named by `event.waitingIds` `waiting: true`; closes entries named by `event.finishedIds` (unlocked peek; lock only with open entries); called first by `childBefore`, `childAfter`, `childClose`. `compact` is skipped on purpose (repeat delivery reaches a later event); failures inside it are silent on every event.
  - `childClose(env, event, ctx, now?): Promise<HandlerResult | null>` — for `turn.end`, any root event with `finishedIds` (`childBefore` and `childAfter` call the same `applyFinished` first), and `session.start`; peeks with `readSession` first and locks only when `children` is non-empty; always `null` (silent on failure).
  - `childUndo(env, ctx, callId: string): Promise<void>` — removes that entry under the lock; failures ignored.
  - `denyText(entry: ChildEntry, role: 'writer' | 'review', now: number): string` — no way-out sentence (Claude Code has no task-output tool, `spike.md`)
  - `formatAge(ms: number): string` (`4m12s`, `1h05m`).
  - `Ctx` is the handler's `HandlerContext & { stateDir: string }` with `agentId` defaulting to `'main'`.
  - Lock use: every call is `env.useSession(dir, op, { live: () => !expired(ctx), lock: ctx.lock })`, as `report()` in `handler.mts` does. For a `writer` or `review` start the operation always returns a state (with the new entry, or unchanged on a deny) and its value is the decision; when `locked` is false it returns the state anyway so `withSession` rejects with `SESSION_LOST`. A rejection or a `null` result from `useSession` makes `childBefore` return `null` (the runtime accepts only `deny` at `tool.before`); the start is then unrecorded, and `childAfter` gives the fail-open notice at its `tool.after`, so the allow is never silent. Close operations return `null` when nothing closes.

- [ ] **Step 1: Write failing tests**, one per scenario of the requirements "Denial of a second child", "Deny text", "Open child entries", "Closing open children", "Continuing a child", "Undo after a gate deny" and "Guard fails open" and each of their `: <part>` requirements, driving the functions with a temp session dir and a fake clock. Exact assertions include:
  - root open `writer` + new `general-purpose` `Agent` → `deny` starts with `hooked-rules: writer Agent started ` and ends with `before starting another writable child. A search (an Explore agent) may still start.`
  - open `writer` started 252 000 ms ago + review start → deny contains `(4m12s ago)` and ends with `before starting another review.`; `formatAge(3_900_000) === '1h05m'`
  - shell `review` entry (tool `Bash`) denying a writer → text names `review Bash`
  - open `review` + another review → allowed, two entries
  - open `writer` + `Explore` → `null`, session file unchanged
  - root `writer` open, `ctx.agentId = 'w1'` starts a writer → allowed, entry `starter: 'w1'`
  - two writer starts in sequence before any close → first allowed, second denied
  - `claude -p a --permission-mode plan &` → the trailing-`&` text, even with no entry open
  - `callId` undefined → `childBefore` returns `null`, nothing recorded; that call's `tool.after` → `childAfter` returns the fail-open notice
  - an `Explore` `Agent` `tool.after` with no entry → `null`; a `SendMessage` to a still-running child, `tool.after` → `null`; a writer `tool.after` with `ok: false` and no entry → `null`
  - root background `writer` `a1` + root `prompt` with `waitingIds: ['a1']` → kept, `waiting: true`; then root `turn.end` with `backgroundIds: []` → kept; then `finishedIds: ['a1']` → closed; a waiting entry + `TaskStop` `task_id: 'a1'` → closed; `waitingIds` naming no open entry → nothing written, `ended` unchanged
  - close: own `tool.after` without `launch.background` (also with `ok: false`) → closed; with `launch: { background: true, id: 'a1' }` → kept with `background: true, id: 'a1'`; `turn.end` from `agentId 'a1'` → closed
  - background id-less `writer` + a search's subagent `turn.end` → kept; subagent `w1`'s id-less `Agent` entry + `w1`'s `turn.end` → closed; `w1`'s background `Agent` entry with id `h1` + `w1`'s `turn.end` → kept, then `turn.end` from `h1` → closed; `w1`'s background shell review + `w1`'s `turn.end` → closed, then a root writer start → allowed; `w1`'s id-less entry + a `turn.end` from `agentId 'w2'` → kept
  - root foreground writer with no `tool.after` + root `turn.end` without `backgroundIds` → closed
  - root background entry `t1` + root `turn.end` without `backgroundIds` → kept; with `backgroundIds: []` → closed; entry started by `w1` with id `h1` + root `backgroundIds: []` → kept
  - entry older than `MAX_CHILD_AGE_MS` + writer start → dropped, allowed
  - Claude `session.start` `afterCompact: false` → all entries dropped; `afterCompact: true` or host `opencode` → unchanged
  - a `useSession` that rejects with `SESSION_LOST` at a writer start → `childBefore` returns `null` (no `deny`, no context); a `useSession` that resolves `null` → the same; in both cases that call's `tool.after` → `childAfter` returns the fail-open notice (no entry with its call id)
  - root background `review` entry `t1` + root `prompt` with `finishedIds: ['t1']` → closed, then a writer start → allowed
  - root background `writer` entry `c1` + a new writer `tool.before` carrying `finishedIds: ['c1']` → `c1` closed first, start allowed
  - root background `writer` entry `c1` + a `git status` shell `tool.before` carrying `finishedIds: ['c1']` → closed; then a writer start without `finishedIds` → allowed
  - continued asynchronous entry `a1` + root `prompt` with `finishedIds: ['a1']` → closed
  - root foreground `writer` entry started at 1000 + root `turn.end` with `ctx.receivedAt` 900 → kept (late turn end); same with `receivedAt` 1100 → closed
  - `ended` holding `{ id: 'a1', by: 'turn' }` + a root-started entry's `launch.id 'a1'` → kept; `{ id: 'a1', by: 'notice' }` → closed
  - root-started background `writer` entry `a1` + `turn.end` from `agentId 'a1'` → kept (blocked turn ends); `w1`-started entry `a1` + `turn.end` from `a1` → closed
  - root background shell `review` entry `t1` + `TaskStop` `tool.after` with `tool_input.task_id: 't1'` → closed (also with `ok: false`)
  - a foreground `Agent` result with `launch: { background: false, id: 'a1' }` → closed and `known` holds `{ id: 'a1', role: 'writer' }`
  - continuation to `a1` recorded → entry `continued: true`, `background: true`, `id: 'a1'`, `a1` removed from `ended`; its own `tool.after` → kept
  - continuation to `a1` while an entry with id `a1` is open → `null`, nothing recorded
  - `w1`-started entry without id + `turn.end` from `a1` + its `tool.after` with `launch.id 'a1'` → closed; the same order for a root-started entry with `launch.background` true → kept
  - root background `Agent` entry `a1` + `finishedIds: ['a1']` from a `killed` notice → closed; `TaskStop` `tool.after` for `a1` → closed
  - root background `writer` `w1` with a helper entry started by `w1`, then `finishedIds: ['w1']` with no `turn.end` from `w1` → both closed; a helper's own helper (starter = the helper's id) closes too
  - `turn.end` from `agentId 'a1'` while the entry has no id, then its `tool.after` with `launch.id 'a1'` → closed at that `tool.after`
  - an `Agent` entry's `tool.after` with no `launch` key → kept, `background: true`, no id, result is the fail-open notice
  - `childUndo` of a recorded call → entry gone
  - `SendMessage` with `to: 'a1'` where `known` has `{ id: 'a1', role: 'writer' }` and a review is open → denied as a writer; `to: 'someone'` not in `known` → `null`
  - `childClose` with a `readSession` that finds no `children` → `useSession` never called
- [ ] **Step 2:** Run `pnpm run test:unit`. Expected: FAIL.
- [ ] **Step 3:** Implement per `design.md` D4–D6 and D8. Only `writer`/`review` starts and only events that can close an entry take the lock (D4). Counting entries: all from the root, `starter === ctx.agentId` from a subagent. Expired entries are dropped inside the same locked operation. The deny text names the oldest counting entry that causes the denial (a writer, for a denied review). Rule 3b (root `turn.end`) closes root-started entries without `background`; rule 3 only when `backgroundIds` is an array; rule 3 skips `waiting` entries; rule 3a closes the shell and id-less `starter === ctx.agentId` entries at that context's `turn.end` (`spike.md`: background children outlive their starter); rule 4 closes entries whose id is in any root event's `finishedIds`; every recorded child goes into `known`, every seen child end into `ended` with `by: 'turn'` (a `turn.end`) or `by: 'notice'` (`finishedIds`, a `TaskStop` result); rules 3 and 3b skip entries with `startedAt >= ctx.receivedAt`.
- [ ] **Step 4:** Run tests and `pnpm run lint`. Expected: PASS, clean.
- [ ] **Step 5: Commit** — `feat(hooked-rules): deny a second writable child and close finished ones`.

### Task 6: Wire into the handler

**Files:**
- Modify: `src/hooked-rules/handler.mts` (`handleEvent`), `src/hooked-rules/tool.json` (`"tools": ["shell", "skill", "other"]`, version bump)
- Test: `src/hooked-rules/handler.test.mts`

**Interfaces:**
- Consumes: `childBefore`, `childAfter`, `childClose`, `childUndo` (Task 5).
- Modify also: `src/hooked-rules/cli.mts` `MIN_RUNTIME` (`0.3.0` today) to the hook-runtime version Task 2 set; add a test in `tests/integrations/hooked-rules/cli.test.mts` that `install` with the old runtime version in the lock prints `RUNTIME_OLD` and installs nothing.

- [ ] **Step 1: Write failing handler tests:** through `createHookedRulesHandler({ withSession: spy })`: an `other` call `mcp__x__y` at `tool.before` and `tool.after` → `null` and the spy never called; a writer `Agent` while a writer is open → `{ deny }`; a denied `claude -p … --permission-mode acceptEdits` whose command would also match a gate → the guard's deny text, not the gate's; a writer's `tool.after` with `ok: false` closes its entry; a recorded `review` shell start whose command a `requires` gate then denies → the gate's deny and no entry left; a root `prompt` with `finishedIds` reaches `childClose`, and a `git status` `tool.before` carrying `finishedIds` closes the named entry and still reaches the gates; `childClose` runs on `session.start` with `afterCompact: false` from the root and it returns `null` and the session-start report is returned unchanged; a root `turn.end` closes a foreground entry and still returns the stop block the existing tests expect.
- [ ] **Step 2:** Run `pnpm run test:unit`. Expected: FAIL.
- [ ] **Step 3:** In `handleEvent`: `tool.before` → `const guard = await childBefore(...)`; return a deny at once; otherwise continue (shell → `gatedCommand`); when that returns a deny and `shellChildRole(event.command)` is non-null (the only calls the guard records on the shell path), `await childUndo(env, ctx, callId)`; `childBefore` never returns a notice. No separate `applyFinished` call is needed: `childBefore`, `childAfter` and `childClose` apply `finishedIds` first, and `compact` is skipped on purpose (repeat delivery reaches a later event). `prompt` → `childClose` before `deliver`. `tool.after` → `childAfter` before `if (event.ok !== true)`. `turn.end` and `session.start` → `childClose` at the top of each case, before the `afterCompact` and `isRoot` early returns. Merge notices with a small `withNotice(result, notice)` helper (context texts joined with `\n\n`; a `block` or `deny` keeps its kind). Add `other` to `tool.json` and bump its minor version.
- [ ] **Step 4:** Run `pnpm run test:unit` and `pnpm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** — `feat(hooked-rules): run the writable-child guard on agent and shell calls`.

### Task 7: Docs, build and full checks

**Files:**
- Modify: `skills/agent-harness-hooked-rules/SKILL.md` (a short "Writable-child guard" section linking a new `skills/agent-harness-hooked-rules/references/writable-child-guard.md` with roles, deny texts, close rules, known limits: a read-only subagent that keeps Bash may start a `claude -p` writer while the root's writer runs, a foreground `Bash` the host moves to the background on its timeout closes early, T3 `delegate_task` is not seen, a permission-refused start, or one a gate denied through the fail-closed path, closes only at a turn end and denies its own retry until then, a subagent's background shell child closes at that subagent's turn end though it keeps running, an OpenCode blocked child resumed after the root's next turn end closes only at a later root event (a headless run may exit first), a waiting Claude Code agent whose final notice never comes stays until the maximum age, rules 2 and 3a close a subagent's children at a subagent turn end a hook may still block, children inside `bash -c`/`sh -c`/`eval` strings or `case` arms are not seen, OpenCode `explore` is trusted as a search)
- Modify: `skills/agent-harness-hook-runtime/SKILL.md` (or its reference listing event fields): `launch`, `backgroundIds`, `finishedIds`, `waitingIds`
- Regenerated: `skills/*/assets/`, `.agents/harness/` via `pnpm run harness:update`

- [ ] **Step 1:** Write the docs.
- [ ] **Step 2:** Run `pnpm run harness:update`. Expected: rebuilt assets and refreshed lock, no error.
- [ ] **Step 3:** Run `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check`. Expected: all pass (`contract:check` unchanged, since no wire fixture changed).
- [ ] **Step 4: Commit** — `docs(hooked-rules): document the writable-child guard` together with the regenerated assets.

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
