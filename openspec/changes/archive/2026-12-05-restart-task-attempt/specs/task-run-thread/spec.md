## ADDED Requirements

### Requirement: Restarted attempt
On a start instruction whose attempt is 2 or more, the thread SHALL continue in a change folder the branch already adds under `openspec/changes/` and MUST NOT add a second one. When the branch already has an open pull request that closes the task's issue, that pull request SHALL be the task's one pull request: the thread updates it and MUST NOT open another.

#### Scenario: Earlier mark replaced
- **WHEN** the start instruction for `o/r#108 attempt 2` arrives in a clean worktree that holds attempt 1's run mark
- **THEN** the thread writes the mark with `launchKey` `o/r#108 attempt 2`, `attempt` 2 and `phase` `plan`

#### Scenario: Existing change folder
- **WHEN** the branch already adds `openspec/changes/fix-judge/` and the start instruction is for attempt 2
- **THEN** the thread plans in `openspec/changes/fix-judge/`, and the pushed branch adds no other change folder

#### Scenario: Existing pull request
- **WHEN** the branch has an open pull request whose body holds `Closes o/r#108`, and attempt 2 reaches its pull request step
- **THEN** the thread updates that pull request and opens none

### Requirement: Restarted attempt: clean worktree
On a start instruction whose attempt is 2 or more, the thread SHALL stop plainly, before writing the run mark, when `git status --porcelain` prints anything, with the reason "the worktree holds uncommitted changes of an earlier attempt".

#### Scenario: Dirty worktree on attempt 2
- **WHEN** the start instruction for `o/r#108 attempt 2` arrives in a worktree with uncommitted changes
- **THEN** the thread tells the owner in its thread and waits, with no phase report and no hand-off, and the run mark is not written for attempt 2 (an earlier attempt's mark stays as it was); once the owner has cleaned the worktree and tells it to continue, it goes on with the start instruction

## MODIFIED Requirements

### Requirement: Phase report after planning
When planning is complete, the thread SHALL, in this order:
1. commit and push the planning files to its branch;
2. make sure no background command is running;
3. send to the conductor thread, in queue mode with a fresh context, the report line from the start instruction, with its attempt as written and `head` set to the pushed commit, followed by the wake sentence "Run one wake of the project-conductor skill for this board.";
4. set the run mark's `handoff` to `plan-reported`;
5. end its turn.

#### Scenario: Report sent
- **WHEN** the planning files are pushed
- **THEN** the conductor receives `phase-done <owner>/<repo>#<n> attempt=1 phase=plan seq=1 head=<pushed sha>` followed by the new wake sentence, the mark's `handoff` reads `plan-reported`, and the thread's turn ends with no background command running

#### Scenario: Report of a restarted attempt
- **WHEN** the start instruction is for `o/r#108 attempt 2` and the planning files are pushed
- **THEN** the conductor receives `phase-done o/r#108 attempt=2 phase=plan seq=1 head=<pushed sha>`
