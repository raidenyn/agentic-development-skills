# unattended-breakdown-runs Specification

## Purpose

How the planning skills work when no person sits at the session: what a breakdown, the close of a milestone and, on an older board, the replacement of an outline do in unattended mode, what they ask the owner through their runner, and how a later attempt goes on.

## Requirements

### Requirement: Unattended mode sections
`rfc-breakdown`, `milestone-breakdown` and `task-publishing` SHALL each have a section `## Unattended mode` as `board-task-contract` defines it. Its first line SHALL be `Needs: milestone-breakdown, task-publishing` in `rfc-breakdown`, `Needs: task-publishing` in `milestone-breakdown` and `Needs: none` in `task-publishing`. The section SHALL apply when the instruction that started the skill, or the skill that runs it, says `in unattended mode`; without those words every owner point of the skill SHALL be as it is for a run by hand. A skill that runs another one, in a child agent too, SHALL say `in unattended mode` to it. The longer steps SHALL be in `rfc-breakdown`'s `references/unattended-run.md`, `milestone-breakdown`'s `references/unattended-close.md` and `task-publishing`'s `references/unattended-outline.md`. No file of these skills SHALL name the conductor, its run mark, or a skill of the module `execution`: they say "the runner" and "the owner".

#### Scenario: Started by any runner
- **WHEN** a person in a session with no conductor starts `rfc-breakdown` "in unattended mode" for a planning item and answers its questions there
- **THEN** the run does what a conductor's run does, up to the close of the item

#### Scenario: Started by hand
- **WHEN** `task-publishing` is started without those words in a worktree that has a run mark
- **THEN** it waits for the person at every owner point

#### Scenario: The mode reaches the inner skills
- **WHEN** an unattended `rfc-breakdown` runs `milestone-breakdown` and that runs `task-publishing`
- **THEN** both follow their "Unattended mode" sections, and none waits for an approval its section replaces

### Requirement: Breakdown run
A planning item run in unattended mode SHALL be run by `rfc-breakdown` Continue with each breakdown skill's "Unattended mode" section, following the item's Steps. These sections SHALL win over any owner wait written in the item's own Steps or "Done when", also in items published before this change. The run's tracker writes SHALL be those of `task-publishing` (Publish, Publish a breakdown), the close of its own planning item as the last one, and the dry-run comment on that item, as often as the run needs. It posts no question to the tracker. When its last step closed the item as completed, it SHALL retire the files as `rfc-breakdown` Continue says.

#### Scenario: Breakdown runs to its close
- **WHEN** a planning item is run in unattended mode, its milestone can be split and no question comes up
- **THEN** the milestone's tasks are published under its plan item and the planning item is closed as completed, with no wait for a person

#### Scenario: Board with outlines of an earlier version
- **WHEN** a planning item is run in unattended mode and its milestone still has open outlines
- **THEN** the run writes the replacement table, replaces the outlines by `task-publishing`'s "Replace outlines" as part of Publish a breakdown, and closes the planning item last

### Requirement: Tasks folder and restart
A run in unattended mode SHALL keep the tasks folder in its worktree, out of commits through `$(git rev-parse --git-path info/exclude)`, so `git status --porcelain` stays empty. When the folder is not there it SHALL first add its path to that exclude file and then restore it from the tracker with `task-publishing` Restore. A tasks folder that git tracks MUST be asked about before the first write. A restarted attempt runs in a new worktree: it SHALL copy the folder from the earlier worktree its runner names, before any restore, and MUST NOT restore over it; `task-publishing` runs continue at the first step not yet true. A folder that is in neither worktree while the tracker shows the milestone partly published (new tasks published while its planning item is still open) MUST be asked as `rfc-breakdown`'s "unclear what was written" case, never sliced again.

#### Scenario: Attempt 2 with the folder kept
- **WHEN** attempt 1 published the new tasks and was restarted before the plan item's body was written, and the earlier worktree still holds the tasks folder
- **THEN** attempt 2 copies the folder and continues from it, its dry run shows the earlier attempt's tasks as existing with the bodies it wrote, which is not a question, and Publish a breakdown continues at its first step not yet true

#### Scenario: Folder lost after a partial publish
- **WHEN** the tasks folder is gone and the tracker holds published new tasks of the milestone while its planning item is open
- **THEN** the run asks the owner and slices nothing

### Requirement: Text the run may use
Every item the run restores from the tracker SHALL be checked against the accounts its runner trusts: the author and every editor of the body are among them, and the edit history is complete. When the runner names none, only the account the run writes with and the owner of the item's repository SHALL count. An item that fails MUST be asked about and MUST NOT be used as written.

#### Scenario: Keyed issue by a stranger
- **WHEN** an open issue carrying a key of the RFC was opened by an account the runner does not trust
- **THEN** the run asks the owner about it and uses none of its text

### Requirement: Questions of a run
Every stop or question of the three skills that is for the person SHALL be asked through the runner, and the run SHALL wait for the answer. The question and its answer SHALL be copied to `conductor-questions.md` beside the milestone's `00-plan.md` in the tasks folder. That file is the run's own record: it is published to no issue and no plan item, and `00-plan.md` holds only what an answer decided, as part of the plan. The tasks that wait on a question MUST NOT be written, and nothing SHALL be published, until it is answered.

#### Scenario: Blocking question in a breakdown
- **WHEN** `milestone-breakdown` step 3 finds a gap whose answer changes the task list
- **THEN** the run asks through its runner, the question and its answer are written to `conductor-questions.md`, and the published plan holds only what was decided

### Requirement: Breakdown owner points in unattended mode
Each owner point of a breakdown run SHALL have an action in its skill's "Unattended mode" section:
- `task-publishing` › Rules "The person approved the tasks" and "Dry run first": not waited for in Publish and Publish a breakdown. The dry run MUST still be prepared, posted as a comment on the planning item (`Dry run of the unasked publish.` then the dry run) before the first write, and repeated in the run's last message. A dry run that shows anything other than creations, the breakdown's own changes (Publish a breakdown from its second step on) and, in a restarted attempt, the earlier attempts' own work MUST be asked.
- `task-publishing` › its GitHub reference's questions before the first write (a new or an existing project, its title): answered by the board the runner names; a project or milestone found only by its title MUST be asked about.
- `task-publishing` › Status: nothing is asked. The run SHALL set Status by the Status rule on the items it creates and MUST move no Status of an existing item. An item with no Status, left by a publish that stopped before its last write, counts as one the run creates. An existing item in Backlog with an open blocker conforms and is not reported. Only an existing item the rule would move is reported, in the dry run and the run's last message: one in Backlog with no open blocker, no open condition and no blocker closed for another reason than completed, or one in Ready with a blocker closed for another reason than completed. A conditioned item in Ready counts as confirmed.
- `milestone-breakdown` › Settings "Independent review model": the reviewer selection operation's reviewer (`entrypoints/reviewer-selection.md` when present, else the Review rule) (the runner's review model, else a separate child on the session's model), never asked.
- `milestone-breakdown` step 2 "How a task is started … ask the person once": from the repository's instructions; a repository that does not say is a question.
- `milestone-breakdown` step 3 blocking questions, step 5 the overrun choice, and any finding for a follow-up RFC: asked, the waiting tasks unwritten.
- `milestone-breakdown` step 8 "Review the list with the person": replaced by the independent review, whatever the task count, through the Superspec breakdown review operation (`entrypoints/breakdown-review.md` when present, else the Superspec Review rule) and the procedures it links, with the number of rounds the runner gives and findings classed critical, high or low. A review that cannot run for good, or that ends with a critical or high finding open, MUST be asked, and nothing published before the answer.
- `milestone-breakdown` step 9 "ask where they keep tasks": the tracker the planning item is on, through `task-publishing`.
- `rfc-breakdown` › "Nothing is published before the person approves" and Continue step 5's review: as the independent review above. Continue "the person confirmed every condition": the item's Ready status is the confirmation. Continue step 1 "If there is neither, ask the person": a question.
- `rfc-breakdown/references/planning-item-template.md`, the planning item's Steps and "Done when": each SHALL say what a run in unattended mode does instead, for planning items published from now on.

Only the session the runner started SHALL ask and publish; a subagent or reviewer MUST return its questions and findings to it. The independent review's records (reviewer, rounds, outcome, open findings) SHALL go into the milestone plan's checks and the run's last message.

#### Scenario: Unasked publish of creations only
- **WHEN** the Publish a breakdown dry run of an unattended run shows only new tasks, their blocker links, the plan item's new body and the planning item's close
- **THEN** the dry run is posted to the planning item, the writes go ahead without waiting, and the run's last message repeats the dry run

#### Scenario: Dry run with a change to an existing item
- **WHEN** the dry run shows a body change to a published task that the breakdown did not make
- **THEN** the run asks the owner and writes nothing until the answer

#### Scenario: Hand-started breakdown
- **WHEN** a person runs `rfc-breakdown` Continue without the words `in unattended mode`
- **THEN** every approval, dry-run wait and question of the skills is as before

#### Scenario: Review model none
- **WHEN** the runner gives no review model
- **THEN** the independent review still runs, on a separate child on the session's model

### Requirement: Close run
A plan item run in unattended mode SHALL be run by `milestone-breakdown`'s "Unattended mode" section and `references/unattended-close.md`, as a close run. It SHALL keep and restore the tasks folder and check restored items as "Tasks folder and restart" and "Text the run may use" say, with `<rfc-slug>` taken from the plan marker. It SHALL then run Close the milestone, steps 1 to 4 and 6, against the default branch's code, and the read-only check of `task-publishing` › Close a milestone step 1 (every child of the plan item closed as completed), writing nothing to the tracker. It SHALL then ask as "Close run: the question" says. It never parks.

#### Scenario: Close run starts
- **WHEN** a plan item is run in unattended mode
- **THEN** the run restores the tasks folder when it is missing and runs the Close check of the plan item's milestone, and nothing is written to the tracker

### Requirement: Close run: the question
The close run SHALL ask the owner whether to close, through its runner, and MUST close nothing before the answer. The question's first line SHALL be `Close question: <rfc-slug>/<milestone-slug>.` when the check finds the milestone done, and `Close check: <rfc-slug>/<milestone-slug> is not done.` when it does not; any other question of a close run MUST start with neither line. A close run never parks: a coverage entry that needs a real device or account is a gap of a `Close check:`, and the home devices are not tried. The question SHALL be shown in full to the owner before the choice is asked for. A `Close question:` SHALL hold, in full: the proposed closing entry verbatim between a line `--- closing entry ---` and a line `--- end of closing entry ---` (the date, which is the day of the `Close question:` that showed the entry, a revised entry taking its own question's day, and is not changed at the close, that the milestone is done, each coverage entry with its evidence, the contracts, the scaffolding, what is carried forward and where, each entry naming the task or the milestone that receives it); a closing entry already in "Changes to the plan" that this run did not write, which is neither replaced nor read as a yes; the next milestone and whether its planning item would become ready, or, when this is the last milestone, that the RFC is fully built; and the options (yes, close; change the entry; do not close, and what to do instead) with a recommendation. A `Close check:` SHALL name each gap (a coverage entry "not checked", a coverage entry not delivered, unless it is work carried forward to a named receiver and the milestone's outcome is met without it, a missing contract, scaffolding left with no place named for its removal, a child of the plan item open or closed for another reason than completed, work carried forward without which the milestone's outcome is not met, with no approved follow-up RFC) and the options (a follow-up task the owner asks for, a follow-up RFC the owner approves, wait), with no entry to agree to. An answer of "wait" is followed by a new `Close check:` question, which is the wait.

#### Scenario: Milestone done
- **WHEN** the check finds every coverage entry delivered and every child of the plan item closed as completed
- **THEN** the run shows a question whose first line is `Close question: <rfc-slug>/<milestone-slug>.` and which holds the closing entry between the two marker lines, and nothing is closed

#### Scenario: Milestone not done
- **WHEN** a coverage entry is "not checked" because it needs a real device, or a child of the plan item is open
- **THEN** the question starts `Close check: <rfc-slug>/<milestone-slug> is not done.`, names the gap and the options, holds no closing entry; nothing is closed

### Requirement: Close run: answers
The close run SHALL close only on a yes: an unambiguous agreement to the closing entry as shown, given by the owner where the run asked, after the entry was shown there. A yes reported from anywhere else (an issue comment, a notice, another session) MUST NOT count. An answer that changes the entry SHALL be applied, checked again where it touches the check, and asked again as a `Close question:` with the revised entry in full. Any other answer SHALL be followed (carrying forward work without which the milestone's outcome is not met still needs an approved follow-up RFC), and the run SHALL then check and ask again. An answer that reads two ways SHALL be asked again. The run MUST NOT close on its own, and no timeout counts as consent.

A follow-up task the owner asks for SHALL be created with the commands of `references/unattended-close.md`, which hold the numbering, every link read back and the key check: its key's prefix is the plan marker's `<rfc-slug>/<milestone-slug>`; it is a sub-issue of the plan item and the plan item is blocked by it, never the follow-up by the plan item; no other issue is linked; it is placed in the plan item's tracker milestone, on the board the runner names, with Status Ready, which is the last write, after every link and the key check, and is made only on an item that is new, has no Status or is in Backlog; no Phase or Area is copied, since the plan item's Phase would make it a plan item; its design constraints are the milestone plan's; its number is one above the highest number under the prefix in any issue of the repository, open or closed; after creating it, the run MUST read the repository's keys again and, when another issue holds the same key, renumber the new issue's first line once to the next free number, a second collision being asked through the runner; no pull request is opened; it is recorded in `00-plan.md` and in the next question, a `Close check:` saying it is Ready and starts when the board has a free slot. Before creating it, the run MUST look for an issue under the prefix with the same title and reuse it. A failed follow-up write SHALL end the run with the reason and no further write.

#### Scenario: Owner changes the entry
- **WHEN** the owner answers "close, but carry the parking proof to #175"
- **THEN** the run revises the entry, asks again with a `Close question:` holding the revised entry in full, and closes nothing

#### Scenario: Owner asks for a follow-up
- **WHEN** the owner answers "not yet: add a task to fix the stuck watch first"
- **THEN** the run creates one follow-up issue keyed under the plan marker's prefix, as a sub-issue that blocks the plan item, sets it Ready, and asks again with a `Close check:`; nothing is closed

#### Scenario: Key collision
- **WHEN** another issue of the repository holds the new follow-up's key
- **THEN** the run renumbers the new issue's first line once, to the next free number, and asks through the runner when that key is taken too

#### Scenario: Yes on the issue
- **WHEN** a comment on the plan item says "yes, close"
- **THEN** nothing is closed, and the run still waits for the answer where it asked

#### Scenario: Ambiguous answer
- **WHEN** the owner answers "ok, but check #172 again"
- **THEN** the run checks #172 and asks again; nothing is closed

### Requirement: Close run: the close and its end
On a yes, the close run SHALL first record the yes beside the entry it answers in `conductor-questions.md`, and run `task-publishing` › Close a milestone step 1 again, and ask with no write when it fails. It SHALL then add the closing entry to the "Changes to the plan" section of `00-plan.md`, unless that section already holds it verbatim, replacing an earlier, different closing entry of this run there; an entry is this run's when `conductor-questions.md` holds it as shown by this run. Before the plan item's body is written it MUST compare the current body with `00-plan.md` as it was before this close's entry was added: a difference outside the run's own closing entry and the follow-up tasks it recorded SHALL be asked, never overwritten. It SHALL read the plan item's state (a failed read retried once, then asked, with no write), then write in this order, each only after the one before succeeded: the plan item's body (step 2), the tracker milestone's close (step 4), the plan item's close as completed (step 3), and the report of step 5 with no Status move. It SHALL read the state again: closed as completed after its own close, it SHALL end, its last message naming what was closed and the planning items that became ready or still wait, or that the RFC is fully built. Closed for another reason after its own close, it SHALL say the reason and end the same way. When the plan item is found closed before the run's own close, for any reason, it MUST write nothing more, SHALL say so and end the same way. A failed read, or the item still open after its close, MUST NOT end the run: it repeats the close from its first step not yet true and asks when it fails again.

#### Scenario: Yes closes
- **WHEN** the owner answers "yes" to a `Close question:`
- **THEN** the plan item's body holds the closing entry under "Changes to the plan", the tracker milestone is closed before the plan item is closed as completed, and the run ends with a last message naming what was closed

#### Scenario: Body edited during the wait
- **WHEN** someone edited the plan item's body in the tracker while the question waited, and the owner then answers yes
- **THEN** the run asks about the difference and writes nothing

#### Scenario: Owner closed the plan item
- **WHEN** the close run finds its plan item closed before its own close
- **THEN** it writes nothing more, says the item was closed before the run finished, and ends

### Requirement: Close run: restart
A restarted close run (attempt 2 or more) SHALL take the tasks folder as "Tasks folder and restart" says. It SHALL take the owner's yes as given only when both hold: the plan item's body holds a closing entry under "Changes to the plan" that the account the run writes with wrote, and `conductor-questions.md` holds that exact entry as shown by an earlier attempt of this run with the owner's yes to it. An entry the records do not hold, or records that are missing, MUST be asked again. It SHALL then continue "Close run: the close and its end" at its first step not yet true. Otherwise it SHALL check and ask again. An entry written by another account MUST NOT count as a yes. Attempt 1 MUST NOT read an existing entry as a yes.

#### Scenario: Died between the milestone and the plan item
- **WHEN** attempt 1 got a yes, wrote the body and closed the tracker milestone, and the attempt was lost before the plan item was closed
- **THEN** attempt 2, whose `conductor-questions.md` records the entry as shown and the yes to it, takes the yes as given and closes the plan item as completed

#### Scenario: Entry without a recorded yes
- **WHEN** the plan item's body holds a closing entry of the account the run writes with, and `conductor-questions.md` records no yes to exactly that entry
- **THEN** attempt 2 checks and asks again, and closes nothing

#### Scenario: Newer question after the yes
- **WHEN** after the yes and the write of the body the run asked about a failed state read, and the attempt was lost
- **THEN** attempt 2 reads the state again and goes on with the close

#### Scenario: Died after the yes, before the write
- **WHEN** attempt 1 got a yes and the attempt was lost before the plan item's body was written
- **THEN** attempt 2 checks and asks again

### Requirement: Owner points of a close in unattended mode
Each owner point of a milestone close SHALL have an action in a subsection `### Milestone close` of the skill's "Unattended mode" section:
- `milestone-breakdown` › Close the milestone step 5, "Tell the person the result. When they agree": the close run's question and the owner's yes to it, recorded in `conductor-questions.md`. A "not checked" entry of step 1, an undelivered entry that is not carried forward to a named receiver with the outcome met, and work carried forward without which the milestone's outcome is not met, with no approved follow-up RFC (step 4), MUST be gaps named in the question. Step 6's next milestone SHALL go into the question and the run's last message. A coverage entry that needs a real device or account is such a gap: a close run never parks, and the subsection says so.
- `task-publishing` › Close a milestone, "the person agreed": the owner's yes to the close run's question, which is also the agreement Rules › "Dry run first" asks for, with no second wait. The order SHALL be steps 1, 2, 4, then 3, so the plan item's close comes last; a child that fails step 1 MUST be a question, never a close; step 5 MUST move no Status. `references/github-project.md` › Closing a milestone SHALL give the unattended order of the writes.

The owner's yes named in both points SHALL be the one "Close run: answers" defines. Only the session the runner started SHALL check and ask; a child returns its findings. A run by hand MUST keep every owner point of a close as it is, with the hand-started order of `task-publishing`'s writes.

#### Scenario: Hand-started close
- **WHEN** a person runs `milestone-breakdown` › Close the milestone by hand
- **THEN** it tells the person the result and waits for their agreement as before, and `task-publishing` closes the plan item before the tracker milestone

#### Scenario: Unattended close order
- **WHEN** a close run runs `task-publishing` › Close a milestone after the owner's yes
- **THEN** the tracker milestone is closed before the plan item

#### Scenario: One yes for both skills
- **WHEN** a close run gets the owner's yes
- **THEN** both skills go on with no second wait, and the plan item is closed last

#### Scenario: Yes by a comment
- **WHEN** the only yes to a close run's question is a comment on the plan item
- **THEN** neither skill writes to the tracker

### Requirement: Outline run
An outline run in unattended mode SHALL be run by `task-publishing`'s "Unattended mode" section and `references/unattended-outline.md`. It SHALL keep and restore the tasks folder as "Tasks folder and restart" says, and read the outline and its milestone's plan. When the plan's replacement table names the published tasks that replace the outline, it SHALL do the outline's part of Replace outlines, each step only when not yet true: the blocker links of the items the outline blocks moved to the replacing tasks and read back, the outline's own links to them removed, the outline detached from the plan item, and the outline closed as "not planned" with a comment linking the replacing tasks. When the milestone was not broken down yet, the table is missing or leaves the outline or an item it blocks out, or a replacing task is not published, it MUST ask the owner and write nothing to the tracker. An outline is never implemented: the run MUST NOT change code.

#### Scenario: Outline already replaced in the plan
- **WHEN** the outline `o/r#52` is run in unattended mode and the milestone plan's replacement table names `o/r#60` and `o/r#61` for it, both published
- **THEN** the run moves the outline's blocker links to them, detaches the outline from the plan item and closes it as not planned with a comment linking both

#### Scenario: Milestone not broken down
- **WHEN** the milestone's plan is still an outline plan
- **THEN** the run asks the owner and writes nothing to the tracker

#### Scenario: Second attempt
- **WHEN** attempt 1 moved the blocker links and was lost before the detach
- **THEN** attempt 2 continues with the detach and the close

### Requirement: Published items carry their Phase
`task-publishing` SHALL create the option `Close` among the options of the Phase field, add it when an existing field lacks it (a creation, also in an unattended publish), and set it on every plan item it publishes and on a plan item that Publish a breakdown updates. An existing option that differs from `Close` only in case MUST be asked about, because a conductor compares it exactly. It SHALL write no run line, and the template of `rfc-breakdown` for a planning item SHALL hold none. A run line that an open item still has, the whole second line `<!-- run: <skill> -->`, SHALL NOT count as an edit by someone else, in the close's comparison of a body or in Restore, and SHALL be no difference of its own in a dry run; it is dropped when the body is next written for another reason, and Restore drops it.

`task-publishing` SHALL name, for a board that a conductor runs, the three settings lines with the skills of this module: `skill.Planning: rfc-breakdown`, `skill.Outline: task-publishing` and `skill.Close: milestone-breakdown`.

When a run by hand finds an open item in Backlog that has no open blocker, no unconfirmed start condition and no blocker closed for another reason than completed, `task-publishing` SHALL set it Ready. It MUST leave an item in Backlog that has an open blocker as it is, because a board automation may hold blocked items there, except in the cases the Status rule of `rfc-backlog-publishing` names: the item's last condition was just confirmed, or the person said the board has no such automation or asked to release the board. In unattended mode it SHALL move none of these and report them as the Status point of the breakdown owner points says.

#### Scenario: A new breakdown is published
- **WHEN** a backlog with a plan item and its planning item is published, and later the milestone's tasks
- **THEN** the plan item's Phase is Close, the planning item's Planning and each task's its own, and no body holds a run line

#### Scenario: Old items in an unattended publish
- **WHEN** an unattended publish finds an open outline whose only difference is its run line
- **THEN** the dry run lists nothing for it, and it is not written

#### Scenario: Old plan item at its close
- **WHEN** the plan item's body differs from `00-plan.md` only by a run line
- **THEN** the close does not ask about it
