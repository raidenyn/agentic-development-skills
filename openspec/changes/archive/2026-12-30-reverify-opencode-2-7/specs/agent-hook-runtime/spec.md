## ADDED Requirements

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

### Requirement: Code Mode calls on OpenCode
An OpenCode `execute` call SHALL reach handlers as one `tool.before` and one `tool.after` of kind `other`, with the script's source in `tool.input.code`, and a deny SHALL stop the whole script. The runtime SHALL NOT derive an event for a single `fetch()` or `opencode:///api` request in the script. The runtime's skill SHALL state that the host permissions `webfetch` and `opencode_api` are the only guard of one such request, apart from denying the whole script.

#### Scenario: Script with a web request
- **WHEN** the model calls `execute` with a script that calls `fetch()`
- **THEN** handlers receive one `tool.before` whose `tool.kind` is `other` and whose `tool.input.code` is the script

#### Scenario: Denied script
- **WHEN** a handler denies the `tool.before` of an `execute` call
- **THEN** the call fails with the deny text

## MODIFIED Requirements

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

### Requirement: Background completion notices: settled
A child SHALL count as settled at once when its notice arrives after its settling ended, and otherwise when its turn-end dispatch returns with no block, the turn end returns early for any reason, or a resume fails to send or times out. A child that is still waiting SHALL count as settled only when its wait ends.

#### Scenario: Resume that cannot be sent
- **WHEN** `c1`'s id is queued, its turn end is blocked, and the resume fails to send
- **THEN** the root's next event carries `finishedIds: ["c1"]`

#### Scenario: Turn end finishes while the child waits
- **WHEN** `c1`'s id is withheld, its turn-end dispatch returns with no block, and its job is still `running`
- **THEN** the root's next event carries no `finishedIds`

### Requirement: Running subagents
A `turn.end` SHALL carry `background`, the number of the ending agent's subagents still running. On Claude Code it SHALL be read from a `Stop` payload's `background_tasks`, and SHALL be 0 at a `SubagentStop`. On OpenCode it SHALL come from each child's own lifecycle events, in arrival order, with the `subagent` launch result used only for a child whose lifecycle has not been seen yet, or, for a child that had gone idle, not since the root's call that continues it.

#### Scenario: Running subagents are counted
- **WHEN** a `Stop` payload lists one `background_tasks` entry of type `subagent` with status `running`
- **THEN** handlers receive `turn.end` with `background: 1`

#### Scenario: A fast child
- **WHEN** a child's `session.execution.succeeded` is processed before the launch result that reports it running
- **THEN** the child counts as idle
