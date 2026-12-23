# conductor-phase-stop Specification

## Purpose

Hold the session that owns a conductor run open until its phase is handed off. The `task-run` skill writes a run mark in the task's worktree, and the session that writes it owns the run; the stop predicate `conductor-phase-open` of the `conductor-guards` plug-in, which the rule engine loads, reads the mark and the owner record at each main-context turn end and blocks the owner once per phase while no hand-off is recorded. Another session in the same checkout ends its turn normally. A checkout with no run mark is never held, and a hand-started session writes none in its own checkout.

## Requirements

### Requirement: Run mark as the predicate reads it
The `conductor-phase-open` predicate SHALL read only the run mark of the event's own checkout: `<git dir>/agent-harness/conductor-run.json`, where `<git dir>` is the checkout's `.git` directory, or the `gitdir:` target of its `.git` file resolved against the checkout. The checkout is the event root, or its nearest ancestor with a `.git` directory or file. The handler MUST find it from the filesystem without running git.

#### Scenario: Mark in a linked worktree
- **WHEN** a linked worktree's `.git` file points to `<common>/worktrees/t1` and `<common>/worktrees/t1/agent-harness/conductor-run.json` has `handoff: null`
- **THEN** a turn end in that worktree sees the mark

#### Scenario: Mark in a sibling worktree only
- **WHEN** a linked worktree has a run mark with `handoff: null` and the turn ends in the main checkout, which has none
- **THEN** the turn end is not blocked and nothing is recorded

### Requirement: Run mark as the predicate reads it: reading the file
The file SHALL be read non-blocking, only as a regular file of at most 65,536 bytes that decodes as UTF-8 and parses as a JSON object. A missing file SHALL be no mark. A mark is valid when `launchKey` is a non-empty string, `phase` is `plan` or `implement`, and `handoff` is `null`, `plan-reported`, `waiting`, `pr-armed`, `item-closed`, `step-done`, `step-question`, `step-waiting` or `step-stopped`; other fields SHALL be ignored. Any other content, or a failed read, SHALL fail the turn end open with the handler's failure notice.

#### Scenario: Malformed mark
- **WHEN** the run mark is not valid JSON, or its `handoff` is `done`
- **THEN** the turn end is not blocked and the runtime shows the handler's failure notice

#### Scenario: Item run closed
- **WHEN** the run mark's `handoff` is `item-closed`
- **THEN** the mark is valid, and its other fields are read as for any hand-off

#### Scenario: Workflow step handed off
- **WHEN** the run mark's `handoff` is `step-waiting`, or any other `step-` value of the four, and its `run` field replaces `conductorThread`
- **THEN** the mark is valid, the phase counts as handed off, and the turn end is not blocked

### Requirement: Run owner record
The plug-in `conductor-guards` SHALL keep the run's owner at `<git dir>/agent-harness/conductor-run.owner.json`, in the run mark's git directory, as a JSON object `{launchKey, phase, mark, host, sessionId}`. `mark` is the run mark's file identity `{ino, mtimeMs, size}` from `fstat` when the mark was read. Only the plug-in SHALL write the record, and it MUST NOT write the run mark.

#### Scenario: Record beside the mark
- **WHEN** a linked worktree's run mark is at `<common>/worktrees/t1/agent-harness/conductor-run.json` and the run is claimed
- **THEN** the record is at `<common>/worktrees/t1/agent-harness/conductor-run.owner.json`, and the mark's bytes are unchanged

### Requirement: Run owner record: reading and matching
The record SHALL be read under the run mark's reading rules: non-blocking, a regular file of at most 65,536 bytes, UTF-8, a JSON object. It is valid when `launchKey`, `host` and `sessionId` are non-empty strings, `phase` is `plan` or `implement`, and `mark` holds three finite numbers. A valid record **matches** the current mark when its `launchKey`, `phase`, `mark.ino`, `mark.mtimeMs` and `mark.size` all equal the mark's.

#### Scenario: Matching record
- **WHEN** the owner record has the mark's `launchKey`, `phase`, and current inode, mtime and size
- **THEN** the record matches the mark

#### Scenario: Rewritten mark
- **WHEN** the mark is rewritten with `mv`, keeping its `launchKey` and `phase` but getting a new inode
- **THEN** the old owner record no longer matches the mark

### Requirement: Run owner claim
On a `tool.after` with `ok` true for a shell tool, from the main agent context, with a non-empty `sessionId`, the handler SHALL claim the run when `conductor-phase-open` is switched on, some rule lists it in `stops`, the event has not expired, the checkout has a valid run mark (any `handoff`), and the owner record is absent, unreadable, invalid or does not match the mark. It SHALL NOT replace a record that matches the mark.

#### Scenario: Task thread claims its mark write
- **WHEN** the task thread's shell command writes a new run mark and its `tool.after` arrives with `ok` true
- **THEN** the owner record names the task thread's `host` and `sessionId`, and the mark's `launchKey`, `phase` and file identity

#### Scenario: Reviewer does not take a claimed run
- **WHEN** the owner record matches the mark and names the task thread, and a nested reviewer session in the same checkout finishes a shell call
- **THEN** the owner record is unchanged

#### Scenario: Restarted task thread claims again
- **WHEN** the owner record names an earlier session, and a session with a new id rewrites the mark, with `phase` `implement` or with the same phase
- **THEN** that session's shell `tool.after` replaces the owner record with its own `host` and `sessionId`

#### Scenario: No claim outside a successful main-context shell call
- **WHEN** the `tool.after` has `ok` false, comes from a subagent, is for a non-shell tool, or no rule lists `conductor-phase-open`
- **THEN** no owner record is written

### Requirement: Run owner claim: writing and errors
A claim SHALL write `{launchKey, phase, mark, host, sessionId}` for the event's session to a temporary file in the record's directory, then rename it over the record. A claim SHALL be best effort: any error during it, including a damaged mark or an unreadable rules folder, SHALL be dropped. The `tool.after` result SHALL be the one rule delivery gives without the claim.

#### Scenario: Claim error is dropped
- **WHEN** the run mark is not valid JSON and a shell `tool.after` arrives
- **THEN** no owner record is written, and the event's result is the same as without the claim

### Requirement: Conductor-phase-open predicate: owned elsewhere
The run SHALL be owned elsewhere when the owner record matches the mark and its `host` or `sessionId` differs from the event's. A missing, unreadable or invalid owner record, or one that does not match the mark, SHALL count as no owner: the predicate then behaves as for the owner (once per phase), and no failure notice is shown for the record.

#### Scenario: No owner record holds as before
- **WHEN** the mark has `handoff: null`, the phase has no run stop record, and the owner record is missing, is not valid JSON, or names another `launchKey`, `phase` or file identity
- **THEN** the main context's turn end is blocked as for the owner, and no failure notice is shown for the owner record

### Requirement: Conductor-phase-open predicate
When `conductor-phase-open` is switched on and some rule lists it in `stops`, the handler SHALL read the run mark with its file identity, and for an open phase the owner record, once per turn end before taking the session lock. For a `turn.end` in the main agent context with `background` 0, it SHALL block when the mark has `handoff: null`, its phase (`launchKey` and `phase`) has no run stop record, and the run is not owned elsewhere. The predicate MUST NOT depend on the session's apply flag.

#### Scenario: Open phase blocks
- **WHEN** the run mark has `launchKey` `o/r#38 attempt 1`, `phase` `plan` and `handoff: null`, the owner record matches the mark and names this session, and the main context ends its turn with no background work
- **THEN** the turn end is blocked with text that names `o/r#38 attempt 1` and `plan` and holds the rule's text

#### Scenario: Same phase is released
- **WHEN** the next turn end arrives with the same mark
- **THEN** the turn end is not blocked

#### Scenario: Implement phase blocks again
- **WHEN** the mark is rewritten with `phase` `implement` and `handoff: null`, the session claims it, and the turn ends
- **THEN** the turn end is blocked again

#### Scenario: Lock held at turn end
- **WHEN** the mark has `handoff: null`, the phase has no record, and another dispatch holds the session lock past the wait
- **THEN** the turn end is not blocked, no run stop record is written, and the runtime shows the handler's failure notice

### Requirement: Conductor-phase-open predicate: turn ends that pass
The turn end SHALL pass, and nothing SHALL be recorded, when there is no mark, when `handoff` is set, when it comes from a subagent, when background work is running, or when the run is owned elsewhere. A session for which the run is owned elsewhere SHALL take no session lock for the conductor predicate, and the finalize predicate SHALL still apply to it.

#### Scenario: Handed off
- **WHEN** `handoff` is any non-null value: `plan-reported`, `waiting`, `pr-armed`, `item-closed`, `step-done`, `step-question`, `step-waiting` or `step-stopped`
- **THEN** the turn end is not blocked and no record is written

#### Scenario: Unmarked session
- **WHEN** a session started by hand ends its turn in a worktree with no run mark
- **THEN** the turn end is not blocked and no record is written

#### Scenario: Subagent or background work
- **WHEN** the mark has `handoff: null` and the `turn.end` comes from a subagent, or has `background: 1`
- **THEN** the handler returns nothing and writes no record

#### Scenario: Nested reviewer in the run's checkout is not held
- **WHEN** the mark has `handoff: null`, the owner record matches the mark and names the task thread, and a nested `claude -p` reviewer or `opencode run` fixer session in the same checkout ends its turn
- **THEN** the handler returns no block for the conductor predicate, and no run stop record is written

#### Scenario: Finalize still applies to a non-owner
- **WHEN** the run is owned elsewhere, the session's apply flag is set, a rule lists `superspec-finalize-pending`, and a change is pending finalize
- **THEN** the turn end is blocked with the finalize part only, and no run stop record is written

### Requirement: Conductor stop text
The conductor part of a block SHALL be the line "Conductor run `<launchKey>` is in phase `<phase>` and has not handed it off. Go on by the schema's steps (`openspec instructions <step> --change <name>`) and `openspec/decision-policy.md`. If the phase is done, record the hand-off in the run mark as `task-run` says; if you are waiting for the owner, say so, record `waiting` there and end the turn. The next stop in this phase is not blocked."

#### Scenario: Conductor line of the block
- **WHEN** a turn end is blocked for an open phase
- **THEN** the conductor part of the block starts with the line that begins "Conductor run `<launchKey>` is in phase `<phase>` and has not handed it off." and ends "The next stop in this phase is not blocked."

### Requirement: Conductor stop text: rule texts
The conductor part of a block SHALL be the line, one blank line, then the texts of the rules that list the predicate in name order, capped at 9000 UTF-8 bytes with the line counted against the cap. It SHALL NOT mark the rules as delivered.

#### Scenario: Rule text in the block
- **WHEN** the enabled shipped rule `conductor-run` lists `conductor-phase-open` and the phase is open
- **THEN** the block holds the conductor line, a blank line and that rule's text

### Requirement: Run stop records and release
The engine SHALL record a blocked phase, identified by `launchKey` and `phase`, in the session file's stop records when it returns the block, keeping the 40 newest of this stop, apart from the records of any other stop. The block's `release` SHALL remove exactly the records that block wrote, under the same window and lock rules as the finalize predicate's release.

#### Scenario: Release re-arms the phase
- **WHEN** the runtime calls the block's `release` and the mark is unchanged
- **THEN** the next turn end blocks again for the same phase

#### Scenario: Older session file
- **WHEN** the state folder of the earlier `hooked-rules` tool holds a session file with a `runStops` list, and a run phase is open in the same session
- **THEN** the turn end is blocked, the engine's session file holds one record of the phase, and the earlier file is neither read nor changed

#### Scenario: Records of another stop
- **WHEN** the session file holds records of `superspec-finalize-pending` and a run phase is open
- **THEN** the turn end is blocked, one record of the run phase is added, and the other records and every slot are unchanged

### Requirement: Conductor rule text
`conductor-run.md` SHALL list only `stops: ["conductor-phase-open"]`, with no `skills` or other trigger. Its text SHALL tell the agent to finish the phase by the schema or to record the hand-off in the run mark as `task-run` says, and SHALL restate no Superspec step.

#### Scenario: Stop-only delivery
- **WHEN** an agent in this repository invokes any skill or runs any command
- **THEN** `conductor-run.md` is not delivered; it arrives only in a conductor stop block

### Requirement: Conductor rule text: waiting
The text of `conductor-run.md` SHALL say that on Claude Code a conductor run starts host subagents in the foreground (`Agent` with `run_in_background: false`), so that the turn waits on the call; that ending the turn is the correct way to wait for work whose end the host reports to the thread and that does not block the turn (a subagent still running after its call, a background command on Claude Code); that the stop hook does not hold a turn while host subagents run; that for other waits this stop comes once per phase, and the agent says what it waits for, records the hand-off `waiting` as `task-run` says and ends the turn again; and that the agent MUST NOT poll in a loop. Its front matter SHALL stay as "Conductor rule text" requires.

#### Scenario: Waiting is a correct turn end
- **WHEN** a conductor stop block carries `conductor-run.md`
- **THEN** its text says to start host subagents on Claude Code with `run_in_background: false`, that ending the turn is the correct way to wait for work whose end the host reports to the thread, names a subagent still running after its call and a background command on Claude Code, names no pull request watch, says that the stop hook does not hold a turn while host subagents run, that for other waits this stop comes once per phase and the agent records `waiting` and ends the turn again, and that the agent must not poll with `sleep`, `git log` or `gh pr checks`

#### Scenario: Example copy matches
- **WHEN** the `agent-harness-conductor-guards` skill's `SKILL.md` shows the example of the shipped rule `conductor-run`
- **THEN** the example's front matter and text equal `modules/execution/rules/conductor-run.md`

### Requirement: Foreground subagents in a conductor run
At `tool.before`, the guard of the plug-in `conductor-guards` SHALL deny a call when all of these hold: the host is Claude Code; the call is its in-session subagent tool (`Agent` or `Task`, with no `isolation` of `worktree` or `remote`), whatever the subagent type, search agents such as `Explore` included; the call is made by the main agent, not by a subagent; its input does not have `run_in_background` set to the boolean `false`, a missing field counting as background; the engine's `stops` settings lists `conductor-phase-open`; and the event checkout has a run mark at `<git dir>/agent-harness/conductor-run.json` that is not owned by another session. No rule needs to list the predicate for this check.

#### Scenario: Background subagent in a conductor run
- **WHEN** the main agent of the session that owns the run calls `Agent` without `run_in_background`, with it `true`, or with the string `"false"`
- **THEN** the call is denied with the deny text and no child entry is recorded

#### Scenario: Any hand-off
- **WHEN** the run mark's `handoff` is `plan-reported`, `waiting` or `pr-armed` and the owner calls `Agent` in the background
- **THEN** the call is denied

#### Scenario: Retry in the foreground
- **WHEN** the same agent then makes the same call with `run_in_background: false`
- **THEN** the foreground check returns no deny and the existing handling (the writable-child guard, the command gates) decides the call; another open writer can still deny it

#### Scenario: Search agent
- **WHEN** the owner's main agent calls `Agent` with `subagent_type` `Explore` in the background while a writer entry is open
- **THEN** the call is denied; for its foreground retry the foreground check returns no deny and the existing handling (the writable-child guard, the command gates) decides the call, which allows a search and records nothing

#### Scenario: Not a conductor run
- **WHEN** the checkout has no run mark, or the engine's `stops` settings does not list `conductor-phase-open`
- **THEN** for a background `Agent` call the foreground check returns no deny and the existing handling (the writable-child guard, the command gates) decides the call

#### Scenario: Other callers and hosts
- **WHEN** a subagent calls `Agent` in the background, a call has `isolation` `worktree`, the call is `SendMessage`, or the host is OpenCode
- **THEN** the foreground check returns no deny and the existing handling (the writable-child guard, the command gates) decides the call; for example a `SendMessage` that revives a known writer while a review is open is still denied by the guard

### Requirement: Foreground subagents in a conductor run: ownership
A run SHALL be owned by another session when its owner record (`<git dir>/agent-harness/conductor-run.owner.json`) matches the current mark (launch key, phase and file identity) and names another host or session id; then the foreground check returns no deny. A missing, unreadable or invalid owner record, or one for another mark identity, SHALL be no owner, as for the conductor stop: the call is checked as the run's own. So while no owner record matches the mark, every main agent in the checkout is denied a background subagent call, a `claude -p` reviewer session included; its foreground retry passes this check, so the deny costs one retry. Two gaps are accepted: another session's main-context shell call can complete first after a mark write and claim the run (`task-run` writes each mark in its own foreground shell call while no reviewer runs, which makes this rare); and a task thread resumed under a new session id keeps the old session's matching record. The claim is best effort (it is not locked, so concurrent claims can race), so in these cases the task thread gets no deny until no valid owner record matching the current mark names another session (a mark rewrite gives a new identity; a stale, invalid or unreadable record left on disk does not stop the deny); the texts still ask it for the foreground.

#### Scenario: Run owned by another session
- **WHEN** a `claude -p` reviewer session in the run's worktree calls `Agent` in the background while the owner record names the task thread's session for the current mark
- **THEN** the foreground check returns no deny and the existing handling (the writable-child guard, the command gates) decides the call

#### Scenario: Owned elsewhere after a hand-off
- **WHEN** the mark's `handoff` is `pr-armed` and a valid owner record matching the mark names another session
- **THEN** the foreground check returns no deny for that session's background call (unlike the turn-end stop, ownership is checked whatever the hand-off)

#### Scenario: Owner record names this session
- **WHEN** the owner record matches the mark and names this session
- **THEN** a background call is denied

#### Scenario: Ownership unknown
- **WHEN** the owner record is missing, not valid JSON, or holds an older mark identity
- **THEN** a background call from any session's main agent in the checkout is denied

### Requirement: Foreground subagents in a conductor run: order and failure
This check SHALL come before the writable-child guard of `superspec-guards`. When it denies, that guard, when installed, SHALL still make its best-effort update for the event's `finishedIds` (closing those entries) and `waitingIds` (marking those entries waiting). An update that cannot read or lock the session file is skipped silently, and the deny is still returned. A denied call SHALL record no child start. On any failure reading the run mark (an unreadable path, a damaged file, an invalid mark) the foreground check SHALL return no deny; the existing handling still decides the call.

#### Scenario: Deny with a completion notice
- **WHEN** the root has an open writer entry `a1`, and a background `Agent` call carrying `finishedIds: ["a1"]` is denied
- **THEN** the deny is returned and no entry is recorded; when the best-effort update succeeds, entry `a1` is closed and the foreground retry is not denied as a second writer unless another entry blocks it (a synthetic handler event: Claude Code carries these ids on root prompts, not on `PreToolUse`)

#### Scenario: Session update fails
- **WHEN** a background `Agent` call carrying `finishedIds` is denied and the session update fails with an error that settles before the hook's deadline (the file cannot be read, locked or written)
- **THEN** the deny is still returned and the session state is unchanged

#### Scenario: Damaged mark
- **WHEN** the run mark is not valid JSON
- **THEN** for a background `Agent` call the foreground check returns no deny and the existing handling (the writable-child guard, the command gates) decides the call

### Requirement: Foreground subagents in a conductor run: deny text
The deny text SHALL be exactly: `conductor-guards: a conductor run starts subagents in the foreground so the owner sees their work in T3. Make the same call again with run_in_background: false.`

#### Scenario: Deny text
- **WHEN** a background `Agent` call is denied in a conductor run
- **THEN** the deny text is the text above

### Requirement: Conductor guards plug-in
The module `execution` SHALL ship the plug-in `conductor-guards`, which offers the stop `conductor-phase-open`, the proof `head-review`, the foreground check and the owner claim, and ships the rules `conductor-run` and `head-review-ready`, written in `modules/execution/rules/`. The `agent-harness-conductor-guards` skill SHALL state what they need (`conductor-run` the project conductor and the stop `conductor-phase-open`, `head-review-ready` the proof `head-review`) and SHALL describe the run mark, the stop, the foreground check and the head review. Without the plug-in none of them SHALL act, and the rest of the engine SHALL be unchanged.

#### Scenario: The rules are in the built tool
- **WHEN** the build runs
- **THEN** `dist/skills/harness-setup/assets/conductor-guards/rules/` holds exactly `conductor-run.md` and `head-review-ready.md`

#### Scenario: Without the plug-in
- **WHEN** a checkout has an open run mark, the engine is installed and `conductor-guards` is not
- **THEN** the turn end is not blocked and a background subagent is not denied
