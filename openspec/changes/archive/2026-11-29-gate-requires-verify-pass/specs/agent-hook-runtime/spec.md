## ADDED Requirements

### Requirement: Fail-closed after arming
At `tool.before`, a handler SHALL be able to call `context.failClosed(text)` while its call is open. After a call with a non-empty string, when that handler throws, rejects, returns an invalid value, passes its deadline or its worker ends, the runtime SHALL treat its result as `{deny}` whose text is the armed text, a blank line, and the line `hook <name> failed on tool.before: <reason>`, instead of failing open. A later call SHALL replace the text. A valid result, including null, SHALL be used as returned. A call on any other event, after the handler's call ended, or with an empty or non-string text SHALL be ignored. On OpenCode, a call of a session that another folder's instance owns SHALL still be dropped, armed or not, as "OpenCode serves only its own folder's sessions" requires. A handler that never calls `failClosed` SHALL fail open as before.

#### Scenario: Deadline after arming
- **WHEN** a handler arms at `tool.before` and then never settles
- **THEN** after its deadline the command is denied with the armed text and a `timed out` reason, on Claude Code and on OpenCode

#### Scenario: Worker exits after arming
- **WHEN** a handler arms and its worker then calls `process.exit(1)`
- **THEN** the command is denied with the armed text

#### Scenario: Null after arming
- **WHEN** a handler arms and then returns null
- **THEN** the command runs

#### Scenario: Arming on another event
- **WHEN** a handler calls `failClosed` during `tool.after` and then throws
- **THEN** the tool result gets the usual failure notice and nothing is denied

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

#### Scenario: Crash after a held proof
- **WHEN** a handler armed and then returned null, and a later unhandled rejection happens before exit
- **THEN** no deny is printed

#### Scenario: Crash after the deny was written
- **WHEN** the merged deny was already written to stdout and an unhandled rejection follows
- **THEN** nothing more is written

#### Scenario: OpenCode plugin disposed during an armed call
- **WHEN** a handler armed in `execute.before` and the plugin is disposed before the call returns
- **THEN** `execute.before` still throws the deny

#### Scenario: Throw without arming
- **WHEN** a handler throws during `tool.before` without having called `failClosed`
- **THEN** the command runs with the failure notice

### Requirement: Host deadline follows the configured hook timeout
On Claude Code, the host deadline of an event SHALL be the entry's start (or the process start, when run as a script and earlier) plus the smallest of the mapped timeout and the `timeout` of every hook for that event whose command runs `claude.mjs` in the session project's `.claude/settings.json` and `.claude/settings.local.json` (`$CLAUDE_PROJECT_DIR`). Such a hook without a valid positive timeout SHALL count as 10 seconds at `PreToolUse` and as the mapped timeout at every other event. A file without such a hook, a file that does not parse and a missing file SHALL give no value; when no file gives one, the mapped timeout SHALL be used. An entry that delegates to another checkout SHALL pass its host deadline to the delegate. A delegate called without one SHALL use its start plus 10 seconds at `PreToolUse` and its start plus the mapped timeout at every other event.

#### Scenario: Stale settings timeout
- **WHEN** `.claude/settings.json` gives the runtime's `PreToolUse` entry `"timeout": 10` and an armed handler never settles
- **THEN** `claude.mjs` prints the deny within 10 seconds of starting

#### Scenario: Delegated checkout with a stale session timeout
- **WHEN** the session project's settings give `PreToolUse` 10 s, the command runs in a linked worktree whose settings give 30 s, and an armed handler there never settles
- **THEN** the deny is printed within 10 seconds of the entry starting

#### Scenario: Local settings with permissions only
- **WHEN** `.claude/settings.local.json` holds only `permissions` and `.claude/settings.json` gives `PreToolUse` 30 s
- **THEN** the host deadline is 30 seconds after the start

#### Scenario: Older delegator at turn end
- **WHEN** an entry without a `hostDeadline` argument delegates a `Stop` event to this checkout
- **THEN** the host deadline is 1800 seconds after the delegate's start

#### Scenario: Unreadable settings
- **WHEN** `.claude/settings.json` is not valid JSON
- **THEN** the host deadline uses the mapped timeout

## MODIFIED Requirements

### Requirement: Handler context
Every `handle` call SHALL receive the repo root, the host name, the session id, the agent context id (`main` for the root agent, a subagent's own id otherwise), a deadline and an abort signal that fires at it, a state folder unique to (tool, host, session, agent context) under `<git-dir>/agent-harness/`, the tool's config section, `proof(name)`, `trace(outcome)`, and `failClosed(text)`.

#### Scenario: Subagent state is separate
- **WHEN** the root agent and a subagent of the same session trigger the same handler
- **THEN** the two calls receive different agent context ids and different state folders

#### Scenario: failClosed in a worker
- **WHEN** a handler running in a worker calls `context.failClosed("x")`
- **THEN** the call returns without throwing, and the supervisor records the armed text for that event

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

### Requirement: Worker messages
Every message between the supervisor and a worker SHALL carry the worker generation and the request id of its event. Messages from an ended event or a replaced worker SHALL be dropped. A proof request SHALL be answered by the worker of the handler that registered the proof, under the requesting event's deadline. A `fail-closed` message SHALL arm the pending event it names while that event is busy.

#### Scenario: Late trace
- **WHEN** a terminated event's worker posts a `trace` after a new event started
- **THEN** the trace is not credited to the new event

#### Scenario: Late fail-closed
- **WHEN** a terminated event's worker posts `fail-closed` after a new event started
- **THEN** the new event is not armed

### Requirement: Exit after a signal
After a signal, the Claude Code entry SHALL exit 0 within 5 seconds. It SHALL write nothing to stdout, except that when a `tool.before` deny is armed and nothing was written yet, it SHALL write that deny. If `main()` has already returned a result that is not yet delivered, the entry SHALL call that result's `release`, bounded by 1 second, before it closes the runtimes, and SHALL NOT call `ack`. A charge made by a handler that is terminated before it returns SHALL stay, as the charge rules already say. A second signal SHALL make it exit at once.

#### Scenario: Quiet exit
- **WHEN** the hook process receives SIGTERM while its verify command runs
- **THEN** it exits 0 within 5 seconds with empty stdout

#### Scenario: An undelivered block is released first
- **WHEN** a signal arrives after `main()` returned a block and before it was written
- **THEN** that block's `release` is called before the runtimes are closed, and `ack` is never called

#### Scenario: Signal after arming
- **WHEN** the hook process receives SIGTERM while an armed `PreToolUse` handler is still running
- **THEN** it prints the armed deny and exits 0
