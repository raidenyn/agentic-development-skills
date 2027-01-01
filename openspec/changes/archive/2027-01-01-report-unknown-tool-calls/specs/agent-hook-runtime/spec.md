## ADDED Requirements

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
