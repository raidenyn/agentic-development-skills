# writable-child-guard Specification

## Purpose

The `superspec-guards` plug-in of the rule engine keeps one writer on a session's worktree at a time: it denies starting a writable child (an implementer or fixer subagent, or a writable `claude -p`/`opencode run`) while another writer or a review of the same session is open, and a review while a writer is open. It classifies child starts by host and role, records open children in the session file and closes them from the hosts' own launch, turn-end and completion reports.

## Requirements

### Requirement: Calls that start a child
At `tool.before`, the guard of the plug-in `superspec-guards` SHALL treat as a child start: a call of the in-session subagent tool (Claude Code `Agent` or `Task`, OpenCode `subagent` or `task`, found by tool name within the `other` kind), except a Claude Code call with `isolation: "worktree"` or `"remote"`; and a shell call with a segment whose program is `claude` with `-p` or `--print`, or `opencode` with `run`.

#### Scenario: Worktree-isolated agent
- **WHEN** a Claude Code `Agent` call sets `isolation: "worktree"`
- **THEN** it is not a child start

### Requirement: Calls that start a child: other calls
Every call that does not start a child SHALL be left to the handler's existing paths without reading or locking the session file, except that an event carrying `finishedIds` or `waitingIds` SHALL apply them, the `tool.after` of the task-stop tool SHALL be looked up, and a continuation call SHALL read `known` (each an unlocked read, the lock only when entries are open).

#### Scenario: Ordinary MCP call
- **WHEN** an `other` tool call that is not a subagent tool reaches `tool.before`
- **THEN** the guard returns nothing and takes no lock

### Requirement: Calls that start a child: segments
Segments SHALL be found in the masked command by a split at every nesting depth (inside `(…)`, `$(…)` and backticks too) that keeps separators, a child segment's words running to the next separator at its own depth or the close of its group. `;`, newline, `&&`, `||`, `|` and `|&` SHALL separate segments.

#### Scenario: Reviewer after a separator in a subshell
- **WHEN** a shell call is `(cd sub; claude -p r --permission-mode acceptEdits)`
- **THEN** it is a child start with role `writer`

#### Scenario: Nested separator inside an argument
- **WHEN** a shell call is `claude -p "$(cat a; cat b)" --permission-mode plan`
- **THEN** it is a child start with role `review`

### Requirement: Calls that start a child: backgrounding
A lone `&` SHALL separate segments and mark the segment before it as backgrounded, or every child segment of the group (`(…)`, `{ …; }`) it follows. An `&` that belongs to a redirection (`>&`, `<&`, `&>`, `&>>`) SHALL NOT count as a lone `&`.

#### Scenario: Redirection is not backgrounding
- **WHEN** a shell call is `claude -p r --permission-mode plan 2>&1 | tee out`
- **THEN** its role is `review` and it is not backgrounded

#### Scenario: Backgrounded group
- **WHEN** a shell call is `(claude -p r --permission-mode plan) &`
- **THEN** it is denied as a child started with a trailing `&`

### Requirement: Calls that start a child: command position
A segment's program SHALL be the first word at a command position as the shipped gate patterns define it: after `(`, a backtick, `$(`, `{`, `!`, the keywords `if`, `elif`, `while`, `until`, `then`, `do`, `else`, leading `NAME=value` assignments (a quoted value counting as one word) and the wrappers `env`, `command`, `sudo`, `time`, `nohup`, `exec`, `nice` and `timeout <n>`, compared by basename. A `bash` or `sh` segment fed a heredoc SHALL have its unmasked body classified too, one level deep.

#### Scenario: Program inside an argument
- **WHEN** a shell call is `grep -r "claude -p" docs`
- **THEN** it is not a child start

#### Scenario: Reviewer inside a command substitution
- **WHEN** a shell call is `out=$(claude -p r --permission-mode plan)`
- **THEN** it is a child start with role `review`

#### Scenario: Reviewer fed to bash through a heredoc
- **WHEN** a shell call is `bash <<'EOF'` followed by a body line `claude -p r --permission-mode acceptEdits > /tmp/o` and `EOF`
- **THEN** it is a child start with role `writer`

### Requirement: Child roles
A child start SHALL have one role: `search`, `review` or `writer`. A shell call with several child segments SHALL take the strongest role, `writer` over `review`.

#### Scenario: Chained reviews
- **WHEN** a shell call is `claude -p a --permission-mode plan && claude -p b --permission-mode plan`
- **THEN** its role is `review`

### Requirement: Child roles: Claude Code subagents
A Claude Code subagent-tool start whose prompt's first non-whitespace line is none of the three role marker lines of "Child roles: Superspec role marker" SHALL be a `search` when its type is `Explore`, `Plan`, `claude-code-guide` or `web-fetch`, or when its agent file (`<repo root>/.claude/agents/<type>.md`, else `~/.claude/agents/<type>.md`) has a frontmatter `tools` list naming none of `Edit`, `Write`, `MultiEdit`, `NotebookEdit`, or a `disallowedTools` list naming all four. Every other unmarked start, a fork, a plugin type, a missing type and a definition that cannot be read SHALL be a `writer`.

#### Scenario: Explore is a search
- **WHEN** a Claude Code `Agent` call has `subagent_type: "Explore"`
- **THEN** its role is `search`

#### Scenario: General-purpose agent is a writer
- **WHEN** a Claude Code `Agent` call has `subagent_type: "general-purpose"`
- **THEN** its role is `writer`

#### Scenario: Agent file without edit tools
- **WHEN** `.claude/agents/reader.md` lists `tools: Read, Grep, Glob, Bash` and an `Agent` call names type `reader`
- **THEN** its role is `search`

### Requirement: Child roles: OpenCode subagents
An OpenCode subagent-tool start whose prompt's first non-whitespace line is none of the three role marker lines of "Child roles: Superspec role marker" SHALL be a `search` when its agent is `explore`, or is defined in `<repo root>/opencode.json[c]`, `<repo root>/.opencode/agent/<name>.md` or `<repo root>/.opencode/agents/<name>.md`, else the same under `~/.config/opencode/`, with `permission.edit: "deny"` or `tools` setting `edit`, `write` and `patch` to `false`. Every other unmarked OpenCode subagent-tool start SHALL be a `writer`.

#### Scenario: OpenCode explore is a search
- **WHEN** an OpenCode `subagent` call has `agent: "explore"`
- **THEN** its role is `search`

#### Scenario: OpenCode general agent is a writer
- **WHEN** an OpenCode `subagent` call has `agent: "general"` and no definition denies edits
- **THEN** its role is `writer`

### Requirement: Child roles: CLI children
A `claude -p` segment SHALL be a `review` with `--permission-mode plan` or `--permission-mode=plan`, else a `writer`. An `opencode run` segment SHALL be a `review` when the agent named by `--agent <a>` or `--agent=<a>` has `agent.<a>.permission.edit === "deny"` in the JSON value of an `OPENCODE_CONFIG_CONTENT` assignment of the same segment, read unquoted from the unmasked command at the assignment's offsets, else a `writer`.

#### Scenario: Plan-mode reviewer
- **WHEN** a shell call is `claude -p "review" --model claude-opus-5-5 --permission-mode plan`
- **THEN** its role is `review`

#### Scenario: OpenCode read-only reviewer
- **WHEN** a shell call is `OPENCODE_CONFIG_CONTENT='{"agent":{"probe-reviewer":{"mode":"primary","permission":{"edit":"deny","bash":"deny"}}}}' opencode run --standalone --agent probe-reviewer -m p/m "review"`
- **THEN** its role is `review`

#### Scenario: Writable fixer
- **WHEN** a shell call is `claude -p "fix" --permission-mode acceptEdits`
- **THEN** its role is `writer`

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

### Requirement: Deny text: times
In the deny text `<hh:mm:ss>` SHALL be the entry's start in local time and `<age>` whole minutes and seconds (`4m12s`), or hours and minutes from one hour (`1h05m`).

#### Scenario: Age past one hour
- **WHEN** a `writer` start is denied by an open entry started 65 minutes earlier
- **THEN** the text gives `(1h05m ago)`

### Requirement: Deny text: added sentences
For a denied `writer` the deny text SHALL add `A search (an Explore agent) may still start.` and nothing else.

#### Scenario: Writer denied by a writer
- **WHEN** a `writer` start is denied by an open `writer` `Agent` entry
- **THEN** the text names `writer Agent`, says to wait, and ends with `A search (an Explore agent) may still start.`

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

### Requirement: Open child entries: known and ended
The session SHALL keep `known` (the children it recorded, with call id, role and id) and `ended` (`{ id, by }`, `by` being `turn` for a seen `turn.end` and `notice` for a seen `finishedIds` or task-stop result; a `turn` item closes only a subagent-started entry), each at most 32 items, newest last.

#### Scenario: A child's turn end is remembered
- **WHEN** a `turn.end` from agent context `a1` arrives while an entry without an id is open
- **THEN** `ended` holds `{ id: "a1", by: "turn" }`

### Requirement: Closing open children
An entry SHALL close at the `tool.after` of its own call without `launch.background`, whatever its outcome.

#### Scenario: Foreground child ends
- **WHEN** an open entry's own `tool.after` arrives without `launch.background`
- **THEN** the entry closes

#### Scenario: Failed start
- **WHEN** an open entry's own `tool.after` arrives with `ok` false
- **THEN** the entry closes

### Requirement: Closing open children: launch results
A `tool.after` with `launch.background` true SHALL record `background` and `id` on the entry and keep it open, unless that id is in `ended` as a `notice`, or as a `turn` for a subagent-started entry, in which case the entry SHALL close. A `tool.after` of a subagent-tool call or a backgrounded `Bash` without a `launch` key SHALL keep the entry open as a background entry without an id and add the guard's fail-open notice. An asynchronous continued entry SHALL NOT close at its own `tool.after`.

#### Scenario: Child ended before its launch result
- **WHEN** an entry started by subagent `w1` still has no id, a `turn.end` from agent context `a1` arrives, and then that entry's `tool.after` gives `launch.id` `a1`
- **THEN** the entry closes at that `tool.after`

#### Scenario: Root-started child ended before its launch result
- **WHEN** a root-started entry still has no id, a `turn.end` from agent context `a1` arrives, and then its `tool.after` gives `launch.id` `a1` with `background` true
- **THEN** the entry stays open

#### Scenario: Older runtime without launch
- **WHEN** an open `writer` `Agent` entry's `tool.after` arrives with no `launch` key
- **THEN** the entry stays open and the guard's fail-open notice is added

### Requirement: Closing open children: matching at tool.after
At `tool.after` the guard SHALL match entries by call id only. A subagent-tool call SHALL be looked up without classifying it again, except on the no-entry path of "Guard fails open: notice". A shell call SHALL be looked up only when its command has a child segment, found from the command text alone without reading agent files.

#### Scenario: Plain shell call reads nothing
- **WHEN** a `git status` shell call without `finishedIds` reaches `tool.after`
- **THEN** the guard reads no session file

### Requirement: Closing open children: subagent turn ends
A background entry with an id that a subagent started SHALL close at the `turn.end` of the agent context with that id. Every shell entry and every entry without an id that a subagent context started SHALL close at that context's `turn.end`; its other entries outlive it (a subagent's background agents keep running) and close by the first rule. A subagent `turn.end` SHALL never close an entry without an id that a different context started.

#### Scenario: Background helper ends
- **WHEN** an entry started by subagent `w1` has `launch.id` `a1` and a `turn.end` arrives from agent context `a1`
- **THEN** the entry closes

#### Scenario: Search turn end leaves an id-less writer open
- **WHEN** a background `writer` entry has no id and a search subagent's `turn.end` arrives
- **THEN** the entry stays open

#### Scenario: A writer's helpers close when the writer ends
- **WHEN** subagent context `w1` started a background shell `review` and `w1`'s own `turn.end` arrives
- **THEN** the entry closes, and a `writer` start from the root is then allowed

#### Scenario: A writer's background agent outlives the writer's turn end
- **WHEN** subagent context `w1` started a background `Agent` entry with id `h1` and `w1`'s own `turn.end` arrives
- **THEN** the entry stays open until a `turn.end` from agent context `h1`

#### Scenario: A writer's id-less helper closes with the writer
- **WHEN** subagent context `w1` started a background `Agent` entry that has no id and `w1`'s own `turn.end` arrives
- **THEN** the entry closes

### Requirement: Closing open children: blocked turn ends
A root-started background entry SHALL NOT close at its child's own `turn.end`, since a hook may block that turn end and the child then continues.

#### Scenario: Blocked child turn end keeps the entry
- **WHEN** a root-started background `writer` entry has id `a1` and a `turn.end` arrives from agent context `a1`
- **THEN** the entry stays open until a `finishedIds` naming `a1`, a root `backgroundIds` without `a1`, a task-stop of `a1`, or the maximum age

### Requirement: Closing open children: host reports
A background entry with an id SHALL close at a root event whose `finishedIds` lists that id, applied before the writable-child decision that event makes and, best effort as on every path, before a foreground deny of that event is returned (the foreground check itself reads no child entry), and at the `tool.after` of the host's task-stop tool for that id (Claude Code `TaskStop`, input `task_id`), whatever its result.

#### Scenario: Stopped review
- **WHEN** a root-started background shell `review` entry has id `t1` and the root's `TaskStop` call with `task_id: "t1"` reaches `tool.after`
- **THEN** the entry closes

#### Scenario: Finished child seen on an unrelated call
- **WHEN** a root background `writer` entry has id `c1`, and a root shell call `git status` carries `finishedIds: ["c1"]`
- **THEN** the entry closes, and a later `writer` start is allowed

#### Scenario: Finished child seen at the next start
- **WHEN** a root background `writer` entry has id `c1` and a root `tool.before` of a new `writer` start carries `finishedIds: ["c1"]`
- **THEN** the entry closes first and the start is allowed, when it passes the foreground check

#### Scenario: Background review finishes mid-session
- **WHEN** a root-started background `review` entry has id `t1` and a root `prompt` arrives with `finishedIds: ["t1"]`
- **THEN** the entry closes, and a `writer` start in the same turn is allowed

#### Scenario: Finished child seen on a foreground deny
- **WHEN** a root background `writer` entry has id `c1`, and a root background `Agent` start in a conductor run carries `finishedIds: ["c1"]` and is denied by the foreground check
- **THEN** the foreground deny is returned and nothing is recorded; when the best-effort update succeeds the entry closes, and then the foreground retry is allowed unless another entry blocks it. (On Claude Code the runtime carries `finishedIds` on root prompts, not on `PreToolUse`; this scenario is a synthetic handler event that pins the order.)

### Requirement: Closing open children: root turn ends
A background entry the root started, unless it is waiting, SHALL close at a root `turn.end` that carries `backgroundIds` not listing its id (an entry without an id: an empty `backgroundIds`). An entry the root started that never recorded `background` SHALL close at any root `turn.end`. A root `turn.end` without `backgroundIds` SHALL close nothing by the first rule, and neither rule SHALL close an entry a subagent started.

#### Scenario: Root turn end without the list
- **WHEN** a background entry is open and a root `turn.end` without `backgroundIds` arrives
- **THEN** the entry stays open

#### Scenario: Root turn end no longer lists the child
- **WHEN** a background entry with id `t1` is open and a root `turn.end` carries `backgroundIds: []`
- **THEN** the entry closes

#### Scenario: Interrupted foreground writer
- **WHEN** the root started a foreground `writer`, its `tool.after` never arrived, and a root `turn.end` without `backgroundIds` arrives
- **THEN** the entry closes

#### Scenario: Helper of a writer survives a root turn end
- **WHEN** a background entry with id `h1` was started by subagent context `w1` and a root `turn.end` carries `backgroundIds: []`
- **THEN** the entry stays open

### Requirement: Closing open children: root turn end timing
The root turn end rules SHALL close only entries started before the runtime received that turn end.

#### Scenario: Late root turn end leaves a newer entry open
- **WHEN** a root `writer` entry was started after the runtime received a root `turn.end`, and that `turn.end` reaches the handler later
- **THEN** the entry stays open

### Requirement: Closing open children: waiting agents
An open entry whose id a root event's `waitingIds` lists SHALL be marked waiting and stay open. A waiting entry SHALL NOT close by a root `turn.end`'s `backgroundIds`; it closes by `finishedIds`, a task-stop result, the cascade, the maximum age or a Claude Code session start.

#### Scenario: Agent waiting on its own background work stays open
- **WHEN** a root background `writer` entry has id `a1`, a root `prompt` carries `waitingIds: ["a1"]`, and a root `turn.end` then carries `backgroundIds: []`
- **THEN** the entry stays open, and a later root event with `finishedIds: ["a1"]` closes it

### Requirement: Closing open children: cascade
When an entry with id X closes by its own `tool.after`, a root `turn.end`'s `backgroundIds`, `finishedIds`, or a task-stop result, every entry whose starter is X SHALL close with it, repeating until no entry closes.

#### Scenario: Dead writer's helpers close with it
- **WHEN** a root background `writer` entry `w1` has an open helper entry started by `w1`, and a `finishedIds` naming `w1` arrives without any `turn.end` from `w1`
- **THEN** both entries close

### Requirement: Closing open children: age and session start
An entry older than 3 hours SHALL close. On Claude Code only, a root `session.start` that is not after a compaction SHALL close every entry of the session.

#### Scenario: Stale entry
- **WHEN** an entry started more than 3 hours ago and a `writer` start reaches `tool.before`
- **THEN** the entry is dropped and the start is allowed

#### Scenario: Fresh Claude Code session
- **WHEN** a Claude Code root `session.start` arrives that is not after a compaction
- **THEN** every entry of the session is closed

### Requirement: Undo after a gate deny
When the guard has recorded a shell start at `tool.before` and the handler's command gates then deny the same call, the handler SHALL remove that entry before returning the deny.

#### Scenario: Gate denies a recorded review
- **WHEN** a `review` shell start is recorded and a `requires` gate denies the same command
- **THEN** the gate's deny is returned and the session has no entry for that call

### Requirement: Continuing a child
A Claude Code `SendMessage` call (target: input `to`), or an OpenCode subagent-tool call that names a child session (target: input `sessionID`), whose target matches a `known` id and has no open entry SHALL be a start with that recorded role, checked and recorded like any other start with the target's id as its id and `continued` true; recording it SHALL remove that id from `ended`. A message to a target that has an open entry, or to a target not in `known`, SHALL NOT be a child start.

#### Scenario: Fix round sent to a finished implementer
- **WHEN** the root's `writer` child `a1` has ended, a review is open, and the root sends `SendMessage` to `a1`
- **THEN** the call is denied as a `writer` start

#### Scenario: Message to a child still running
- **WHEN** the root sends `SendMessage` to `a1` while an entry with id `a1` is open
- **THEN** it is not a child start

#### Scenario: Message to another session
- **WHEN** the root sends `SendMessage` to a target not in `known`
- **THEN** it is not a child start

### Requirement: Continuing a child: closing
A continued entry SHALL be a background entry with the target's id (both hosts return a continuation at once and report its end again), so it SHALL NOT close at its own `tool.after` and SHALL close like any background entry.

#### Scenario: Continued round closes at its notice
- **WHEN** a continued asynchronous entry has id `a1` and a root `prompt` arrives with `finishedIds: ["a1"]`
- **THEN** the entry closes

### Requirement: Continuing a child: known children
`known` SHALL hold the last 32 children the session recorded, each with its call id, its role and its id once a `launch.id` gives it (foreground results included). Classifying a continuation MAY read `known` from the session file without the lock; no other classification SHALL read the session file.

#### Scenario: OpenCode continuation
- **WHEN** `known` holds `{ id: "c1", role: "writer" }`, a review is open, and the root's `subagent` call has `sessionID: "c1"`
- **THEN** the call is denied as a `writer` start

### Requirement: Guard fails open
A failure of the guard itself (session file unreadable, session lock lost, deadline passed, an unexpected error) SHALL NOT deny the call, and the guard SHALL NOT arm fail-closed. On the close paths (`turn.end`, `prompt`, `session.start`, `waitingIds`) a failure SHALL be silent. An agent definition that cannot be read SHALL NOT count as a failure: it makes the start a `writer`.

#### Scenario: Unreadable session file at a turn end
- **WHEN** the session file cannot be read at a root `turn.end`
- **THEN** the guard adds nothing and the turn end's other results are unchanged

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

### Requirement: Guard fails open: tool.after failures
A failure at the `tool.after` of a call that has or is owed an entry SHALL add the guard's fail-open notice.

#### Scenario: Session file cannot be updated at a launch result
- **WHEN** a recorded `writer` `Agent` call's `tool.after` arrives and the session lock cannot be won
- **THEN** the guard's notice is added

### Requirement: Guard fails open: finished ids
A failure while applying `finishedIds` SHALL be silent on every event, so that a repeated delivery never puts a notice on unrelated tool calls.

#### Scenario: Unreadable session file on an unrelated call
- **WHEN** a `git status` shell call carries `finishedIds` and the session file cannot be read
- **THEN** the guard adds nothing

### Requirement: Child roles: Superspec role marker
A subagent-tool start on Claude Code or OpenCode SHALL take its role from the first non-whitespace line of the call's `prompt` input when that line, trailing whitespace removed, is exactly `<!-- superspec:child-role=reviewer-docs -->` or `<!-- superspec:child-role=reviewer-implementation -->` (role `review`) or `<!-- superspec:child-role=writer -->` (role `writer`). The marker SHALL win over the host's agent rules. Any other first line, and a missing or non-string `prompt`, SHALL leave the call to those rules. A marker SHALL NOT change which calls start a child, the role of a shell call or the recorded role of a continued child.

#### Scenario: Marked review on Claude Code
- **WHEN** a Claude Code `Agent` call has `subagent_type: "general-purpose"` and a prompt whose first line is the `reviewer-docs` or `reviewer-implementation` marker
- **THEN** its role is `review`

#### Scenario: Marked review on OpenCode
- **WHEN** an OpenCode `subagent` call has `agent: "general"` and a prompt whose first line is a reviewer marker
- **THEN** its role is `review`

#### Scenario: Marked writer on a search agent
- **WHEN** a call whose agent is a search by the host rules has a prompt starting with the `writer` marker
- **THEN** its role is `writer`

#### Scenario: Blank lines and CRLF before and after the marker
- **WHEN** a prompt is blank lines, then a reviewer marker ending in a carriage return
- **THEN** its role is `review`

#### Scenario: Marker quoted later
- **WHEN** a prompt's first non-whitespace line is other text and a later line is a reviewer marker
- **THEN** the call is classified by the host's agent rules

#### Scenario: Inexact marker
- **WHEN** the first line names another role, or has text before or after the marker
- **THEN** the call is classified by the host's agent rules

#### Scenario: Continued child keeps its role
- **WHEN** an OpenCode `subagent` call names the `sessionID` of a known `writer` child and its prompt starts with a reviewer marker
- **THEN** its role is `writer`

#### Scenario: Unknown OpenCode session takes the marker
- **WHEN** an OpenCode `subagent` call names a `sessionID` the session does not know and its prompt starts with a reviewer marker
- **THEN** its role is `review`

#### Scenario: Marked review on a search agent
- **WHEN** a call whose agent is a search by the host rules has a prompt starting with a reviewer marker
- **THEN** its role is `review`

#### Scenario: No prompt
- **WHEN** a subagent-tool start has no `prompt` input, or one that is not a string
- **THEN** the call is classified by the host's agent rules
