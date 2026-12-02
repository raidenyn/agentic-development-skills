## ADDED Requirements

### Requirement: Run mark
The thread SHALL write the run mark, `$(git rev-parse --git-dir)/agent-harness/conductor-run.json` in its worktree, when a start or apply instruction arrives, right after the worktree check passes. The mark SHALL be a JSON object with:
- `issue`: the issue URL;
- `launchKey`, `attempt`, `conductorThread`: as in the instruction, the attempt being the number after `attempt` in the launch key;
- `phase`: `plan` for the start instruction, `implement` for the apply instruction;
- `reviewModel`: the `Review model` cell as written, `null` for `none`;
- `reviewRounds`: the `Review rounds` number;
- `handoff`: `null` when written for a new phase;
- `question`: `null`, or a short text when `handoff` is `waiting`.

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
The thread SHALL set the mark's `handoff`, and MUST NOT write `waiting` in this version (its writer belongs to asking the owner):
- to `plan-reported` once the phase report is sent;
- to `pr-armed` once the ship flow has marked the pull request ready and armed auto-merge, or has reported that auto-merge cannot be armed.

#### Scenario: Plan reported
- **WHEN** the phase report is sent
- **THEN** the mark's `handoff` reads `plan-reported`, and the turn ends

#### Scenario: Pull request armed
- **WHEN** the ship flow marks the pull request ready and arms auto-merge
- **THEN** the mark's `handoff` reads `pr-armed`, and the turn ends

#### Scenario: Waiting for the owner
- **WHEN** the thread stops for the owner in its thread
- **THEN** it records no hand-off and ends its turn; a reminder blocks at most once in that phase

### Requirement: Plan and implement by the schema and the decision policy
For planning and implementing, the thread SHALL follow the schema's steps (`openspec instructions <step> --change <name>`) and `openspec/decision-policy.md`. The skill MUST NOT restate a schema step and MUST NOT keep a rule of its own to keep every owner stop. In a conductor run, the task file SHALL count as brainstorming's design approval.

#### Scenario: Open choice during planning
- **WHEN** the plan meets a choice the task file leaves open and the decision policy says to decide
- **THEN** the thread decides it, notes it under "Decided without you", and does not ask the owner

#### Scenario: Skill text
- **WHEN** `skills/task-run/SKILL.md` is read
- **THEN** it names `openspec instructions <step> --change <name>` and `openspec/decision-policy.md`, states that the task file is the design approval, and holds no "every owner stop" rule

## MODIFIED Requirements

### Requirement: Implement from the saved files
On the apply instruction, the thread SHALL read the named change folder and implement it by the schema's steps, in the same worktree and branch, through the schema's ship flow until its pull request is ready and auto-merge is armed, or the flow reports that auto-merge cannot be armed. It MUST NOT rely on anything said in the planning turns that is not in the files, and it SHALL do nothing with the pull request after that point in this version.

#### Scenario: Coding turn after the switch
- **WHEN** the apply instruction arrives after the switch
- **THEN** the turn runs on the implement model in the same worktree, and reads the change folder it was pointed to

#### Scenario: End of the implement phase
- **WHEN** the ship flow has marked the pull request ready and armed auto-merge
- **THEN** the thread records `pr-armed` and ends its turn without further pull request care

### Requirement: Phase report after planning
When planning is complete, the thread SHALL, in this order:
1. commit and push the planning files to its branch;
2. make sure no background command is running;
3. send to the conductor thread, in queue mode with a fresh context, the report line from the start instruction with `head` set to the pushed commit, followed by the wake sentence "Run one wake of the project-conductor skill for this board.";
4. set the run mark's `handoff` to `plan-reported`;
5. end its turn.

#### Scenario: Report sent
- **WHEN** the planning files are pushed
- **THEN** the conductor receives `phase-done <owner>/<repo>#<n> attempt=1 phase=plan seq=1 head=<pushed sha>` followed by the new wake sentence, the mark's `handoff` reads `plan-reported`, and the thread's turn ends with no background command running

## REMOVED Requirements

### Requirement: Plan with today's stops

**Reason**: The fork schema and `openspec/decision-policy.md` now decide when to ask; `task-run` keeps only the handshake (SF "One schema, every session").

**Migration**: Covered by "Plan and implement by the schema and the decision policy".
