## MODIFIED Requirements

### Requirement: Denial of a second child
At `tool.before` the handler SHALL deny a `writer` start while an open `writer` or `review` entry counts against it, and a `review` start while an open `writer` entry counts against it. From the root context every open entry of the session SHALL count; from a subagent context only the entries that context started. This guard SHALL never deny or record a `search` start; in a conductor run the hooked-rules foreground check (`hooked-rules-delivery`, "Foreground subagents in a conductor run") MAY still deny a background search start before this guard sees it. This guard's decision and recording SHALL apply to the calls that get no deny from that foreground check; a call the foreground check denies never reaches this guard. This SHALL apply with or without a conductor run mark.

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
The check and the recording of an allowed start SHALL happen under the session lock, and the entry SHALL be written before the allow is returned. A start that passes the hooked-rules foreground check (`hooked-rules-delivery`, "Foreground subagents in a conductor run") and whose call id is missing or not a non-empty string SHALL be allowed and not recorded, with the guard's fail-open notice at its `tool.after`; a background subagent start the foreground check denies is denied whatever its call id.

#### Scenario: Parallel starts in one message
- **WHEN** two `writer` starts that get no foreground deny (for example two `Agent` calls with `run_in_background: false`) reach `tool.before` one after the other before either child ends
- **THEN** the first is allowed and recorded and the second is denied by this guard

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
