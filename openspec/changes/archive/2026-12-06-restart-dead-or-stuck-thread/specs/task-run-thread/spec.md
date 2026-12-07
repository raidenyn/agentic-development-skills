## ADDED Requirements

### Requirement: Restarted attempt: apply instruction
An apply instruction MAY be the first message of a thread whose attempt is 2 or more. Its `Head` SHALL then be the remote head of the branch, and its `Change folder` the change folder the branch adds, which MAY be under `openspec/changes/archive/`. When it is, or when the worktree's `HEAD` holds that change only under `openspec/changes/archive/`, the thread MUST read the change there, MUST NOT unarchive it, plan again or add a change folder, and SHALL resume `finalize` of the schema at its first step that is not done. An open pull request of the branch that closes the task's issue SHALL be the task's one pull request.

#### Scenario: Archived change, open pull request
- **WHEN** the apply instruction for `o/r#108 attempt 2` names `openspec/changes/archive/2026-12-06-fix-judge/` and the branch has an open, ready pull request with auto-merge armed
- **THEN** the thread writes the run mark for attempt 2 with phase `implement`, opens no change folder and no pull request, writes its own `Care: attempt 2` line, calls the watch and sends the care report for attempt 2

#### Scenario: Change not archived
- **WHEN** the apply instruction for attempt 2 names `openspec/changes/fix-judge/` with unticked tasks
- **THEN** the thread goes on with the first unticked task
