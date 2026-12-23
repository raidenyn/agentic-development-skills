## MODIFIED Requirements

### Requirement: Calls that start a child
At `tool.before`, the guard of the plug-in `superspec-guards` SHALL treat as a child start: a call of the in-session subagent tool (Claude Code `Agent` or `Task`, OpenCode `subagent` or `task`, found by tool name within the `other` kind), except a Claude Code call with `isolation: "worktree"` or `"remote"`; and a shell call with a segment whose program is `claude` with `-p` or `--print`, or `opencode` with `run`.

#### Scenario: Worktree-isolated agent
- **WHEN** a Claude Code `Agent` call sets `isolation: "worktree"`
- **THEN** it is not a child start

### Requirement: Denial of a second child
At `tool.before` the handler SHALL deny a `writer` start while an open `writer` or `review` entry counts against it, and a `review` start while an open `writer` entry counts against it. From the root context every open entry of the session SHALL count; from a subagent context only the entries that context started. This guard SHALL never deny or record a `search` start; in a conductor run the foreground check of `conductor-guards`, when installed (`conductor-phase-stop`, "Foreground subagents in a conductor run"), MAY still deny a background search start before this guard sees it. This guard's decision and recording SHALL apply to the calls that get no deny from that foreground check; a call the foreground check denies never reaches this guard. This SHALL apply with or without a conductor run mark.

#### Scenario: Second implementer while one runs
- **WHEN** the root has an open `writer` entry and starts another `general-purpose` `Agent`
- **THEN** the call is denied

#### Scenario: Implementer while a review runs
- **WHEN** the root has an open `review` entry and starts a `writer`
- **THEN** the call is denied

#### Scenario: Review while an implementer runs
- **WHEN** the root has an open `writer` entry and runs a `claude -p … --permission-mode plan` review
- **THEN** the call is denied

#### Scenario: Two reviews
- **WHEN** the root has an open `review` entry and runs another review
- **THEN** the call is allowed and recorded

#### Scenario: Search while an implementer runs
- **WHEN** the root has an open `writer` entry and starts an `Explore` agent that the foreground check passes
- **THEN** the call is allowed and nothing is recorded

#### Scenario: Writer's own helper
- **WHEN** the root's `writer` entry is open and that subagent context, with no entry of its own, starts a `writer`
- **THEN** the call is allowed and recorded with that context as starter

### Requirement: Denial of a second child: recording
The check and the recording of an allowed start SHALL happen under the session lock, and the entry SHALL be written before the allow is returned. A start that passes the foreground check of `conductor-guards`, when installed (`conductor-phase-stop`, "Foreground subagents in a conductor run"), and whose call id is missing or not a non-empty string SHALL be allowed and not recorded, with the guard's fail-open notice at its `tool.after`; a background subagent start the foreground check denies is denied whatever its call id.

#### Scenario: Parallel starts in one message
- **WHEN** two `writer` starts that get no foreground deny (for example two `Agent` calls with `run_in_background: false`) reach `tool.before` one after the other before either child ends
- **THEN** the first is allowed and recorded and the second is denied by this guard

### Requirement: Denial of a second child: trailing ampersand
A shell call with a child segment backgrounded by a lone `&` SHALL always be denied, whatever its role and the open entries, because the host cannot report when such a child ends. Its deny text SHALL be `superspec-guards: a child started with a trailing & cannot be tracked; run it in the foreground or with the host's background option (run_in_background on Claude Code).` A denied shell call SHALL not reach the command gates.

#### Scenario: Child backgrounded with an ampersand
- **WHEN** a shell call is `claude -p a --permission-mode plan &` and no entry is open
- **THEN** the call is denied with the text that names `run_in_background`

### Requirement: Deny text
The deny text SHALL be `superspec-guards: <role> <tool> started <hh:mm:ss> (<age> ago) is still running in this session; wait until it finishes before starting another <writable child|review>.`, naming the oldest counting open entry that causes the denial (a `writer`, for a denied `review`), `<tool>` being the tool name recorded for it (`Agent`, `subagent`, `Bash`, `bash`).

#### Scenario: Review denied by a writer
- **WHEN** a `review` start is denied by an open `writer` `Agent` entry started 4 minutes 12 seconds earlier
- **THEN** the text names `writer Agent`, gives `(4m12s ago)`, ends with `before starting another review.` and adds no search sentence

### Requirement: Open child entries
Each allowed `writer` or `review` start SHALL be recorded under `children` in the plug-in's slot of the engine's session file, with the call id, role, tool name, starter `agentId` (`main` for the root), start time, and, once its `tool.after` gives them, `background` and `id`. The list SHALL hold at most 32 entries and SHALL be omitted from the slot when empty.

#### Scenario: Recorded start
- **WHEN** the root's `writer` `Agent` start is allowed
- **THEN** `children` holds an entry with its call id, role `writer`, tool `Agent`, starter `main` and its start time

### Requirement: Open child entries: validation
`children`, `known` and `ended` SHALL be read and validated with the rest of the plug-in's slot, so the engine's other session writes keep them. An invalid list SHALL make the slot empty until the next locked write replaces it; the stop records and the slots of other plug-ins SHALL stay.

#### Scenario: Other session writes keep entries
- **WHEN** an entry is open and the plug-in records a change name for a successful `openspec` call
- **THEN** the entry is still in the session file

### Requirement: Guard fails open: notice
Because only `deny` is accepted at `tool.before`, a failure there SHALL add no result. The start's own `tool.after` SHALL add `superspec-guards: the writable-child guard could not run (<reason>); start one writable child at a time by hand.` when no entry with its call id exists, the call succeeded, and the call classified again (only on this path) is a `writer` or `review` start or a continuation that would have been recorded.

#### Scenario: Lost session lock
- **WHEN** the session lock cannot be won before the deadline at a `writer` start
- **THEN** the `tool.before` returns no result, and that call's `tool.after` carries the guard's notice

#### Scenario: Search gets no notice
- **WHEN** an `Explore` `Agent` call's `tool.after` arrives
- **THEN** the guard adds nothing

#### Scenario: Denied call gets no notice
- **WHEN** a call the guard or a gate denied gets a failed `tool.after`
- **THEN** the guard adds nothing
