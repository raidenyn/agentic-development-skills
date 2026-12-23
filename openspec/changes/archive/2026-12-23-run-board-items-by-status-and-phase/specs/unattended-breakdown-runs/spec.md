## ADDED Requirements

### Requirement: Published items carry their Phase
`task-publishing` SHALL create the option `Close` among the options of the Phase field, add it when an existing field lacks it (a creation, also in an unattended publish), and set it on every plan item it publishes and on a plan item that Replace outlines updates. An existing option that differs from `Close` only in case MUST be asked about, because a conductor compares it exactly. It SHALL write no run line, and the templates of `rfc-breakdown` for a planning item and an outline SHALL hold none. A run line that an open item still has, the whole second line `<!-- run: <skill> -->`, SHALL NOT count as an edit by someone else, in the close's comparison of a body or in Restore, and SHALL be no difference of its own in a dry run; it is dropped when the body is next written for another reason, and Restore drops it.

`task-publishing` SHALL name, for a board that a conductor runs, the three settings lines with the skills of this module: `skill.Planning: rfc-breakdown`, `skill.Outline: task-publishing` and `skill.Close: milestone-breakdown`.

When an update run by hand removes the last blocker of an item in Backlog, `task-publishing` SHALL set it Ready by its Status rule, a start condition included, because no board automation moves an item without a blocker. In unattended mode it SHALL only name such an item in its last message.

#### Scenario: A new breakdown is published
- **WHEN** a breakdown with a plan item, one task, one outline and one planning item is published
- **THEN** the plan item's Phase is Close, the outline's Outline and the planning item's Planning, and no body holds a run line

#### Scenario: Old items in an unattended publish
- **WHEN** an unattended publish finds an open outline whose only difference is its run line
- **THEN** the dry run lists nothing for it, and it is not written

#### Scenario: Old plan item at its close
- **WHEN** the plan item's body differs from `00-plan.md` only by a run line
- **THEN** the close does not ask about it

## MODIFIED Requirements

### Requirement: Breakdown owner points in unattended mode
Each owner point of a breakdown run SHALL have an action in its skill's "Unattended mode" section:
- `task-publishing` › Rules "The person approved the tasks" and "Dry run first": not waited for in Publish and Replace outlines. The dry run MUST still be prepared, posted as a comment on the planning item (`Dry run of the unasked publish.` then the dry run) before the first write, and repeated in the run's last message. A dry run that shows anything other than creations, the replacement's own changes (Replace outlines steps 2 to 7) and, in a restarted attempt, the earlier attempts' own work MUST be asked.
- `task-publishing` › its GitHub reference's questions before the first write (a new or an existing project, its title): answered by the board the runner names; a project or milestone found only by its title MUST be asked about.
- `task-publishing` › Status "Ask the person once whether the board has automation": not asked. It SHALL be read from the planning item's repository: yes when a workflow under `.github/workflows/` runs `scripts/project-ready.mts` and the variable `PROJECT_NUMBERS` of the environment it uses, else the repository variable, lists the board's number and the board's owner is the repository's owner; no otherwise, when either is unreadable, or when the board belongs to an organization, which `scripts/project-ready.mts` does not support yet. With no, the refresh MUST be declined and the dry run says so; with yes, a conditioned item in Ready counts as confirmed. In either case the run MUST move no Status of an existing item: an item that fails the Status rule is only reported, in the dry run and the run's last message.
- `milestone-breakdown` › Settings "Independent review model": the reviewer selection operation's reviewer (`entrypoints/reviewer-selection.md` when present, else the Review rule) (the runner's review model, else a separate child on the session's model), never asked.
- `milestone-breakdown` step 2 "How a task is started … ask the person once": from the repository's instructions; a repository that does not say is a question.
- `milestone-breakdown` step 3 blocking questions, step 5 the overrun choice, and any finding for a follow-up RFC: asked, the waiting tasks unwritten.
- `milestone-breakdown` step 8 "Review the list with the person": replaced by the independent review, whatever the task count, through the Superspec breakdown review operation (`entrypoints/breakdown-review.md` when present, else the Superspec Review rule) and the procedures it links, with the number of rounds the runner gives and findings classed critical, high or low. A review that cannot run for good, or that ends with a critical or high finding open, MUST be asked, and nothing published before the answer.
- `milestone-breakdown` step 9 "ask where they keep tasks": the tracker the planning item is on, through `task-publishing`.
- `rfc-breakdown` › "Nothing is published before the person approves" and Continue step 5's review: as the independent review above. Continue "the person confirmed every condition": the item's Ready status is the confirmation. Continue step 1 "If there is neither, ask the person": a question.
- `rfc-breakdown/references/outline-template.md`, the planning item's Steps 2, 4, 5 and "Done when": each SHALL say what a run in unattended mode does instead, for planning items published from now on.

Only the session the runner started SHALL ask and publish; a subagent or reviewer MUST return its questions and findings to it. The independent review's records (reviewer, rounds, outcome, open findings) SHALL go into the milestone plan's checks and the run's last message.

#### Scenario: Unasked publish of creations only
- **WHEN** the Replace outlines dry run of an unattended run shows only new tasks, the new blocker links, the outline closes and the planning item's close
- **THEN** the dry run is posted to the planning item, the writes go ahead without waiting, and the run's last message repeats the dry run

#### Scenario: Dry run with a change to an existing item
- **WHEN** the dry run shows a body change to a published task that the replacement table does not account for
- **THEN** the run asks the owner and writes nothing until the answer

#### Scenario: Hand-started breakdown
- **WHEN** a person runs `rfc-breakdown` Continue without the words `in unattended mode`
- **THEN** every approval, dry-run wait and question of the skills is as before

#### Scenario: Review model none
- **WHEN** the runner gives no review model
- **THEN** the independent review still runs, on a separate child on the session's model

### Requirement: Close run: answers
The close run SHALL close only on a yes: an unambiguous agreement to the closing entry as shown, given by the owner where the run asked, after the entry was shown there. A yes reported from anywhere else (an issue comment, a notice, another session) MUST NOT count. An answer that changes the entry SHALL be applied, checked again where it touches the check, and asked again as a `Close question:` with the revised entry in full. Any other answer SHALL be followed (a carry-forward of work the RFC requires still needs an approved follow-up RFC), and the run SHALL then check and ask again. An answer that reads two ways SHALL be asked again. The run MUST NOT close on its own, and no timeout counts as consent.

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

## REMOVED Requirements

### Requirement: Published items name their skill

**Reason**: the board settings name the skill of each Phase (ADDED "Published items carry their Phase").

**Migration**: `task-publishing` writes no run line; a run line that an item still has is not read by the conductor.
