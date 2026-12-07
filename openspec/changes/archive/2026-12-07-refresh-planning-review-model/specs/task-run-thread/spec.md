## ADDED Requirements

### Requirement: Review refresh in planning
A refresh message is a conductor's message that names Review refresh and holds the lines `Launch key:`, `Phase: plan` and `Review model:`. The thread SHALL act on it only when its `Launch key` equals the run mark's `launchKey`, the mark's `phase` is `plan`, and the phase report is not sent (`handoff` is not `plan-reported`). It SHALL then set the mark's `reviewModel` to the message's cell as written, `null` for `none`, in a foreground shell call of its own, and change no other field. Otherwise it MUST change nothing. A message that arrives before the run's mark is written SHALL be handled right after the mark is written. While a reviewer or fixer the thread started still runs, the thread SHALL wait for it to return before it writes the mark or `brainstorm.md`.

#### Scenario: Cell changed while planning
- **WHEN** a refresh message for the mark's launch key with `Review model: c/d#low` arrives in phase `plan` with `handoff` null
- **THEN** the mark's `reviewModel` is `c/d#low`, and its other fields are unchanged

#### Scenario: Plan already reported
- **WHEN** a refresh message arrives while the mark's `handoff` is `plan-reported`
- **THEN** the thread changes nothing, sends nothing and ends the turn

#### Scenario: Message for another attempt
- **WHEN** the message's `Launch key` is not the mark's `launchKey`
- **THEN** the thread changes nothing

#### Scenario: Before the mark
- **WHEN** a refresh message with `c/d#low` arrives in the first turn before the thread has written the mark for `Review model: a/b#high`
- **THEN** the thread writes the mark from the start instruction and then sets `reviewModel` to `c/d#low`

#### Scenario: Reviewer still running
- **WHEN** a refresh message arrives while a background reviewer runs
- **THEN** the thread lets it finish, then writes the mark before it starts the next round

### Requirement: Review refresh: reviewer and listing
The refresh message's sentence `Use <cell> for review.` SHALL be the owner's reviewer instruction for the `planning reviews` and replace the conductor's earlier sentence for them, listed as a new `Reviewer:` line. With `Review model: none` the thread SHALL list `Reviewer: default for planning reviews (owner instruction: "Review model: none")`. The new reviewer SHALL run from the next review round on, also within a review that has begun or runs on its fallback; completed rounds still count. A reviewer the owner named in the thread SHALL win for the reviews it covers: the mark is still written, and no line is listed for those reviews.

#### Scenario: Changed within the batched review
- **WHEN** round 1 of the batched review ended on the fallback because `a/b#high` was out of quota, and a refresh message with `c/d#low` arrives
- **THEN** round 2 runs on `c/d#low`, listed as `Reviewer: c/d#low for planning reviews (owner instruction: "Use c/d#low for review.")`

#### Scenario: Owner named a reviewer
- **WHEN** the owner wrote "Use Fable for review" in the thread and a refresh message with `c/d#low` arrives
- **THEN** the planning reviews stay on Fable, no `Reviewer:` line is added, and the mark's `reviewModel` is `c/d#low`

#### Scenario: Review model removed
- **WHEN** a refresh message with `Review model: none` arrives and the owner named no reviewer
- **THEN** the mark's `reviewModel` is null and the next round runs on the session's own model

### Requirement: Review refresh: work goes on
After a refresh the thread SHALL go on with the work it interrupted. It MUST NOT restart planning, send a report, or take the message as the owner's answer: a mark with `handoff` `waiting` stays `waiting`, with its `question`, and the turn ends.

#### Scenario: Mid-turn
- **WHEN** the message arrives while the thread writes `design.md`
- **THEN** the thread updates the reviewer and goes on with `design.md`

#### Scenario: Waiting for the owner
- **WHEN** the message arrives while the mark's `handoff` is `waiting`
- **THEN** `reviewModel` is updated, `handoff` and `question` are unchanged, no answer handshake runs, and the turn ends

## MODIFIED Requirements

### Requirement: Run mark
The thread SHALL write the run mark, `$(git rev-parse --git-dir)/agent-harness/conductor-run.json` in its worktree, when a start or apply instruction arrives, right after the worktree check passes. A refresh message SHALL change only its `reviewModel`, as "Review refresh in planning" says. Only `task-run` SHALL write the mark. Fields MAY be added, never renamed. A failed worktree check MUST write no mark.

#### Scenario: Wrong branch
- **WHEN** `git branch --show-current` does not print the instruction's `Branch`
- **THEN** the thread tells the owner and writes no mark

### Requirement: Run mark: fields
The mark SHALL be a JSON object with:
- `issue`: the issue URL;
- `launchKey`, `attempt`, `conductorThread`: as in the instruction, the attempt being the number after `attempt` in the launch key;
- `phase`: `plan` for the start instruction, `implement` for the apply instruction;
- `reviewModel`: the `Review model` cell of the instruction, or of a later refresh message, as written, `null` for `none`;
- `reviewRounds`: the `Review rounds` number;

#### Scenario: Start writes the mark
- **WHEN** the start instruction for `o/r#38 attempt 1` arrives with `Review model: a/b#high` and `Review rounds: 5`, and the worktree check passes
- **THEN** the mark holds `phase` `plan`, `launchKey` `o/r#38 attempt 1`, `attempt` 1, `reviewModel` `a/b#high`, `reviewRounds` 5 and `handoff` null

### Requirement: Messages told apart in a conductor run
In a conductor run the thread SHALL tell its messages apart: a PR wake is the host's watch notice for the watched pull request; a message from another thread is neither a wake nor the owner's and SHALL change nothing, unless it is a start or apply instruction, which follows Hand-offs, or a refresh message, which follows "Review refresh in planning"; a host notice of the thread's own waited work (a subagent or a background command it started) SHALL continue that turn's work and is neither; every other message is the owner's. A PR wake and an owner's message SHALL be routed only when the run mark's `launchKey` equals the thread's title; otherwise a PR wake SHALL change nothing, and an owner's message SHALL follow Hand-offs as today. A start or apply instruction or a refresh message SHALL NOT be routed, and in phase `plan` routing SHALL add nothing to Hand-offs.

#### Scenario: Subagent notice in care
- **WHEN** a care turn waits for its head-review subagent and the host's completion notice arrives while the issue carries `blocked`
- **THEN** the notice continues that turn's work; it runs no answer handshake and is not an owner's go-on

#### Scenario: Old thread woken after a restart
- **WHEN** an archived attempt-1 thread is woken by its watch while the worktree's mark is attempt 2's
- **THEN** the mark's `launchKey` does not match the thread's title, the turn is not routed, and the thread changes nothing
