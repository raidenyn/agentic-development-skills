# Spike: subagent launch and end payloads (Claude Code 2.1.332, OpenCode 2.4.3)

Run on 2026-12-05 on this server, in throwaway git repos under the session scratchpad (never in this
checkout). This file is the evidence behind D3, D6, D6a and D6c; each section names the observed field
path and the D7 branch it takes. Payloads are saved with paths replaced by `/REPO`, `/HOME` and
`/SCRATCH`:

- Claude Code: `tests/support/fixtures/claude-spike/` (26 files). They are **not** in
  `tests/support/fixtures/claude/`, because `tests/integrations/hook-runtime/claude-adapter.test.mts`
  ("every recorded fixture has an expectation") fails on any file there without an expectation. Task 2
  moved the ones its adapter tests read into `claude/` with their expectations; a fixture name below
  that is not in `claude-spike/` is in `claude/`.
- OpenCode: `tests/support/fixtures/opencode/` (new names only: `execute.before-subagent-continue.json`,
  `execute.after-subagent-continue.json`, `event.inbox-background-result.json`,
  `event.inbox-background-result-continued.json`, `handler.turn.end-child.json`,
  `handler.turn.end-root-running-child.json`, `child-block-order.jsonl`).
- Loggers: `tests/support/fixtures/spike/claude-hook-children.mjs` with
  `claude-settings-children.json` (logs every Claude Code hook event, emulates the session lock for
  `Agent` `PreToolUse`, denies `HARNESS_DENY`, blocks the first `SubagentStop` of an agent whose payload
  contains `$SPIKE_BLOCK_SUB`), `opencode-log-handler.mjs` (a hook-runtime handler that logs every
  normalized event with `ctx.sessionId`/`ctx.agentId`), plus the existing `opencode-plugin.mjs` and
  `opencode-child-block.mjs`.

Models: Claude Code root `sonnet`, children `haiku`, `claude -p --output-format stream-json --verbose
--dangerously-skip-permissions` (the refusal run: `--permission-mode default`). OpenCode
`openai/gpt-6.2-sol-fast`, `opencode run --standalone --auto --format json`, with the real hook runtime
0.7.0 (copied from `.agents/harness/hook-runtime`, own lock) plus the spike plugins.

## Already known from the recorded fixtures

- Claude Code `claude/PostToolUse-Agent.json`: `tool_response.status: "async_launched"`,
  `tool_response.agentId: "acce120c0d6e8559b"`; the same value is `background_tasks[].id` in
  `claude/Stop.json` and `agent_id` in `claude/SubagentStop-agent.json`. Re-observed in every run here.
- OpenCode `opencode/execute.after-subagent-completed.json`: tool `subagent`, input `agent`,
  `result.metadata.sessionID` (child session id), `result.metadata.status: "running"`.

## Claude Code

### Backgrounded `Bash` result id and its `background_tasks` entry

Observed. `PostToolUse` of `Bash` with `tool_input.run_in_background: true` carries
`tool_response.backgroundTaskId` (`"bhrt5ppwy"`, 9 characters `[a-z0-9]`, starts with `b`). The same
value is the `background_tasks[].id` of an entry with `type: "shell"` (fields `id`, `type`, `status`,
`description`, `command`) and the `<task-id>` of its notice. Agent entries have `type: "subagent"`
(fields `id`, `type`, `status`, `description`, `agent_type`). Fixtures: `PostToolUse-Bash-background`,
`Stop-shell-task`.
**D7 branch: field found.** `launch = { background: true, id: tool_response.backgroundTaskId }`;
an adapter test pins the match with these fixtures.

### `Agent` input fields

Observed (the model listed the schema): `description`, `effort`, `isolation`, `model`, `prompt`,
`run_in_background`, `subagent_type`. **There is no `name` parameter.** Fixture:
`PreToolUse-Agent-background`.
**D7 branch:** D2 reads `subagent_type`, `isolation`, `run_in_background` as planned; `known[].name` is
never set on Claude Code (see continuation).

### Does `background_tasks` list agents a subagent started?

Observed. A **background** agent a subagent started is listed (`a55c77447c71d2d84` in
`SubagentStop-nested-background`), and so are background shells subagents started (`b27og9p80`,
`bexsq5e7f`). A **foreground** agent a subagent started (`a926e16c0cc273729`, `run_in_background:
false`) is not listed at any `Stop`/`SubagentStop` (`SubagentStop-nested`).
**D7 branch: recorded only.** Rule 3 closes only root-started entries; `backgroundIds` carries every
running entry of any type, so these extra ids are harmless.

### Completion notice reaches the prompt hook; id text form

Observed. Every background completion arrives as a `UserPromptSubmit` whose `prompt` starts with
`<task-notification>\n<task-id>ID</task-id>\n`, followed by `<tool-use-id>` (the launching call's id;
**absent** on the notice after an agent resumed itself), `<output-file>`, `<status>`, `<summary>`,
and for agents `<note>`, `<result>`, `<usage>`. `ID` is the agent id (`a` + 16 hex) or the shell task id
(`b…`, 9 chars). `<status>` values seen: `completed`, `failed` (shell exit code ≠ 0), `killed` (agent
stopped by `TaskStop`). Fixtures: `UserPromptSubmit-task-notification-*`.

It also arrives **mid-turn**: in run B a background agent and a background `Bash` review both ended
while the root ran four foreground `Bash` calls; both notices fired as `UserPromptSubmit` right after
the running call's `PostToolUse` and before the next `PreToolUse` (`…-mid-turn`). A notice that comes
while the root is idle starts a new root turn, which ends in a `Stop`.
**D7 branch: notice found.** `finishedIds` from `<task-id>` (D3) and rule 4. Not a stop-and-report: a
hook sees the background completion before the root's next tool call.

**Owner decision needed: interim notices.** A notice is also sent when an agent *stops with background
work of its own still running*, with `<status>completed</status>` but
`<summary>Agent "zeta" is waiting on its own background work</summary>` and the note "It may resume on
its own when that work completes … the result below may be interim" (`…-waiting`). That agent then
drops out of `background_tasks` (its shell child stays listed), and when its shell ends it resumes
itself (`SubagentStart` with the same `agent_id`, a new `SubagentStop`, a second notice "finished",
`…-resumed`). Rule 4 as written ("sent only when the child has really ended") and rule 3 (not listed in
`backgroundIds`) would both close that entry while the agent can still resume and write. Suggested
handling, for the owner: the adapter leaves an id out of `finishedIds` when the notice's `<summary>`
ends in `is waiting on its own background work` (or the `<note>` says the result may be interim), and
the guard accepts that rule 3 may close such an agent early (known limit) or keeps an entry open while
`backgroundIds` lists a shell the agent started. Not decided here.

### `Stop` with nothing running

Observed: `background_tasks: []` (`Stop-idle`, `Stop-after-refusal`).
**D7 branch:** rule 3 applies to an empty list as designed.

### `SubagentStop` for a killed or failed agent

Killed: observed. `TaskStop` of a running agent fired **no** `SubagentStop` and no `PostToolUse` for
the agent's in-flight `Bash`; a notice with `<status>killed</status>` came right after the `TaskStop`
result (`UserPromptSubmit-task-notification-killed`). Failed agent: not observed (no way found to make
an agent fail in `-p`).
**D7 branch:** no `SubagentStop` → the cascade and rules 3, 4 (the `killed` notice) and 4b (`TaskStop`)
close its entries and its helpers'.

### Do a subagent's background children outlive it?

Observed: **yes.** A subagent's background `Bash` kept running after the subagent's `SubagentStop`
(still listed in `background_tasks`), and the subagent resumed when it ended (above). When the root
stopped an agent that had background children (`TaskStop` on `delta`), the next `Stop` listed
`background_tasks: []`: its children left the list with it.
**D7 branch: children outlive the starter** → rule 3a closes only a subagent context's shell and
id-less entries at its turn end; its agent entries close by rule 2. Note that its shells do keep
running too.

### `PostToolUse` after a refused call

Observed: **no.** A permission refusal (`--permission-mode default`, `touch refused.txt`) fired
`PreToolUse`, then `PermissionRequest` (`PermissionRequest-Bash`), and no `PostToolUse`,
`PostToolUseFailure` or `PermissionDenied`. A `PreToolUse` deny hook (`HARNESS_DENY`) also produced no
`PostToolUse`.
**D7 branch:** an entry recorded at a `PreToolUse` whose call is refused gets no `tool.after`; it closes
by rule 3b at the next root `turn.end` (root-started) or rule 3a/5.

### Background `Bash` review ending while the root is in its turn; task-output tool

Observed: a mid-turn `UserPromptSubmit` notice fires (above). **There is no task-output tool** in
2.1.332: the `init` tool list has `Task`/`Agent`, `Bash`, `SendMessage`, `TaskStop`, `ListAgents`,
`Monitor`, … but no `TaskOutput`; asked to read the review's output, the model used `Read` on the
notice's `<output-file>` (same path as `tool_response.outputFile` for agents).
**D7 branch: task-output tool not found** → rule 4b keeps only the task-stop half; the mid-turn notice
(rule 4) covers the review. Not a stop-and-report.

### Task-stop tool

Observed: `TaskStop`, input `task_id` (`shell_id` is a deprecated alias); result
`{ "message": "Successfully stopped task: ID (delta)", "task_id": "ID", "task_type": "local_agent",
"command": "delta" }` (`PreToolUse-TaskStop`, `PostToolUse-TaskStop`). On an agent that already
finished it fails: `Task ID is not running (status: completed)`.
**D7 branch:** rule 4b closes `tool_input.task_id` at `TaskStop`'s `tool.after`.

### Completion notice for a child whose turn end a hook blocked

Observed (run D, `SPIKE_BLOCK_SUB=THETA`): the first `SubagentStop` (`stop_hook_active: false`) was
blocked; the agent ran `sleep 8`, then a second `SubagentStop` with `stop_hook_active: true`
(`SubagentStop-blocked`, `SubagentStop-hook-active`); the notice came 0.3 s after the second one,
never after the first.
**D7 branch:** not a stop-and-report (the notice comes only after the real end).

### Foreground `Agent` result; `SendMessage` by name

Observed: a foreground `Agent` `PostToolUse` carries `tool_response.status: "completed"` and
`tool_response.agentId` (`PostToolUse-Agent-foreground`). `SendMessage` `to` with the launch
`description` (`"eta"`) failed: `{ "success": false, "message": "No agent named 'eta' is reachable. …" }`
(`PostToolUse-SendMessage-unreachable`); there is no launch `name` to use. `to` = the agent id works.
The `PreToolUse` input carries extra normalized fields: `recipient` and `recipient_kind` (`"agent"`
for an id, `"name"` for a name) (`PreToolUse-SendMessage`).
**D7 branch:** `launch.id` is set on foreground results too; continuations match by id only; the `name`
matching of D6c stays unused on Claude Code (not a listed limit, since `to` can be matched to an id).

### Continuation result

Observed: **asynchronous.** `SendMessage` to a finished agent's id returned at once with
`{ "success": true, "message": "Resuming agent a652a96", "resumedAgentId": "ID", "revivedAgentId": "ID",
"pin": {…} }` (`PostToolUse-SendMessage`); a `SubagentStart` with the same `agent_id` fired
(`SubagentStart-continued`); the agent reappeared in `background_tasks` as `subagent` `running`; a
second notice with the same `<task-id>` came when it stopped (`…-continued`).
**D7 branch: async, reappears, second notice** → a continuation is a background entry (id
`tool_input.to`, or `tool_response.resumedAgentId`) closed by rules 3, 3a, 4, 4b and 5.

### Background `Agent` ending while the root is in its turn

Observed: mid-turn `UserPromptSubmit` notice (run B, agent `gamma`), same as the shell review.
**D7 branch:** rule 4.

### `PreToolUse` ordering of two `Agent` calls in one message

Observed (run A; both calls in assistant message `msg_011ChiycC8SinF3eBrKCQ7dw`). Each `Agent`
`PreToolUse` took an `O_EXCL` lock file, read the entry list, waited 1.5 s, appended its
`tool_use_id`, released. Times in ms from the first hook's start:

| | hook start | lock acquired | released | saw |
|---|---|---|---|---|
| call 1 | 0 | 0 | 1501 | `[]` |
| call 2 | 818 | 1508 | 3009 | `[call 1]` |

Child 1 started (`SubagentStart`) at 1866, child 2 at 3152. Both hooks started before either child
started; they overlapped in time, and the lock ordered them (call 2 saw call 1's write). Child 1 did
start while hook 2 still ran, which does not matter: hook 2's deny still stops child 2.
**D7 branch:** the lock orders them; not a stop-and-report.

## OpenCode

### Subagent tool name and inputs

Observed: tool `subagent` only (no `task` call seen); input fields (the model listed them) `agent`,
`description`, `prompt`, `model`, `sessionID`.

### Child `turn.end` identity

Observed through the real runtime (`handler.turn.end-child.json`): the child's `turn.end` reaches
handlers with `ctx.sessionId` = the root session id and `ctx.agentId` = the child session id (the id in
`result.metadata.sessionID`). Child `tool.before`/`tool.after` carry the same pair.
**D7 branch:** D6a normal case confirmed.

### Can a `subagent` call return with the child idle?

Not observed. The tool description says "Subagents always run in the background: the call returns
immediately with a sessionID", and all three calls in these runs returned
`result.metadata.status: "running"` about 0.1 s after the child session was created.
**D7 branch: not observed** → `launch.background` keeps its lifecycle check (and D3's settling); the
`false` branch is exercised only by adapter tests.

### `<background-result>` notice and the prompt hook

Observed: the notice **does not reach the prompt hook.** It is a synthetic inbox item on the root:
event `session.inbox.enqueued` with `data.item.type: "synthetic"`, `data.item.delivery: "steer"`,
`data.item.payload.text`
`<background-result kind="subagent" sessionID="ses_…" state="completed" description="…">\nRESULT\n</background-result>`
and `data.item.payload.metadata` `{ source: "subagent", childID: "ses_…", agent: "General", state:
"completed" }` (`event.inbox-background-result.json`). Neither `ctx.session.hook("prompt")` nor the
runtime's `prompt` handler event fired for it, in both runs. The child id text form is the
`sessionID="…"` attribute (= `metadata.childID`).
**D7 branch:** OpenCode `finishedIds` comes only from the adapter's own settling state (D3: every root
event from settling until the root's next `turn.end`); the "notice's own prompt" path never fires. The
adapter may read `session.inbox.enqueued` instead if it needs the notice.

### Continuing a child

Observed: the same `subagent` tool with input `sessionID` = the child session id
(`execute.before-subagent-continue.json`). The result is **asynchronous**: `result.metadata` `{
sessionID: <same child>, status: "running" }` (`execute.after-subagent-continue.json`); the child gets
the prompt, runs a new round (`session.execution.started` … `succeeded`), and a **second**
`<background-result>` notice names it (`event.inbox-background-result-continued.json`).
**D7 branch:** a `subagent` `tool.before` with `input.sessionID` naming a known child is a
continuation (D6c), and the adapter drops that child's pending id there.

### `execute.after` after a thrown `execute.before`

Observed: **not sent.** `echo HARNESS_DENY` threw in `execute.before`; no `execute.after` followed for
that call.
**D7 branch:** a denied OpenCode call has no `tool.after`; nothing recorded for it must wait for one.

### Agent folders

Observed with `opencode debug agents`: an agent in `.opencode/agent/spike-one.md` and one in
`.opencode/agents/spike-two.md` were both loaded.
**D7 branch:** read both folders.

### Blocked child: order of idle, notice, turn-end dispatch and resume

Observed (`child-block-order.jsonl`, `opencode-child-block.mjs` with its 3 s "slow verify"), ms from
the root's session start:

| ms | event |
|---|---|
| 11033 | child `session.execution.succeeded` |
| 11043 | root `session.inbox.enqueued` synthetic (`<background-result>`) |
| 11044 | child `turn.end` dispatched to handlers (`background: 0`) |
| 11114 | root `session.execution.started` (the notice's turn) |
| 12631–12757 | root `tool.before`/`tool.after` shell |
| 13995 | root `session.execution.succeeded` |
| 14004 | root `turn.end` dispatched (`background: 0`) |
| 14037 | block plugin sends the resume (`synthetic`, `resume: true`) to the child |
| 14085 | child `session.execution.started` |

The notice comes before the child's turn-end dispatch (as D3 assumes), and **the resume came after the
root's next turn end**: the notice's whole root turn ran while the child's (slow) turn-end check was
in flight. `opencode run` then exited with the child's resumed round unfinished.
**D7 branch: stop and report.** D7 says "if the spike shows the resume can come after the next root
turn end, stop and report too". With D3's settling, the child is still listed at that root `turn.end`
(its turn end is in flight), so rule 3 does not close it there; but whether the owner accepts this
order, and what a headless run that exits while a resumed child still works means for the guard, is
for the owner to decide.

## Stop-and-report outcomes

1. Claude Code background completion signal: **seen** (mid-turn `UserPromptSubmit` notices). Not a stop.
2. Parallel `PreToolUse` ordering: **ordered by the lock.** Not a stop.
3. OpenCode resume after the next root turn end: **observed** → stop and report (above).
4. Claude Code interim notice (`<status>completed</status>` for an agent "waiting on its own background
   work", which then resumes): not a listed D7 item, but rule 4's premise ("sent only when the child
   has really ended") does not hold for it → owner decision (above).
