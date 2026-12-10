## ADDED Requirements

### Requirement: Item run
A thread that receives the planning instruction SHALL run its planning item as an item run, by `skills/task-run/references/item-run.md`: check that `Branch` is checked out, check that `rfc-breakdown`, `milestone-breakdown` and `task-publishing` can be loaded, also behind a plugin prefix, and that each holds its "In a conductor run" section (a missing skill or an old copy is a plain stop, before the mark), write the run mark with phase `plan`, read the issue, fast-forward the worktree to the default branch's remote head, then run the planning item's Steps by `rfc-breakdown` in Continue mode, with each breakdown skill's "In a conductor run" section. After the mark, every stop or question of those skills that is for the person MUST be asked by "Ask the owner in the task thread", never a plain stop. It MUST NOT send a phase report, MUST NOT commit or push, and MUST NOT open a pull request. Besides the follow-up writes and the label `blocked`, its only board and issue writes SHALL be those of `task-publishing` (Publish, Replace outlines), the close of its own planning item, and three kinds of comment on that item (question, answer, dry run), each as often as the run needs. In an item run, "One task, one issue, one pull request" does not apply (it opens no pull request), its questions are recorded as "Item run: questions" says in place of the change's `brainstorm.md`, and the planning instruction's review sentence is the owner's reviewer instruction for the breakdown's independent review.

#### Scenario: Item run starts
- **WHEN** the planning instruction for `o/r#47 attempt 1` arrives on the branch it names
- **THEN** the thread writes the mark with phase `plan`, reads the issue and runs `rfc-breakdown` Continue for the item's milestone, and sends no `phase-done` line

#### Scenario: Missing breakdown skill
- **WHEN** `task-publishing` cannot be loaded in the item run's session
- **THEN** the thread tells the owner in the thread, writes no mark and records no hand-off

### Requirement: Item run: tasks folder and restart
The item run SHALL keep the tasks folder in its worktree, out of commits through `$(git rev-parse --git-path info/exclude)`, so `git status --porcelain` stays empty. When the folder is not there it SHALL first add its path to that exclude file and then restore it from the tracker with `task-publishing` Restore. A tasks folder that git tracks MUST be asked about before the first write. A restarted attempt SHALL continue from the folder the reused worktree still holds and MUST NOT restore over it; `task-publishing` runs continue at the first step not yet true. A folder that is gone while the tracker shows the milestone partly replaced (new tasks published, the plan item without the replacement table) MUST be asked as `rfc-breakdown`'s "unclear what was written" case, never sliced again.

#### Scenario: Attempt 2 with the folder kept
- **WHEN** attempt 1 published the new tasks and was restarted before Replace outlines step 2, and the worktree still holds the tasks folder
- **THEN** attempt 2 continues from the folder, its dry run shows the earlier attempt's tasks as existing with the bodies it wrote, which is not a question, and Replace outlines continues at step 2

#### Scenario: Folder lost after a partial publish
- **WHEN** the tasks folder is gone and the tracker holds published new tasks while the plan item has no replacement table
- **THEN** the item run asks the owner and slices nothing

### Requirement: Item run: trusted restored items
Every item the item run restores from the tracker SHALL be checked by the conductor's trust rule (onboarding, Trust), not by `task-run`'s comment rule: its author and every editor of its body are the agent or the owner of its repository, and the edit history is complete. An untrusted item MUST be asked about and MUST NOT be used as written.

#### Scenario: Keyed issue by a stranger
- **WHEN** an open issue carrying a key of the RFC was opened by an account that is neither the agent nor the owner
- **THEN** the item run asks the owner about it and uses none of its text

### Requirement: Item run: questions
An item run SHALL ask by "Ask the owner in the task thread", with `blocked` and a freed slot, as a task does. Having no change folder, it MUST copy the question and the answer to the issue (the question and answer comments) and to the milestone's `00-plan.md` in the tasks folder, where `milestone-breakdown` records answers, in place of a brainstorm file. A question asked before the tasks folder exists SHALL be written there once it does, the issue comments being the record until then; when `milestone-breakdown` replaces the outline plan with the full plan, the entries MUST be carried into it. The tasks that wait on a question MUST NOT be written, and nothing SHALL be published, until it is answered.

#### Scenario: Question before the folder exists
- **WHEN** the item run asks whether a tracked tasks folder may be used, before Restore
- **THEN** the question goes to the issue and the thread, and is written to `00-plan.md` once the folder exists

#### Scenario: Blocking question in a breakdown
- **WHEN** `milestone-breakdown` step 3 finds a gap whose answer changes the task list
- **THEN** the item run asks in its thread, the issue gets the question comment and `blocked`, the mark reads `waiting`, and the question is written to the milestone's plan

### Requirement: Item run: review refresh
A review refresh message for an item run SHALL change the mark's `reviewModel` by the refresh command, and the next review round of the breakdown's independent review SHALL run on the new reviewer. It MUST write no brainstorm entry; the thread's reply records it.

#### Scenario: Review model changed during an item run
- **WHEN** the conductor sends a refresh message with `Review model: c/d#low` while the item run's independent review is between rounds
- **THEN** the mark's `reviewModel` reads `c/d#low` and the next round runs on it

### Requirement: Item run: end
The item run SHALL read its planning item's state before the first tracker write of Publish and of Replace outlines, and after Replace outlines step 7. A failed read before a tracker write SHALL be retried once and then asked by Ask the owner, with no tracker write and no `item-closed`. A failed read after step 7, or an item still open after step 7, MUST record no `item-closed`: the run repeats Replace outlines, which continues at the first step not yet true, and asks the owner when the close fails again. When it finds its planning item closed as completed after its own Replace outlines step 7 (`gh issue view --json state,stateReason` reads `CLOSED` and `COMPLETED`), it SHALL retire the files, record the hand-off `item-closed` and end the turn. When it finds the item closed before its own step 7, whatever the reason, it MUST make no further tracker write, SHALL record `item-closed`, and SHALL say in the thread that the item was closed before the run finished.

#### Scenario: State unreadable before a publish
- **WHEN** the read of the item's state before Publish's first write fails twice
- **THEN** the run writes nothing to the tracker, records no `item-closed`, and asks the owner

#### Scenario: Close did not take
- **WHEN** the read after Replace outlines step 7 shows the item still open
- **THEN** the run records no `item-closed`, runs Replace outlines again from step 7, and asks the owner if the item is still open after that

#### Scenario: Owner closed the item mid-run
- **WHEN** the item run finds its planning item closed as not planned before its publish
- **THEN** it publishes nothing more, records `item-closed` and says the owner closed the item

### Requirement: Breakdown owner points in a conductor run
Each owner point of a breakdown run SHALL have a conductor-run action in its skill, in a section "In a conductor run" that applies only when the worktree has the run mark:
- `task-publishing` › Rules "The person approved the tasks" and "Dry run first": not waited for in Publish and Replace outlines. The dry run MUST still be prepared, posted as a comment on the planning item (`Dry run of the unasked publish.` then the dry run) before the first write, and repeated in the thread's last message. A dry run that shows anything other than creations, the replacement's own changes (Replace outlines steps 2 to 7) and, in a restarted attempt, the earlier attempts' own work MUST be asked under the Decision policy.
- `task-publishing` › its GitHub reference's questions before the first write (a new or an existing project, its title): answered by the instruction's `Board`, which the person named; a project or milestone found only by its title MUST be asked about.
- `task-publishing` › Status "Ask the person once whether the board has automation": not asked. It SHALL be read from the planning item's repository: yes when a workflow under `.github/workflows/` runs `scripts/project-ready.mts` and the variable `PROJECT_NUMBERS` of the environment it uses, else the repository variable, lists the board's number and the board's owner is the repository's owner; no otherwise, or when either is unreadable. With no, the refresh MUST be declined and the dry run says so; with yes, a conditioned item in Ready counts as confirmed. In either case the run MUST move no Status of an existing item: an item that fails the Status rule is only reported, in the dry run and the thread's last message.
- `milestone-breakdown` › Settings "Independent review model": the Review rule's reviewer (the instruction's review sentence, else the mark's cell, else a separate child on the session's model), never asked.
- `milestone-breakdown` step 2 "How a task is started … ask the person once": from the repository's instructions; a repository that does not say is a question.
- `milestone-breakdown` step 3 blocking questions, step 5 the overrun choice, and any finding for a follow-up RFC: asked under the Decision policy, the waiting tasks unwritten.
- `milestone-breakdown` step 8 "Review the list with the person": replaced by the independent review, whatever the task count, by the Superspec Review rule with `Review rounds` rounds and findings classed critical, high or low. A review that cannot run for good, or that ends with a critical or high finding open, MUST be asked, and nothing published before the answer.
- `milestone-breakdown` step 9 "ask where they keep tasks": the tracker the planning item is on, through `task-publishing`.
- `rfc-breakdown` › "Nothing is published before the person approves" and Continue step 5's review: as the independent review above. Continue "the person confirmed every condition": the item's Ready status is the confirmation. Continue step 1 "If there is neither, ask the person": a question.
- `rfc-breakdown/references/outline-template.md`, the planning item's Steps 2, 4, 5 and "Done when": each SHALL say what a conductor run does instead, for planning items published from now on.

Only the session that owns the run (the one that wrote the mark) SHALL ask the owner and publish; a subagent or reviewer in the same worktree MUST return its questions and findings to it. With the run mark, these actions SHALL win over any owner wait written in the planning item's own Steps or "Done when", including items published before this change. The independent review's records (reviewer, rounds, outcome, open findings) SHALL go into the milestone plan's checks and the thread's last message. A session without the run mark MUST keep every owner point as it is.

#### Scenario: Unasked publish of creations only
- **WHEN** an item run's Replace outlines dry run shows only new tasks, the new blocker links, the outline closes and the planning item's close
- **THEN** the dry run is posted to the planning item, the writes go ahead without waiting, and the thread's last message repeats the dry run

#### Scenario: Dry run with a change to an existing item
- **WHEN** the dry run shows a body change to a published task that the replacement table does not account for
- **THEN** the item run asks the owner and writes nothing until the answer

#### Scenario: Hand-started breakdown
- **WHEN** a person runs `rfc-breakdown` Continue in a session whose worktree has no run mark
- **THEN** every approval, dry-run wait and question of the skills is as before

#### Scenario: Review model none
- **WHEN** the planning instruction says `Review model: none`
- **THEN** the independent review still runs, on a separate child on the session's model

## MODIFIED Requirements

### Requirement: Skill exists
The repository SHALL contain the skill `task-run` at `skills/task-run/`, created with `node scripts/skills.mts new task-run "<description>"`, with a marketplace entry and a row in the README's Skills table. Its description MUST start with "Use when" and name as its trigger a message that invokes `openspec-ff-change`, `openspec-apply-change` or `rfc-breakdown` "within task-run": the conductor's start instruction, its apply instruction after the model switch, or its planning instruction for a planning item.

#### Scenario: Validators accept the skill
- **WHEN** `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` run
- **THEN** all pass with `task-run` present

### Requirement: Run mark
The thread SHALL write the run mark, `$(git rev-parse --git-dir)/agent-harness/conductor-run.json` in its worktree, when a start, apply or planning instruction arrives, right after the worktree check passes; for a planning instruction, after the item run's skills check too, as "Item run" says. A refresh message SHALL change only its `reviewModel`, as "Review refresh in planning" says. Only `task-run` SHALL write the mark. Fields MAY be added, never renamed. A failed worktree check MUST write no mark.

#### Scenario: Wrong branch
- **WHEN** `git branch --show-current` does not print the instruction's `Branch`
- **THEN** the thread tells the owner and writes no mark

#### Scenario: Planning instruction writes the mark
- **WHEN** the planning instruction for `o/r#47 attempt 1` arrives and the worktree check passes
- **THEN** the mark holds `phase` `plan`, `launchKey` `o/r#47 attempt 1` and `handoff` null

### Requirement: Hand-offs recorded in the mark
The thread SHALL set the mark's `handoff`:
- to `plan-reported` once the phase report is sent;
- to `item-closed` once an item run has found its planning item closed, as "Item run: end" says;
- to `pr-armed` once the ship flow has marked the pull request ready and armed auto-merge, or has reported that auto-merge cannot be armed;
- to `waiting` when it asks the owner by "Ask the owner in the task thread", and back to `null` when the answer arrives, except that an answer ending care writes the end first and leaves the mark `waiting` when that write fails, and that after an answer on a merged or closed pull request the thread does nothing more; when the conductor-run stop hook then holds such a turn once for a missing hand-off, the thread says the run's work has ended and ends the turn again.

A turn that asks the owner SHALL end with `waiting`, which wins over every rule below. A thread in care (the care entry line of its attempt is complete) whose pull request is open SHALL otherwise end every turn with `handoff` `pr-armed`: after an answer handshake it SHALL record `pr-armed` again, also when the turn then changes nothing on GitHub; a turn of routes 1 to 3 of "Routing a turn in a conductor run" that ran no handshake SHALL leave the mark as it is, and route 1 SHALL leave it as the handshake leaves it. A turn that writes `; ended by the owner.` SHALL record `pr-armed`. No other `handoff` value is used.

A plain stop (a failed worktree check, a failed follow-up write, a stop before the run mark is written for the phase) SHALL record no hand-off.

#### Scenario: Plan reported
- **WHEN** the phase report is sent
- **THEN** the mark's `handoff` reads `plan-reported`, and the turn ends

#### Scenario: Pull request armed
- **WHEN** the ship flow marks the pull request ready and arms auto-merge
- **THEN** the mark's `handoff` reads `pr-armed`; in a conductor run the care entry follows, and then the turn ends

#### Scenario: Waiting for the owner
- **WHEN** the thread asks the owner because the policy says ask, or because a reconcile or plan gate stops for the owner
- **THEN** the mark's `handoff` reads `waiting`, and the turn ends without being held

#### Scenario: Answer in care
- **WHEN** the thread asked the owner while in care, and the owner answers
- **THEN** the thread goes on by the schema's rules, and when it ends the turn the mark's `handoff` reads `pr-armed`

#### Scenario: Stopped, not asking
- **WHEN** a write fails while the thread creates the follow-up
- **THEN** the thread records no hand-off and ends its turn; a reminder blocks at most once in that phase

#### Scenario: Item closed
- **WHEN** an item run's `task-publishing` run has closed its planning item as completed
- **THEN** the mark's `handoff` reads `item-closed`, and the turn ends without being held

### Requirement: Skill holds only the protocol
`skills/task-run/SKILL.md` MUST hold only the conductor protocol and SHALL stay under about 80 lines; the Ask the owner commands SHALL live in `skills/task-run/references/ask-owner-github.md`, the run mark's fields and commands in `references/run-mark.md`, the follow-up steps in `references/follow-up-github.md`, the care steps in `references/care-github.md`, and the item run in `references/item-run.md`. For the phases it SHALL say only when to hand off: when the planning skill reaches the schema's plan step, and when the ship flow has armed auto-merge or reported that it cannot, after which the care steps apply; for an item run, when its planning item is closed.

#### Scenario: Skill length
- **WHEN** `wc -l skills/task-run/SKILL.md` runs
- **THEN** it prints at most 85 lines

### Requirement: Board edits only for the follow-up
The thread SHALL NOT edit the board, the issue's fields, its labels or its assignees. There are three exceptions: the writes of "Work that does not fit becomes a follow-up task", whose commands are in `skills/task-run/references/follow-up-github.md`, the label `blocked` that "Ask the owner in the task thread" adds, creates or removes, and, in an item run, the writes of `task-publishing` (Publish, Replace outlines), the close of its own planning item and the dry-run comment, as "Item run" says.

#### Scenario: Normal run
- **WHEN** a task fits its size and the thread asks nothing
- **THEN** the thread makes no board, label or assignee write

#### Scenario: Ask writes only the label
- **WHEN** the thread asks the owner and gets the answer
- **THEN** its only issue writes are the two comments and the label `blocked`; it changes no board field and no assignee

#### Scenario: Item run publishes
- **WHEN** an item run publishes the milestone's tasks and closes its planning item
- **THEN** those writes and the dry-run comment are its only board and issue writes besides a question's comments and label

### Requirement: Messages told apart in a conductor run
In a conductor run the thread SHALL tell its messages apart: a PR wake is the host's watch notice for the watched pull request; a message from another thread is neither a wake nor the owner's and SHALL change nothing, unless it is a start, apply or planning instruction, which follows Hand-offs, or a refresh message, which follows "Review refresh in planning"; a host notice of the thread's own waited work (a subagent or a background command it started) SHALL continue that turn's work and is neither; every other message is the owner's. A PR wake and an owner's message SHALL be routed only when the run mark's `launchKey` equals the thread's title; otherwise a PR wake SHALL change nothing, and an owner's message SHALL follow Hand-offs as today. A start, apply or planning instruction or a refresh message SHALL NOT be routed, and in phase `plan` routing SHALL add nothing to Hand-offs.

#### Scenario: Subagent notice in care
- **WHEN** a care turn waits for its head-review subagent and the host's completion notice arrives while the issue carries `blocked`
- **THEN** the notice continues that turn's work; it runs no answer handshake and is not an owner's go-on

#### Scenario: Old thread woken after a restart
- **WHEN** an archived attempt-1 thread is woken by its watch while the worktree's mark is attempt 2's
- **THEN** the mark's `launchKey` does not match the thread's title, the turn is not routed, and the thread changes nothing

#### Scenario: Planning instruction after a restart
- **WHEN** the planning instruction for `o/r#47 attempt 2` arrives in the reused worktree whose mark is attempt 1's
- **THEN** it is not routed, and the thread follows Hand-offs for an item run and writes the mark for attempt 2

### Requirement: Run mark: fields
The mark SHALL be a JSON object with:
- `issue`: the issue URL;
- `launchKey`, `attempt`, `conductorThread`: as in the instruction, the attempt being the number after `attempt` in the launch key;
- `phase`: `plan` for the start and the planning instruction, `implement` for the apply instruction;
- `reviewModel`: the `Review model` cell of the instruction, or of a later refresh message, as written, `null` for `none`;
- `reviewRounds`: the `Review rounds` number;

#### Scenario: Start writes the mark
- **WHEN** the start instruction for `o/r#38 attempt 1` arrives with `Review model: a/b#high` and `Review rounds: 5`, and the worktree check passes
- **THEN** the mark holds `phase` `plan`, `launchKey` `o/r#38 attempt 1`, `attempt` 1, `reviewModel` `a/b#high`, `reviewRounds` 5 and `handoff` null
