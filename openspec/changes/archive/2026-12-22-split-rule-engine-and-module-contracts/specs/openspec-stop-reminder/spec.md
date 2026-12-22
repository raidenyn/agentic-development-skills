## ADDED Requirements

### Requirement: Finalize rule
The plug-in `superspec-guards` SHALL ship the rule `superspec-finalize`, written in `modules/superspec-guards/rules/`. The `agent-harness-superspec-guards` skill SHALL say that it needs Superspec and the stop `superspec-finalize-pending`, and SHALL describe the stop, the writable-child guard and their notices.

#### Scenario: The rule is in the built tool
- **WHEN** the build runs
- **THEN** `dist/skills/harness-setup/assets/superspec-guards/rules/` holds exactly `superspec-finalize.md`

#### Scenario: Plug-in not installed
- **WHEN** a repository has the engine without `superspec-guards`
- **THEN** no turn end is blocked for a pending finalize, and no child start is recorded or denied

## MODIFIED Requirements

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

### Requirement: Coexists with other turn-end blocks
The engine SHALL return the stop reminder's `block`, independent of any other handler's turn-end result, so the runtime joins it with, for example, the verify gate's block in handler-name order. The stop line SHALL tell the agent to run verify if it has not run, then finalize, and to say which rule or instruction stops it otherwise.

#### Scenario: Verify gate also blocks
- **WHEN** the verify gate blocks a turn end on a failing check and the stop reminder blocks the same turn end
- **THEN** the host receives both texts, the rule engine's first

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
