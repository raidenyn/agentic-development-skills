## ADDED Requirements

### Requirement: Settle reports the usage of the run
When Settle settles an item's thread, it SHALL read the usage ledger (`agent-hook-runtime`, "Usage ledger") of the sessions that belong to the thread's worktree and add to the tick's notes: the item's total tokens with the four buckets that add up to it; the share of the subagents; and the tokens by phase, by model and by host with the source.

#### Scenario: Settled task
- **WHEN** Settle settles a task whose worktree has the ledger of its thread, one subagent and one reviewer session
- **THEN** the tick's result names the total of all three, its four buckets, and the subagent's share

### Requirement: Settle reports the usage of the run: what counts
A response SHALL count once, whatever number of sessions hold it. The read SHALL be a recorded step before the helper turn and SHALL write nothing. The notes SHALL be added only when the item's outcome is `done` or `cancelled`.

#### Scenario: Response held by two sessions
- **WHEN** two sessions of the worktree hold an entry with the same host and id
- **THEN** it counts once

#### Scenario: Session of another worktree
- **WHEN** the ledger also holds a session that belongs to another worktree
- **THEN** its tokens are not counted

#### Scenario: Thread not settled
- **WHEN** the helper turn does not settle the thread
- **THEN** the notes hold no usage line, and the tick that settles it adds them

### Requirement: Settle reports the usage of the run: phases
The phase SHALL come from the run mark of the item's launch key: all usage is `plan` while the mark's phase is `plan`; with phase `implement`, usage from `phaseStartedAt` on is `implement` and earlier usage is `plan`, or `before implement` when the attempt is 2 or more. Without a mark of that key, or without `phaseStartedAt` in phase `implement`, the note SHALL say that the phase is not recorded.

#### Scenario: Plan and implement
- **WHEN** the mark has phase `implement` and `phaseStartedAt` 12:00, and responses ended at 11:00 and 13:00
- **THEN** the first counts as `plan` and the second as `implement`

#### Scenario: Mark without the time
- **WHEN** the mark has phase `implement` and no `phaseStartedAt`
- **THEN** the note says that the phase is not recorded, and the other notes are complete

### Requirement: Settle reports the usage of the run: native cost
The notes SHALL give the cost only as a host logged it, per host: on OpenCode the sum of the responses' cost, on Claude Code the sum of each session's last `cost-state` transcript line. The Claude Code cost SHALL be marked `partial` when a session has no such line, when the line says a model's cost is unknown, or when a response of the root agent follows it; the OpenCode cost when only some responses have one. A host that logged no cost SHALL be named without one.

#### Scenario: Response after the last cost line
- **WHEN** a session's transcript has a root response after its last `cost-state` line
- **THEN** the Claude Code cost is printed as `partial`

#### Scenario: One host without a cost
- **WHEN** the OpenCode responses have a cost and no Claude Code session has a `cost-state` line
- **THEN** the note gives the OpenCode cost and names Claude Code as having none logged

#### Scenario: No cost logged
- **WHEN** no session of the item has a logged cost
- **THEN** the note says that no cost was logged, and no estimate is printed

### Requirement: Settle reports the usage of the run: missing usage
A ledger without an entry for the worktree SHALL give one note that no usage was recorded, and a failed read one note with the reason. Neither SHALL change the item's outcome or keep its thread from being settled.

#### Scenario: Repository without the new hook runtime
- **WHEN** the worktree's repository has no usage ledger
- **THEN** the thread is settled and one note says that no usage was recorded

#### Scenario: Worktree is gone
- **WHEN** git cannot read the thread's worktree
- **THEN** the thread is settled and one note says that the usage was not read, with the reason
