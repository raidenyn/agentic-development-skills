## ADDED Requirements

### Requirement: An item in review counts as in progress
Wherever `conductor-rules`, `conductor-tick`, `conductor-workflow` or `board-onboarding` makes something depend on an item being "In progress", an item whose Status is "In review" SHALL count the same: for the slots in use, Repair, Settle, the thread table, the pull request steps, the restart, the switch run, the check before a write, the records kept for an item, the status and the end of a board. "In review" SHALL be compared without regard to letter case. The option is not required: a board without it has no gap. The conductor SHALL set "In progress" when it claims an item and SHALL NOT write "In review" itself.

An item is the owner's when its Status is neither of the two or it is not assigned to the agent.

#### Scenario: Automation moves the item when its pull request becomes ready
- **WHEN** GitHub's project automation moves a claimed item from "In progress" to "In review"
- **THEN** the next full pass judges its thread and its pull request as before the move

#### Scenario: Option spelled "In Review"
- **WHEN** the board's option is spelled "In Review"
- **THEN** its items count the same

#### Scenario: Owner takes a task over
- **WHEN** the owner moves an open item with a recorded thread from "In review" to Backlog, or unassigns the agent
- **THEN** the conductor writes nothing for it, its thread and its pull request while the issue is open; Settle handles it after it closed, as for any item
