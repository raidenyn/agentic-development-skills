---
name: rfc-breakdown
description: Use when an accepted feature RFC must be turned into a backlog that covers all of its milestones, for example "break down the RFC into tasks", "create the tasks for this RFC", "plan the whole RFC" or "put the RFC on a board". Also use when a milestone's planning item is due, "Plan milestone ..." on the board, and its milestone must be broken down into tasks. Covers the plan and the one planning item that every milestone gets, the order between milestones, the run of a planning item, and the check across milestones. Not for slicing a milestone by itself without a backlog, and not for writing the RFC.
license: MIT
---

# RFC breakdown

Turn an accepted feature RFC into a backlog that covers every milestone, and keep it moving milestone by milestone.

The backlog holds two items per milestone and nothing else: the milestone's plan, which is the parent of everything the milestone will need, and one planning item under it, which says "break this milestone down into tasks". The tasks themselves are written when the planning item runs, because only then is the code they build on there to read.

This skill decides the order between milestones and checks the backlog as a whole. It does not slice. Slicing one milestone is the `milestone-breakdown` skill, used here as it is. Putting the items in a tracker is the `task-publishing` skill. If either is not installed, say so before starting.

The skill has two modes:

- **Break down** an RFC for the first time (the main procedure below).
- **Continue** when a planning item is due: its milestone is broken down. See [Continue](#continue).

## Principles

- **One plan and one planning item per milestone.** No task of any milestone is written here, the first milestone included. A task written before its planning item runs describes code that does not exist yet, and the breakdown that follows would write it again.
- **A milestone is broken down when its planning item runs,** and the item is due when every milestone its milestone depends on is closed and every condition it names is confirmed. A first milestone with no condition is due at once.
- **The request does not change this.** "Break down the whole RFC" or "create all the tasks" asks for this backlog. Say that each milestone's tasks are written when its planning item runs, and offer to run one that is due.
- **One vocabulary for the whole RFC.** Area names, milestone names and task keys are fixed before any milestone is broken down, so that milestones broken down weeks apart name the same thing the same way.
- **Keep the RFC's direction, settle its detail.** A finding that changes a milestone's outcome or an agreed decision goes to the person as a proposed follow-up RFC (the `feature-rfc` skill covers it). An order between milestones that the RFC does not state, or detail that fits another milestone better, is recorded in the plans and told to the person.
- **Nothing is published before the person approves.**
- **English by default.** Write in another language only when the person explicitly asks.

## What is produced

A tasks folder with one folder per milestone:

```
<tasks folder>/
  <milestone-slug>/
    00-plan.md                  the milestone's plan
    01-plan-<milestone-slug>.md the planning item
    02-<task-name>.md           one file per task, written when the planning item runs
```

- **The plan and the planning item** follow [references/planning-item-template.md](references/planning-item-template.md). Until the milestone is broken down, the plan is short: the outcome, what the RFC places in the milestone, and the shared vocabulary.
- **When the planning item runs,** the plan becomes the first part of `milestone-breakdown`'s task list template, from the title through "Changes to the plan", and each task file is one task from the same template.
- **Every planning item and task has a key:** `<rfc-slug>/<milestone-slug>/<number>`. The number is the next unused one in its milestone when the file is first written. It is never reused and never changes. The planning item takes number 1. The `NN` in the file name is the order and may change. Blockers and trackers refer to the key.

**Where the folder goes.** Default: `openspec/design/<feature-name>/tasks/`, the feature's folder outside the archive. Do not put it next to the RFC file: task files keep changing, and nothing in the archive does. The person can name another place. The files are not committed unless the person asks for that. To keep them out of commits, add the folder's path to the clone's local exclude file and tell the person you did:

```bash
echo "<path of the tasks folder from the repository root>/" >> "$(git rev-parse --git-path info/exclude)"
```

That file is local to the clone and is never committed, so nothing in the repository changes. Skip this when the person wants the files committed.

## Break down

### 1. Check the RFC

- Its status is Accepted. If it is still in review, do not stop at saying so. List what is still open (decisions not agreed, blocking open questions, spikes still running, changes the person has not seen) and ask whether they accept the RFC now. A request to break it down is not an acceptance. On an explicit yes, the acceptance is recorded and the RFC is archived as `feature-rfc` step 8 describes, before anything else here.
- It is on the default branch, at its archived path. Every published item links to it there, so until then nothing can be published. The same goes for every accepted follow-up RFC its header links. If one of them is only on a branch, say so now, so that the person can merge it while the breakdown runs. The breakdown itself can go on.
- Read the whole RFC, every follow-up RFC its header links as "Partly superseded by", and the decision records (`adr-*.md`) in its folder. The RFC's text does not change after acceptance, so a later change of direction is only in a follow-up RFC. Where the two disagree, the follow-up wins. If the status is "Superseded by", the RFC is no longer the design: tell the person and use the one it links.
- It has a milestone table and a "What changes" table. If one is missing, tell the person and stop.

### 2. Settle the choices for the whole run

Ask once, together, and only what the request, the repo's settings (see `milestone-breakdown`, "Settings") or this conversation have not already answered:

- where the tasks folder goes;
- whether to publish, and where (for example a GitHub Project), or keep the files only;
- how a task is started in this repo (the branch rule, the command or skill that opens a change, the reviews required), when the repo's agent instructions and contribution docs do not say.

### 3. Sort the milestones

Give every milestone one state, with the reason.

| State           | Test                                                                                                                                                                         | What it gets                                             |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Done or dropped | Done: its plan in the tasks folder has a closing entry, and, when it is published, its plan item in the tracker is closed as completed too. Dropped: a follow-up RFC says so | Nothing. What a done milestone produced counts as there. |
| Open            | Anything else                                                                                                                                                                | A plan and one planning item                             |

On a first breakdown every milestone is open. The RFC itself does not say which milestones are done: its text stops at acceptance.

Stop and ask the person, with what you found, when the RFC and the repository disagree or work has already begun:

- a milestone whose plan and tracker disagree about done: a closing entry with an open plan item, or a closed plan item or tracker milestone with no closing entry;
- a milestone that has tasks, merged work or a tracker entry that an earlier run of this skill does not explain;
- a milestone that depends on a dropped one.

An open milestone that is already broken down (it has task files, a full plan or a retired planning item) is not a reason to stop when an earlier run explains it, but steps 5 and 6 leave it out: it keeps its files, gets no new plan and no new planning item, and its work goes on with `milestone-breakdown`. Say so in the hand-over.

### 4. Fix the shared vocabulary

Write down, once. It goes into every milestone's plan, and each breakdown uses it:

- **Area values:** the Component column of the RFC's "What changes" table. A breakdown that needs an Area that is not on the list reports it and does not invent one. A milestone with no row in that table has no Area: ask the person for one, and say that the RFC lists no change for the milestone.
- **Shared names:** every name that tasks of more than one milestone would otherwise each pick, such as the spec capabilities in a repo with OpenSpec, taken from the RFC and the repo. If the RFC does not give one and more than one milestone needs it, ask the person.
- **How a task is started:** the repo's process, or the answer from step 2. Every task's "Start" section ends with it, in the same words.
- **Slugs:** one for the RFC and one per milestone, lowercase with hyphens.

### 5. Write the plan and the planning item of every open milestone

Do this yourself, from the RFC alone. Do not read the code for it: the breakdown does that when the item runs.

For each open milestone, in the format of [references/planning-item-template.md](references/planning-item-template.md):

1. **The plan.** The outcome from the RFC, what the milestone produces and consumes, the milestones it depends on, links to the "What changes" rows and the contracts the RFC places in it, and the shared vocabulary.
2. **The planning item,** titled `Plan milestone: <milestone name>`, with Phase "Planning" and key number 1. It is blocked by the plan of every milestone its own milestone depends on that is not done yet, written as `plan: <rfc-slug>/<milestone-slug>`. A milestone that was already done in step 3 blocks nothing: the planning item names it as done, with the evidence. A plan is closed only when its milestone is closed with `milestone-breakdown`, so a planning item becomes due when the milestones before it are done, and not when their last task merges.
3. **What the breakdown must settle and assign.** Each "all", "every" and "each" of the RFC that the breakdown has to turn into a named list, and each open question the RFC gives to the milestone.

A REMOVED row of "What changes" that names no milestone is a question for the person. An UNCHANGED row is never work.

Write a start condition under "Ready to start when" only when the RFC's decision outcome holds one the person set as a hard requirement for this milestone. Otherwise it reads "no conditions", and the blockers carry the order.

### 6. Check across milestones

- **Items.** Every open milestone has exactly one plan and one planning item, and no other file.
- **Order.** Every planning item is blocked by the plan of each milestone its own depends on that is not done. The blockers cover the RFC's "Depends on" column. An order you added because two milestones would otherwise change the same thing at once, and that changes no milestone's outcome, is written into both plans. No planning item is blocked by another planning item or by a task. No cycles.
- **Coverage of the RFC.** Every NEW, CHANGED or REMOVED row of "What changes" is linked from the plan of an open milestone, belongs to a done milestone, or waits on a named question. Every open question the RFC assigns to a milestone is named in that milestone's planning item.
- **Contracts.** Every contract a milestone consumes is produced by a milestone it depends on, directly or through another one.
- **Vocabulary.** Keys are unique. Area values and shared names come from the agreed lists, and every plan holds the same ones.

A finding that a milestone's outcome, scope or an agreed decision would have to change goes to the person as a proposed follow-up RFC. Do not write or change the affected milestone's items until it is settled.

### 7. Review with the person

One short review for the whole RFC:

- the milestones and their order, with every order you added and why;
- the start conditions, if any;
- the questions that came up, and what each planning item says its breakdown must settle.

Adjust until they agree, and run step 6 again after each change. If the person wants to publish only part of it, a milestone is published only together with every milestone before it.

### 8. Hand over

- When the person chose a tracker, pass the approved set to `task-publishing`. Otherwise the files are the result.
- Tell the person what comes next. A planning item is due when every milestone its milestone depends on is closed and every condition it names is confirmed: normally the first milestone's is due now. Name the ones that are due and what the others wait for. Running a due item is the Continue mode: it breaks the milestone down and, where the tasks are published, publishes them under the milestone's plan item. Each task then starts with its own reconcile against the merged code. When the last task of a milestone has merged, the milestone is closed with `milestone-breakdown`, and only that makes the next milestone's planning item due.
- Offer to run a planning item that is due. Do not start it, or any implementation, unless asked.

## Continue

Use this when a planning item is due: every milestone its milestone depends on is closed, and the person confirmed every condition under the item's "Ready to start when".

1. **Get the current state.** Read the RFC with its follow-up RFCs, and the tasks folder. If the folder is gone and the items were published, restore it from the tracker with `task-publishing`. If there is neither, ask the person.
2. **Confirm that the milestone can start.** Every milestone it depends on has a closing entry in its plan and, where published, a plan item closed as completed. If one is not closed, stop and say so: a merged last task is not a closed milestone. Then ask the person to confirm every condition under "Ready to start when", if it names any.
3. **Break the milestone down.** Run `milestone-breakdown` for it, through its checks. Give it the vocabulary from the milestone's plan and the next unused key number. It reads the code, spikes what it has to, settles what the planning item lists under "must settle" and "must assign", and covers the work that other milestones moved into this one: every deferral and closing entry in another plan that names this milestone. It replaces the short `00-plan.md` with the full plan and writes one file per task.
4. **Check against the other milestones.** Each contract the milestone consumes is in the code, produced by a closed milestone. Everything moved into this milestone is covered by a task. What this breakdown moves out names the milestone that receives it when that milestone has no tasks yet. When it has tasks, its breakdown will not run again, so the move is settled only when a task there has the work in its scope and acceptance criteria: change that task's file, or write a new task in that milestone, and publish it with the rest. A receiving task that has started is changed only with the person's agreement. No task changes a hotspot file, migration sequence or shared configuration that a milestone in flight is changing, unless a blocker orders them. An order this breakdown adds between two milestones, this one included, is written into both plans and into the later milestone's planning item under "Blocked by", as `plan: <rfc-slug>/<milestone-slug>`. Where the items are published, that file and the changed plans are published with `task-publishing` before step 6: a planning item that is Ready with no such blocker would start. When the later milestone's planning item has run or is running, ask the person how to reconcile it. Area values and shared names are the agreed ones. Start the independent review where `milestone-breakdown`'s settings ask for it.
5. **Review with the person,** as `milestone-breakdown` step 8 describes: the coverage, the open questions and assumptions, what differs from the RFC, the reason for each split, the risky tasks, and what is claimed to be parallel.
6. **Hand over.** When the tasks are published, `task-publishing`'s "Publish a breakdown" puts them under the milestone's plan item, writes the full plan into the plan item and closes the planning item. When the person keeps the files only, the planning item is done with their approval.
7. **Retire the planning item's file.** Move it into `retired/` in the milestone's folder. Its key stays taken. Only the files directly in the milestone's folder are the current tasks.

Stop and ask the person, with what you found, when the situation is anything else:

- a follow-up RFC changed a milestone that already has tasks;
- a milestone was dropped after its items were written;
- a reconcile in one milestone changed something that another milestone's tasks rely on;
- a task of an earlier milestone merged with acceptance criteria marked "not done", and this milestone relies on what it left undone;
- an earlier run stopped half-way and it is unclear what was written.

### A board that still has outlines

An earlier version of this skill wrote outline tasks for the milestones that could not start: placeholders with Phase "Outline", blocked by the planning item. A milestone that still has them is broken down the same way, with one addition in step 4: write a replacement table into the plan, with, for each outline key, the keys of the tasks that replace it, and for every item that was blocked by the outline, the key of the task that blocks it from now on. Apply the table to the files that named an outline. `task-publishing` then retires the outlines as part of "Publish a breakdown" (its `references/replace-outlines.md` has the steps), and step 7 moves the outline files into `retired/` too. An outline is never implemented.

The short plan of such a milestone may have no vocabulary, because a separate brief held it. Then collect it before step 3 from the RFC, the plans of the milestones already broken down and the repository's instructions: the Area values, the shared names, and how a task starts in this repository. Ask the person about a name that none of them settles, before slicing.

A planning item or plan written by an earlier version may say under "Design constraints" that any change to the order of milestones or to a contract needs a follow-up RFC. Read that by the rule of today: a follow-up RFC is for a change of direction, which is a decision, a milestone's outcome or what a contract's consumers rely on. An added order between milestones and detail of a contract are settled in the breakdown, as `milestone-breakdown` describes.

## Rules that always hold

- Never invent facts about the code or the RFC. Cite file paths and RFC sections.
- No task is written for a milestone before its planning item runs, and a planning item does not run while a milestone it depends on is still open. No wording of the request changes that.
- A planning item delivers no part of the RFC and changes no code.
- An item that is already started is never edited silently. Tell the person.

## Unattended mode

Needs: milestone-breakdown, task-publishing

Applies when the instruction that started this skill, or the skill that runs it, says `in unattended mode`; without those words nothing here applies and every owner point above waits for the person. Say `in unattended mode` to every skill this one runs, a child agent included. Only the session the runner started asks and publishes; a subagent or a reviewer returns its questions and findings to it. Every question named here is asked through the runner and waited for, as `openspec/decision-policy.md` says, and recorded with its answer in `conductor-questions.md` beside `00-plan.md`: never on the issue, and `00-plan.md` holds only what the answer decided. These win over owner waits written in a planning item's Steps.

A planning item run in this mode follows [references/unattended-run.md](references/unattended-run.md): its tasks folder, the restored items, the item's Steps, its tracker writes, when it ends and how a later attempt goes on.

### Approval

"Nothing is published before the person approves" is not waited for: the planning item's Ready status is the confirmation, the independent review below settles the list, and the tasks publish unasked by `task-publishing` › "Unattended mode".

### Ready is the confirmation

Continue step 2's "ask the person to confirm every condition" is the planning item's Ready status: it is that confirmation.

### Continue step 1

Continue step 1's "If there is neither, ask the person" is a question.

### Step 5's review

Continue step 5's review is the independent review, through the Superspec breakdown review operation (`openspec/schemas/superspec/entrypoints/breakdown-review.md` when present, else the Superspec Review rule in `openspec/schemas/superspec/rules/review.md`) and the procedures it links, with the number of rounds the runner gives and findings classed critical, high or low, as `milestone-breakdown` › "Unattended mode" says.

## Output

- **Break down:** the tasks folder with a plan and a planning item for every open milestone, the order between the milestones with every order you added, the result of the cross-milestone check, the open questions, and any findings that need a follow-up RFC.
- **Continue:** the full plan and the task files of the milestone, what differs from the RFC, the result of the check against the other milestones, and the retired planning item.
