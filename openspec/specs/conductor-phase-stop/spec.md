# conductor-phase-stop Specification

## Purpose

Hold the session that owns a conductor run open until its phase is handed off. The `task-run` skill writes a run mark in the task's worktree, and the session that writes it owns the run; the hooked-rules stop predicate `conductor-phase-open` reads the mark and the owner record at each main-context turn end and blocks the owner once per phase while no hand-off is recorded. Another session in the same checkout ends its turn normally. A checkout with no run mark is never held, and a hand-started session writes none in its own checkout.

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
The file SHALL be read non-blocking, only as a regular file of at most 65,536 bytes that decodes as UTF-8 and parses as a JSON object. A missing file SHALL be no mark. A mark is valid when `launchKey` is a non-empty string, `phase` is `plan` or `implement`, and `handoff` is `null`, `plan-reported`, `waiting` or `pr-armed`; other fields SHALL be ignored. Any other content, or a failed read, SHALL fail the turn end open with the handler's failure notice.

#### Scenario: Malformed mark
- **WHEN** the run mark is not valid JSON, or its `handoff` is `done`
- **THEN** the turn end is not blocked and the runtime shows the handler's failure notice

### Requirement: Conductor-phase-open predicate
When `conductor-phase-open` is switched on and some rule lists it in `stops`, the handler SHALL read the run mark once per turn end, before taking the session lock, and for a `turn.end` in the main agent context with `background` 0 it SHALL block when the run mark has `handoff: null` and its phase, the pair `launchKey` and `phase`, has no run stop record. The predicate MUST NOT depend on the session's apply flag.

#### Scenario: Open phase blocks
- **WHEN** the run mark has `launchKey` `o/r#38 attempt 1`, `phase` `plan` and `handoff: null`, and the main context ends its turn with no background work
- **THEN** the turn end is blocked with text that names `o/r#38 attempt 1` and `plan` and holds the rule's text

#### Scenario: Same phase is released
- **WHEN** the next turn end arrives with the same mark
- **THEN** the turn end is not blocked

#### Scenario: Implement phase blocks again
- **WHEN** the mark is rewritten with `phase` `implement` and `handoff: null`, and the turn ends
- **THEN** the turn end is blocked again

#### Scenario: Lock held at turn end
- **WHEN** the mark has `handoff: null`, the phase has no record, and another dispatch holds the session lock past the wait
- **THEN** the turn end is not blocked, no run stop record is written, and the runtime shows the handler's failure notice

### Requirement: Conductor-phase-open predicate: turn ends that pass
Without a mark, with any `handoff` set, from a subagent, or with background work running, the turn end SHALL pass and nothing SHALL be recorded.

#### Scenario: Handed off
- **WHEN** `handoff` is `plan-reported`, `waiting` or `pr-armed`
- **THEN** the turn end is not blocked and no record is written

#### Scenario: Unmarked session
- **WHEN** a session started by hand ends its turn in a worktree with no run mark
- **THEN** the turn end is not blocked and no record is written

#### Scenario: Subagent or background work
- **WHEN** the mark has `handoff: null` and the `turn.end` comes from a subagent, or has `background: 1`
- **THEN** the handler returns nothing and writes no record

### Requirement: Conductor stop text
The conductor part of a block SHALL be the line "Conductor run `<launchKey>` is in phase `<phase>` and has not handed it off. Go on by the schema's steps (`openspec instructions <step> --change <name>`) and `openspec/decision-policy.md`. If the phase is done, record the hand-off in the run mark as `task-run` says; if you are waiting for the owner, say so and end the turn. The next stop in this phase is not blocked."

#### Scenario: Conductor line of the block
- **WHEN** a turn end is blocked for an open phase
- **THEN** the conductor part of the block starts with the line that begins "Conductor run `<launchKey>` is in phase `<phase>` and has not handed it off." and ends "The next stop in this phase is not blocked."

### Requirement: Conductor stop text: rule texts
The conductor part of a block SHALL be the line, one blank line, then the texts of the rules that list the predicate in name order, capped at 9000 UTF-8 bytes with the line counted against the cap. It SHALL NOT mark the rules as delivered.

#### Scenario: Rule text in the block
- **WHEN** `.agents/hooked-rules/repo-conductor-run.md` lists `conductor-phase-open` and the phase is open
- **THEN** the block holds the conductor line, a blank line and that rule's text

### Requirement: Run stop records and release
The handler SHALL record a blocked phase as `{launchKey, phase, id}` in the session file's `runStops` list when it returns the block, keeping the 40 newest. A session file without `runStops` SHALL read as an empty list, the key SHALL be written only when the list is not empty, and the file's `version` SHALL stay 1. The block's `release` SHALL remove exactly the records that block wrote, under the same window and lock rules as the finalize predicate's release.

#### Scenario: Release re-arms the phase
- **WHEN** the runtime calls the block's `release` and the mark is unchanged
- **THEN** the next turn end blocks again for the same phase

#### Scenario: Older session file
- **WHEN** the session file has `version` 1 and no `runStops` key, and a run phase is open
- **THEN** the turn end is blocked and the file then holds `runStops` with one record, and its other fields unchanged
