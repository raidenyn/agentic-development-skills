## ADDED Requirements

### Requirement: Close run
A thread that receives the close instruction SHALL run its plan item as a close run, by `skills/task-run/references/close-run.md`, in this order: check that `Branch` is checked out; check that `milestone-breakdown` and `task-publishing` can be loaded, also behind a plugin prefix, and that each one's "In a conductor run" section holds a `### Milestone close` subsection (a missing skill or an old copy is a plain stop, before the mark, naming the skill); write the run mark with phase `plan` and read the issue; fast-forward the worktree to the default branch's remote head; keep and restore the tasks folder and check restored items as "Item run: tasks folder and restart" and "Item run: trusted restored items" say, with `<rfc-slug>` taken from the plan marker. It SHALL then run `milestone-breakdown` › Close the milestone, steps 1 to 4 and 6, against the default branch's code, by its "In a conductor run" › Milestone close, and the read-only check of `task-publishing` › Close a milestone step 1 (every child of the plan item closed as completed), writing nothing to the tracker. After the mark, every stop or question for the person MUST be asked by "Ask the owner in the task thread", never a plain stop, except a failed follow-up write. A close run never parks, as "Close run: the question" says. It MUST NOT send a phase report, MUST NOT commit or push, and MUST NOT open a pull request. Its questions are recorded as "Item run: questions" says.

#### Scenario: Close run starts
- **WHEN** the close instruction for `o/r#30 attempt 1` arrives on the branch it names
- **THEN** the thread writes the mark with phase `plan`, reads the issue, restores the tasks folder when it is missing, runs the Close check of the plan item's milestone, and sends no `phase-done` line

#### Scenario: Old milestone-breakdown copy
- **WHEN** the installed `milestone-breakdown` has an "In a conductor run" section without `### Milestone close`
- **THEN** the thread names the skill to update in the thread, writes no mark and records no hand-off

### Requirement: Close run: the question
The close run SHALL ask the owner whether to close, by "Ask the owner in the task thread", and MUST close nothing before the answer. The question's first line (the comment's fourth) SHALL be `Close question: <rfc-slug>/<milestone-slug>.` when the check finds the milestone done, and `Close check: <rfc-slug>/<milestone-slug> is not done.` when it does not; any other question of a close run MUST start with neither line. A close run never parks: a coverage entry that needs a real device or account is a gap of a `Close check:`, with no `Parked:` line, and the home devices are not tried. A `Close question:` SHALL hold, in full: the proposed closing entry verbatim between a line `--- closing entry ---` and a line `--- end of closing entry ---` (the date, which is the day of the `Close question:` that showed the entry, a revised entry taking its own question's day, and is not changed at the close, that the milestone is done, each coverage entry with its evidence, the contracts, the scaffolding, what is carried forward and where); work the RFC did not require here that is carried forward; a closing entry already in "Changes to the plan" that this run did not write, which is neither replaced nor read as a yes; the next milestone and whether its planning item would become ready, or, when this is the last milestone, that the RFC is fully built; and the options (yes, close; change the entry; do not close, and what to do instead) with a recommendation. A `Close check:` SHALL name each gap (a coverage entry not delivered or "not checked", a missing contract, scaffolding left with no place named for its removal, a child of the plan item open or closed for another reason than completed, a carry-forward of RFC-required work without an approved follow-up RFC) and the options (a follow-up task the owner asks for, a follow-up RFC the owner approves, wait), with no entry to agree to. An answer of "wait" is followed by a new `Close check:` question, which is the wait.

#### Scenario: Milestone done
- **WHEN** the check finds every coverage entry delivered and every child of the plan item closed as completed
- **THEN** the issue gets a question comment whose fourth line is `Close question: <rfc-slug>/<milestone-slug>.` and which holds the closing entry between the two marker lines, the issue gets `blocked`, the mark reads `waiting`, and nothing is closed

#### Scenario: Milestone not done
- **WHEN** a coverage entry is "not checked" because it needs a real device, or a child of the plan item is open
- **THEN** the question starts `Close check: <rfc-slug>/<milestone-slug> is not done.`, names the gap and the options, holds no closing entry and no `Parked:` line; nothing is closed

### Requirement: Close run: answers
After the answer handshake, the close run SHALL close only on a yes: an unambiguous agreement to the closing entry as shown. An answer that changes the entry SHALL be applied, checked again where it touches the check, and asked again as a `Close question:` with the revised entry in full. Any other answer SHALL be followed under `openspec/decision-policy.md` (a carry-forward of work the RFC requires still needs an approved follow-up RFC), and the run SHALL then check and ask again. An answer that reads two ways SHALL be asked again. The run MUST NOT close on its own, and no timeout counts as consent.

A follow-up task the owner asks for SHALL be created by `skills/task-run/references/follow-up-github.md` with the close-run variant of `close-run.md`: its key's prefix is the plan marker's `<rfc-slug>/<milestone-slug>`; it is a sub-issue of the plan item and the plan item is blocked by it, never the follow-up by the plan item; no other issue is linked; it is placed in the plan item's tracker milestone, on the `Board:` board, with Status Backlog; no Phase or Area is copied; its design constraints are the milestone plan's; no pull request is opened; it is recorded in `00-plan.md` and in the next question, a `Close check:` saying it is in Backlog and starts when the board automation or the owner sets it Ready. Before creating it, the run MUST look for an issue under the prefix with the same title and reuse it. A failed follow-up write SHALL be a plain stop.

#### Scenario: Owner changes the entry
- **WHEN** the owner answers "close, but carry the parking proof to #175"
- **THEN** the run revises the entry, asks again with a `Close question:` holding the revised entry in full, and closes nothing

#### Scenario: Owner asks for a follow-up
- **WHEN** the owner answers "not yet: add a task to fix the stuck watch first"
- **THEN** the run creates one follow-up issue keyed under the plan marker's prefix, as a sub-issue that blocks the plan item, and asks again with a `Close check:`; nothing is closed

#### Scenario: Ambiguous answer
- **WHEN** the owner answers "ok, but check #172 again"
- **THEN** the run checks #172 and asks again; nothing is closed

### Requirement: Close run: the close and its end
On a yes, the close run SHALL first run `task-publishing` › Close a milestone step 1 again, and ask with no write when it fails. It SHALL then add the closing entry to the "Changes to the plan" section of `00-plan.md`, unless that section already holds it verbatim, replacing an earlier, different closing entry of this run there; an entry is this run's when an agent `Close question:` comment on the plan item holds it verbatim between the marker lines. Before the plan item's body is written it MUST compare the current body with `00-plan.md` as it was before this close's entry was added: a difference outside the run's own question and answer records and closing entry SHALL be asked, never overwritten. It SHALL read the plan item's state (a failed read retried once, then asked, with no write), then write in this order, each only after the one before succeeded: the plan item's body (step 2), the tracker milestone's close (step 4), the plan item's close as completed (step 3), and the report of step 5 with no Status move. It SHALL read the state again: closed as completed after its own close, it SHALL record `item-closed` and end the turn, its last message naming what was closed and the planning items that became ready or still wait, or that the RFC is fully built. Closed for another reason after its own close, it SHALL record `item-closed`, say the reason, and end the turn. When the plan item is found closed before the run's own close, for any reason, it MUST write nothing more, SHALL record `item-closed` and say so. A failed read, or the item still open after its close, MUST record no `item-closed`: the run repeats the close from its first step not yet true and asks when it fails again.

#### Scenario: Yes closes
- **WHEN** the owner answers "yes" to a `Close question:`
- **THEN** the plan item's body holds the closing entry under "Changes to the plan", the tracker milestone is closed before the plan item is closed as completed, the mark reads `item-closed`, and the turn ends

#### Scenario: Body edited during the wait
- **WHEN** someone edited the plan item's body in the tracker while the question waited, and the owner then answers yes
- **THEN** the run asks about the difference and writes nothing

#### Scenario: Owner closed the plan item
- **WHEN** the close run finds its plan item closed before its own close
- **THEN** it writes nothing more, records `item-closed` and says the item was closed before the run finished

### Requirement: Close run: restart
A restarted close run (attempt 2 or more) SHALL continue from the tasks folder the reused worktree holds, or restore it when it is gone. It SHALL take the owner's yes as given only when all hold: the agent account's newest `Question from the task thread.` comment on the plan item is a `Close question:`; an agent `Answer from the task thread.` comment is newer than it and is the newest answer; and the plan item's body holds that question's entry verbatim under "Changes to the plan". It SHALL then continue "Close run: the close and its end" at its first step not yet true. Otherwise it SHALL check and ask again. Attempt 1 MUST NOT read an existing entry as a yes.

#### Scenario: Died between the milestone and the plan item
- **WHEN** attempt 1 got a yes, wrote the body and closed the tracker milestone, and died before closing the plan item
- **THEN** attempt 2 takes the yes as given, closes the plan item as completed, and records `item-closed`

#### Scenario: Newer question after the yes
- **WHEN** after the yes the run asked about a failed state read, and then died
- **THEN** attempt 2 checks and asks again, and takes no yes as given

### Requirement: Close run: review refresh
A review refresh message for a close run SHALL set the mark's `reviewModel` by the refresh command and change nothing else: a close run has no review. It MUST write no brainstorm entry. A mark that is `waiting` stays `waiting`.

#### Scenario: Review model changed during a close run
- **WHEN** the conductor sends a refresh message with `Review model: c/d#low` while the close run is running its check (the mark's `handoff` is null)
- **THEN** the mark's `reviewModel` reads `c/d#low`, and the run goes on with the step it was in

### Requirement: Breakdown owner points of a close in a conductor run
Each owner point of a milestone close SHALL have a conductor-run action in its skill, in a subsection `### Milestone close` of the skill's "In a conductor run" section, which applies only when the worktree has the run mark:
- `milestone-breakdown` › Close the milestone step 5, "Tell the person the result. When they agree": the close run's question in its thread and the owner's yes there, recorded on the plan item and in `00-plan.md`. A "not checked" entry of step 1 and a carry-forward of RFC-required work without an approved follow-up RFC (step 4) MUST be gaps named in the question. Step 6's next milestone SHALL go into the question and the thread's last message. A coverage entry that needs a real device or account is such a gap: a close run never parks, and the subsection says so, so the decision policy's row for a breakdown's owner point decides it.
- `task-publishing` › Close a milestone, "the person agreed": the owner's yes in the close run's thread, which is also the agreement Rules › "Dry run first" asks for, with no second wait. The order SHALL be steps 1, 2, 4, then 3, so the plan item's close comes last; a child that fails step 1 MUST be a question, never a close; step 5 MUST move no Status. `references/github-project.md` › Closing a milestone SHALL give the conductor-run order of the writes.

Only the session that owns the run SHALL check and ask; a child returns its findings. A session without the run mark MUST keep every owner point of a close as it is, with the hand-started order of `task-publishing`'s writes.

#### Scenario: Hand-started close
- **WHEN** a person runs `milestone-breakdown` › Close the milestone in a session without the run mark
- **THEN** it tells the person the result and waits for their agreement as before, and `task-publishing` closes the plan item before the tracker milestone

#### Scenario: Conductor-run close order
- **WHEN** a close run runs `task-publishing` › Close a milestone after the owner's yes
- **THEN** the tracker milestone is closed before the plan item


## MODIFIED Requirements

### Requirement: Skill exists
The repository SHALL contain the skill `task-run` at `skills/task-run/`, created with `node scripts/skills.mts new task-run "<description>"`, with a marketplace entry and a row in the README's Skills table. Its description MUST start with "Use when" and name as its trigger a message that invokes `openspec-ff-change`, `openspec-apply-change`, `rfc-breakdown` or `milestone-breakdown` "within task-run": the conductor's start instruction, its apply instruction after the model switch, its planning instruction for a planning item, or its close instruction for a plan item.

#### Scenario: Validators accept the skill
- **WHEN** `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` run
- **THEN** all pass with `task-run` present

### Requirement: Run mark
The thread SHALL write the run mark, `$(git rev-parse --git-dir)/agent-harness/conductor-run.json` in its worktree, when a start, apply, planning or close instruction arrives, right after the worktree check passes; for a planning or close instruction, after the item run's skills check too, as "Item run" and "Close run" say. A refresh message SHALL change only its `reviewModel`, as "Review refresh in planning" says. Only `task-run` SHALL write the mark. Fields MAY be added, never renamed. A failed worktree check MUST write no mark.

#### Scenario: Wrong branch
- **WHEN** `git branch --show-current` does not print the instruction's `Branch`
- **THEN** the thread tells the owner and writes no mark

#### Scenario: Planning instruction writes the mark
- **WHEN** the planning instruction for `o/r#47 attempt 1` arrives and the worktree check passes
- **THEN** the mark holds `phase` `plan`, `launchKey` `o/r#47 attempt 1` and `handoff` null

#### Scenario: Close instruction writes the mark
- **WHEN** the close instruction for `o/r#30 attempt 1` arrives and the branch and skills checks pass
- **THEN** the mark holds `phase` `plan`, `launchKey` `o/r#30 attempt 1` and `handoff` null

### Requirement: Run mark: fields
The mark SHALL be a JSON object with:
- `issue`: the issue URL;
- `launchKey`, `attempt`, `conductorThread`: as in the instruction, the attempt being the number after `attempt` in the launch key;
- `phase`: `plan` for the start, the planning and the close instruction, `implement` for the apply instruction;
- `reviewModel`: the `Review model` cell of the instruction, or of a later refresh message, as written, `null` for `none`;
- `reviewRounds`: the `Review rounds` number;

#### Scenario: Start writes the mark
- **WHEN** the start instruction for `o/r#38 attempt 1` arrives with `Review model: a/b#high` and `Review rounds: 5`, and the worktree check passes
- **THEN** the mark holds `phase` `plan`, `launchKey` `o/r#38 attempt 1`, `attempt` 1, `reviewModel` `a/b#high`, `reviewRounds` 5 and `handoff` null

### Requirement: Hand-offs recorded in the mark
The thread SHALL set the mark's `handoff`:
- to `plan-reported` once the phase report is sent;
- to `item-closed` once an item run has found its planning item closed, as "Item run: end" says, or a close run its plan item, as "Close run: the close and its end" says;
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

#### Scenario: Plan item closed
- **WHEN** a close run's `task-publishing` Close a milestone has closed its plan item as completed after the owner's yes
- **THEN** the mark's `handoff` reads `item-closed`, and the turn ends without being held

### Requirement: Skill holds only the protocol
`skills/task-run/SKILL.md` MUST hold only the conductor protocol and SHALL stay under about 80 lines; the Ask the owner commands SHALL live in `skills/task-run/references/ask-owner-github.md`, the run mark's fields and commands in `references/run-mark.md`, the follow-up steps in `references/follow-up-github.md`, the care steps in `references/care-github.md`, the item run in `references/item-run.md`, and the close run in `references/close-run.md`. For the phases it SHALL say only when to hand off: when the planning skill reaches the schema's plan step, and when the ship flow has armed auto-merge or reported that it cannot, after which the care steps apply; for an item run, when its planning item is closed; for a close run, when its plan item is closed.

#### Scenario: Skill length
- **WHEN** `wc -l skills/task-run/SKILL.md` runs
- **THEN** it prints at most 85 lines

### Requirement: Board edits only for the follow-up
The thread SHALL NOT edit the board, the issue's fields, its labels or its assignees. There are three exceptions: the writes of "Work that does not fit becomes a follow-up task", whose commands are in `skills/task-run/references/follow-up-github.md`, the label `blocked` that "Ask the owner in the task thread" adds, creates or removes, and, in an item run, the writes of `task-publishing` (Publish, Replace outlines), the close of its own planning item and the dry-run comment, as "Item run" says, or, in a close run, the writes of `task-publishing` Close a milestone (the plan item's body, the tracker milestone's close, the plan item's close), as "Close run: the close and its end" says.

#### Scenario: Normal run
- **WHEN** a task fits its size and the thread asks nothing
- **THEN** the thread makes no board, label or assignee write

#### Scenario: Ask writes only the label
- **WHEN** the thread asks the owner and gets the answer
- **THEN** its only issue writes are the two comments and the label `blocked`; it changes no board field and no assignee

#### Scenario: Item run publishes
- **WHEN** an item run publishes the milestone's tasks and closes its planning item
- **THEN** those writes and the dry-run comment are its only board and issue writes besides a question's comments and label

#### Scenario: Close run closes
- **WHEN** a close run closes its milestone after the owner's yes
- **THEN** the plan item's body, the tracker milestone's close and the plan item's close are its only board and issue writes besides a question's comments and label, and a follow-up the owner asked for

### Requirement: Messages told apart in a conductor run
In a conductor run the thread SHALL tell its messages apart: a PR wake is the host's watch notice for the watched pull request; a message from another thread is neither a wake nor the owner's and SHALL change nothing, unless it is a start, apply, planning or close instruction, which follows Hand-offs, or a refresh message, which follows "Review refresh in planning"; a host notice of the thread's own waited work (a subagent or a background command it started) SHALL continue that turn's work and is neither; every other message is the owner's. A PR wake and an owner's message SHALL be routed only when the run mark's `launchKey` equals the thread's title; otherwise a PR wake SHALL change nothing, and an owner's message SHALL follow Hand-offs as today. A start, apply, planning or close instruction or a refresh message SHALL NOT be routed, and in phase `plan` routing SHALL add nothing to Hand-offs.

#### Scenario: Subagent notice in care
- **WHEN** a care turn waits for its head-review subagent and the host's completion notice arrives while the issue carries `blocked`
- **THEN** the notice continues that turn's work; it runs no answer handshake and is not an owner's go-on

#### Scenario: Old thread woken after a restart
- **WHEN** an archived attempt-1 thread is woken by its watch while the worktree's mark is attempt 2's
- **THEN** the mark's `launchKey` does not match the thread's title, the turn is not routed, and the thread changes nothing

#### Scenario: Planning instruction after a restart
- **WHEN** the planning instruction for `o/r#47 attempt 2` arrives in the reused worktree whose mark is attempt 1's
- **THEN** it is not routed, and the thread follows Hand-offs for an item run and writes the mark for attempt 2

#### Scenario: Close instruction after a restart
- **WHEN** the close instruction for `o/r#30 attempt 2` arrives in the reused worktree whose mark is attempt 1's
- **THEN** it is not routed, and the thread follows Hand-offs for a close run and writes the mark for attempt 2

### Requirement: Item run
A thread that receives the planning instruction SHALL run its planning item as an item run, by `skills/task-run/references/item-run.md`: check that `Branch` is checked out, check that `rfc-breakdown`, `milestone-breakdown` and `task-publishing` can be loaded, also behind a plugin prefix, and that each holds its "In a conductor run" section (a missing skill or an old copy is a plain stop, before the mark), write the run mark with phase `plan`, read the issue, fast-forward the worktree to the default branch's remote head, then run the planning item's Steps by `rfc-breakdown` in Continue mode, with each breakdown skill's "In a conductor run" section. After the mark, every stop or question of those skills that is for the person MUST be asked by "Ask the owner in the task thread", never a plain stop. It MUST NOT send a phase report, MUST NOT commit or push, and MUST NOT open a pull request. Besides the follow-up writes and the label `blocked`, its only board and issue writes SHALL be those of `task-publishing` (Publish, Replace outlines), the close of its own planning item, and three kinds of comment on that item (question, answer, dry run), each as often as the run needs. In an item run, "One task, one issue, one pull request" does not apply (it opens no pull request), its questions are recorded as "Item run: questions" says in place of the change's `brainstorm.md`, and the planning instruction's review sentence is the owner's reviewer instruction for the breakdown's independent review. A thread that receives the close instruction runs a close run instead, as "Close run" says; the requirements named "Item run: …" hold for planning items, except where a "Close run" requirement names them.

#### Scenario: Item run starts
- **WHEN** the planning instruction for `o/r#47 attempt 1` arrives on the branch it names
- **THEN** the thread writes the mark with phase `plan`, reads the issue and runs `rfc-breakdown` Continue for the item's milestone, and sends no `phase-done` line

#### Scenario: Missing breakdown skill
- **WHEN** `task-publishing` cannot be loaded in the item run's session
- **THEN** the thread tells the owner in the thread, writes no mark and records no hand-off

### Requirement: Item run: review refresh
A review refresh message for an item run of a planning item SHALL change the mark's `reviewModel` by the refresh command, and the next review round of the breakdown's independent review SHALL run on the new reviewer. It MUST write no brainstorm entry; the thread's reply records it.

#### Scenario: Review model changed during an item run
- **WHEN** the conductor sends a refresh message with `Review model: c/d#low` while the item run's independent review is between rounds
- **THEN** the mark's `reviewModel` reads `c/d#low` and the next round runs on it

### Requirement: Work that does not fit becomes a follow-up task: placement and links
This requirement holds for a task's follow-up; a close run's follow-up is placed and linked as "Close run: answers" says.
- **Placement:** the current task's milestone. It is added to the board named on the instruction's `Board:` line, with Status Backlog. Phase and Area are copied only when the board has that field and the current item holds a value in it.
- **Links:**
  - it MUST be blocked by the current task;
  - every issue the current task blocks, the milestone's plan issue included, MUST also be blocked by the follow-up;
  - each link MUST be read back.

#### Scenario: Follow-up links
- **WHEN** the follow-up issue is created
- **THEN** it is blocked by the current task, every issue the current task blocks is also blocked by it, and each link is read back

### Requirement: Work that does not fit becomes a follow-up task: key check and pull request
The pull request part holds for a task's follow-up; a close run opens no pull request and records its follow-up as "Close run: answers" says.
- **Key check:** after creating the issue, the thread MUST read the repository's keys again. When another issue holds the same key, it MUST renumber the new issue's first line once, to the next free number. A second collision MUST stop the task, and the thread asks the owner in its own thread.
- **The pull request:** it MUST name the follow-up under "Work discovered", and MUST mark the unmet criteria "moved to #<follow-up>".

#### Scenario: Key collision
- **WHEN** another issue of the repository holds the follow-up's new key
- **THEN** the thread renumbers the new issue's first line once, to the next free number


### Requirement: Park a criterion that needs a device or account
This requirement holds for a task and a planning item; a close run never parks, as "Close run: the question" says. In a conductor run, when a criterion needs a real device or account, the thread SHALL first try to prove it on the owner's home devices with the `homepc` skill, under any plugin prefix, where the host has that skill. It SHALL park the task only when the device or account cannot be reached or does not exist there. On a host without the skill it SHALL park at once, with a reason that says so. A criterion that runs on the device and fails because of the work MUST NOT park the task.

#### Scenario: Proved on a home device
- **WHEN** a criterion needs an Android phone and the `homepc` skill reaches one on which the criterion is proved
- **THEN** the thread records the evidence and goes on, with no question and no `blocked`

#### Scenario: Home devices fail
- **WHEN** a criterion needs the watch, the host has the `homepc` skill, and the watch cannot be reached
- **THEN** the thread has tried it before asking, and then parks the task

#### Scenario: No homepc skill
- **WHEN** a criterion needs a device and the host has no `homepc` skill
- **THEN** the thread parks the task at once, and the reason says that the host has no `homepc` skill

#### Scenario: The work fails on the device
- **WHEN** the criterion runs on a home device and fails because of a defect in the work
- **THEN** the thread fixes the defect and does not park the task

