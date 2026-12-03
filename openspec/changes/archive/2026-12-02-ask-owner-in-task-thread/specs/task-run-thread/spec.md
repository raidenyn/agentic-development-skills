## ADDED Requirements

### Requirement: Ask the owner in the task thread
When the decision policy says to ask in a conductor run, the thread SHALL, in this order:
1. post one comment to the task's issue whose first line is exactly `Question from the task thread.`, whose second line is `Resume in phase: <phase>.` with the mark's phase, followed by the question;
2. add the label `blocked` to the issue, first creating the label in the issue's repository as the conductor's reference does when the lookup answers 404. The issue's labels are read before step 1: when `blocked` is already set, or the read fails, the comment of step 1 MUST hold the line `Label blocked was already set.`;
3. set the run mark's `handoff` to `waiting` and `question` to a short text of the question;
4. ask the owner in its own thread with the options, their consequences and a recommendation;
5. end its turn, sending no phase report.

The question and, later, the answer MUST also be written to the change's `brainstorm.md` under `## Questions to the owner`; a question asked before the change folder exists is written there once the change is created. No timeout SHALL count as consent.

#### Scenario: Ask
- **WHEN** a conductor run in phase `plan` meets a new dependency the task does not name, and the policy says ask
- **THEN** the issue has a comment starting `Question from the task thread.\nResume in phase: plan.`, the issue is labelled `blocked`, the mark has `handoff` `waiting` and a `question`, the question is in the thread with options and a recommendation, and the turn ends without being held

#### Scenario: Label missing
- **WHEN** the repository has no label `blocked` and the lookup answers 404
- **THEN** the thread creates it with color `B60205` and description "Waiting for the owner" and adds it to the issue

#### Scenario: Label cannot be written
- **WHEN** the label lookup, create or add fails with an error other than 404
- **THEN** the thread still posts the question comment, writes the mark and asks in the thread, saying that the label could not be added

#### Scenario: Question comment cannot be posted
- **WHEN** posting the question comment fails
- **THEN** the thread adds no label, says in the thread that the issue has no question, writes the mark and asks in the thread; on the answer it leaves the labels alone

#### Scenario: Labels cannot be read before asking
- **WHEN** reading the issue's labels fails just before the question
- **THEN** the question comment holds `Label blocked was already set.`, so the answer keeps `blocked` and tells the owner to remove it if no conductor stop holds the issue

#### Scenario: No answer yet
- **WHEN** the owner has not answered
- **THEN** the thread does not go on, however long it waits

### Requirement: Go on after the owner's answer
When the owner answers a question asked by "Ask the owner in the task thread", the thread SHALL:
1. post a comment to the issue whose first line is exactly `Answer from the task thread.`, followed by the answer;
2. read the agent account's comments on the issue whose body starts with `Run stopped by the conductor.` or `Question from the task thread.`, and remove the label `blocked` only when the newest of them is its own question and that question does not hold `Label blocked was already set.`; a failed read keeps the label;
3. set `handoff` and `question` back to `null`;
4. go on in the phase it asked in.

It MUST NOT remove a `blocked` that a conductor stop added, before or after its question, and MUST NOT wait for a free slot. A failed removal is reported in the thread, and the thread goes on. One thread runs per issue, so a question comment by the agent account on the issue is the thread's own.

#### Scenario: Answer
- **WHEN** the owner answers in the thread, and the newest stop or question comment on the issue is the thread's question
- **THEN** the issue has a comment starting `Answer from the task thread.`, `blocked` is gone, the mark has `handoff` null and `question` null, and the thread continues

#### Scenario: Conductor's label kept
- **WHEN** the owner answers, and the newest stop or question comment on the issue starts with `Run stopped by the conductor.`
- **THEN** the thread posts the answer comment, keeps `blocked`, tells the owner why `blocked` stays, and sets `handoff` back to null

#### Scenario: Conductor stop before the question
- **WHEN** a conductor stop labelled the issue `blocked` at 10:00, the thread asked at 11:00 with `Label blocked was already set.`, and the owner answers
- **THEN** the thread posts the answer comment and keeps `blocked`

## MODIFIED Requirements

### Requirement: Run mark
The thread SHALL write the run mark, `$(git rev-parse --git-dir)/agent-harness/conductor-run.json` in its worktree, when a start or apply instruction arrives, right after the worktree check passes. The mark SHALL be a JSON object with:
- `issue`: the issue URL;
- `launchKey`, `attempt`, `conductorThread`: as in the instruction, the attempt being the number after `attempt` in the launch key;
- `phase`: `plan` for the start instruction, `implement` for the apply instruction;
- `reviewModel`: the `Review model` cell as written, `null` for `none`;
- `reviewRounds`: the `Review rounds` number;
- `handoff`: `null` when written for a new phase;
- `question`: `null`, or a short text of the question while `handoff` is `waiting`.

Only `task-run` SHALL write the mark. Fields MAY be added, never renamed. A failed worktree check MUST write no mark.

#### Scenario: Start writes the mark
- **WHEN** the start instruction for `o/r#38 attempt 1` arrives with `Review model: a/b#high` and `Review rounds: 5`, and the worktree check passes
- **THEN** the mark holds `phase` `plan`, `launchKey` `o/r#38 attempt 1`, `attempt` 1, `reviewModel` `a/b#high`, `reviewRounds` 5 and `handoff` null

#### Scenario: Apply rewrites the mark
- **WHEN** the apply instruction arrives and the worktree check passes
- **THEN** the mark holds `phase` `implement` and `handoff` null

#### Scenario: Wrong branch
- **WHEN** `git branch --show-current` does not print the instruction's `Branch`
- **THEN** the thread tells the owner and writes no mark

### Requirement: Hand-offs recorded in the mark
The thread SHALL set the mark's `handoff`:
- to `plan-reported` once the phase report is sent;
- to `pr-armed` once the ship flow has marked the pull request ready and armed auto-merge, or has reported that auto-merge cannot be armed;
- to `waiting` when it asks the owner by "Ask the owner in the task thread", and back to `null` when the answer arrives.

A stop for the owner that is not a policy ask (a failed worktree check, a reconcile stop, a failed follow-up write) SHALL record no hand-off.

#### Scenario: Plan reported
- **WHEN** the phase report is sent
- **THEN** the mark's `handoff` reads `plan-reported`, and the turn ends

#### Scenario: Pull request armed
- **WHEN** the ship flow marks the pull request ready and arms auto-merge
- **THEN** the mark's `handoff` reads `pr-armed`, and the turn ends

#### Scenario: Waiting for the owner
- **WHEN** the thread asks the owner because the policy says ask
- **THEN** the mark's `handoff` reads `waiting`, and the turn ends without being held

#### Scenario: Stopped, not asking
- **WHEN** the reconcile stops the task for the owner
- **THEN** the thread records no hand-off and ends its turn; a reminder blocks at most once in that phase

### Requirement: Board edits only for the follow-up
The thread SHALL NOT edit the board, the issue's fields, its labels or its assignees. There are two exceptions: the writes of "Work that does not fit becomes a follow-up task", whose commands are in `skills/task-run/references/follow-up-github.md`, and the label `blocked` that "Ask the owner in the task thread" adds, creates or removes.

#### Scenario: Normal run
- **WHEN** a task fits its size and the thread asks nothing
- **THEN** the thread makes no board, label or assignee write

#### Scenario: Ask writes only the label
- **WHEN** the thread asks the owner and gets the answer
- **THEN** its only issue writes are the two comments and the label `blocked`; it changes no board field and no assignee
