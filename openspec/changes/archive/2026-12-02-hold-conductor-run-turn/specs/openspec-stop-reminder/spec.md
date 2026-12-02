## MODIFIED Requirements

### Requirement: Stop predicates switched on by config
The `hooked-rules` section of `.agents/harness.json` SHALL accept one key, `stops`, a list of predicate names. The known predicates SHALL be `conductor-phase-open` and `superspec-finalize-pending`. An unknown key, an unknown predicate, a duplicate entry or a value that is not a list of strings SHALL be an error for `install`, `update` and `check`. A missing `stops` key or an empty list SHALL switch no predicate on, and the handler SHALL then never block at a turn end. A rule that lists a known predicate the section does not switch on SHALL be a rule error.

#### Scenario: Switched on
- **WHEN** `.agents/harness.json` has `"hooked-rules": {"stops": ["superspec-finalize-pending"]}` and `check` runs
- **THEN** `check` passes the config section

#### Scenario: Both switched on
- **WHEN** the section is `{"stops": ["conductor-phase-open", "superspec-finalize-pending"]}` and `check` runs
- **THEN** `check` passes the config section

#### Scenario: Unknown predicate
- **WHEN** the section is `{"stops": ["finalize-later"]}` and `check` runs
- **THEN** it exits non-zero naming `finalize-later` and the known predicates

#### Scenario: Rule names a predicate that is not switched on
- **WHEN** the section is `{"stops": ["superspec-finalize-pending"]}` and a rule lists `conductor-phase-open` in `stops`
- **THEN** the rule is an error that says to switch `conductor-phase-open` on in `.agents/harness.json`

#### Scenario: Not switched on
- **WHEN** the section is `{}` and a turn end arrives in an armed session with a pending change
- **THEN** the handler returns nothing

#### Scenario: Invalid config at runtime
- **WHEN** the section is `{"stops": "superspec-finalize-pending"}` and a session starts
- **THEN** the session-start report names the `.agents/harness.json` error, and no turn end blocks

### Requirement: Once-per-phase block at turn end
At a `turn.end` in the main agent context with `background` 0, in an armed session, while some rule lists `superspec-finalize-pending` in `stops` and that predicate is switched on, the handler SHALL return a `block` for the first pending change by name whose phase has no stop record, and at most one change SHALL block per turn end. A phase SHALL be the change name, the newest apply iteration, and the verify state: `pass` when that iteration's `verify.md` has a ticked `✅ PASS` or `⚠️ PASS WITH WARNINGS` box, otherwise `none`. The scenarios below concern this predicate only; `conductor-phase-open` has its own rules (capability `conductor-phase-stop`).

#### Scenario: First stop after apply
- **WHEN** an armed session's main context ends its turn and `add-x` is pending with no stop record
- **THEN** the turn end is blocked with text that names `add-x` and holds the stop rule's text

#### Scenario: Second stop in the same phase
- **WHEN** the next turn end arrives and `add-x` is still pending at the same iteration and verify state
- **THEN** the turn end is not blocked

#### Scenario: New phase blocks again
- **WHEN** verify then records a pass for the same iteration and the turn ends
- **THEN** the turn end is blocked again for `add-x`

#### Scenario: Subagent or running subagents
- **WHEN** a pending change exists and the `turn.end` comes from a subagent, or has `background: 1`
- **THEN** the handler returns nothing and writes no record

#### Scenario: Lock held at turn end
- **WHEN** another dispatch holds the session lock past the wait and an armed session ends its turn with a pending change
- **THEN** the turn end is not blocked, no stop record is written, and the runtime shows the handler's failure notice

#### Scenario: Unarmed session
- **WHEN** a session that never invoked the apply skill named `add-x` in an `openspec` call and ends its turn, and no run mark has an open phase
- **THEN** the turn end is not blocked

### Requirement: Stop block text and record
The finalize part of the block text SHALL be the stop line naming the change, one blank line, then the texts of the rules that list the predicate in name order, capped at 9000 UTF-8 bytes as for delivery, with the stop line counted against the cap; when no rule text fits, that part SHALL be the stop line alone. When it is the only part, it is the whole block text. The handler SHALL record the phase in the session's stop records when it returns the block and keep the 40 newest records. It SHALL NOT mark the rules as delivered.

#### Scenario: Rules stay undelivered
- **WHEN** a stop block included a rule that also lists `openspec-verify-change` and that skill is invoked next
- **THEN** the rule is delivered at the skill

### Requirement: Undelivered block is not recorded
The block result SHALL carry a `release` that removes the stop records it wrote, finalize and run records alike, so that a block the runtime does not deliver blocks again at the next turn end. The release SHALL be bounded by its own window from the moment it is called, not by the event's deadline. A record whose removal fails SHALL stay.

#### Scenario: Release after the event deadline
- **WHEN** `release` is called after the turn-end event's deadline has passed
- **THEN** the stop record is still removed

#### Scenario: Superseded on OpenCode
- **WHEN** the runtime calls the block's `release` because a newer run overtook it
- **THEN** the stop record for that phase is gone, and the next turn end blocks for the same change

### Requirement: Coexists with other turn-end blocks
The stop reminder SHALL return its own `block`, independent of any other handler's turn-end result, so the runtime joins it with, for example, the verify gate's block in handler-name order. The stop line SHALL tell the agent to run verify if it has not run, then finalize, and to say which rule or instruction stops it otherwise. When `conductor-phase-open` also blocks the same turn end, the handler SHALL return one block whose text is each predicate's part in predicate name order, joined by one blank line, and one `release` that removes every record that block wrote.

#### Scenario: Verify gate also blocks
- **WHEN** the verify gate blocks a turn end on a failing check and the stop reminder blocks the same turn end
- **THEN** the host receives both texts, hooked-rules first

#### Scenario: Both predicates block
- **WHEN** an armed session has a pending change and the worktree's run mark has an open phase, and the turn ends
- **THEN** one block holds the conductor part, a blank line, then the finalize part, and both phases are recorded
