## ADDED Requirements

### Requirement: Launch of a child on tool.after
A `tool.after` of the in-session subagent tool (Claude Code `Agent` or `Task`, OpenCode `subagent` or `task`), and of a Claude Code `Bash` call whose input sets `run_in_background: true`, SHALL carry `launch: { background, id? }`. Every other tool event SHALL carry no `launch`.

#### Scenario: Other tools carry no launch
- **WHEN** a Claude Code `PostToolUse` for `Bash` without `run_in_background` arrives
- **THEN** the `tool.after` event has no `launch` field

### Requirement: Launch of a child on tool.after: background
`launch.background` SHALL be true for a Claude Code result with `status: "async_launched"`, for a backgrounded `Bash` call, and for an OpenCode subagent result whose child the adapter's lifecycle state still holds as running or settling (see "Running background task ids: settling children on OpenCode") when the `tool.after` is built. It SHALL be false otherwise, and on a failed call (Claude Code `PostToolUseFailure`, an OpenCode non-completed status).

#### Scenario: Claude Code background agent
- **WHEN** a Claude Code `PostToolUse` for `Agent` has a `tool_response` with `status: "async_launched"` and the agent id field the spike recorded
- **THEN** handlers receive `tool.after` with `launch.background` true and `launch.id` that agent id

#### Scenario: Claude Code foreground agent
- **WHEN** a Claude Code `PostToolUse` for `Agent` has a `tool_response` without `status: "async_launched"`
- **THEN** handlers receive `tool.after` with `launch.background` false

#### Scenario: OpenCode child already settled
- **WHEN** an OpenCode subagent result is built after the child's turn-end dispatch finished without a block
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
A child SHALL count as settled at once when its notice arrives after its settling ended, and otherwise when its turn-end dispatch returns with no block, the turn end returns early for any reason, or a resume fails to send or times out.

#### Scenario: Resume that cannot be sent
- **WHEN** `c1`'s id is queued, its turn end is blocked, and the resume fails to send
- **THEN** the root's next event carries `finishedIds: ["c1"]`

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

## MODIFIED Requirements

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
- **WHEN** the verify gate and hooked-rules (`"tools": ["shell", "skill", "other"]`) are installed and a `PostToolUse` for `Read` of `src/a.mts` arrives
- **THEN** no handler is loaded and the output is empty

#### Scenario: Skill file read with the rules handler installed
- **WHEN** the same repo receives a `PostToolUse` for `Read` of `skills/agent-harness-verify-gate/SKILL.md`
- **THEN** the handlers are loaded and hooked-rules receives the event with `skill: "agent-harness-verify-gate"`

#### Scenario: Agent call with the rules handler installed
- **WHEN** the verify gate and hooked-rules (`"tools": ["shell", "skill", "other"]`) are installed and a `PreToolUse` for `Agent` arrives
- **THEN** the handlers are loaded and hooked-rules receives the event with kind `other`
