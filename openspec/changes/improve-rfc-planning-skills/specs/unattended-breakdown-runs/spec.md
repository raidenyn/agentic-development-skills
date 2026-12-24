## MODIFIED Requirements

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
