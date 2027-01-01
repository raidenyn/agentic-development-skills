# agent-hook-runtime Specification

## Purpose

One hook runtime that connects Claude Code, OpenCode and Codex CLI to installed handlers. It turns host events into six normalized events, runs each handler in a worker under a supervisor with deadlines so a failing handler never blocks the host, resolves named proofs, and reports which host capabilities are available.

## Requirements

### Requirement: Six normalized events
The hook runtime SHALL turn host events into exactly six event types: `tool.before`, `tool.after`, `prompt`, `turn.end`, `compact` and `session.start`. Each tool event SHALL carry the tool's raw name, a kind (`shell`, `edit`, `read`, `skill` or `other`) and its input. An edit event SHALL carry the edited paths relative to the repo root, dropping paths outside it, and a shell event SHALL carry the command. The Claude Code `Skill` tool and the OpenCode `skill` tool SHALL have kind `skill`.

#### Scenario: Claude Code edit becomes tool.after
- **WHEN** `claude.mjs` receives a `PostToolUse` payload for the `Edit` tool with `tool_input.file_path` inside the repo
- **THEN** handlers receive `{type: "tool.after", tool: {kind: "edit"}, files: ["<relative path>"]}`

#### Scenario: Path outside the repo
- **WHEN** an edit event names a file outside the repo root
- **THEN** that path is not in `files`

#### Scenario: Skill tool kind
- **WHEN** `claude.mjs` receives a `PreToolUse` for the `Skill` tool, or the OpenCode plugin's `execute.before` runs for the `skill` tool
- **THEN** handlers receive a `tool.before` whose `tool.kind` is `skill`

### Requirement: Claude Code entry
On Claude Code, one command, `node "$CLAUDE_PROJECT_DIR/.agents/harness/hook-runtime/claude.mjs"`, SHALL handle every hook event, dispatching on `hook_event_name`: `PreToolUse` to `tool.before`, `PostToolUse` and `PostToolUseFailure` to `tool.after`, `UserPromptSubmit` to `prompt`, `Stop` and `SubagentStop` to `turn.end`, `PreCompact` to `compact`, and `SessionStart` to `session.start`.

#### Scenario: Failed tool call
- **WHEN** a `Bash` call changes a file and then exits non-zero, so Claude Code sends `PostToolUseFailure`
- **THEN** handlers receive `tool.after` for that call

#### Scenario: Compaction source
- **WHEN** `SessionStart` arrives with `source: "compact"`
- **THEN** handlers receive `session.start` with `afterCompact: true`

#### Scenario: Compaction's internal agent is not a turn end
- **WHEN** `claude.mjs` receives a `SubagentStop` with `agent_type: ""`
- **THEN** no handler is called and the output is empty

### Requirement: OpenCode entry
On OpenCode, the host SHALL import the plugin `.agents/harness/hook-runtime/opencode/index.mjs`. For each session the instance serves (see the OpenCode serving requirements), it SHALL map the `execute.before` and `execute.after` tool hooks, the `prompt` session hook, the `session.execution.succeeded` event (turn end) and the `session.compaction.started` event to the six types, and the first event it serves for that session to `session.start`.

#### Scenario: OpenCode turn end becomes turn.end
- **WHEN** the OpenCode plugin observes a `session.execution.succeeded` event for a session it serves
- **THEN** handlers subscribed to `turn.end` are called once for that session, detached from the event stream

#### Scenario: First event starts a session
- **WHEN** the first event the plugin sees for a root session it serves is a `prompt`
- **THEN** handlers receive `session.start` for that session before the `prompt`

### Requirement: Running subagents
A `turn.end` SHALL carry `background`, the number of the ending agent's subagents still running. On Claude Code it SHALL be read from a `Stop` payload's `background_tasks`, and SHALL be 0 at a `SubagentStop`. On Codex, whose payloads name no running subagents, it SHALL always be 0. On OpenCode it SHALL come from each child's own lifecycle events, in arrival order, with the `subagent` launch result used only for a child whose lifecycle has not been seen yet, or, for a child that had gone idle, not since the root's call that continues it.

#### Scenario: Running subagents are counted
- **WHEN** a `Stop` payload lists one `background_tasks` entry of type `subagent` with status `running`
- **THEN** handlers receive `turn.end` with `background: 1`

#### Scenario: A fast child
- **WHEN** a child's `session.execution.succeeded` is processed before the launch result that reports it running
- **THEN** the child counts as idle

#### Scenario: Subagent running on Codex
- **WHEN** a `Stop` arrives on Codex while a subagent still runs
- **THEN** handlers receive `turn.end` with `background: 0`

### Requirement: Handler loading and dispatch
The runtime SHALL load `handler.mjs` from `.agents/harness/<tool>/` for each tool in `.agents/harness/lock.json` whose `tool.json` declares `"handler": true`. When it loads handlers, it SHALL skip, with a reported failure, a handler whose copied files do not match the lock. It SHALL call handlers in process, in name order, only for the events they list, and on `tool.before` and `tool.after` only for the tool kinds they declare.

#### Scenario: Tampered handler is not loaded
- **WHEN** an installed handler file differs from its lock hash
- **THEN** the runtime does not import it and reports that the tool's copy differs from the lock

#### Scenario: Declared kinds filter tool events
- **WHEN** a handler whose `tool.json` declares `"tools": ["shell", "edit"]` subscribes to `tool.after`, and a `tool.after` with kind `read` is dispatched
- **THEN** that handler is not called, and its outcome is absent from the dispatch result

### Requirement: Result kinds and merging
`tool.before` SHALL accept `deny`; `tool.after`, `prompt` and `session.start` SHALL accept `context`; `turn.end` SHALL accept `block` or `context`; `compact` SHALL accept none. An invalid kind SHALL be discarded and reported. When several handlers answer one event, any `deny` SHALL win, and `block` and `context` texts SHALL be joined in handler-name order.

#### Scenario: Two handlers add context
- **WHEN** two handlers both return `{context}` for one `tool.after`
- **THEN** the host receives both texts, in handler-name order

#### Scenario: Invalid kind
- **WHEN** a handler returns `{deny}` at `turn.end`
- **THEN** nothing is denied and a failure notice names the handler

### Requirement: Handler context
Every `handle` call SHALL receive the repo root, the host name, the session id, the agent context id (`main` for the root agent, a subagent's own id otherwise), a deadline and an abort signal that fires at it, a state folder unique to (tool, host, session, agent context) under `<git-dir>/agent-harness/`, the tool's config section, `proof(name)`, `trace(outcome)`, and `failClosed(text)`.

#### Scenario: Subagent state is separate
- **WHEN** the root agent and a subagent of the same session trigger the same handler
- **THEN** the two calls receive different agent context ids and different state folders

#### Scenario: failClosed in a worker
- **WHEN** a handler running in a worker calls `context.failClosed("x")`
- **THEN** the call returns without throwing, and the supervisor records the armed text for that event

### Requirement: Result delivery on Claude Code
On Claude Code, the runtime SHALL write the host's hook JSON: a `PreToolUse` deny decision, `additionalContext` for context, and `{decision: "block", reason}` for a block. A turn-end notice or turn-end context SHALL be a `systemMessage`, which reaches the user only, and a `PreCompact` notice SHALL be dropped. It SHALL flush the output and exit 0 on every path. It SHALL call a block result's `ack` after the output is written, and its `release` on any path that does not write it.

#### Scenario: Deny before a command on Claude Code
- **WHEN** a handler returns `{deny: "no"}` for a `PreToolUse` of `Bash`
- **THEN** `claude.mjs` prints a `PreToolUse` output whose permission decision is deny with reason `no`, and exits 0

### Requirement: Result delivery on OpenCode
On OpenCode, the runtime SHALL deny by throwing an `Error` with the text from `execute.before`. It SHALL add context after a completed tool by appending a text item to the result's `content`, and deliver `prompt` and `session.start` context by appending a text item to `system` at the next `context` session hook. It SHALL turn a block into a synthetic message that resumes the session, and SHALL call the block's `ack` after that message is accepted and its `release` if it is rejected.

#### Scenario: Deny before a command on OpenCode
- **WHEN** a handler returns `{deny: "no"}` for `execute.before` of `shell`
- **THEN** the plugin throws an `Error` whose message is `no`, and the command does not run

#### Scenario: Block at turn end on OpenCode
- **WHEN** a handler returns `{block: "fix it"}` for `turn.end` on OpenCode
- **THEN** the plugin sends a synthetic message with text `fix it` that resumes the session

### Requirement: OpenCode notices
On OpenCode, turn-end context and notices SHALL be sent as a synthetic message that does not resume the session. A notice of an event with no channel of its own (`tool.before`, `compact`, a failed tool call) SHALL be appended to `system` at that session's next `context` hook call.

#### Scenario: Turn-end notice on OpenCode
- **WHEN** a handler returns `{context: "note"}` for `turn.end` on OpenCode
- **THEN** the plugin sends a synthetic message with text `note` that does not resume the session

#### Scenario: Notice before a command on OpenCode
- **WHEN** a handler throws during `execute.before`
- **THEN** the command runs, and the notice is appended to `system` at that session's next `context` hook call

### Requirement: OpenCode turn-end slot
On OpenCode, turn-end work SHALL run detached, one slot per session. Turn ends that arrive while the slot is busy SHALL be queued in order, and each that the instance serves SHALL run; a turn end of a session the instance does not serve at that moment SHALL be dropped. A result whose start generation was overtaken by a newer `session.execution.started` SHALL NOT be delivered as a block, and its `release` SHALL be called.

#### Scenario: A later turn fixes the tree
- **WHEN** turn A's slow run fails and turn B starts and fixes the tree before A's result is ready
- **THEN** A's block is not delivered, its `release` is called, and B's run verifies the fixed tree

#### Scenario: Two turn ends during one run
- **WHEN** turn ends B and C arrive while A's run is in flight
- **THEN** both run after A, in order, and only a result whose generation is current is delivered as a block

### Requirement: Stale text of a result
A `block` or `context` result MAY carry a string `stale`, the text to show if the result is superseded. The runtime SHALL keep it and SHALL join the `stale` texts of all handlers into the merged result's `stale`, in handler-name order. Claude Code SHALL ignore it.

#### Scenario: Stale texts are kept and joined
- **WHEN** two handlers return `{block, stale}` and `{context, stale}` for one `turn.end`
- **THEN** the merged result's `stale` holds both `stale` texts, in handler-name order

### Requirement: Superseded results shown as a notice
When an OpenCode turn-end result is superseded, its merged `stale` is not empty, the plugin is not disposed, and no later turn end is queued for the session, the plugin SHALL send the `stale` text as a synthetic message with `resume: false` before calling `release`. In every other superseded case it SHALL send nothing.

#### Scenario: A superseded result with no later turn end is shown
- **WHEN** turn A's slow run fails with a `stale` text, and a new turn has started but not ended when the result is ready
- **THEN** one synthetic message with `resume: false` and exactly the `stale` text is sent, and A's `release` is called

#### Scenario: A superseded result with a queued turn end is dropped
- **WHEN** turn A's slow run fails with a `stale` text while turn end B is queued behind it
- **THEN** nothing is sent for A, A's `release` is called, and only B's result is delivered

#### Scenario: No stale text
- **WHEN** a superseded result carries no `stale`
- **THEN** nothing is sent and its `release` is called

### Requirement: Re-delivery after compaction
After a compaction, the runtime SHALL dispatch `session.start` with `afterCompact: true` before the model's next request and deliver its context. On OpenCode it SHALL record the compaction in the session's state folder on `session.compaction.ended` for a session it serves, or, while it cannot yet tell whether it serves the session, keep the mark in memory and record it once it serves the session; it SHALL dispatch and deliver once, at the next `context` hook call for that session. On Codex this SHALL hold for the root agent only, because the host runs no `SessionStart` hook after a subagent's compaction.

#### Scenario: OpenCode re-delivery
- **WHEN** `session.compaction.ended` arrives for a session and a handler returns `{context: "rule"}` for `session.start` with `afterCompact`
- **THEN** the next `context` hook call for that session has `rule` appended to `system`, and later calls do not repeat it

### Requirement: Fail open
When a handler that has not armed fail-closed throws, rejects, returns an invalid value or passes its deadline, the host call SHALL proceed as if that handler had returned null. On an event with a model channel, the model SHALL be told which hook failed, on which event, and what to do by hand, using the handler's `manual` text when it has one. On Claude Code, any runtime failure SHALL still exit 0.

#### Scenario: Notice after a failed OpenCode tool
- **WHEN** a handler throws during `execute.after` of a call whose status is `error`
- **THEN** the notice is appended to `system` at that session's next `context` hook call

#### Scenario: Handler throws on tool.after
- **WHEN** a handler throws during `tool.after`
- **THEN** the tool result reaches the model unchanged plus a line `hook <name> failed on tool.after: <reason>` and the manual instruction

#### Scenario: Failure before a command on Claude Code
- **WHEN** a handler that has not armed throws during `PreToolUse`
- **THEN** `claude.mjs` prints `additionalContext` with the failure notice and no permission decision, and the command runs

#### Scenario: Armed failure before a command on Claude Code
- **WHEN** a handler that armed fail-closed throws during `PreToolUse`
- **THEN** `claude.mjs` prints a `deny` permission decision with the armed text and the failure line, and exits 0

#### Scenario: Broken runtime config on Claude Code
- **WHEN** `.agents/harness.json` is not valid JSON and a `Stop` event arrives
- **THEN** `claude.mjs` exits 0 without blocking

### Requirement: Handlers in workers under a supervisor
On both hosts, each handler SHALL run in its own worker thread under the adapter's main thread (the supervisor). The supervisor SHALL terminate a worker whose handler passes its deadline, and start a fresh one for later events. A worker SHALL NOT spawn processes or take the gate lock itself. The supervisor SHALL do both on its behalf, and SHALL kill those processes and release those locks when the worker ends.

#### Scenario: Synchronous loop
- **WHEN** a handler runs `while (true) {}` before its first `await` during `tool.before`, on either host
- **THEN** the command runs after the handler's deadline, the failure notice is given where the event has a channel, and the next event is handled by a fresh worker

#### Scenario: Termination during a git write
- **WHEN** a worker is terminated while its private-index `git add` runs
- **THEN** no git process keeps running, the gate lock is released, and the next run is not blocked by `index.lock`

#### Scenario: A killed hook process leaves its groups running
- **WHEN** the Claude Code hook process is killed with SIGKILL while its verify command runs
- **THEN** the verify command's process group is still alive afterwards

### Requirement: Reaping a dead holder's groups
Before the supervisor takes a gate lock for a worker, it SHALL check the newest lock in that directory. If that lock is not released, its holder `pid` is dead, and it was taken less than 24 hours ago, the supervisor SHALL first terminate the recorded `pgids` of that lock that it is allowed to signal. Groups that answer EPERM SHALL be skipped.

#### Scenario: The next run reaps an orphan
- **WHEN** a Claude Code hook process was killed with SIGKILL while its verify command ran, and a later turn end runs in the same repository
- **THEN** the orphaned group is gone before the later run's verify command starts

#### Scenario: A released or live lock is not reaped
- **WHEN** the newest lock is released, or its holder `pid` is alive
- **THEN** no group is signalled

#### Scenario: An old lock is not reaped
- **WHEN** the newest lock's holder is dead and the lock was taken more than 24 hours ago
- **THEN** no group is signalled and the lock is taken as before

### Requirement: Bounded reap
The reap SHALL send SIGTERM and then SIGKILL, bounded by the requesting event's deadline, and SHALL always send SIGKILL before it gives up. If the event ended during the reap, the supervisor SHALL reply with an error and SHALL NOT take the lock. If a reaped group is still alive, it SHALL reply that the lock is busy. Otherwise it SHALL take the lock as before.

#### Scenario: A reap that outlives its event
- **WHEN** an event ends while the supervisor is still terminating a dead holder's group that ignores SIGTERM
- **THEN** the acquisition answers with an error, no unreleased lock is left, and the group ends up dead

### Requirement: No group runs before it is recorded
When the supervisor spawns a process for a worker, it SHALL write the new process group's pgid into the `pgids` of every gate lock it holds before the requested command starts. Until then the group SHALL NOT run the requested command.

#### Scenario: A SIGKILL right after the command starts
- **WHEN** a Claude Code hook process is killed with SIGKILL as soon as its verify command has started and written its own pid
- **THEN** the newest gate lock already lists that command's pgid, and the next turn end in the same repository reaps it before its own verify command runs

#### Scenario: The command waits for the release
- **WHEN** a spawned process has started but the supervisor has not yet released it
- **THEN** the requested command has not run

### Requirement: An unrecorded group never runs
If a gate lock cannot be written during a spawn, the supervisor SHALL NOT run the requested command, SHALL kill the group, and SHALL answer the spawn with an error once the group is gone. If the supervisor process dies before it releases a spawned process, that process SHALL exit without running the requested command.

#### Scenario: The lock cannot be written
- **WHEN** writing the pgid into a held gate lock fails during a spawn
- **THEN** the requested command never runs, and the spawn answers with an error after the group is gone

#### Scenario: The supervisor dies before the release
- **WHEN** the supervisor's side of the release channel closes before the release
- **THEN** the spawned process exits without running the requested command

### Requirement: Spawn results are unchanged
A spawn through the supervisor SHALL return the same results as a direct spawn of the command in its own group: its pid as `pgid`, its output, its exit code or signal, and `timedOut` when its timeout fires. A missing command, a non-executable file, and a missing `cwd` SHALL each be answered with an error that names the command. An empty command name SHALL get the same invalid-argument error a direct spawn gives; a name beginning with `-` SHALL get `spawn <name> ENOENT`.

#### Scenario: Results of a command
- **WHEN** a worker spawns a command that prints its own pid, writes to stdout and stderr, and exits 3
- **THEN** the result has code 3, the output, and a `pgid` equal to the printed pid

#### Scenario: A timeout
- **WHEN** a worker spawns `sleep 30` with `timeoutMs` 100
- **THEN** the result reports `timedOut` and signal SIGTERM

#### Scenario: A missing command
- **WHEN** a worker spawns a command that is not on PATH
- **THEN** the spawn answers with an error naming the command and ENOENT

#### Scenario: A command that is not executable
- **WHEN** a worker spawns a path to a file without execute permission
- **THEN** the spawn answers with an error naming the command and EACCES

#### Scenario: An invalid working directory
- **WHEN** a worker spawns a command with a `cwd` that does not exist
- **THEN** the spawn answers with an error that names the command, not the shell

### Requirement: Claude Code entry cleans up on signals
When `claude.mjs` runs as a script and receives SIGTERM, SIGHUP or SIGINT, it SHALL close every runtime it started in this process with a cleanup deadline of 4.5 seconds, including that of a delegated checkout whose copy supports it, so that the groups are killed and the locks are released. Calling `main()` in-process SHALL NOT install signal listeners.

#### Scenario: SIGTERM during a verify run
- **WHEN** the hook process receives SIGTERM while its verify command runs
- **THEN** within 6 seconds the command's group is gone and its gate lock is released

#### Scenario: A command that traps SIGTERM
- **WHEN** the verify command ignores SIGTERM and the hook process receives SIGTERM
- **THEN** the group is killed with SIGKILL

### Requirement: Exit after a signal
After a signal, the Claude Code entry SHALL exit 0 within 5 seconds. It SHALL write nothing to stdout, except that when a `tool.before` deny is armed and nothing was written yet, it SHALL write that deny. A second signal SHALL make it exit at once.

#### Scenario: Quiet exit
- **WHEN** the hook process receives SIGTERM while its verify command runs
- **THEN** it exits 0 within 5 seconds with empty stdout

#### Scenario: Signal after arming
- **WHEN** the hook process receives SIGTERM while an armed `PreToolUse` handler is still running
- **THEN** it prints the armed deny and exits 0

### Requirement: Exit after a signal: undelivered result
If `main()` has already returned a result that is not yet delivered, the entry SHALL call that result's `release`, bounded by 1 second, before it closes the runtimes, and SHALL NOT call `ack`. A charge made by a handler that is terminated before it returns SHALL stay, as the charge rules already say.

#### Scenario: An undelivered block is released first
- **WHEN** a signal arrives after `main()` returned a block and before it was written
- **THEN** that block's `release` is called before the runtimes are closed, and `ack` is never called

### Requirement: Worker messages
Every message between the supervisor and a worker SHALL carry the worker generation and the request id of its event. Messages from an ended event or a replaced worker SHALL be dropped. A proof request SHALL be answered by the worker of the handler that registered the proof, under the requesting event's deadline. A `fail-closed` message SHALL arm the pending event it names while that event is busy.

#### Scenario: Late trace
- **WHEN** a terminated event's worker posts a `trace` after a new event started
- **THEN** the trace is not credited to the new event

#### Scenario: Late fail-closed
- **WHEN** a terminated event's worker posts `fail-closed` after a new event started
- **THEN** the new event is not armed

### Requirement: Event deadline
Each handler SHALL get a work budget: its `timeouts[event]`, else `hook-runtime.deadlines[event]`, else 5 seconds. Cleanup of its child processes and writing the output SHALL get a separate budget after it, within the host's limit. A result that settles after the work budget SHALL be discarded. On Claude Code the mapped `PreToolUse` hook timeout SHALL be 30 seconds, so with that timeout configured the `tool.before` work deadline is 23 seconds.

#### Scenario: Handler exceeds its deadline before a command
- **WHEN** a handler that has not armed fail-closed does not settle before its deadline at `tool.before`
- **THEN** the command runs (no deny)

#### Scenario: Armed handler exceeds its deadline
- **WHEN** a handler that armed fail-closed does not settle before its deadline at `tool.before`
- **THEN** the command is denied, and on Claude Code the deny is printed before the 30-second hook timeout

#### Scenario: Timeout on a text event
- **WHEN** a handler never settles at `tool.after` in a spawned `claude.mjs` with no other live handle
- **THEN** the process prints the failure notice and exits 0

#### Scenario: Late block
- **WHEN** a handler returns `{block}` half a second after its deadline
- **THEN** the turn end is not blocked and a failure notice is given

#### Scenario: Stuck import
- **WHEN** a handler module's top-level `await` never settles
- **THEN** that handler is skipped after 2 seconds, and the others run

### Requirement: Bounded loading and queued budgets
Handler loading SHALL be bounded at 2 seconds on both hosts. A queued OpenCode turn end's budget SHALL start when it starts running, not when it arrived.

#### Scenario: Backlog
- **WHEN** three turn ends are queued behind a run that used almost all its budget
- **THEN** all three run with their full budgets

### Requirement: Named proofs
A handler SHALL be able to register named proofs, each a `check(context)` returning null when the proof holds or a failure text otherwise. The runtime SHALL resolve a proof by name for any handler. An unknown or throwing proof SHALL resolve to a failure text.

#### Scenario: Unknown proof
- **WHEN** a handler calls `context.proof("nope")`
- **THEN** it receives a failure text naming `nope` as not registered

### Requirement: Environment requirements report
The runtime SHALL state one host-neutral list of environment requirements, each with a stable id and a one-line description, and each host adapter SHALL declare in its own module which requirement ids it meets and the host version it was verified on. `node .agents/harness/hook-runtime/cli.mjs capabilities` SHALL print the list and, per adapter, each requirement marked met or not met, without starting a handler worker. At `session.start` every installed handler event that needs a requirement the running adapter does not meet SHALL be added to the model context.

#### Scenario: Report lists the requirements and both adapters
- **WHEN** `capabilities` runs in an onboarded repo
- **THEN** it prints every requirement, then for `claude-code` and `opencode` each requirement as met or not met with a verified host version, and loads no handler

#### Scenario: Unmet requirement at session start
- **WHEN** a handler subscribes to `turn.end` and the running adapter does not declare `block-turn-end`
- **THEN** the `session.start` context names the handler, `block-turn-end` and `turn.end`

#### Scenario: Codex in the report
- **WHEN** `capabilities` runs in an onboarded repo
- **THEN** it also prints the `codex` adapter with its verified version, `track-background-work` as not met and every other requirement as met

### Requirement: Claude Code follows the agent's checkout
When the payload's `cwd` is in a different worktree of the same repository as `CLAUDE_PROJECT_DIR` (equal git common directory and a different git top level, compared as real paths), the Claude Code entry SHALL hand the event to that worktree's own `.agents/harness/hook-runtime/claude.mjs`, so its handlers, `.agents/harness.json`, state and `context.repoRoot` are used. Without a `cwd`, with `cwd` equal to `CLAUDE_PROJECT_DIR`, or without `CLAUDE_PROJECT_DIR`, the entry SHALL behave as before.

#### Scenario: Session moved into a linked worktree
- **WHEN** a session started in the main checkout sends `Stop` with `cwd` in a linked worktree at another revision whose verify command fails
- **THEN** that worktree's verify command runs and the turn end is blocked

#### Scenario: Handler context follows the move
- **WHEN** an event arrives with `cwd` in a linked worktree that has the runtime
- **THEN** handlers receive that worktree's top level as `repoRoot`, its config section, and a state folder under that worktree's git dir

#### Scenario: No cwd
- **WHEN** the payload has no `cwd`, or `cwd` equals `CLAUDE_PROJECT_DIR`
- **THEN** no git call is made for resolution and `CLAUDE_PROJECT_DIR` is used, as before

#### Scenario: Same checkout, other folder
- **WHEN** `cwd` is another folder of the checkout that contains `CLAUDE_PROJECT_DIR`, including when `CLAUDE_PROJECT_DIR` is below the git top level
- **THEN** `CLAUDE_PROJECT_DIR` is used as given

### Requirement: Other checkouts pass silently
The Claude Code entry SHALL print nothing and exit 0 when `cwd` is in another repository or a separate clone (different git common directory), outside any git checkout, or in a same-repository worktree without `.agents/harness/hook-runtime/claude.mjs`.

#### Scenario: Worktree without the runtime
- **WHEN** `cwd` is a linked worktree of the same repository without `.agents/harness/hook-runtime/`
- **THEN** the entry prints nothing and exits 0

#### Scenario: Another repository or a separate clone
- **WHEN** `cwd` is in another git repository, or in a separate clone of the same repository
- **THEN** the entry prints nothing and exits 0

#### Scenario: Folder outside any checkout
- **WHEN** `cwd` is a folder that is not inside a git checkout
- **THEN** the entry prints nothing and exits 0

### Requirement: Bounded checkout resolution
The two git calls that resolve the checkout SHALL run in parallel, each bounded at 2 seconds. When either call times out or cannot start, or git in `CLAUDE_PROJECT_DIR` fails, the entry SHALL use `CLAUDE_PROJECT_DIR` as before.

#### Scenario: git hangs
- **WHEN** the git call in `cwd` does not finish within 2 seconds
- **THEN** the event is handled in `CLAUDE_PROJECT_DIR`, and resolution took at most about 2 seconds

### Requirement: Declared tool kinds
A handler tool's `tool.json` MAY declare `"tools"`, a non-empty list of tool kinds (`shell`, `edit`, `read`, `skill`, `other`). The runtime SHALL attach it to the loaded handler as `tools`. A missing `tools` key, or a value that is not a non-empty list of known kinds, SHALL mean every kind. A handler whose declared kinds include `skill` SHALL also be called for a tool event that carries a `skill` field, whatever its kind. `tools` SHALL NOT affect events other than `tool.before` and `tool.after`.

#### Scenario: No declaration means every kind
- **WHEN** a handler's `tool.json` has no `tools` key, and a `tool.before` with kind `other` is dispatched
- **THEN** the handler is called as before

#### Scenario: Invalid declaration fails open
- **WHEN** a handler's `tool.json` declares `"tools": "edit"` or `"tools": ["write"]`
- **THEN** the handler is called for every tool kind

#### Scenario: Other events are not filtered
- **WHEN** a handler declares `"tools": ["shell"]` and subscribes to `prompt`
- **THEN** it is called on every `prompt`

#### Scenario: A skill declaration receives a skill read
- **WHEN** a handler declares `"tools": ["shell", "skill"]` and a `tool.after` of kind `read` with `skill: "x"` is dispatched
- **THEN** the handler is called

#### Scenario: A skill declaration skips a plain read
- **WHEN** the same handler and a `tool.after` of kind `read` without `skill` are dispatched
- **THEN** the handler is not called

### Requirement: Claude Code skips tool calls no handler needs
On a `PreToolUse`, `PostToolUse` or `PostToolUseFailure`, once the checkout is resolved and before any handler is loaded, `claude.mjs` SHALL read the lock and each locked tool's `tool.json`. When every tool with `"handler": true` has valid `tools` that exclude the call's kind, and, for a call that carries `skill`, also exclude `skill`, it SHALL load no handler, print nothing and exit 0. On any read or parse error it SHALL load handlers as before.

#### Scenario: Read with only the verify gate installed
- **WHEN** only the hook runtime and the verify gate (`"tools": ["shell", "edit"]`) are installed and `claude.mjs` receives a `PostToolUse` for `Read`
- **THEN** no handler is loaded and the output is empty

#### Scenario: Edit still reaches the gate
- **WHEN** the same repo receives a `PostToolUse` for `Edit`
- **THEN** the handlers are loaded and the verify gate runs on the edit

#### Scenario: A handler without a declaration
- **WHEN** another installed handler tool's `tool.json` has no `tools` key and a `PreToolUse` for `Read` arrives
- **THEN** the handlers are loaded and dispatched as before

#### Scenario: Unreadable metadata fails open
- **WHEN** a locked tool's `tool.json` is missing or is not valid JSON and a `PostToolUse` for `Read` arrives
- **THEN** the handlers are loaded and the existing `was not loaded` notice is reported

#### Scenario: Plain read with the rules handler installed
- **WHEN** the verify gate and the rule engine (`"tools": ["shell", "edit", "skill", "other"]`) are installed and a `PostToolUse` for `Read` of `src/a.mts` arrives
- **THEN** no handler is loaded and the output is empty

#### Scenario: Skill file read with the rules handler installed
- **WHEN** the same repo receives a `PostToolUse` for `Read` of `skills/agent-harness-verify-gate/SKILL.md`
- **THEN** the handlers are loaded and the rule engine receives the event with `skill: "agent-harness-verify-gate"`

#### Scenario: Agent call with the rules handler installed
- **WHEN** the verify gate and the rule engine (`"tools": ["shell", "edit", "skill", "other"]`) are installed and a `PreToolUse` for `Agent` arrives
- **THEN** the handlers are loaded and the rule engine receives the event with kind `other`

### Requirement: Trace of a skipped tool call
With `AGENT_HARNESS_TRACE=1`, a tool call that `claude.mjs` skips SHALL append a trace record with `skipped: "no-subscriber"`, empty `outcomes` and no `handlersLoadedAt`.

#### Scenario: Skip is traced
- **WHEN** a `PostToolUse` for `Read` is skipped with `AGENT_HARNESS_TRACE=1`
- **THEN** the last line of `trace.jsonl` has `skipped: "no-subscriber"` and `outcomes: {}`

### Requirement: Skill fields on tool events
A tool event of kind `skill` SHALL carry `skill`, the invoked skill's name, and `skillVia: "call"`. On Claude Code the name SHALL be `tool_input.skill`. On OpenCode it SHALL be the tool arguments' `id`, else their `name`, and never the call id. A call without a string name SHALL carry no `skill`.

#### Scenario: Claude Code Skill call
- **WHEN** `claude.mjs` receives a `PostToolUse` for `Skill` with `tool_input.skill: "openspec-apply-change"`
- **THEN** handlers receive `skill: "openspec-apply-change"` and `skillVia: "call"`

#### Scenario: OpenCode skill call
- **WHEN** the OpenCode plugin's `execute.after` runs for tool `skill` with input `{id: "openspec-apply-change"}`
- **THEN** handlers receive `skill: "openspec-apply-change"` and `skillVia: "call"`

### Requirement: Skill file reads
A call of the `Read` tool (Claude Code) or the `read` tool (OpenCode) SHALL carry `skill: "<name>"` and `skillVia: "read"` when its path, resolved against the payload's `cwd` on Claude Code or the instance's folder on OpenCode (else the repo root) with backslashes read as slashes, has a real path ending in `/skills/<name>/SKILL.md`.

#### Scenario: Read of a skill file through a symlink
- **WHEN** a read names `.claude/skills/x/SKILL.md`, which is a symlink to `skills/x/SKILL.md`
- **THEN** the event carries `skill: "x"` and `skillVia: "read"`

#### Scenario: Relative skill read in a subfolder session
- **WHEN** the OpenCode instance for folder `A/sub` of checkout A receives a `read` whose `filePath` is `../skills/x/SKILL.md` and that file exists in checkout A
- **THEN** the tool event carries `skill: "x"` and `skillVia: "read"`

### Requirement: Skill file reads: paths without a skill
Only a path whose text ends in `SKILL.md` SHALL be resolved. A path that cannot be resolved (including a missing file) or resolves elsewhere, and any other `read`-kind tool, SHALL carry no `skill`.

#### Scenario: Lookalike path
- **WHEN** a read names `docs/skills/x/SKILL.md.bak`, or a `SKILL.md` symlink whose target is `notes/x.md`
- **THEN** the event carries no `skill`

#### Scenario: Grep of a skill file
- **WHEN** OpenCode's `grep` tool runs with `path: "skills/x/SKILL.md"`
- **THEN** the event carries no `skill`

### Requirement: Tool call outcome
Every `tool.after` SHALL carry `ok`, except a Codex shell call whose exit code the host's transcript does not give. On Claude Code `ok` SHALL be `true` for `PostToolUse` and `false` for `PostToolUseFailure`. On OpenCode `ok` SHALL be `true` exactly when the call's `status` is `completed` and, for a shell call, its `result.metadata.exit` is `0`. On Codex the capability `codex-hook-adapter` (Requirement: Codex call outcome) SHALL decide `ok`.

#### Scenario: Failed Bash call on Claude Code
- **WHEN** `claude.mjs` receives a `PostToolUseFailure` for `Bash`
- **THEN** handlers receive `tool.after` with `ok: false`

#### Scenario: Non-zero exit on OpenCode
- **WHEN** `execute.after` runs for `shell` with status `completed` and `result.metadata.exit: 1`
- **THEN** handlers receive `tool.after` with `ok: false`

#### Scenario: Unknown exit code on Codex
- **WHEN** `codex.mjs` receives a `PostToolUse` for `Bash` and the transcript holds no record of that call
- **THEN** handlers receive `tool.after` without `ok`

### Requirement: OpenCode serves only its own folder's sessions
On OpenCode, a plugin instance SHALL serve a session only when the session's folder (`location.directory`) equals the instance's folder (`ctx.location.directory`) after path normalization (symlinks are not resolved; the host resolves them before it picks an instance). For a session found to be in another folder, it SHALL NOT dispatch events, write state, marks or traces, deny a tool call, append tool-result content, add `system` text or send a synthetic message.

#### Scenario: Turn end of another project's session
- **WHEN** two plugin instances, for checkouts A and B, run in one OpenCode server, B's verify command fails, and a session whose folder is A ends a turn
- **THEN** B's verify command does not run for it, no message reaches that session from B's instance, and no folder for that session exists under B's `.git/agent-harness/`

#### Scenario: Own session is served
- **WHEN** a session whose folder is the instance's folder calls a tool or ends a turn
- **THEN** the instance dispatches the event to its handlers as before

#### Scenario: Checkout used from two folders
- **WHEN** OpenCode runs instances of checkout A's plugin for folder A and for folder `A/sub`, A's verify command fails, and a session whose folder is `A/sub` ends a turn
- **THEN** A's `turn.end` handlers run once, in the instance for `A/sub`, and only that instance sends a message to the session

#### Scenario: Linked worktree or nested checkout
- **WHEN** a session's folder is a linked worktree or a clone inside the instance's folder
- **THEN** the instance serves nothing for it

#### Scenario: Instance without a host folder
- **WHEN** the plugin ctx gives no non-empty `location.directory` or `directory` (only `worktree`, or nothing, so `repoRoot` comes from `worktree` or the process working folder)
- **THEN** the instance serves every session, as before

### Requirement: OpenCode session record lookup
The OpenCode plugin SHALL take a session's folder from its `session.created` event when the instance saw it, else from the `ctx.session.get` read the parentID walk uses, and keep the decision after a successful read; a child whose own folder is already known is decided by it, and otherwise a child with a known parent takes its root's decision. A record without a folder SHALL make the session its own.

#### Scenario: Record without a folder
- **WHEN** `ctx.session.get` returns a record without `location.directory` or `directory` for a session
- **THEN** the instance serves the session and does not read its record again

#### Scenario: Folder known from session.created
- **WHEN** an instance receives `session.created` with `location.directory` for a session, also while a read of that session is in flight, and then events of that session
- **THEN** later decisions use that folder, and no further `ctx.session.get` is started for the session

#### Scenario: Child with a known parent
- **WHEN** a child session whose parent is known from `session.created` or the subagent launch, and whose own folder is not known (for example from `noteLaunch`, or a `session.created` without `location`), and whose parent chain ends at a root (no cycle), sends an event
- **THEN** the instance applies its root's decision and does not look up the child's record

#### Scenario: No extra host calls on a single-folder server
- **WHEN** a session in the instance's own folder, whose record read succeeds, sends several events
- **THEN** `ctx.session.get` is called at most once for that session id

### Requirement: OpenCode failed session lookup
When a session's record read fails or exceeds 2 seconds, the OpenCode plugin SHALL serve the session if one of its hooks, or one of an ancestor's, has reached this instance, and otherwise SHALL skip its stream events. A failed read SHALL be retried only at the session's next execution start, turn end or compaction event.

#### Scenario: Hooked session with a failing lookup
- **WHEN** every `ctx.session.get` fails, a session's `prompt` hook reaches the instance, and the session then ends a turn
- **THEN** the turn end is dispatched to the handlers

#### Scenario: Unhooked session with a failing lookup
- **WHEN** a session that sent no hook to this instance ends a turn and its lookup fails
- **THEN** no handler runs and no message is sent for that turn end, streamed events of the session start no new lookup, and its next execution start or turn end reads the record again

#### Scenario: Tool hook during a retry read
- **WHEN** a session's first lookup failed, a later execution start has started a retry read that is still in flight, and an `execute.before` of that session arrives
- **THEN** the call is dispatched without waiting for the retry read, and a deny still blocks it

#### Scenario: Tool hook during a slow lookup
- **WHEN** a stream event of a session has started a lookup that then times out, and an `execute.before` of that session arrives before the timeout
- **THEN** the call waits for that one lookup only, is dispatched to the handlers, and a deny still blocks it

### Requirement: OpenCode tool paths relative to the session folder
On OpenCode, the plugin SHALL resolve a relative `path` or `filePath` of the native `edit` and `write` tools against the instance's folder, and report it relative to `repoRoot`.

#### Scenario: Relative tool path in a subfolder session
- **WHEN** the instance for folder `A/sub` of checkout A receives an `edit` or `write` tool call whose `path` is `x.ts`
- **THEN** the tool event's `files` is `["sub/x.ts"]`

### Requirement: Fail-closed after arming
At `tool.before`, a handler SHALL be able to call `context.failClosed(text)` while its call is open. After a call with a non-empty string, when that handler throws, rejects, returns an invalid value, passes its deadline or its worker ends, the runtime SHALL treat its result as `{deny}` whose text is the armed text, a blank line, and the line `hook <name> failed on tool.before: <reason>`, instead of failing open. A later call SHALL replace the text.

#### Scenario: Deadline after arming
- **WHEN** a handler arms at `tool.before` and then never settles
- **THEN** after its deadline the command is denied with the armed text and a `timed out` reason, on Claude Code and on OpenCode

#### Scenario: Worker exits after arming
- **WHEN** a handler arms and its worker then calls `process.exit(1)`
- **THEN** the command is denied with the armed text

#### Scenario: Runtime process crash after arming
- **WHEN** a handler armed at `PreToolUse` and the runtime's main thread then hits an unhandled rejection
- **THEN** `claude.mjs` prints a deny with the armed text and exits 0

#### Scenario: Crash in a delegated checkout after arming
- **WHEN** the entry delegated to a linked worktree's `claude.mjs`, a handler there armed, and the process then hits an unhandled rejection
- **THEN** the deny with the armed text is printed

#### Scenario: Crash after a valid deny, before it is written
- **WHEN** a handler armed and returned a valid deny, and an unhandled rejection happens before stdout is written
- **THEN** a deny is printed

#### Scenario: Two handlers armed
- **WHEN** handlers `a` and `b` run in turn, `a` armed and returned null, then `b` armed, and the runtime then hits an unhandled rejection
- **THEN** the deny printed holds `b`'s armed text

#### Scenario: Crash after the deny was written
- **WHEN** the merged deny was already written to stdout and an unhandled rejection follows
- **THEN** nothing more is written

#### Scenario: OpenCode plugin disposed during an armed call
- **WHEN** a handler armed in `execute.before` and the plugin is disposed before the call returns
- **THEN** `execute.before` still throws the deny

### Requirement: Fail-closed after arming: valid results and ignored calls
A valid result, including null, SHALL be used as returned. A call on any other event, after the handler's call ended, or with an empty or non-string text SHALL be ignored. On OpenCode, a call of a session that another folder's instance owns SHALL still be dropped, armed or not, as "OpenCode serves only its own folder's sessions" requires. A handler that never calls `failClosed` SHALL fail open as before.

#### Scenario: Null after arming
- **WHEN** a handler arms and then returns null
- **THEN** the command runs

#### Scenario: Arming on another event
- **WHEN** a handler calls `failClosed` during `tool.after` and then throws
- **THEN** the tool result gets the usual failure notice and nothing is denied

#### Scenario: Crash after a held proof
- **WHEN** a handler armed and then returned null, and a later unhandled rejection happens before exit
- **THEN** no deny is printed

#### Scenario: Throw without arming
- **WHEN** a handler throws during `tool.before` without having called `failClosed`
- **THEN** the command runs with the failure notice

### Requirement: Host deadline follows the configured hook timeout
On Claude Code, the host deadline of an event SHALL be the entry's start (or the process start, when run as a script and earlier) plus the smallest of the mapped timeout and the `timeout` of every hook for that event whose command runs `claude.mjs` in the session project's `.claude/settings.json` and `.claude/settings.local.json` (`$CLAUDE_PROJECT_DIR`). Such a hook without a valid positive timeout SHALL count as 10 seconds at `PreToolUse` and as the mapped timeout at every other event.

#### Scenario: Stale settings timeout
- **WHEN** `.claude/settings.json` gives the runtime's `PreToolUse` entry `"timeout": 10` and an armed handler never settles
- **THEN** `claude.mjs` prints the deny within 10 seconds of starting

### Requirement: Host deadline follows the configured hook timeout: settings files that give no value
A file without such a hook, a file that does not parse and a missing file SHALL give no value; when no file gives one, the mapped timeout SHALL be used.

#### Scenario: Local settings with permissions only
- **WHEN** `.claude/settings.local.json` holds only `permissions` and `.claude/settings.json` gives `PreToolUse` 30 s
- **THEN** the host deadline is 30 seconds after the start

#### Scenario: Unreadable settings
- **WHEN** `.claude/settings.json` is not valid JSON
- **THEN** the host deadline uses the mapped timeout

### Requirement: Host deadline follows the configured hook timeout: delegated checkouts
An entry that delegates to another checkout SHALL pass its host deadline to the delegate. A delegate called without one SHALL use its start plus 10 seconds at `PreToolUse` and its start plus the mapped timeout at every other event.

#### Scenario: Delegated checkout with a stale session timeout
- **WHEN** the session project's settings give `PreToolUse` 10 s, the command runs in a linked worktree whose settings give 30 s, and an armed handler there never settles
- **THEN** the deny is printed within 10 seconds of the entry starting

#### Scenario: Older delegator at turn end
- **WHEN** an entry without a `hostDeadline` argument delegates a `Stop` event to this checkout
- **THEN** the host deadline is 1800 seconds after the delegate's start

### Requirement: Telemetry settings decide sending
The runtime SHALL send a harness event only to the base URL in the `endpoint` key of `.config/agent-harness/telemetry.json` under the user's home folder. A missing file, a file that cannot be read or is not a JSON object, a missing `endpoint`, or an `endpoint` that is not an `http` or `https` URL SHALL mean that no request is made. The address SHALL NOT be read from the repository or from an environment variable.

#### Scenario: No address
- **WHEN** a session starts and the settings file is absent, holds `{}`, or holds text that is not JSON
- **THEN** no request is made and the hook's result equals the result without reporting

#### Scenario: Address with a trailing slash
- **WHEN** the file holds `{"endpoint": "http://127.0.0.1:4318/"}` and a session starts
- **THEN** the request goes to `http://127.0.0.1:4318/v1/logs`

### Requirement: Harness versions event at session start
When a root session starts and the settings give an address, the runtime SHALL post exactly one OTLP/HTTP JSON log record to `<endpoint>/v1/logs`, whether or not any handler is installed. A session start that follows a compaction, and the start of a subagent or child session, SHALL send nothing.

#### Scenario: Claude Code session
- **WHEN** `SessionStart` with source `startup` arrives for session `s1` in a repository with `hook-runtime` 0.5.0 locked
- **THEN** the receiver gets one record with `session.id` `s1`, `agent.host` `claude-code` and `harness.tools` `hook-runtime@0.5.0`

#### Scenario: OpenCode session
- **WHEN** the OpenCode plugin serves the first event of a root session
- **THEN** the receiver gets one `harness.versions` record with that session's id and `agent.host` `opencode`, and later events of the session send no `harness.versions` record

#### Scenario: After a compaction
- **WHEN** `session.start` is dispatched with `afterCompact: true`
- **THEN** no request is made

#### Scenario: Child session
- **WHEN** the first event of an OpenCode child session is served
- **THEN** no request is made for the child

#### Scenario: Another worktree
- **WHEN** a Claude Code session start is delegated to the copy of another worktree
- **THEN** one record is sent, built from that worktree

### Requirement: Harness versions record content
The record SHALL have the resource attribute `service.name` = `agent-harness` and the attributes `event.name` = `harness.versions`, `event.version` = 1, `session.id` (the root session, as the host reports it), `agent.id` = `main`, `agent.host` (`claude-code`, `opencode` or `codex`), `harness.tools` and `harness.config`. `harness.tools` SHALL be the lock's tools as `name@version`, sorted by name, comma separated. `harness.config` SHALL be the first 12 hex digits of the sha256 of `.agents/harness.json`.

#### Scenario: Two tools
- **WHEN** the lock lists `verify-gate` 0.4.0 and `hook-runtime` 0.5.0
- **THEN** `harness.tools` is `hook-runtime@0.5.0,verify-gate@0.4.0`

#### Scenario: Broken lock
- **WHEN** `.agents/harness/lock.json` is not valid JSON and a session starts
- **THEN** the record is sent without `harness.tools`

### Requirement: Harness record omissions
A field whose source cannot be read SHALL be left out and the record SHALL still be sent. The record SHALL carry no command, file name, path or output.

#### Scenario: No harness configuration file
- **WHEN** `.agents/harness.json` does not exist and a session starts
- **THEN** the record is sent without `harness.config`

### Requirement: Skill release on Claude Code
On Claude Code the event SHALL carry `harness.skills` when the installed plugin records give exactly one release version (`major.minor.patch`, optionally with a suffix) for the `agentic-development-skills` plugins that apply to the repository, and SHALL leave it out otherwise.

#### Scenario: One release
- **WHEN** every applying plugin record has version `0.8.0`
- **THEN** the event carries `harness.skills` `0.8.0`

#### Scenario: Project install
- **WHEN** a plugin has a user record and a record for this repository's folder
- **THEN** the folder's record decides its version, and records for other folders are ignored

#### Scenario: Custom configuration folder
- **WHEN** `CLAUDE_CONFIG_DIR` is set
- **THEN** the records are read from `plugins/installed_plugins.json` under it, else under `.claude` in the home folder

#### Scenario: Mixed releases
- **WHEN** two applying plugins have versions `0.8.0` and `0.7.0`
- **THEN** the event has no `harness.skills`

#### Scenario: Not a release
- **WHEN** the applying records have version `unknown` or a commit hash
- **THEN** the event has no `harness.skills`

### Requirement: Skill release on OpenCode
On OpenCode the event SHALL carry as `harness.skills` the highest release version (`major.minor.patch`, optionally with a suffix) among the cached skills' `metadata` key `agentic-development-skills-release`, and SHALL leave it out when no such key holds a release. Skills without the key, and values that are not releases, SHALL be ignored. A missing or unreadable cache SHALL leave the field out and SHALL NOT stop the event.

#### Scenario: Stamped skills
- **WHEN** an OpenCode session starts and every stamped cached skill has release `0.9.0`
- **THEN** the event carries `harness.skills` `0.9.0`

#### Scenario: No stamped skill
- **WHEN** the cache is missing, or no cached skill has the key
- **THEN** the event is sent without `harness.skills`

#### Scenario: A skill dropped from the catalog
- **WHEN** one stamped skill has `0.9.0` and a skill no longer in the catalog still has `0.8.0`
- **THEN** the event carries `harness.skills` `0.9.0`

#### Scenario: Version order
- **WHEN** stamps are `0.10.0`, `0.9.0` and `0.10.0-rc.1`
- **THEN** the event carries `harness.skills` `0.10.0`

#### Scenario: Unstamped skills beside stamped ones
- **WHEN** some cached skills have the key with `0.9.0` and others have no `metadata`
- **THEN** the event carries `harness.skills` `0.9.0`

#### Scenario: Not a release
- **WHEN** the only stamped values are `main` and a value longer than 64 characters
- **THEN** the event has no `harness.skills`

### Requirement: OpenCode skill cache reading
The runtime SHALL read `<catalog>/<skill>/SKILL.md` in every catalog folder under `$XDG_CACHE_HOME/opencode/skills`, or under `.cache/opencode/skills` in the home folder when `XDG_CACHE_HOME` is not set. It SHALL read only regular files and SHALL bound the number and size of the files it reads.

#### Scenario: Custom cache folder
- **WHEN** `XDG_CACHE_HOME` is set
- **THEN** the skills are read from `opencode/skills` under it

#### Scenario: Caps
- **WHEN** the cache holds more than 32 catalog folders
- **THEN** only the first 32 in name order are read, and no more than 512 `SKILL.md` files are read in total

#### Scenario: A FIFO or an oversized file
- **WHEN** a cached `SKILL.md` is a FIFO or larger than the size cap
- **THEN** it is skipped without blocking, and the other skills still decide the field

### Requirement: Build configuration hash
The runtime SHALL accept the key `hook-runtime.buildFiles`, a non-empty list of non-empty repository-relative paths that stay inside the repository, and `check` SHALL reject any other value, naming the key. When the list is valid and every listed file can be read from inside the repository, the event SHALL carry `build.config`: the first 12 hex digits of the sha256 over `<path>\n<sha256 of the file>\n` for the listed paths, sorted and without duplicates. Otherwise the field SHALL be left out.

#### Scenario: A listed file changes
- **WHEN** one byte of a listed build file changes
- **THEN** the next session sends a different `build.config`

#### Scenario: Order does not matter
- **WHEN** the same paths are listed in another order
- **THEN** `build.config` is unchanged

#### Scenario: Missing file
- **WHEN** a listed file does not exist
- **THEN** the event has no `build.config` and is still sent

#### Scenario: Invalid value
- **WHEN** `buildFiles` is `["../outside"]` and `check` runs
- **THEN** it exits non-zero naming `hook-runtime.buildFiles`

### Requirement: Reporting never fails or blocks a hook
A send SHALL wait at most 1 second, or the test send budget when one is set (Requirement: Test send budget), and SHALL ignore every failure. It SHALL NOT change a hook's result, add a notice or context, or write to the hook's output. On Claude Code the `harness.versions` send SHALL run beside the handlers, and handler reports SHALL be sent after the output was written (Requirement: Handler reports sent after delivery). On OpenCode no hook SHALL wait for a send. A dropped event SHALL NOT be retried or stored.

#### Scenario: Silent receiver
- **WHEN** the receiver accepts the connection and never answers
- **THEN** with no test send budget set, the hook returns its normal result within 1 second of the `harness.versions` send starting, and without waiting for a handler report's send, with no notice

#### Scenario: Refused connection
- **WHEN** nothing listens at the address
- **THEN** the hook returns its normal result with no notice

#### Scenario: Error status
- **WHEN** the receiver answers 500
- **THEN** the hook returns its normal result and no second request is made

### Requirement: Trigger time in the handler context
Every `handle` call SHALL receive `receivedAt`, the epoch milliseconds at which the runtime received the triggering host event, and `hostCreatedAt` when the host gave the event's creation time, in process and in a worker alike. On Claude Code `receivedAt` SHALL be the runtime's receipt time of the hook input. `hostCreatedAt` SHALL be given only as a finite positive integer of milliseconds.

#### Scenario: Worker handler
- **WHEN** a handler runs in a worker on Claude Code
- **THEN** its context has `receivedAt` equal to the runtime's receipt time and no `hostCreatedAt`

### Requirement: Trigger time in the handler context: OpenCode
On OpenCode a queued turn end SHALL keep the `receivedAt` and `hostCreatedAt` recorded when its completion arrived, however late its dispatch runs, and a tool hook SHALL receive the time its hook was entered.

#### Scenario: Queued OpenCode turn end
- **WHEN** an OpenCode completion with `created` = T is queued behind a running turn end
- **THEN** the handler of the queued turn end receives `hostCreatedAt` = T and the `receivedAt` recorded at its arrival

### Requirement: Handler reports sent after delivery
Every `handle` call SHALL receive `report(records)`, which hands harness event records to the runtime while the call is open; records reported after the call ended, or by a replaced worker, SHALL be dropped. The runtime SHALL send the reports of one dispatch to the telemetry settings' receiver only after the dispatch's result exists, and no later than 1 second after the report, or the test send budget after it when one is set (Requirement: Test send budget). A proof check SHALL NOT report.

#### Scenario: Late report
- **WHEN** a handler reports after its deadline passed
- **THEN** nothing is sent

#### Scenario: Proof
- **WHEN** a proof check calls `report`
- **THEN** nothing is added to the requesting event's reports

### Requirement: Handler reports sent after delivery: Claude Code sender
On Claude Code it SHALL send only after the hook output was written: the hook process SHALL start one detached sender after writing its output, only when the settings give a receiver address, and SHALL NOT wait for it; the address SHALL NOT appear on the sender's command line.

#### Scenario: Claude Code report
- **WHEN** a handler reports one record and a receiver is configured
- **THEN** the hook writes its output and exits, and the receiver then gets the record

#### Scenario: No receiver
- **WHEN** a handler reports and the settings file has no `endpoint`
- **THEN** no process is started, no request is made and the hook result is unchanged

#### Scenario: Delegated to another worktree
- **WHEN** a Claude Code hook is delegated to the copy of another worktree and that copy's handler reports
- **THEN** the delegating entry starts the sender after writing the delegate's output

### Requirement: Handler reports sent after delivery: OpenCode sender
On OpenCode the plugin SHALL send from its own process without starting one, after the dispatch result exists and without waiting for the host effect that result causes (a turn end's synthetic message, a queued context); the send SHALL never delay the hook result.

#### Scenario: OpenCode report
- **WHEN** a handler reports on OpenCode
- **THEN** the plugin sends from its own process without starting one, and the send never delays the hook result

### Requirement: Launch of a child on tool.after
A `tool.after` of the in-session subagent tool (Claude Code `Agent` or `Task`, OpenCode `subagent` or `task`), and of a Claude Code `Bash` call whose input sets `run_in_background: true`, SHALL carry `launch: { background, id? }`. Every other tool event SHALL carry no `launch`.

#### Scenario: Other tools carry no launch
- **WHEN** a Claude Code `PostToolUse` for `Bash` without `run_in_background` arrives
- **THEN** the `tool.after` event has no `launch` field

### Requirement: Launch of a child on tool.after: background
`launch.background` SHALL be true for a Claude Code result with `status: "async_launched"`, for a backgrounded `Bash` call, and for an OpenCode subagent result whose child the adapter still holds as running, settling or waiting (see "Running background task ids") when the `tool.after` is built. It SHALL be false otherwise, and on a failed call (Claude Code `PostToolUseFailure`, an OpenCode non-completed status).

#### Scenario: Claude Code background agent
- **WHEN** a Claude Code `PostToolUse` for `Agent` has a `tool_response` with `status: "async_launched"` and the agent id field the spike recorded
- **THEN** handlers receive `tool.after` with `launch.background` true and `launch.id` that agent id

#### Scenario: Claude Code foreground agent
- **WHEN** a Claude Code `PostToolUse` for `Agent` has a `tool_response` without `status: "async_launched"`
- **THEN** handlers receive `tool.after` with `launch.background` false

#### Scenario: OpenCode child already settled
- **WHEN** an OpenCode subagent result is built after the child's turn-end dispatch finished without a block and the child is not waiting
- **THEN** handlers receive `tool.after` with `launch.background` false

#### Scenario: OpenCode child still settling
- **WHEN** an OpenCode subagent result is built after the child's `session.execution.succeeded` was processed while its turn end is still queued
- **THEN** handlers receive `tool.after` with `launch.background` true

### Requirement: Launch of a child on tool.after: id
`launch.id` SHALL be the launched agent's id, the background task id, or the OpenCode child session id, read from the result fields the change's `spike.md` records, on a foreground result too when it carries one. It SHALL be left out when that field is missing, or when the spike found it differs from the id the host later lists for the running task.

#### Scenario: Missing id field
- **WHEN** a launch result lacks the recorded id field
- **THEN** handlers receive `launch` without `id`

#### Scenario: Claude Code background shell
- **WHEN** a Claude Code `PostToolUse` for `Bash` has `run_in_background: true` in its input and the background task id field the spike recorded
- **THEN** handlers receive `tool.after` with `launch.background` true and `launch.id` that task id

### Requirement: Running background task ids
A root `turn.end` SHALL carry `backgroundIds`, the ids of the session's background tasks still running, only when the host gave the list: on Claude Code from a `Stop` payload whose `background_tasks` is an array, every entry with status `running`, of any type; on OpenCode always. It SHALL NOT be filled in as an empty list when the host gave none.

#### Scenario: Shell and subagent tasks listed
- **WHEN** a `Stop` payload lists a running `subagent` task and a running shell task
- **THEN** handlers receive `turn.end` with `backgroundIds` holding both ids and `background: 1`

#### Scenario: No list from the host
- **WHEN** a `Stop` payload has no `background_tasks`
- **THEN** the `turn.end` event has no `backgroundIds` field

### Requirement: Running background task ids: settling children on OpenCode
On OpenCode `backgroundIds` SHALL list the direct children that "Running subagents" counts plus every settling child: one marked idle whose own turn-end dispatch has not finished without a block (its turn end queued or in flight, or a resume sent). A settling child SHALL count as running for `launch` and its id SHALL be withheld from `finishedIds`. The `background` count SHALL keep its meaning and SHALL NOT include settling children.

#### Scenario: OpenCode child idle with a pending block stays listed
- **WHEN** an OpenCode child has reached `session.execution.succeeded` and its turn end is still being dispatched, and the root's turn ends
- **THEN** handlers receive the root `turn.end` with `backgroundIds` holding that child's id and `background: 0`

#### Scenario: OpenCode running child
- **WHEN** an OpenCode root turn ends while one child session it launched is running
- **THEN** handlers receive `turn.end` with `backgroundIds` holding that child's session id

### Requirement: Running background task ids: waiting children on OpenCode
On OpenCode a child SHALL count as waiting from the host's `experimental.job.updated` event that reports its subagent job as `running` until one that reports another status, or until the child's `session.execution.failed` or `interrupted`. A host that sends no such event SHALL have no waiting children.

#### Scenario: Job of another kind
- **WHEN** a job event with `kind: "shell"` reports `running`
- **THEN** no child is marked waiting

#### Scenario: Cancelled job of an idle child
- **WHEN** the job of an idle, settled child `c1` is reported `cancelled` and no execution event of `c1` follows
- **THEN** the next root `turn.end`'s `backgroundIds` does not list `c1`

### Requirement: Running background task ids: effect of waiting on OpenCode
A waiting child SHALL be listed in its root's `backgroundIds`, SHALL count as running for `launch`, and its id SHALL be withheld from `finishedIds`. The `background` count SHALL NOT include a child that only waits.

#### Scenario: Child waits for its own background shell
- **WHEN** an OpenCode child's subagent job is `running`, the child has reached `session.execution.succeeded`, its turn-end dispatch finished without a block, and the root's turn ends
- **THEN** handlers receive the root `turn.end` with `backgroundIds` holding that child's id and `background: 0`

#### Scenario: Notice arrives just before the job ends
- **WHEN** a `<background-result>` inbox item for a waiting, settled child `c1` arrives and then `c1`'s job is reported `completed`
- **THEN** no root event before the job's end carries `c1`, and the root's next event after it carries `finishedIds: ["c1"]`

#### Scenario: Finished child continued by the root
- **WHEN** the root continues a finished child and the launch result, with status `running`, is built before any event of the child's new round, its `running` job included
- **THEN** handlers receive `tool.after` with `launch.background` true

#### Scenario: Waiting child fails
- **WHEN** `c1`'s job is `running`, its notice is queued, and `c1`'s `session.execution.failed` arrives with no job event after it
- **THEN** the root's next event carries `finishedIds: ["c1"]`

### Requirement: Background completion notices
On Claude Code a root `prompt` whose text is a `<task-notification>` SHALL carry `finishedIds`, the task id of its `<task-id>` element, unless the notice is interim (below). No other event SHALL carry `finishedIds`, except as the OpenCode delivery below requires.

#### Scenario: Claude Code task notification
- **WHEN** a `UserPromptSubmit` prompt is a `<task-notification>` naming task id `t1`
- **THEN** handlers receive `prompt` with `finishedIds: ["t1"]`

#### Scenario: Ordinary prompt
- **WHEN** a `UserPromptSubmit` prompt is plain user text
- **THEN** the `prompt` event has no `finishedIds` field

### Requirement: Background completion notices: interim notices
A Claude Code `<task-notification>` whose `<summary>` ends with `is waiting on its own background work` SHALL NOT put its task id in `finishedIds`; that root `prompt` SHALL carry it in `waitingIds` instead. No other event SHALL carry `waitingIds`.

#### Scenario: Agent waiting on its own background work
- **WHEN** a `UserPromptSubmit` prompt is a `<task-notification>` for task id `a1` with `<status>completed</status>` and a `<summary>` ending in `is waiting on its own background work`
- **THEN** handlers receive `prompt` with `waitingIds: ["a1"]` and no `finishedIds`

### Requirement: Background completion notices: OpenCode delivery
On OpenCode the notice is the root's `session.inbox.enqueued` event whose item is synthetic with `metadata.source: "subagent"`; the child session id it names (`metadata.childID`) SHALL be queued, not carried by that event. A queued id SHALL be carried as `finishedIds` on every root event from the moment the child has settled up to and including the root's next `turn.end`.

#### Scenario: OpenCode notice during settling
- **WHEN** a `<background-result>` inbox item for child `c1` arrives while `c1`'s turn end is still being dispatched, and the dispatch then returns with no block
- **THEN** no root event before that carries `c1`, and every root event after it, up to and including the root's next `turn.end`, carries `finishedIds: ["c1"]`

#### Scenario: OpenCode notice after the child settled
- **WHEN** a `<background-result>` inbox item for child `c1` arrives after `c1` settled
- **THEN** the root's next event carries `finishedIds: ["c1"]`

### Requirement: Background completion notices: settled
A child SHALL count as settled at once when its notice arrives after its settling ended, and otherwise when its turn-end dispatch returns with no block, the turn end returns early for any reason, or a resume fails to send or times out. A child that is still waiting SHALL count as settled only when its wait ends.

#### Scenario: Resume that cannot be sent
- **WHEN** `c1`'s id is queued, its turn end is blocked, and the resume fails to send
- **THEN** the root's next event carries `finishedIds: ["c1"]`

#### Scenario: Turn end finishes while the child waits
- **WHEN** `c1`'s id is withheld, its turn-end dispatch returns with no block, and its job is still `running`
- **THEN** the root's next event carries no `finishedIds`

### Requirement: Background completion notices: launch while settling
An OpenCode launch result built while the child settles SHALL queue the child's id for delivery as a withheld id, with or without a `<background-result>` notice.

#### Scenario: Foreground child settles without a notice
- **WHEN** an OpenCode launch result for `c2` is built while `c2` settles, no `<background-result>` arrives, and `c2`'s turn-end dispatch returns without a block
- **THEN** the root's next event carries `finishedIds: ["c2"]`

### Requirement: Background completion notices: restarts and failures
A child's `session.execution.failed` or `interrupted` SHALL end its settling and deliver a withheld or queued id as on settling. A child's next `session.execution.started` SHALL drop its id if it is being delivered and keep it withheld if it is still withheld. A root `tool.before` of a subagent-tool call naming that child session SHALL be the last event to carry its id.

#### Scenario: Blocked child resumes
- **WHEN** a `<background-result>` for `c1` is queued, `c1`'s turn end is blocked, and `c1`'s next `session.execution.started` arrives
- **THEN** the root's next event carries no `finishedIds`, and the next root `turn.end` lists `c1` in `backgroundIds`

#### Scenario: Child fails while its id is withheld
- **WHEN** `c1`'s id is withheld while it settles and `c1`'s `session.execution.failed` arrives
- **THEN** the root's next event carries `finishedIds: ["c1"]` and the next root `turn.end`'s `backgroundIds` does not list `c1`

#### Scenario: Continued child stops the repeat
- **WHEN** `c1`'s id is being delivered and the root's `tool.before` of a `subagent` call continuing `c1` is dispatched
- **THEN** that event is the last one carrying `c1`

### Requirement: Test send budget
The hook runtime SHALL read `AGENT_HARNESS_SEND_BUDGET_MS`, a positive integer of milliseconds, when it records a handler report, when it starts the `harness.versions` send and when it builds a `harness.usage` report, from the environment the entry got (the `env` option of the Claude Code `main()`, else `process.env`). When it is set, it SHALL replace the 1 second report budget, the session-start send timeout and the usage report's timeout; a report SHALL stay capped by its handler's deadline. Any other value SHALL be ignored.

#### Scenario: Variable unset
- **WHEN** a hook runs without `AGENT_HARNESS_SEND_BUDGET_MS`
- **THEN** every send window is unchanged: handler reports keep the 1 second budget, and the `harness.versions` send and the usage report keep their timeout

#### Scenario: Variable set
- **WHEN** a Claude Code Stop hook runs with `AGENT_HARNESS_SEND_BUDGET_MS=20000` and its handler reports
- **THEN** the detached sender may post the report until 20 seconds after the report, capped by the handler's deadline

#### Scenario: An invalid value
- **WHEN** the variable is `0`, negative or not a number
- **THEN** the runtime uses the default windows

#### Scenario: Read per send
- **WHEN** an in-process OpenCode test sets the variable in `process.env` after the plugin loaded
- **THEN** the next report and the next session-start send use the new value

#### Scenario: Usage report
- **WHEN** a Claude Code Stop hook runs with `AGENT_HARNESS_SEND_BUDGET_MS=20000` and records new usage
- **THEN** the detached sender may post the usage records until 20 seconds after the report was built

### Requirement: OpenCode patch paths before the call
At `tool.before` of the native `patch` tool, the plugin SHALL set `files` to the paths named in the `*** Add File: `, `*** Update File: `, `*** Delete File: ` and `*** Move to: ` headers of `patchText`, resolved against the instance's folder, without repeats and without paths outside the repo. A `patchText` that is missing or has no such header SHALL give an empty `files`. At `tool.after`, `files` SHALL come from the result's metadata.

#### Scenario: Patch before it runs
- **WHEN** `execute.before` receives a `patch` call that updates `a.ts`, moves `b.ts` to `c.ts`, adds `d.ts` and deletes `e.ts`
- **THEN** the `tool.before` event's `files` is `["a.ts", "b.ts", "c.ts", "d.ts", "e.ts"]`

#### Scenario: Patch in a subfolder session
- **WHEN** the instance for folder `A/sub` of checkout A receives a `patch` call that updates `x.ts`, before it runs
- **THEN** the tool event's `files` is `["sub/x.ts"]`

#### Scenario: Header text inside file content
- **WHEN** a patch adds the line `*** Delete File: x.ts` to `a.md`, or has it as an unchanged line of `a.md`
- **THEN** `files` is `["a.md"]`

### Requirement: Code Mode calls on OpenCode
An OpenCode `execute` call SHALL reach handlers as one `tool.before` and one `tool.after` of kind `other`, with the script's source in `tool.input.code`, and a deny SHALL stop the whole script. The runtime SHALL NOT derive an event for a single `fetch()` or `opencode:///api` request in the script. The runtime's skill SHALL state that the host permissions `webfetch` and `opencode_api` are the only guard of one such request, apart from denying the whole script.

#### Scenario: Script with a web request
- **WHEN** the model calls `execute` with a script that calls `fetch()`
- **THEN** handlers receive one `tool.before` whose `tool.kind` is `other` and whose `tool.input.code` is the script

#### Scenario: Denied script
- **WHEN** a handler denies the `tool.before` of an `execute` call
- **THEN** the call fails with the deny text

### Requirement: Usage recorded at turn end
On Claude Code and OpenCode, at every turn end of a root agent or a subagent, the runtime SHALL record the usage of the model responses the host itself recorded since that agent's last recording, whether or not a handler is installed or a telemetry receiver is set. The runtime SHALL estimate no count and no cost. On Codex it SHALL record no usage.

#### Scenario: Root turn
- **WHEN** a root turn with two model responses ends
- **THEN** the ledger holds two entries with the agent `main` and the counts the host recorded

#### Scenario: Subagent
- **WHEN** a subagent of session `S` ends its turn
- **THEN** its entries name the session `S` and the subagent's id

#### Scenario: Nothing new
- **WHEN** a turn end finds no response that is not in the ledger
- **THEN** nothing is written and no `harness.usage` record is sent

#### Scenario: Turn end on Codex
- **WHEN** a root turn ends on Codex
- **THEN** no ledger entry is written and no `harness.usage` record is sent

### Requirement: Usage recorded at turn end: entry
Each recorded response SHALL carry its id, time, model, root session, agent, and four disjoint counts: fresh input, cache read, cache write, and output with thinking included. A response whose input or output count is missing or is no integer of at least 0 SHALL be left out.

#### Scenario: Response without an output count
- **WHEN** the host's record of a response has no output count
- **THEN** no entry is recorded for it, and the other responses of the turn are recorded

#### Scenario: Response without cache counts
- **WHEN** the host's record of a response has an input and an output count and no cache count
- **THEN** its entry has 0 for cache read and cache write

### Requirement: Usage recorded at turn end: Claude Code
On Claude Code the runtime SHALL read the transcripts that the hook payload names: at `SubagentStop` the subagent's, at `Stop` the root's and those of the session's subagents that are not running. It SHALL count each `message.id` once, and SHALL leave out copied lines (`forkedFrom`) and synthetic messages. It SHALL read them only after the hook's output was written.

#### Scenario: One response on several lines
- **WHEN** a transcript holds three lines with the same `message.id`
- **THEN** one entry is recorded

#### Scenario: Forked session
- **WHEN** a session's transcript starts with responses copied from another session, marked `forkedFrom`
- **THEN** only the session's own responses are recorded

#### Scenario: Subagent stopped without a turn end
- **WHEN** a subagent was stopped, no `SubagentStop` ran for it, and the root's turn ends
- **THEN** the subagent's responses are recorded under its own id

#### Scenario: Missing transcript
- **WHEN** the payload names a transcript that cannot be read
- **THEN** nothing is recorded for it and the hook's result is unchanged

### Requirement: Usage recorded at turn end: OpenCode
On OpenCode the runtime SHALL take the usage from the step events the host streams to the plugin, with the model of the step's start, and from its usage events for titles, compaction and generated text, with the model `unknown`. It SHALL add reasoning tokens to the output and SHALL record the cost the host gives. It SHALL record nothing for a session that is not this instance's own.

#### Scenario: Title usage
- **WHEN** a new session's running total holds usage that no step explains, as a title's does
- **THEN** that difference is an entry with the model `unknown` and the event's id

#### Scenario: A resumed session
- **WHEN** the plugin first sees a session after it began, and its running total holds earlier responses
- **THEN** the first total is the base and no entry repeats that history

#### Scenario: Step with reasoning
- **WHEN** a step ends with `output` 58 and `reasoning` 66
- **THEN** its entry has the output 124

#### Scenario: Child session
- **WHEN** a child session's turn ends
- **THEN** its entries name the root session, and the child session's id as the agent

#### Scenario: Session of another folder
- **WHEN** step events arrive for a session of another folder
- **THEN** nothing is recorded for it

### Requirement: Usage recorded at turn end: OpenCode, other moments
On OpenCode the runtime SHALL also record a session's usage when its execution failed or was interrupted, and when a usage event arrives while no execution of the session runs.

#### Scenario: Title after the last turn
- **WHEN** a session's title usage arrives after its only turn ended
- **THEN** it is recorded without another turn end

#### Scenario: Interrupted execution
- **WHEN** a session is interrupted after one finished step
- **THEN** that step is recorded

### Requirement: Usage ledger
The runtime SHALL keep the recorded responses in `<git common dir>/agent-harness/usage/<host>-<root session>/<agent>.jsonl`, one JSON line per response. The ledger SHALL hold no text of the session.

#### Scenario: Subagent file
- **WHEN** the subagent `a1` of the Claude Code session `S` ends its turn
- **THEN** its responses are in `claude-code-S/a1.jsonl`

### Requirement: Usage ledger: owner of a session
The runtime SHALL write `session.json` in the session's ledger folder once, at the first recording of its root agent, with the host, the session, the real path of its worktree's top level and, on Claude Code, the root transcript's path. It SHALL never change the content of an existing one.

#### Scenario: Session enters another worktree
- **WHEN** a session ended its first turn in worktree A and a later one in worktree B
- **THEN** its responses are recorded once, and `session.json` still names A

### Requirement: Usage ledger: old sessions
At a root session start that does not follow a compaction, the runtime SHALL delete the session folders of the ledger whose newest file is older than 90 days, except the folder of the session that starts. That folder SHALL count as used from then on.

#### Scenario: Old session folder
- **WHEN** a root session starts and the newest file of a session folder is 91 days old
- **THEN** that folder is deleted, and one whose newest file is 89 days old stays

#### Scenario: Old session resumed
- **WHEN** a root session starts whose own folder's newest file is 91 days old
- **THEN** its folder stays, its next turn end records only new responses, and another session that starts before that turn end does not delete it either

### Requirement: Usage event sent
The runtime SHALL send one `harness.usage` record per model for the responses it just added to the ledger, and only for those, with the time of the newest of them. The sending SHALL follow "Telemetry settings decide sending" and "Reporting never fails or blocks a hook". When the ledger cannot be written, no record SHALL be sent.

#### Scenario: Two models in one turn
- **WHEN** a turn end adds responses of two models and a receiver is set
- **THEN** the receiver gets two records whose `responses` and token counts are the sums per model

#### Scenario: No receiver
- **WHEN** the settings file has no `endpoint`
- **THEN** the ledger is written and no request is made

#### Scenario: Read-only git folder
- **WHEN** the ledger folder cannot be written
- **THEN** no record is sent, and the hook's result and output are unchanged

### Requirement: Started calls are recorded
Before the host gets the answer that lets a tool call of kind `shell`, `edit` or `other` run, the runtime SHALL record the call in a file of its own under `<git common dir>/agent-harness/calls/<host>-<root session>/`, whether or not a handler is installed. A denied call, a call of kind `read` or `skill`, and a call without an id SHALL NOT be recorded. Recording SHALL load no handler. A hook that is killed or crashes before its answer MAY leave its call unrecorded.

#### Scenario: Shell call with no handler installed
- **WHEN** `claude.mjs` receives a `PreToolUse` for `Bash` with id `t1` in session `S` and no installed handler needs it
- **THEN** the folder `claude-code-S` holds one record naming `Bash`, its command and `main`, no handler is loaded and the output is empty

#### Scenario: Denied call
- **WHEN** a handler denies a `tool.before`, or an armed handler fails closed
- **THEN** no record is written

#### Scenario: Call made from outside the session's repository
- **WHEN** a `PreToolUse` on Claude Code or Codex names a folder in another repository, outside any checkout, or in a worktree without the runtime
- **THEN** the call is recorded in the session's own checkout and the output is empty

#### Scenario: Read call
- **WHEN** a `PreToolUse` for `Read` arrives
- **THEN** no record is written

### Requirement: Started calls are recorded: content
The record SHALL hold the call's id, agent, tool name, kind, start time and one line of its input of at most 200 characters, and SHALL be readable only by its user.

#### Scenario: Long input
- **WHEN** a shell command has several lines and 5000 characters
- **THEN** the record holds one line of at most 200 characters

### Requirement: Started calls are closed
The runtime SHALL remove a call's record when its `tool.after` arrives, and at a `turn.end` the records of that agent's calls that started before the turn end was received, in both cases before any handler runs. The records of other agents SHALL stay.

#### Scenario: Result arrives
- **WHEN** the `PostToolUseFailure` of a recorded call arrives
- **THEN** its record is gone before the handlers of `tool.after` run

#### Scenario: Call without a result event
- **WHEN** Codex sends no `PostToolUse` for a failed `apply_patch` and then sends `Stop`
- **THEN** the record is gone

#### Scenario: Subagent still working
- **WHEN** the root agent's turn ends while a call of subagent `a1` is recorded
- **THEN** the record of `a1`'s call stays

#### Scenario: Queued turn end on OpenCode
- **WHEN** an OpenCode turn end is dispatched after a call of the next round started
- **THEN** the record of that call stays

### Requirement: Started calls are closed: moved session and restarted server
On Claude Code and Codex the runtime SHALL close calls through the session's own checkout, also when the event names a folder in another repository, outside any checkout, or in a worktree without the runtime; such an event SHALL still give no output. On OpenCode a turn end SHALL NOT remove the record of a call that an earlier server process started.

#### Scenario: Command that leaves the repository
- **WHEN** a recorded `Bash` call of Claude Code ran `cd /other/repo && make` and its `PostToolUse` has `/other/repo` as `cwd`
- **THEN** the record is gone and the output is empty

#### Scenario: Turn end in another repository
- **WHEN** a `Stop` arrives with a `cwd` outside any checkout and a call of the root agent without a result is recorded
- **THEN** the record is gone and the output is empty

#### Scenario: Turn end before the notice was taken
- **WHEN** an OpenCode server is restarted and a turn of the root session ends before its first `context` hook took the notice
- **THEN** the records of the earlier process stay, and the next `context` hook gives the notice

### Requirement: Unknown calls are named at a resumed session's start
When a root session starts and has recorded calls, the runtime SHALL put a notice in front of the handlers' context. It SHALL list the 10 newest calls and give the number of the others. On Claude Code and Codex a start after a compaction SHALL name and remove no call; on OpenCode no start SHALL name a call of the running server process.

#### Scenario: Session resumed after a crash
- **WHEN** the `PreToolUse` of `Bash` with `gh workflow run deploy.yml` was answered, no further event came, and a `SessionStart` with source `resume` arrives on Codex for the same session
- **THEN** its `additionalContext` names `Bash` and `gh workflow run deploy.yml`, says the outcome is unknown and asks to check before repeating

#### Scenario: OpenCode server restarted
- **WHEN** a new OpenCode process serves the first event of a root session that has a recorded call of an earlier process
- **THEN** the notice is in `system` at the session's next `context` hook

#### Scenario: Plugin reloaded
- **WHEN** the OpenCode plugin is set up again in the same process while a call runs
- **THEN** the call is not named and its record stays until its result arrives

#### Scenario: Compaction
- **WHEN** a Claude Code `SessionStart` has source `compact` and a background subagent's call is recorded
- **THEN** there is no notice and the record stays

#### Scenario: OpenCode server died after a compaction
- **WHEN** a new OpenCode process starts a root session whose compaction mark and recorded call are of an earlier process
- **THEN** the notice names the call

#### Scenario: More than ten calls
- **WHEN** 12 calls are recorded
- **THEN** the notice lists the 10 newest and says that there are 2 earlier ones

### Requirement: Unknown calls are named at a resumed session's start: wording
The notice SHALL name each call with its tool, its recorded input, its start time and, for a subagent's call, the agent. It SHALL say that no result was recorded, that the outcome is unknown and that a local process or a remote job may still be running, and SHALL ask to check the state (processes, files, job status, the pull request and its checks) before a call is repeated. It SHALL NOT say that a call failed or was rejected.

#### Scenario: Two calls
- **WHEN** a `Bash` call of the root agent and an MCP call of subagent `a1` are recorded
- **THEN** the notice has one line for each, with the start time, and only the second names `a1`

### Requirement: Unknown calls are reported once
The runtime SHALL remove the records only after the notice was handed to the host: on Claude Code and Codex after the hook's output was written, on OpenCode when the `context` hook took it. A start that ends before that SHALL leave them. On Claude Code and Codex a start whose dispatch throws SHALL still give the notice.

#### Scenario: Second start
- **WHEN** a session whose notice was written starts again
- **THEN** there is no notice

#### Scenario: Failed start
- **WHEN** the dispatch of `session.start` throws on Codex
- **THEN** the output has the notice and the failure notice, and the records are removed after it was written

#### Scenario: Output not written
- **WHEN** the process ends before the output of a start was written, and the session starts again
- **THEN** the second start names the calls

### Requirement: Calls the host reports itself
The notice SHALL leave out a call that the host itself reports to the model as unknown. That is a call of the root agent on Claude Code 2.1.332 or later, and in a cloud session (`CLAUDE_CODE_REMOTE` is `true`) on 2.1.354 or later, the version being read from `AI_AGENT`. A call of a subagent, and every call when the version cannot be read, SHALL stay in the notice. A call that is left out SHALL still be removed and counted.

#### Scenario: Current Claude Code
- **WHEN** a root call is recorded and a session is resumed with `AI_AGENT` `claude-code_2-1-358_harness`
- **THEN** there is no notice, the record is removed and one `harness.unknown_call` record with `reported_by` `host` is sent

#### Scenario: Older cloud session
- **WHEN** the same happens with `claude-code_2-1-353_harness` and `CLAUDE_CODE_REMOTE=true`
- **THEN** the notice names the call

#### Scenario: Subagent's call
- **WHEN** a call of subagent `a1` is recorded and the session is resumed on Claude Code 2.1.358
- **THEN** the notice names the call and `a1`

### Requirement: Unknown call event sent
The runtime SHALL send one `harness.unknown_call` record for each record it removed at a session's start, and only for those. The sending SHALL follow "Telemetry settings decide sending" and "Reporting never fails or blocks a hook", with at most 32 records in one send. The record SHALL NOT hold the call's input.

#### Scenario: Two recovered calls
- **WHEN** a session with two recorded calls is resumed and a receiver is set
- **THEN** the receiver gets two `harness.unknown_call` records with the session's id

#### Scenario: No receiver
- **WHEN** the settings file has no `endpoint`
- **THEN** the notice is given, the records are removed and no request is made

### Requirement: Call records never change a hook
A failure to write, read or remove a call record SHALL NOT change the hook's result, add a failure notice or stop a tool call. A record that cannot be parsed SHALL be ignored.

#### Scenario: Read-only git folder
- **WHEN** the folder for the records cannot be created
- **THEN** the tool call runs and the hook's output is the same as without recording

### Requirement: Old call records
At a root session start that does not follow a compaction, the runtime SHALL delete the record folders of other sessions that were last changed more than 90 days ago.

#### Scenario: Session never resumed
- **WHEN** a root session starts and another session's record folder was last changed 91 days ago
- **THEN** that folder is deleted, and one changed 89 days ago stays

### Requirement: Test send budget: unknown-call report
When `AGENT_HARNESS_SEND_BUDGET_MS` is set by the rules of "Test send budget", it SHALL replace the timeout of a `harness.unknown_call` report as it does for a `harness.usage` report.

#### Scenario: Variable set at a resumed start
- **WHEN** a session with a recorded call is resumed with `AGENT_HARNESS_SEND_BUDGET_MS=20000`
- **THEN** the detached sender may post the record until 20 seconds after the report was built
