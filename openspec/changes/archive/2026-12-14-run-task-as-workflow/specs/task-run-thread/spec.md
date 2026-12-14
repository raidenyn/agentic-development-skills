## ADDED Requirements

### Requirement: Workflow run told apart by its Run line
An instruction whose field lines hold `Run: <run id>` and no `Conductor thread:` line SHALL be a workflow run; once the mark is written, a mark holding `run` SHALL mark a workflow run and a mark holding `conductorThread` a run of the conductor thread. A run of the conductor thread SHALL follow every other requirement of this spec unchanged. Elsewhere in this spec, "a conductor run" keeps its meaning, a worktree with the run mark, and so covers both kinds.

In a workflow run the "Workflow run: …" requirements SHALL replace these requirements: "Phase report after planning", the care part of "Implement from the saved files", "Care entry after arming", "Care report line", the care items and the watch of "Hand-off only with auto-merge settled", the watch and the foreground checks wait of "Wait by ending the turn: pull request" and "Wait by ending the turn: pull request without the watch" (their rules on required checks, no wait without a required check and no wait for checks that are not required, still hold), "Stops that wait for the owner ask the owner", the owner question of "Reconcile before planning", every "Ask the owner in the task thread" and "Go on after the owner's answer" requirement, the owner question of "Work that does not fit…: failed write", "Messages told apart in a conductor run", "Routing a turn in a conductor run", the watch, care entry and care report of "Restarted attempt: apply instruction" (its handling of an archived change still holds) and the waiting of "Restarted attempt: clean worktree". As a general rule, in a workflow run every phase report, care report, care entry, pull request watch, foreground checks wait, owner question by issue comment, label or `waiting` hand-off, and wait for an owner's message in the thread SHALL be replaced by the matching step result. Every other conductor-run requirement SHALL hold for a workflow run, among them the design approval of "Plan and implement by the schema and the decision policy", "Park a criterion that needs a device or account" (returning `question` with `parked`), and "Fix attempts counted in the pull request body" with "Bounded fixing in a conductor run" (returning `question` at the bound; a takeover there writes nothing to the pull request in a workflow run, since the takeover turn does no further task work).

The workflow path SHALL live in `skills/task-run/references/workflow-run.md`; `SKILL.md` SHALL point to it within its line limit, and `run-mark.md` SHALL describe the `run` field and the `step-` hand-offs.

#### Scenario: Old conductor run unchanged
- **WHEN** a start instruction with `Conductor thread: t-1` arrives
- **THEN** the thread writes the mark with `conductorThread`, sends the phase report and records `plan-reported`, as before

#### Scenario: Workflow start
- **WHEN** a start instruction with `Run: 8a0d` and no `Conductor thread:` line arrives
- **THEN** the thread follows `references/workflow-run.md`

#### Scenario: Compacted conductor thread gets a pull request wake
- **WHEN** a thread whose mark holds `conductorThread` gets a pull request wake after compaction, with no instruction lines in context
- **THEN** it routes the turn as a run of the conductor thread, as today

#### Scenario: Sixth fix attempt in a workflow run
- **WHEN** a required check still fails after 5 fix attempts for the same root cause in a workflow run
- **THEN** the thread records `step-question` and returns `question`, and pushes no sixth fix

#### Scenario: Reconcile stop in a workflow run posts nothing
- **WHEN** the task's Start section stops for the owner in a workflow run whose mark exists
- **THEN** the thread posts no comment, adds no label, records `step-question` and returns `question`, not `waiting`

### Requirement: Workflow run: run mark
In a workflow run the mark SHALL hold `run`, the instruction's `Run:` value, in place of `conductorThread`; every other field SHALL be written as for a conductor run. A stop before the mark is written (a failed branch or worktree check) SHALL write no mark.

#### Scenario: Workflow start writes the mark
- **WHEN** the start instruction for `o/r#7 attempt 1` with `Run: 8a0d` arrives and the worktree check passes
- **THEN** the mark holds `run` `8a0d`, `launchKey` `o/r#7 attempt 1`, `phase` `plan`, `handoff` null, and no `conductorThread`

### Requirement: Workflow run: one step result per agent step
In a workflow run every turn that is an agent step of the run (the start, apply, answer and continue messages) SHALL end with exactly one step result given with `t3_submit_output`: `done` with the phase, the pushed head, and for implement the pull request; `question` with the text and, for a parked task, `parked`; `waiting` with what it waits for; or `stopped` with the reason. When a mark exists, the thread SHALL first record the hand-off `step-done`, `step-question`, `step-waiting` or `step-stopped`. The turn that only signals a finished wait with `t3 workflow signal`, and the reply to the fresh-session message, SHALL return no result and record nothing. A turn end that the stop hook blocks in a workflow run SHALL be answered by recording the hand-off and, when no result was given in this turn, giving the step result.

#### Scenario: Plan done
- **WHEN** the planning files are pushed in a workflow run
- **THEN** the mark's `handoff` reads `step-done` and the thread submits `{"kind":"done","phase":"plan","head":"<sha>"}` and ends the turn

#### Scenario: Fresh-session message
- **WHEN** the fresh-session message of the run arrives
- **THEN** the thread replies `ready`, calls no tool and submits no result

### Requirement: Workflow run: no report and no watch
In a workflow run the thread SHALL send no phase report and no care report, SHALL make no care entry, and SHALL call no pull request watch. To wait for its background work (a command or a subagent) it SHALL return `waiting`, and when that work has ended it SHALL only run the signal command its result rules give (`t3 workflow signal --workflow project-conductor-task --channel <channel> '<json>'`, the channel being that turn's) and end the turn; to wait for the pull request's checks it SHALL return `waiting` for `checks`. The implement phase SHALL end with `done` when the pull request is ready and auto-merge is armed or cannot be armed.

#### Scenario: Waiting for a background command
- **WHEN** the thread started a background command and has nothing else to do
- **THEN** it returns `{"kind":"waiting","for":"<the command>"}`; when the command's notice arrives it runs the signal command, does no other work and ends the turn

#### Scenario: No watch
- **WHEN** the implement phase waits for the pull request's checks in a workflow run
- **THEN** it returns `waiting` for `checks` and calls no `watch_pull_request`

### Requirement: Workflow run: questions
In a workflow run the thread SHALL ask the owner by returning `question`, never by waiting inside the turn; it SHALL post no question comment and change no label, and SHALL record the question in the mark (`question`) and the change's brainstorm as "Ask the owner" records it. Every message of the run that starts task work (an answer, a continue message, the apply message) SHALL first set `handoff` back to `null`. When the run's answer message arrives, matched by its `Run:` line equal to the mark's `run` and its launch key equal to the mark's `launchKey`, the thread SHALL then record the answer and go on, or, after a takeover, record the answer and do no further task work. It SHALL post no answer comment and change no label. Where `openspec/decision-policy.md` says to ask as `task-run` says, a workflow run SHALL return `question`; the issue copy and the label `blocked` that the policy's Ask row names for a conductor run are not made by the thread in a workflow run, and the pull request records that this task leaves them to the run (task 2).

#### Scenario: Reconcile stop in a workflow run
- **WHEN** the task's Start section stops for the owner in a workflow run
- **THEN** the thread records `step-question` and submits `{"kind":"question","text":"…"}`, posts no comment and adds no label

#### Scenario: Takeover answer
- **WHEN** the answer message says the owner took the task over
- **THEN** the thread records the answer, does no further task work, and submits `{"kind":"stopped","reason":"taken over"}`

### Requirement: Workflow run: plain stops
In a workflow run a plain stop (a stop before the mark, a failed worktree check, a failed follow-up write) SHALL be returned as `{"kind":"stopped","reason":…}`, with `step-stopped` recorded when a mark exists, and SHALL write nothing more.

#### Scenario: Failed follow-up write
- **WHEN** a write fails while the thread creates the follow-up in a workflow run
- **THEN** the thread opens no pull request and submits `stopped` with the reason

#### Scenario: Wrong branch
- **WHEN** `git branch --show-current` does not print the instruction's `Branch` in a workflow run
- **THEN** the thread writes no mark and submits `stopped`

### Requirement: Workflow run: only the run's messages start work
In a workflow run the thread SHALL do task work only on a message of its run: one whose `Run:` line equals the mark's `run` and that the host shows as the run's, not as a person's. The first message, the start instruction, SHALL be accepted by its `Run:` line and the host showing it as the run's; the thread then checks its branch and worktree and writes the mark with that `run`. Where the agent's provider does not show the message's role, the `Run:` line, matched against the mark's `run` after the first message, SHALL be the check, and the pull request SHALL record that limit for that provider. A message written by a person, also by the owner and also when it quotes a run's message, SHALL start no task work: the thread SHALL answer that the owner controls the task from the board thread or the Workflows page, and end the turn with no result. A host notice of the thread's own waited work SHALL be handled as "Workflow run: no report and no watch" says. The fresh-session message, which the switcher queues and the host may show as a person's, SHALL be answered `ready` by its form (its `Run:` and `Switch:` lines), whatever its role, with no tool call; the run confirms it from its side.

#### Scenario: Owner writes into the thread
- **WHEN** the owner writes "go on" into a workflow run's task thread
- **THEN** the thread changes nothing, points to the board thread or the Workflows page, and submits no result

### Requirement: Workflow run: one pull request and follow-ups
In a workflow run the rules of "One task, one issue, one pull request" and "Work that does not fit becomes a follow-up task" SHALL hold: an open pull request of the branch that closes the issue SHALL be used again and no second one opened; a follow-up task SHALL be created and verified, with every blocker kept, before the pull request opens; and a failed follow-up write SHALL end the turn as `stopped` with no pull request opened.

#### Scenario: Pull request already open
- **WHEN** the apply turn of a workflow run finds an open pull request of its branch that closes the issue
- **THEN** it updates that pull request and opens no other

#### Scenario: Follow-up before the pull request
- **WHEN** a workflow run's task does not fit
- **THEN** the follow-up is created, its key and links read back, and only then is the pull request opened

## MODIFIED Requirements

### Requirement: Run mark: hand-off fields
The mark SHALL be a JSON object with:
- `handoff`: `null` when written for a new phase;
- `question`: `null`, or a short text of the question while `handoff` is `waiting`, or `step-question` in a workflow run.

When a message of the run sets `handoff` back to `null`, `question` SHALL be set back to `null` too.

#### Scenario: Apply rewrites the mark
- **WHEN** the apply instruction arrives and the worktree check passes
- **THEN** the mark holds `phase` `implement` and `handoff` null

#### Scenario: Workflow question recorded
- **WHEN** a workflow run returns `question`
- **THEN** the mark holds `handoff` `step-question` and the question's short text in `question`

### Requirement: Run mark: fields
The mark SHALL be a JSON object with:
- `issue`: the issue URL;
- `launchKey`, `attempt`, `conductorThread`: as in the instruction, the attempt being the number after `attempt` in the launch key; in a workflow run `run`, the instruction's `Run:` value, in place of `conductorThread`;
- `phase`: `plan` for the start, the planning and the close instruction, `implement` for the apply instruction;
- `reviewModel`: the `Review model` cell of the instruction, or of a later refresh message, as written, `null` for `none`;
- `reviewRounds`: the `Review rounds` number;

#### Scenario: Start writes the mark
- **WHEN** the start instruction for `o/r#38 attempt 1` arrives with `Review model: a/b#high` and `Review rounds: 5`, and the worktree check passes
- **THEN** the mark holds `phase` `plan`, `launchKey` `o/r#38 attempt 1`, `attempt` 1, `reviewModel` `a/b#high`, `reviewRounds` 5 and `handoff` null

#### Scenario: Workflow start writes `run`
- **WHEN** the start instruction holds `Run: 8a0d` and no `Conductor thread:` line
- **THEN** the mark holds `run` `8a0d` and no `conductorThread`

### Requirement: Hand-offs recorded in the mark
The thread SHALL set the mark's `handoff`:
- to `plan-reported` once the phase report is sent;
- to `item-closed` once an item run has found its planning item closed, as "Item run: end" says, or a close run its plan item, as "Close run: the close and its end" says;
- to `pr-armed` once the ship flow has marked the pull request ready and armed auto-merge, or has reported that auto-merge cannot be armed;
- to `waiting` when it asks the owner by "Ask the owner in the task thread", and back to `null` when the answer arrives, except that an answer ending care writes the end first and leaves the mark `waiting` when that write fails, and that after an answer on a merged or closed pull request the thread does nothing more; when the conductor-run stop hook then holds such a turn once for a missing hand-off, the thread says the run's work has ended and ends the turn again.

A turn that asks the owner SHALL end with `waiting`, which wins over every rule below. A thread in care (the care entry line of its attempt is complete) whose pull request is open SHALL otherwise end every turn with `handoff` `pr-armed`: after an answer handshake it SHALL record `pr-armed` again, also when the turn then changes nothing on GitHub; a turn of routes 1 to 3 of "Routing a turn in a conductor run" that ran no handshake SHALL leave the mark as it is, and route 1 SHALL leave it as the handshake leaves it. A turn that writes `; ended by the owner.` SHALL record `pr-armed`. No other `handoff` value is used in a run of the conductor thread.

A plain stop (a failed worktree check, a failed follow-up write, a stop before the run mark is written for the phase) SHALL record no hand-off in a run of the conductor thread.

In a workflow run, the hand-offs of "Workflow run: one step result per agent step" SHALL apply instead of the values above: `step-done`, `step-question`, `step-waiting` or `step-stopped`, recorded just before the result is given, and `null` again when a later message of the run starts work.

#### Scenario: Plan reported
- **WHEN** the phase report is sent
- **THEN** the mark's `handoff` reads `plan-reported`, and the turn ends

#### Scenario: Pull request armed
- **WHEN** the ship flow marks the pull request ready and arms auto-merge
- **THEN** the mark's `handoff` reads `pr-armed`; in a conductor run the care entry follows, and then the turn ends

#### Scenario: Waiting for the owner
- **WHEN** in a run of the conductor thread, the thread asks the owner because the policy says ask, or because a reconcile or plan gate stops for the owner
- **THEN** the mark's `handoff` reads `waiting`, and the turn ends without being held

#### Scenario: Answer in care
- **WHEN** the thread asked the owner while in care, and the owner answers
- **THEN** the thread goes on by the schema's rules, and when it ends the turn the mark's `handoff` reads `pr-armed`

#### Scenario: Stopped, not asking
- **WHEN** in a run of the conductor thread, a write fails while the thread creates the follow-up
- **THEN** the thread records no hand-off and ends its turn; a reminder blocks at most once in that phase

#### Scenario: Item closed
- **WHEN** an item run's `task-publishing` run has closed its planning item as completed
- **THEN** the mark's `handoff` reads `item-closed`, and the turn ends without being held

#### Scenario: Plan item closed
- **WHEN** a close run's `task-publishing` Close a milestone has closed its plan item as completed after the owner's yes
- **THEN** the mark's `handoff` reads `item-closed`, and the turn ends without being held

#### Scenario: Workflow step result
- **WHEN** a workflow run's turn returns `waiting`
- **THEN** the mark's `handoff` reads `step-waiting` before the result is given, and the turn ends without being held

### Requirement: Skill holds only the protocol
`skills/task-run/SKILL.md` MUST hold only the conductor protocol and SHALL stay under about 80 lines; the Ask the owner commands SHALL live in `skills/task-run/references/ask-owner-github.md`, the run mark's fields and commands in `references/run-mark.md`, the follow-up steps in `references/follow-up-github.md`, the care steps in `references/care-github.md`, the item run in `references/item-run.md`, the close run in `references/close-run.md`, and the workflow path in `references/workflow-run.md`. For the phases it SHALL say only when to hand off: when the planning skill reaches the schema's plan step, and when the ship flow has armed auto-merge or reported that it cannot, after which the care steps apply; for an item run, when its planning item is closed; for a close run, when its plan item is closed.

#### Scenario: Skill length
- **WHEN** `wc -l skills/task-run/SKILL.md` runs
- **THEN** it prints at most 85 lines

#### Scenario: Workflow reference
- **WHEN** `skills/task-run/SKILL.md` is read
- **THEN** it names `references/workflow-run.md` for an instruction with a `Run:` line
