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
The hooked-rules handler SHALL keep the run's owner at `<git dir>/agent-harness/conductor-run.owner.json`, in the run mark's git directory, as a JSON object `{launchKey, phase, mark, host, sessionId}`. `mark` is the run mark's file identity `{ino, mtimeMs, size}` from `fstat` when the mark was read. Only the handler SHALL write the record, and it MUST NOT write the run mark.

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
The conductor part of a block SHALL be the line "Conductor run `<launchKey>` is in phase `<phase>` and has not handed it off. Go on by the schema's steps (`openspec instructions <step> --change <name>`) and `openspec/decision-policy.md`. If the phase is done, record the hand-off in the run mark as `task-run` says; if you are waiting for the owner, say so and end the turn. The next stop in this phase is not blocked."

#### Scenario: Conductor line of the block
- **WHEN** a turn end is blocked for an open phase
- **THEN** the conductor part of the block starts with the line that begins "Conductor run `<launchKey>` is in phase `<phase>` and has not handed it off." and ends "The next stop in this phase is not blocked."

### Requirement: Conductor stop text: rule texts
The conductor part of a block SHALL be the line, one blank line, then the texts of the rules that list the predicate in name order, capped at 9000 UTF-8 bytes with the line counted against the cap. It SHALL NOT mark the rules as delivered.

#### Scenario: Rule text in the block
- **WHEN** the enabled shipped rule `conductor-run` lists `conductor-phase-open` and the phase is open
- **THEN** the block holds the conductor line, a blank line and that rule's text

### Requirement: Run stop records and release
The handler SHALL record a blocked phase as `{launchKey, phase, id}` in the session file's `runStops` list when it returns the block, keeping the 40 newest. A session file without `runStops` SHALL read as an empty list, the key SHALL be written only when the list is not empty, and the file's `version` SHALL stay 1. The block's `release` SHALL remove exactly the records that block wrote, under the same window and lock rules as the finalize predicate's release.

#### Scenario: Release re-arms the phase
- **WHEN** the runtime calls the block's `release` and the mark is unchanged
- **THEN** the next turn end blocks again for the same phase

#### Scenario: Older session file
- **WHEN** the session file has `version` 1 and no `runStops` key, and a run phase is open
- **THEN** the turn end is blocked and the file then holds `runStops` with one record, and its other fields unchanged
