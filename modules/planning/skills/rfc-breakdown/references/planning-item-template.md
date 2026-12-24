# Planning item template

A milestone of the backlog has two files until it is broken down: its plan and its planning item. Both are written from the RFC alone. The planning item is the item that says when the milestone is broken down, and by which steps.

## The plan of a milestone that is not broken down yet

`00-plan.md` in the milestone's folder:

```markdown
# Milestone: <milestone name>

RFC: <link to the RFC file> · Milestone: <name> · Prepared: YYYY-MM-DD

**Milestone outcome:** <what works when the milestone is done, from the RFC>

**Produces:** <contracts> · **Consumes:** <contracts, and the milestone that produces each>

**Depends on:** <milestones, each with its plan: `plan: <rfc-slug>/<milestone-slug>`. An order the RFC does not state is marked "added", with the reason. Or "nothing">

**The RFC places here:** <links to the "What changes" rows, the contracts and the decisions of this milestone>

**Not broken down yet.** The planning item, <key and title>, breaks this milestone down into tasks. Until it has run, the milestone has no tasks.

## Vocabulary

- **Area values:** <the list for the whole RFC>
- **Shared names:** <for example the spec capability each milestone adds to, or none>
- **How a task is started:** <the text that ends every task's "Start" section>
```

When the planning item runs, this file is replaced by the full plan from `milestone-breakdown`, which keeps the vocabulary under its findings.

## The planning item

One file per milestone, `01-plan-<milestone-slug>.md`:

```markdown
<!-- task: <rfc-slug>/<milestone-slug>/1 -->

## Plan milestone: <milestone name>

**Phase:** Planning · **Area:** <one value from the agreed list>

**Goal:** <milestone name> is broken down into reviewed and approved tasks, so that it can be built. Where the tasks are kept in a tracker, they are published there, under the milestone's plan item. This item delivers no part of the RFC and writes no production code.

**Blocked by:** <for each milestone this one depends on that is not done: `plan: <rfc-slug>/<milestone-slug>`, with its name. The plan is closed when that milestone is closed, not when its last task merges. A milestone that was done before this item was written is named here as done, with the evidence, and blocks nothing. Or "nothing: this milestone can be broken down now">

**Ready to start when:** <a condition the person set as a hard requirement for this milestone, such as a sign-off, or "no conditions">

**Steps:**
1. If the tasks folder is not on disk, restore it with `task-publishing`.
2. Confirm that every milestone this one depends on is closed: its plan has a closing entry, and, where that milestone is published in a tracker, its plan item is closed as completed. If one is not, stop. This item is not due, and closing that milestone is a separate step (`milestone-breakdown`, close mode). Then ask the person to confirm every condition under "Ready to start when". In unattended mode, the item's Ready status is that confirmation.
3. Run `rfc-breakdown` in Continue mode for this milestone: read the code, answer by a spike what only an experiment can answer, split the milestone into tasks that are each complete and testable as a whole, and cover the work that other milestones' plans moved into this one.
4. Run the independent review where the settings ask for it, settle the findings, and review the list with the person. In unattended mode, the independent review replaces the person's review, whatever the task count.
5. After the person approves: where the tasks are published, publish them with `task-publishing` ("Publish a breakdown"), which closes this item. Where the person keeps the files only, this item is done with their approval. Then this file moves to `retired/`. In unattended mode, the tasks publish unasked and the run closes this item.

**This breakdown must settle:** <each "all", "every" or "each" of the RFC that needs a named list from the code, each choice the RFC leaves to the breakdown, or none>

**This breakdown must assign:** <each open question the RFC gives to this milestone: the plan says which task shows the answer and by what. Or none>

**Done when:**
- The plan covers everything the RFC places in this milestone and everything other milestones moved into it, and its checks are reported.
- The person approved the list. Where the tasks are published, they are published under the milestone's plan item. In unattended mode, the item's Ready status and the independent review stand for that approval, the tasks publish unasked, and the run closes this item.

### Design constraints

- **RFC:** <link> · **Milestone:** <name>
- **Rule:** Keep the RFC's direction: its agreed decisions and this milestone's outcome. Detail the RFC only illustrates is settled in the plan, with the reason. A finding that would change the direction is proposed to the person as a follow-up RFC.
```

Closing this item unblocks nothing in another milestone. The next milestone's planning item waits for this milestone's plan to be closed.

## Notes

- The Phase of an item tells a runner what it is. The item says nothing about which skill a runner starts for it: the Phase and the board's settings decide that. Its Steps name the skills the work uses.
- The title says what closing the item means: "Plan milestone: X" is closed when X has its tasks. The milestone's plan item, "Complete milestone: X", is closed when X is checked against the RFC and done.
- Write links as paths from the repository root or as full URLs, so they still resolve when the item is copied into a tracker.
- The plan and the planning item claim nothing the RFC does not say: no tasks, no sizes, no acceptance criteria. Those need the code.
- Work that another milestone moves into this one is not listed here. It is recorded in the plan that moves it, with this milestone as the receiver, and the breakdown reads those plans.
- An "all", "every" or "each" of the RFC stays as written until the breakdown. The planning item lists it under "This breakdown must settle".
- Open questions the RFC gives to the milestone go under "This breakdown must assign". The breakdown does not answer them. It makes them coverage entries with a task and a check.
