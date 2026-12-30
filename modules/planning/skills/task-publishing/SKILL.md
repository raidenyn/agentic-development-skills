---
name: task-publishing
description: Use when task files produced by a milestone or RFC breakdown must be put into a tracker, for example "create a GitHub Project for these tasks", "publish the tasks as issues" or "put the breakdown on a board". Also use when published tasks changed and the tracker must be updated, when the tasks of a milestone that has now been broken down must be published under its milestone item, when outline tasks of an older board must be retired, or when a closed milestone must be closed in the tracker. Covers GitHub Projects with issues, milestones, blocked-by links, sub-issues and the Status, Phase and Area fields. Not for deciding how work is split into tasks.
license: MIT
---

# Task publishing

Put the tasks of a breakdown into a tracker, and keep the tracker in step with the task files afterwards.

This skill does not decide how work is split. It takes the plan and task files that the `milestone-breakdown` and `rfc-breakdown` skills write, and publishes what the person approved.

## Targets

| Target                                        | Reference                                                    |
| --------------------------------------------- | ------------------------------------------------------------ |
| GitHub Project, with issues in one repository | [references/github-project.md](references/github-project.md) |

Only the targets in this table are supported. For any other tracker, say so and offer the task files as they are. Do not improvise a target.

Everything below holds for every target. The reference has the commands.

## Input

- The RFC file, at its path in the design archive and on the repository's default branch. That path is final, so the links published to the tracker stay valid. If the file is not on the default branch at that path, stop before the first write: every link would be dead. Tell the person what has to be merged first. The same holds for every follow-up RFC that an item in the set links to.
- A tasks folder with one folder per milestone: `00-plan.md` and one file per task or planning item. Files in a `retired/` folder are planning items that have run, and outlines of an older board that were replaced: they are never published, and their keys stay taken. A `conductor-questions.md` beside a plan is an unattended run's own record of its questions: it is no task file and is never published.
- Every task and planning item starts with its key: `<!-- task: <rfc-slug>/<milestone-slug>/<number> -->`. The key is how a published item is recognized later. It does not change when the task is renamed or reordered.

If a task has no key, or two tasks share one, stop and say which. The breakdown skills assign keys. Do not make them up here.

## Operations

Pick the one the request calls for.

- **Publish:** put an approved set of tasks into the tracker. The first run creates everything. A later run changes only what differs.
- **Publish a breakdown:** after a milestone's planning item ran, publish the milestone's tasks under its plan item and close the planning item.
- **Close a milestone:** after `milestone-breakdown` closed it, close its plan item and its tracker milestone.
- **Restore:** rebuild a lost tasks folder from the tracker.

## Rules

- **The person approved the tasks before you publish.** If nobody has, stop and send them back to the breakdown's review.
- **Dry run first.** Before the first write, show what will be created, changed, closed and left alone, and wait for the person to agree. Show every body that would change as a diff. A difference may be a change someone made by hand in the tracker: say so, and let the person choose which version stays. The person can waive the wait, by saying to publish without asking again. Then prepare the dry run all the same. If it shows only creations, write and give the dry run in the report. If it shows anything else (an item to change or close, a key that already exists, a board or milestone this skill did not mark and the person did not name, a change to anything on a board that existed before, a body over the size limit, a conflict), stop and show it.
- **Look before you create.** Search for every key among all items of the destination, open and closed, through every page of results, whether or not the items are on the board. One match: reuse it and repair what it lacks. More than one: stop and report. The same goes for the board, the milestones and the fields.
- **Never adopt silently.** A board or milestone with the right name that this skill did not mark may be someone else's. Show it and ask before using it. A board the person named themselves, by its URL or number, is confirmed by that and needs no second question. One you found by its title is not.
- **Change only what you manage:** the items carrying a key, and the fields and options named in the reference. Keep everything people added: other options, assignees, labels, comments, links to other work.
- **Never delete.** An item that no longer matches a task is reported, and the person decides.
- **Check sizes in the dry run.** A body that exceeds the tracker's limit is reported before anything is written. It is never cut.
- **A run can be repeated.** Every step checks what exists before it writes, so a run that stopped half-way is finished by running it again.
- **English by default.** Write in another language only when the person explicitly asks.

## Unattended mode

Needs: none

Applies when the instruction that started this skill, or the skill that runs it, says `in unattended mode`; without those words nothing here applies and every owner point above waits for the person. Say `in unattended mode` to every skill this one runs, a child agent included. Only the session the runner started asks and publishes; a subagent or a reviewer returns its questions and findings to it. Every question named here is asked through the runner and waited for, as `openspec/decision-policy.md` says, and recorded with its answer in `conductor-questions.md` beside `00-plan.md`: never on the issue, and `00-plan.md` holds only what the answer decided. These win over owner waits written in a planning item's Steps.

An outline of an older board run in this mode follows [references/unattended-outline.md](references/unattended-outline.md).

### Approval and the dry run

Rules "The person approved the tasks before you publish" and "Dry run first" are not waited for in Publish and Publish a breakdown. The dry run is still prepared, posted as a comment on the planning item (`Dry run of the unasked publish.` then the dry run) before the first write, and repeated in the run's last message. Anything other than creations, the breakdown's own changes (Publish a breakdown from its second step on) and, in a restarted attempt, the earlier attempts' own work is asked.

### The board

The project questions of [references/github-project.md](references/github-project.md) › "Before the first write" (a new or an existing project, and its title) are answered by the board the runner names, which the person named and so confirmed. A project or a milestone found only by its title ("Markers") is a question.

### Status moves

A run sets Status by the rule under "Status" on the items it creates, and on an item a stopped attempt left without one. It moves no Status of an existing item: an item the rule would move is only reported, in the dry run and the run's last message. That is an item in Backlog with no open blocker, no open condition and no blocker that delivered nothing, which a person sets Ready, or an item in Ready with a blocker that delivered nothing. An item in Backlog with an open blocker is as it should be and is not reported. A conditioned item in Ready counts as confirmed, as the run's own item does.

### Milestone close

"the person agreed" in "Close a milestone" is the owner's yes to the close run's question, and that yes to the entry shown in full is also the agreement Rules › "Dry run first" asks for, with no second wait; the close run's body comparison stands in for showing a body diff. The order is steps 1, 2, 4, then 3, so the plan item's close comes last; an open child of the plan item, or one closed for another reason than completed, is a question, never a close; and step 5 moves no Status, reporting only which planning items are due and which still wait. A yes reported from anywhere else, such as a comment on the plan item, closes nothing.

## What is published

**One board per RFC** (or an existing board the person names), with:

- a title and a one-line description;
- a readme: the link to the RFC, the milestones with their outcomes, and how to read Status and Phase;
- a link to the repository.

**One tracker milestone per RFC milestone,** with the outcome and the RFC link.

**One plan item per milestone,** titled `Complete milestone: <milestone name>` and holding `00-plan.md`. It is the parent of everything the milestone needs: first its planning item, then its tasks. Its progress shows how much of the milestone is closed. That is progress, not proof: a milestone is done only when `milestone-breakdown`'s close step says so. The plan item is blocked by all of its children, so it is due when they are closed, and then the milestone is checked against the RFC. It is closed only by "Close a milestone" below. Closing it means the milestone is complete, and that is what the next milestone's planning item waits for.

**One planning item per milestone,** titled `Plan milestone: <milestone name>`, until the milestone is broken down. Closing it means the milestone has its tasks.

The title of a plan item or a planning item is written when the item is created and not afterwards. A board published earlier may show `Plan: <milestone name>` and `Break down <milestone name> into tasks`: leave those titles, and do not list them as a difference.

**One item per task.** The item is the whole task file, so that an implementing agent needs only the item and the repository. The fields are regrouped under fixed headings and are not reworded:

| Part of the item                                                 | From the task file                                                                                                                    |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Title                                                            | The task's name. If it does not already state a goal in under about 70 characters, rephrase it and show the new title in the dry run. |
| First line                                                       | The key, as a hidden comment                                                                                                          |
| Summary line                                                     | Link to the RFC, the milestone, Phase, Area, Size                                                                                     |
| Goal                                                             | Outcome, Why now, Delivers                                                                                                            |
| Context                                                          | In scope, Out of scope, Produces and Consumes, Contracts between tasks, Assumptions in force, Starting points, Guard, Open choices    |
| Prerequisites                                                    | Every blocking task as a link, with what it provides. Then "Ready to start when".                                                     |
| Start                                                            | Unchanged. It is the first thing the implementing session does, so it comes before the acceptance criteria.                           |
| Acceptance criteria                                              | The criteria, as a checklist                                                                                                          |
| Design constraints, If it does not fit, The pull request reports | Unchanged. The task's own link is filled in once the item exists.                                                                     |

For a planning item (Phase "Planning", one per milestone that is not broken down yet): the title, the key, the summary line, Goal, Prerequisites from "Blocked by" and "Ready to start when", then Steps, "This breakdown must settle", "This breakdown must assign", "Done when" as a checklist, and Design constraints.

**The Phase tells what an item is.** A runner that starts the items of a board by itself knows a plan item and a planning item by their Phase, `Close` and `Planning`, and an outline of an older board by `Outline`, spelled exactly so, and takes the skill of each from the board's settings, not from the item. For such a board, name these lines to the person who sets it up:

```text
skill.Planning: rfc-breakdown
skill.Outline: task-publishing
skill.Close: milestone-breakdown
```

An item published by an earlier version of this skill may still have a run line, the whole second line `<!-- run: <skill> -->`. Nothing reads it. It is no edit by someone else and no difference: the dry run does not show it, no body is written because of it, and it is left out when the body is next written for another reason.

Links in a task must work from the tracker. A link that is relative to the tasks folder is rewritten as a path from the repository root or as a full URL. Every link to the RFC is a full URL to the file on the default branch, with its section anchor. A blocker is written as a link to the published item.

**Tracker fields per item:**

| Field      | Value                                                                                                                                                                              |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Milestone  | The task's milestone                                                                                                                                                               |
| Blocked by | Every task under "Depends on" or "Blocked by", by key, including those in other milestones. A blocker written as `plan: <rfc-slug>/<milestone-slug>` is that milestone's plan item |
| Parent     | The milestone's plan item                                                                                                                                                          |
| Phase      | The task's Phase: Feature, Foundation, Refactor, Migration, Hardening, Spike or Planning. A plan item: Close                                                                       |
| Area       | The task's Area                                                                                                                                                                    |
| Status     | See below                                                                                                                                                                          |

## Status

Status says whether an item is released. The blocker links say when it can start. A runner starts a Ready item when every item that blocks it is closed, so the order of the work comes from the links, and an approved item does not wait for anyone to move it.

**Every item this skill creates is set to Ready,** as the last write for that item: after its blocker links are written and read back and its Phase is set. An item that a stopped run left without a Status is set the same way.

Two cases are set to Backlog, and reported, because Ready would start them wrongly:

- **An unconfirmed condition.** The item's "Ready to start when" names a condition the person has not confirmed. Ready on such an item tells a runner that it is confirmed.
- **A blocker that delivered nothing.** An item that blocks it was closed for another reason than completed. A runner sees only that the blocker is closed.

When the person confirms a condition, record who confirmed it and when in the milestone's plan, under "Questions and answers", take that condition out of the task's "Ready to start when", which reads "no conditions" when none is left, and publish the task again. When no condition is left and no blocker delivered nothing, that run sets the item to Ready, whether a blocker is still open or not: nothing holds it any more, and the links order it from here.

**Items that exist already.** On a later run by hand, set to Ready an item in Backlog that has no open blocker, no unconfirmed condition and no blocker that delivered nothing, and set to Backlog an item in Ready that falls under one of the two cases. Leave an item in Backlog that has an open blocker as it is, and list it in the report as held by a blocker: some boards run an automation that holds blocked items in Backlog and releases them when the blockers close, and it would move the item straight back. A board without such an automation, published before this rule, has blocked items in Backlog that nothing will release. When the person says so, or asks to release the board, set every Backlog item whose only hold is an open blocker to Ready, once. Items in any other Status are not touched: starting, reviewing and finishing work are the team's moves.

Ready on a blocked item relies on the runner reading the blocker links. Say so to a person who starts tasks by hand from the board: a Ready item with an open blocker is not due yet, and its own "Start" section stops the session that opens it too early.

## Publish

1. Run the checks the reference lists under "Before the first write".
2. Read the tasks folder. Order the tasks so that every blocker comes before what it blocks. A cycle, or a blocker key that has no file and no published item, is a defect in the breakdown: stop and report it.
3. Check that the approved set holds together: every blocker of a task in the set is in the set or is already published. If not, show what is missing and stop.
4. Find what exists: the board, the fields, the milestones and every key.
5. Show the dry run and wait, unless the person waived the wait and the dry run shows only creations (see Rules).
6. Write, in the order the reference gives. After each kind of thing, read it back.
7. Report: the board's link, what was created, changed and left alone, and anything in conflict.

## Publish a breakdown

Use this when a milestone's planning item has run: `00-plan.md` is now the full plan, and the folder holds the milestone's tasks. The plan item and the planning item are on the board already.

The order matters. The planning item is closed last, because the breakdown is done only when the tasks are published.

1. Publish the tasks, as in Publish. Each is a child of the milestone's plan item, and the plan item is blocked by each of them.
2. Only on a board that still has outlines for this milestone, from an earlier version of the breakdown skills: retire them by [references/replace-outlines.md](references/replace-outlines.md).
3. Replace the plan item's body with the new `00-plan.md`, under its marker, and set its Phase to Close when it is not.
4. Close the milestone's planning item as completed, with a comment that links the plan item.

If the run stops, start it again. It continues at the first step that is not yet true.

## Close a milestone

Use this after `milestone-breakdown`'s close step: the milestone's plan has a closing entry, and the person agreed to close it. Without the closing entry, stop. A milestone whose tasks are all closed is not closed by that.

1. Check that every child of the plan item is closed as completed. A child that is open, or closed for another reason, is reported, and nothing is closed.
2. Replace the plan item's body with its marker and `00-plan.md`, which now holds the closing entry. A body that differs from the file only by a run line has no edit by someone else.
3. Close the plan item as completed.
4. Close the tracker milestone.
5. Look at each planning item the plan item was blocking, and set its Status by the rule under "Status". Report which are due now, with every blocker closed as completed, and which still wait.

This is the only step that makes the next milestone's planning item due.

## Restore

Use this when the tasks folder is gone and the tasks were published.

1. Find the plan items and every item with a key of this RFC, open and closed.
2. Write each plan item's body to `<milestone-slug>/00-plan.md`. Leave out a run line, here and in step 3: it is no edit by someone else.
3. Write each open task and planning item, each open outline of an older board, and each task closed as completed, back into the task file's format: undo the grouping, and keep the key as the first line. Name the file from the order in the plan and the item's title.
4. Write each planning item that was closed as completed, and each outline of an older board that was closed as "not planned", to `<milestone-slug>/retired/`. They are history, and their keys stay taken. Any other closed item, such as a task closed as "not planned" or a planning item closed as a duplicate, is not written anywhere: report it with its key, which stays taken, and let the person say what it is.
5. Report what was restored and what was not. Tasks that were never published are not in the tracker. Text that someone changed in the tracker comes back as it is now: say that the restored files show the tracker's current text. A `conductor-questions.md` was never in the tracker and cannot be restored.

## Output

- **Publish and Publish a breakdown:** the dry run, then the board's link and a list of what was created, changed, closed and left alone, with every conflict.
- **Close a milestone:** what was closed, and the planning items that are due now.
- **Restore:** the tasks folder, and what could not be restored.
