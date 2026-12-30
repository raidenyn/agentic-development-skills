# openspec-stop-reminder Specification

## Purpose

Block a turn end once per OpenSpec change that has an apply receipt and no finalize receipt, and point the agent at verify and finalize.

## Requirements

### Requirement: Stop predicates switched on by config
The plug-in `superspec-guards` SHALL offer the stop `superspec-finalize-pending`. The stop SHALL act only when the `stops` list of the `rule-engine` settings names it, as `hooked-rules-delivery` defines the section (Requirement: Config section and rules folder).

#### Scenario: Switched on
- **WHEN** `.agents/harness.json` has `"rule-engine": {"stops": ["superspec-finalize-pending"]}`, `superspec-guards` is installed, and the engine's `check` runs
- **THEN** `check` passes the config section

#### Scenario: Both switched on
- **WHEN** the section is `{"stops": ["conductor-phase-open", "superspec-finalize-pending"]}`, both plug-ins are installed, and `check` runs
- **THEN** `check` passes the config section

#### Scenario: Unknown predicate
- **WHEN** the section is `{"stops": ["finalize-later"]}` and `check` runs
- **THEN** it exits non-zero naming `finalize-later` and the stops the loaded plug-ins offer

#### Scenario: Invalid config at runtime
- **WHEN** the section is `{"stops": "superspec-finalize-pending"}` and a session starts
- **THEN** the session-start report names the `.agents/harness.json` error, and no turn end blocks

#### Scenario: Stops next to shipped rules
- **WHEN** the section is `{"stops": ["superspec-finalize-pending"], "rules": ["superspec-finalize"]}` and `check` runs
- **THEN** `check` passes the config section

### Requirement: Stop predicates switched on by config: predicates not switched on
A missing `stops` key or an empty list SHALL switch no predicate on, and the handler SHALL then never block at a turn end. A rule that lists a known predicate the section does not switch on SHALL be a rule error.

#### Scenario: Rule names a predicate that is not switched on
- **WHEN** the section is `{"stops": ["superspec-finalize-pending"]}` and a rule lists `conductor-phase-open` in `stops`
- **THEN** the rule is an error that says to switch `conductor-phase-open` on in `.agents/harness.json`

#### Scenario: Not switched on
- **WHEN** the section is `{}` and a turn end arrives in an armed session with a pending change
- **THEN** the handler returns nothing

### Requirement: Arming by the apply skill
A session SHALL be armed when the `openspec-apply-change` skill is invoked in any of its agent contexts: a `tool.after` with `ok: true`, `skillVia: "call"` and a `skill` whose part after the last `:` is `openspec-apply-change`, or a `prompt` whose first word is `/<skill>` with the same part after the last `:`. A read of the skill's `SKILL.md` SHALL NOT arm. The flag SHALL be session-wide and SHALL survive a compaction.

#### Scenario: Skill call arms
- **WHEN** a subagent's `tool.after` carries `skill: "openspec-apply-change"`, `skillVia: "call"` and `ok: true`
- **THEN** the session is armed for the main context's turn ends

#### Scenario: Namespaced skill call arms
- **WHEN** a `tool.after` carries `skill: "superspec:openspec-apply-change"`, `skillVia: "call"` and `ok: true`
- **THEN** the session is armed

#### Scenario: Namespaced prompt arms
- **WHEN** a `prompt` is `/superspec:openspec-apply-change add-x`
- **THEN** the session is armed, and `add-x` is not added to the change set

#### Scenario: Skill file read does not arm
- **WHEN** the only apply event is a `tool.after` of kind `read` with `skill: "openspec-apply-change"` and `skillVia: "read"`
- **THEN** the session is not armed and no turn end blocks

### Requirement: Session change set
A successful `tool.after` of kind `shell` whose command contains the word `openspec` SHALL add every change name given as `--change <name>` or `--change=<name>`, quoted with `"` or `'` or not, to the session's change set. A name SHALL match `[a-z0-9][a-z0-9-]{0,63}` and be followed by no further name character. A recorded name SHALL move to the newest end, and only the 20 newest SHALL be kept. A failed command SHALL record nothing.

#### Scenario: Status call records the change
- **WHEN** `openspec status --change "add-x" --json` succeeds
- **THEN** `add-x` is in the session's change set

#### Scenario: Failed call
- **WHEN** `openspec instructions apply --change add-x` arrives with `ok: false`
- **THEN** the change set is unchanged

#### Scenario: Name too long
- **WHEN** a successful command passes `--change` with a 65-character name
- **THEN** nothing is recorded

### Requirement: Finalize-pending predicate
A recorded change SHALL be pending when a searched checkout has `openspec/changes/<name>/apply.md`, none has its `finalize.md` or an archive directory `<YYYY-MM-DD>-<name>`, and the `verify.md` beside the newest `apply.md` has no ticked `❌ FAIL` box for its iteration. The newest is the highest `**Iteration**:` (0 when missing), first checkout on a tie. A receipt over 65,536 bytes SHALL make its change not pending; an unreadable one SHALL fail the turn end open with the manual notice.

#### Scenario: Oversized receipt
- **WHEN** `add-x/apply.md` is 70,000 bytes
- **THEN** `add-x` is not pending and no notice is given

#### Scenario: Applied, not finalized
- **WHEN** `openspec/changes/add-x/apply.md` exists and no `finalize.md` exists anywhere
- **THEN** `add-x` is pending

#### Scenario: Finalized in another worktree
- **WHEN** this checkout has `add-x/apply.md` and a linked worktree has `add-x/finalize.md`
- **THEN** `add-x` is not pending

#### Scenario: Archived with a longer name
- **WHEN** the archive holds `2026-11-28-hook-add-x` and the change is `add-x`
- **THEN** the archive does not clear `add-x`

#### Scenario: Verify failed
- **WHEN** `add-x/verify.md` records the same iteration as the newest `apply.md` and has `- [x] ❌ FAIL` ticked
- **THEN** `add-x` is not pending

#### Scenario: Unreadable receipt
- **WHEN** `add-x/apply.md` is a directory or not valid UTF-8
- **THEN** the turn end is not blocked and the runtime gives the handler's failure notice

### Requirement: Searched checkouts
The predicate SHALL search the checkout that holds the event's repository root (the nearest ancestor with a `.git` directory or file when the root is a subdirectory), then the main working tree of its git common directory (only when that directory is named `.git` and the repository is not bare), then at most 32 linked worktrees in `worktrees/` name order. Each checkout SHALL be visited once by real path, and a candidate that is not an existing directory SHALL be skipped.

#### Scenario: Plain checkout
- **WHEN** the repository has no linked worktrees
- **THEN** only the repository root is searched

#### Scenario: Nested repository root
- **WHEN** the event's repository root is a subdirectory of the checkout
- **THEN** the checkout itself is searched, not the subdirectory

### Requirement: Once-per-phase block at turn end
At a `turn.end` in the main agent context with `background` 0, in an armed session, while some rule lists `superspec-finalize-pending` in `stops` and that predicate is switched on, the stop SHALL give a part of the engine's `block` for the first pending change by name whose phase has no stop record, and at most one change SHALL block per turn end. The scenarios below concern this predicate only; `conductor-phase-open` has its own rules (capability `conductor-phase-stop`).

#### Scenario: First stop after apply
- **WHEN** an armed session's main context ends its turn and `add-x` is pending with no stop record
- **THEN** the turn end is blocked with text that names `add-x` and holds the stop rule's text

#### Scenario: Subagent or running subagents
- **WHEN** a pending change exists and the `turn.end` comes from a subagent, or has `background: 1`
- **THEN** the handler returns nothing and writes no record

#### Scenario: Lock held at turn end
- **WHEN** another dispatch holds the session lock past the wait and an armed session ends its turn with a pending change
- **THEN** the turn end is not blocked, no stop record is written, and the runtime shows the handler's failure notice

#### Scenario: Unarmed session
- **WHEN** a session that never invoked the apply skill named `add-x` in an `openspec` call and ends its turn, and no run mark has an open phase
- **THEN** the turn end is not blocked

### Requirement: Once-per-phase block at turn end: phase
A phase SHALL be the change name, the newest apply iteration, and the verify state: `pass` when that iteration's `verify.md` has a ticked `✅ PASS` or `⚠️ PASS WITH WARNINGS` box, otherwise `none`.

#### Scenario: Second stop in the same phase
- **WHEN** the next turn end arrives and `add-x` is still pending at the same iteration and verify state
- **THEN** the turn end is not blocked

#### Scenario: New phase blocks again
- **WHEN** verify then records a pass for the same iteration and the turn ends
- **THEN** the turn end is blocked again for `add-x`

### Requirement: Stop block text and record
The finalize part of the block text SHALL be the stop line naming the change, one blank line, then the texts of the rules that list the predicate in name order, capped at 9000 UTF-8 bytes as for delivery, with the stop line counted against the cap; when no rule text fits, that part SHALL be the stop line alone. When it is the only part, it is the whole block text.

#### Scenario: No rule text fits
- **WHEN** no rule text fits under the cap
- **THEN** the finalize part of the block text is the stop line alone

### Requirement: Stop block text and record: record
The handler SHALL record the phase in the session's stop records when it returns the block and keep the 40 newest records. It SHALL NOT mark the rules as delivered.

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

### Requirement: Release window
A release that cannot write within its own window SHALL keep the record and resolve. The in-process queue wait and every lock wait SHALL be bounded by the same window, and liveness SHALL be checked after the final ownership read, immediately before the write. The block SHALL carry no `ack`, and a runtime that delivers it SHALL discard its release callback without invoking it.

#### Scenario: Release held past its window
- **WHEN** another dispatch holds the session lock past the release's own window before the release runs
- **THEN** the release resolves within its window without waiting for the holder to leave, and the stop record stays

### Requirement: Coexists with other turn-end blocks
The engine SHALL return the stop reminder's `block`, independent of any other handler's turn-end result, so the runtime joins it with, for example, the verify gate's block in handler-name order. The stop line SHALL tell the agent to run verify if it has not run, then finalize, and to say which rule or instruction stops it otherwise.

#### Scenario: Verify gate also blocks
- **WHEN** the verify gate blocks a turn end on a failing check and the stop reminder blocks the same turn end
- **THEN** the host receives both texts, the rule engine's first

### Requirement: Coexists with other turn-end blocks: both predicates
When `conductor-phase-open` also blocks the same turn end, the handler SHALL return one block whose text is each predicate's part in predicate name order, joined by one blank line, and one `release` that removes every record that block wrote.

#### Scenario: Both predicates block
- **WHEN** an armed session has a pending change and the worktree's run mark has an open phase, and the turn ends
- **THEN** one block holds the conductor part, a blank line, then the finalize part, and both phases are recorded

### Requirement: Session state
The change set, the apply flag and the stop records SHALL be kept in the one file per session that the engine keeps, the first two in the slot of `superspec-guards`, so every agent context of the session uses it whichever worktree of the repository it runs in. Writes to that file SHALL use the same locking as the ledger, and a broken file SHALL be replaced by an empty state. A broken slot SHALL be replaced alone, keeping the stop records and the slots of other plug-ins. A compaction SHALL leave the file unchanged.

#### Scenario: Broken session file
- **WHEN** the session file is not valid JSON and a successful `openspec status --change add-x` arrives
- **THEN** the handler writes a valid session file with `add-x` in the change set, and the host's call is not blocked

#### Scenario: Compaction keeps the arming
- **WHEN** an armed session is compacted and then ends its turn with a pending change
- **THEN** the turn end is blocked

### Requirement: Session directory
The session file and its lock SHALL live in the Git-common session directory, `<git common dir>/agent-harness/rule-engine/sessions/<host>-<session>/`, found from the filesystem without running git. The checkout is the event root itself, or its nearest ancestor that has a `.git` directory or file when the root is a subdirectory. The per-context delivery ledgers SHALL stay in each checkout's Git directory.

#### Scenario: Apply in a linked worktree
- **WHEN** a subagent invokes the apply skill in a linked worktree and the main context ends its turn in the main checkout
- **THEN** the main checkout is armed and its turn end is blocked, and the session file is under the Git-common session directory, not the linked checkout's

#### Scenario: Nested project directory
- **WHEN** the event's repository root is a subdirectory of the checkout and the apply skill is invoked there
- **THEN** the session file is under the checkout's Git-common session directory, and ordinary rule delivery in that subdirectory still works

### Requirement: Session lock
When an event would change the change set or the apply flag and the session lock cannot be won, the handler SHALL write neither the session file nor the ledger and SHALL reject, so the runtime shows its manual notice in place of any context.

#### Scenario: Lost lock while arming
- **WHEN** another dispatch holds the session lock past the wait and the apply skill is invoked
- **THEN** the session file is unchanged and the runtime shows the handler's failure notice

### Requirement: Finalize rule
The plug-in `superspec-guards` SHALL ship the rule `superspec-finalize`, written in `modules/superspec-guards/rules/`. The `agent-harness-superspec-guards` skill SHALL say that it needs Superspec and the stop `superspec-finalize-pending`, and SHALL describe the stop, the writable-child guard and their notices.

#### Scenario: The rule is in the built tool
- **WHEN** the build runs
- **THEN** `dist/skills/harness-setup/assets/superspec-guards/rules/` holds exactly `superspec-finalize.md` and `superspec-scenario.md`

#### Scenario: Plug-in not installed
- **WHEN** a repository has the engine without `superspec-guards`
- **THEN** no turn end is blocked for a pending finalize, and no child start is recorded or denied
