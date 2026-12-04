## ADDED Requirements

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

## MODIFIED Requirements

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
- **WHEN** `handoff` is `plan-reported`, `waiting` or `pr-armed`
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
