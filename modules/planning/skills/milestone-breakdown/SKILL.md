---
name: milestone-breakdown
description: Use when a milestone of an accepted feature RFC is next to be built and must be split into tasks for coding agents, each one pull request, for example "break down milestone X" or "plan the tasks for the next milestone". Also use when a task of that milestone is about to start and must be reconciled with the merged code, when a task has merged, failed or reported spike findings and the remaining tasks need updating, or when the milestone's last task has merged and it must be checked and closed. Covers slicing, task size, gaps in the RFC, dependencies, the task descriptions and the checks. Not for splitting work that has no accepted RFC.
license: MIT
---

# Milestone breakdown

Split one milestone of an accepted feature RFC into tasks, check that the tasks fit together and fit the RFC, and keep the list true while the milestone is built.

One task is a complete part of the milestone that can be tested as a whole. It is one fresh agent session, one pull request and, where the repo uses them, one OpenSpec change. A milestone often needs only a few tasks, and sometimes one.

The skill has three modes. Pick the one the request calls for:

- **Break down** a milestone that is next (the main procedure below).
- **Reconcile** a task with the code as it is now. Every task is reconciled before any work on it starts. The remaining tasks are reconciled when a merge or a failed task affects them.
- **Close** the milestone after its last task has merged.

The last two are in [references/after-the-split.md](references/after-the-split.md).

## Principles

- **One milestone at a time, when it is next.** Tasks written early describe code that does not exist yet. The RFC's contracts keep the milestones consistent in the meantime. No task of a milestone is written while a milestone it depends on is still open.
- **The RFC is the authority for direction:** its decisions, the milestone's outcome and scope, and what each contract's consumers rely on. Detail it shows beyond that is an illustration, and the breakdown may settle it differently where the code calls for it. The code as it is now is the authority for facts about the code.
- **Plan here, build elsewhere.** This skill writes no production code. Implementation starts in a fresh session per task, after the person has approved the list.
- **Never fill a gap silently.** Every detail the RFC leaves out or only illustrates is left to the implementer on purpose, settled in the plan with its reason, recorded as an assumption, or asked as a question. Only a change of direction is raised as a proposal for a follow-up RFC.
- **Answer unknowns now.** A question that only an experiment can answer is answered during the breakdown, before the tasks that depend on it are written. It is not handed to a task.
- **Complete and testable.** A task is a part of the milestone that makes sense on its own and can be tested as a whole. Start from the milestone as one task and split only where a split has a reason. Agents write and review the change, so its size is not a reason.
- **Names, not numbers.** Refer to tasks, contracts, decisions and assumptions by short names with links, so a task still makes sense after it is copied or reordered. Each task also has a key that never changes, so a tracker can recognize it after a rename.
- **Where tasks are stored is the person's call.** An issue tracker, a project board, files in the repo: the skill does not assume one. It produces the tasks as Markdown that can be copied anywhere, and reads them back from wherever the person keeps them.
- **English by default.** Write in another language only when the person explicitly asks.

## Settings

The values below are defaults. If `openspec/design/README.md` (or the README of the design folder the repo uses) has a "Settings" section, a table with the same setting names, its values win. The person can also override any of them in the request.

| Setting                                                              | Default                                                                                |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Milestone size overrun                                               | about 3 times the RFC's estimate for the milestone                                     |
| Independent review                                                   | from 6 tasks, or when the list marks any tasks as parallel                             |
| Independent review model                                             | ask the person, once per session                                                       |
| Independent review rounds                                            | at most 2                                                                              |
| How a task is started                                                | the repo's own process, read in step 2. Ask the person only when the repo does not say |
| Tasks in flight                                                      | every task that is not blocked, unless the person sets a cap                           |
| Failed attempts before a task returns to planning                    | 2                                                                                      |
| Share of remaining tasks needing edits that triggers a new breakdown | about a quarter                                                                        |
| Inline spike budget                                                  | a handful of tool calls, at most about 20% of the session's context                    |
| Standalone spike budget                                              | one separate session, 1 to 2 hours of run time, or the cost cap the person sets        |
| Document language                                                    | English                                                                                |

The size estimate, and any size limit the repository sets, counts code and configuration, tests included. Documents, generated files and process files (an OpenSpec change's own files, task notes, changelogs) are not counted.

There is no limit on lines, files, acceptance criteria or the number of tasks by default. A repository that wants one adds "Task size, lines of code" or "Task size, files" to its Settings table, and optionally "Task overrun" (default about 1.5 times the task's estimate). Then the rules in [references/task-sizing.md](references/task-sizing.md#when-the-repository-sets-a-size-limit) apply.

## Before you start

- The RFC's status must be Accepted. If it is still in review, do not stop at saying so. List what is still open (decisions not agreed, blocking open questions, pending spikes, changes the person has not seen) and ask whether they accept the RFC now. A request to break it down is not an acceptance. On an explicit yes, the acceptance is recorded and the RFC is archived as `feature-rfc` step 8 describes, before any task is written. An accepted RFC sits in the design archive and is never edited, by this skill or by a task.
- The accepted RFC is on the default branch, at its archived path, because tasks link to it there. If it is only on a branch, tell the person: tasks can be written, but nothing is published and no task starts until it is merged. Every task written before the merge carries it under "Ready to start when": "the RFC is on the default branch at <path>". The same holds for an accepted follow-up RFC that a task relies on.
- Read the whole RFC, every follow-up RFC its header links as "Partly superseded by", and the decision records (`adr-*.md`) in its folder. The RFC is frozen at acceptance, so a later change is only in a follow-up RFC. Where the two disagree, the follow-up wins. If the status is "Superseded by", the RFC is no longer the design: tell the person and use the one it links.
- Check the start conditions: every milestone listed under this milestone's "Depends on" is done, even one that produces no contract, and every condition attached to the acceptance or to a decision that applies here is met. A milestone is done when its plan has a closing entry, and, when it is published in a tracker, its plan item is closed as completed there too. A closed tracker milestone or a merged last task alone is not enough. If one is not done, stop and tell the person: this milestone is not broken down yet. If a condition is not met, tell the person before splitting.
- Check what the milestone consumes. Every contract it consumes from another milestone must already be produced by that milestone and landed in the code. A contract this milestone produces and also uses itself does not count here. If one is missing, stop and tell the person.
- If the RFC has no Contracts section, milestone table or "Left to implementation" list, tell the person what is missing before splitting.

## Procedure

### 1. List what the milestone must deliver

Before proposing any task, write the coverage list from the RFC text:

- the milestone's outcome;
- each behavior it must deliver;
- each contract it produces or consumes;
- each RFC decision and condition that applies;
- each open question or unchecked assumption the RFC assigns to this milestone, with how it is checked and by whom;
- each requirement on quality that applies, such as performance, security or compatibility.

Give every entry a short name and a link to the place in the RFC it comes from. Mark anything you inferred as inferred. This list is what the coverage check in step 7 runs against.

Two rules keep an entry from hiding work:

- **A contract this milestone produces is listed by what its consumers rely on:** one entry per property the RFC names. When several tasks build the contract, each entry names the part a task could deliver alone, so that a partial delivery does not pass as delivered.
- **Mark every "all", "every" and "each"** in the RFC text behind an entry ("all tools", "every write"). Step 2 turns each into a named list.

### 2. Read the code

Read the parts of the repository the milestone touches, as they are now, not as the RFC described them. Record as findings, each with a file path:

- the modules and entry points involved;
- the exact commands for build, tests, lint and type checks, and where the tests live;
- the conventions in use that the tasks must follow;
- the **areas** the milestone touches: the components, modules or repositories, named as the RFC's "What changes" table names them. Each task is assigned one;
- **hotspot files** that many changes must touch: routers, registries, dependency wiring, index exports, shared config, numbered migrations;
- **one existing example to copy** for each kind of thing the milestone adds (an endpoint, a worker, a migration, a screen). If there is none, the first task that adds one becomes the example and goes early;
- **a named list for every "all", "every" and "each"** marked in step 1, taken from the code, each item with its path. The coverage list then holds the items, not the phrase. If the RFC's wording may not have meant an item, ask;
- **how a task is started here:** the repo's process for a change, from its agent instructions and contribution docs: the branch rule, the command or skill that opens a change (for example an OpenSpec change), the reviews it requires. It goes into every task's "Start" section. If the repo does not say, ask the person once;
- **how a release or deploy is triggered,** and whether a merge to the main branch ships anything. Every guard depends on it, and so does any RFC decision that relies on nothing shipping in between;
- anything that contradicts the RFC.

Confirm that the main branch builds and passes its checks, and that the commands run. If you cannot run them here, say so and ask the person to confirm. If the checks that exist could not prove a task done, say so. The first task may have to add the missing check.

If a check fails here and passes in the repo's CI on the same commit, that is a finding about this environment, not a reason to stop. Record the failing tests by name, the passing CI run and the likely cause, tell the person, and repeat the finding in every task whose standard checks include that command, so an implementing agent neither chases those failures nor "fixes" the tests. Stop when CI fails too, or when a failure is in the code the milestone touches.

Keep the findings short. They are facts the tasks need, not a summary of the codebase.

### 3. Handle gaps and decisions

For every missing detail that matters to the split, choose one of five actions. The full rules are in [references/gaps-and-decisions.md](references/gaps-and-decisions.md).

| The gap                                                                                                                                    | Action                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local, reversible, best decided with the code open                                                                                         | Leave it to the implementing agent, as an open choice in the task                                                                                        |
| A safe, reversible default that no behavior visible in the RFC depends on                                                                  | Record a named assumption. Tasks that rely on it cite it                                                                                                 |
| The RFC leaves a choice open that changes the task list, what a contract's consumers rely on, the data model, security or visible behavior | Ask a blocking question as soon as you find it, with the readings and your recommendation. Do not write the tasks that depend on it until it is answered |
| Detail the RFC shows does not fit the code, and the direction still holds                                                                  | Settle it in the plan, under "Differs from the RFC", with the reason. A choice that will outlive the milestone also gets a decision record               |
| The direction does not hold: a decision, the milestone's outcome or what a contract's consumers rely on would have to change               | Stop that part of the milestone and propose a follow-up RFC                                                                                              |

Then check for a design gap. If two or more tasks must agree on something the RFC does not define precisely, write it down as a milestone-level contract before writing either task, with one producing task, or one per part when several tasks build it. The same goes for a name that two tasks would each have to pick, such as a spec capability, a package or a config section: fix it in the plan.

**A question only an experiment can answer** is answered now, by a spike inside the spike budgets: in this session, or in a separate session started at once. The findings go into the plan, and the tasks are written on them. If the spike would pass the standalone budget, or needs people or an environment you cannot reach, do not write it as the first task. Ask the person, as a blocking question, with what you see as the ways out: a narrower question, a split that does not depend on the answer, running the experiment as its own work before the breakdown goes on, or going ahead on a named risk. A spike becomes a task only when they choose that.

Collect the questions and ask them together where you can. Keep working on the tasks that do not depend on the answers. Tasks written after an answer go through the checks in step 7 like the others.

**A question the person defers.** Only the person can leave a blocking question open. When they do, the task that waits on it may be written on the recommended reading. It names the question under "Ready to start when", the plan keeps the readings, and the task is not started until the answer is in. A different answer sends the task back through the checks. Never choose this yourself to avoid asking.

A gap in the direction itself is never settled here: see "When the breakdown and the RFC disagree".

### 4. Start from one task

Write the milestone down as one task first: its outcome is the milestone's outcome, and it delivers the whole coverage list. If nothing in step 5 gives a reason to split it, that is the list. Write the task description, run the checks that apply, and skip the rest of the slicing.

### 5. Split where there is a reason

What a task is, the reasons to split one and the signs of a split that went too far are in [references/task-sizing.md](references/task-sizing.md). Read it before you split. In short:

**Split only at a seam where both sides are complete.** Each side is a capability that works and can be tested as a whole right after its own pull request merges. Test every task with one question: _what can someone use, and what proves it, when only this pull request has merged?_ If the answer needs a later task, the seam is in the wrong place.

**Every split has a reason, and the plan names it:** an order that lets other work start, parallel work in separate areas, a step that must be verified or rolled back alone, or a size limit the repository sets. The amount of code is not a reason, and neither is the number of behaviors or of acceptance criteria.

**What a capability needs goes with it.** The contract it introduces, the migration it needs, the refactoring that makes room for it and its tests are part of the task that delivers it. Such work becomes a task of its own for one of the reasons above: several tasks that could run in parallel consume it, and then it arrives together with its first use where possible, or it must be verified or rolled back alone, as a migration of live data must. Never split by layer ("the schema", "the API", "the UI").

**Order by dependency.** A task that produces something comes before the tasks that consume it. When a new system has a reason to be split, the first task is the thinnest path through everything it touches, with real build, test and deploy wiring, and the others widen it. Mark what can run in parallel.

**A closing task only when something is left to prove.** If no task could prove the whole flow, compatibility or a rollout rehearsal, or temporary flags and scaffolding outlive the tasks that added them, one last task does that. It never finishes feature work the others left undone. A milestone of one or two tasks rarely needs it.

**A change to live data or to callers that cannot move at once goes expand, migrate, contract:** one task adds the new form next to the old, one or more move callers or data over, one removes the old form. Each leaves the checks passing, lists exactly what it covers and has a check that nothing old remains in its area. A rename or a changed signature that one change can carry through the whole repository is one task.

**Every task leaves the main branch working.** It can be merged, tested and released without the later ones. Work that users would see before the milestone is complete ships behind the guard the RFC or the repo already uses, and the task names the guard.

**Stack only on request.** Do not ask whether to stack pull requests. Stack them only when the person asks for it. When the repository sets a size limit and a capability cannot be split within it, the task states the size exception (see [references/task-sizing.md](references/task-sizing.md#when-the-repository-sets-a-size-limit)).

If the list lands far above the RFC's estimate, past the milestone size overrun setting, the milestone is probably more than the RFC took it for. Stop and give the person two options. First look for a point inside the list where something shippable works and the main branch could be released, because that is where a milestone would split.

- **Keep it as one milestone.** The plan records the count against the estimate, and the person's reason.
- **Split it.** That changes the RFC's milestones, so it is a proposal for a follow-up RFC.

Do not pick for them. The count is a question about the milestone, never a reason to merge or split tasks.

### 6. Describe each task

Use the format in [references/task-list-template.md](references/task-list-template.md). A task must be enough for a fresh session that has only the task and the repository.

Write what must be true when the task is done and where to look. Do not write how.

- **Under-specified** means the agent must guess the scope boundary, a shared contract, what "done" means, or which existing pattern to follow.
- **Over-specified** means the task dictates function bodies, local names, step-by-step edits or line numbers. These go wrong as soon as the code differs from what you pictured.

Points the template depends on:

- **Key** is `<rfc-slug>/<milestone-slug>/<number>`, with the next unused number in the milestone when the task is first written. It is never reused and does not change when the task is renamed, reordered or copied to a tracker.
- **Phase** says what kind of work the task mainly is: Feature, Foundation, Refactor, Migration, Hardening or Spike. Most tasks are a Feature: a capability with everything it needs. Foundation (a contract, scaffolding or a missing check), Refactor (preparation with no behavior change) and Migration (moving callers or data) are for the cases in step 5 where such work is a task of its own. Hardening is the closing task. Spike is for a spike the person chose to run as a task. Phase is a label for the board.
- **Area** is the one component, module or repository the task mainly changes, from the areas found in step 2. A task touches several layers and still has one Area: the component whose capability it delivers.

- **Out of scope** is its own field in every task: neighboring behavior that belongs to another task (named), things that must not change, no new dependencies without asking.
- **Acceptance criteria** are observable from outside, and each names the test or command that proves it. They describe behavior that is not true before the task, and together they cover the capability: its main flow and the cases that matter. There are as many as that takes. If the RFC already gives a checkable criterion, link it. A criterion that only a person or a real environment can prove (a live account, production data) names who runs the check and what they record. It stays a criterion: the task does not close on "not checked".
- **Start** is the first thing the implementing session does, and it is the reconcile of this one task: read the code the task touches, as merged, before any design work or brainstorming. Its first two steps are the same text in every task. The third is how a task is started in this repo, from step 2.
- **Starting points** are references that stay true: the specs that describe the behavior (the OpenSpec specs, where the repo has them), the contracts, the entry points, and the example to copy. Links into the code go stale quickly, so keep them to entry points and the example, and do not list the files to change. Say they are starting points, not the list of files allowed to change. No line numbers.
- **Design constraints** carries the RFC's direction into the implementation. It links the RFC and the milestone, names the decisions the task implements and, for each contract it produces or uses, what the consumers rely on, lists the conditions that apply, and repeats the rule on detail and direction. Generate it from the RFC and the plan. Do not retype decisions from memory.
- **If it does not fit** tells the implementing agent when to stop and what to hand back.
- **The pull request reports** what was learned, which is the input for reconciling the remaining tasks.

Leave local choices open. What the RFC lists under "Left to implementation" is not decided by the RFC: a choice that only one task meets stays open in that task, and a choice that several tasks or another milestone must agree on, such as the shape of a contract this milestone produces, is settled in the plan (step 3) and the tasks cite it.

When a task becomes an OpenSpec change, copy the Design constraints block into the change's proposal. In a repo without OpenSpec it goes into the pull request description. Change nothing in its content, apart from filling in the task link.

### 7. Check the list

Run every check before showing the list, and report the result. The template has the same list as a form.

**Dependencies**

- **Nothing is consumed before it is produced.** For every contract or piece of data a task consumes, an earlier task or an earlier milestone produces it. A task that produces a contract and uses it in the same change lists it under Produces only, so an interface can arrive together with its first use.
- **Dependencies are stated, not implied by the order.** A task that consumes something another task in this list produces depends on that task, directly or through another task. A dependency exists only where there is a real one. "Depends on: none" is right only when everything the task needs already exists in the code.
- **A task depends only on merged work.** If it needs a sibling's unmerged code, it comes after that sibling, or the two are stacked because the person asked for it (see [references/task-sizing.md](references/task-sizing.md)).
- **Each part of a contract has one producer.** This includes the milestone-level contracts from step 3. A contract may be built over several tasks, each adding a named part. Then the plan lists the parts with their tasks, a consumer depends on the task that produces the part it uses, and one task, normally the closing one, checks that the complete contract gives its consumers what the RFC says they rely on, and that its shape is the one the plan names. What a later milestone consumes is complete only with that task.
- **The order is a real order.** No cycles.
- **Parallel tasks are safe.** Tasks marked parallel meet the three conditions in [references/task-sizing.md](references/task-sizing.md). If two tasks must touch the same hotspot, add a dependency or move the shared edit into one task.
- **Later milestones still work.** Everything the RFC says a consumer relies on, in a contract this milestone produces, is delivered by some task here. Where the breakdown settled a contract's detail differently from the RFC's illustration, the plan records it under "Differs from the RFC".
- **Nothing is hidden.** A dependency on another team, service or decision that the RFC does not mention is a finding.
- **Start conditions are met or carried** by the tasks they block.

**Coverage, both ways**

- Every entry on the coverage list is delivered by at least one task, or is deferred with a reason. Deferring something the RFC places in this milestone needs the person's agreement. While the milestone still delivers its outcome without the entry, that agreement is enough, and the plan records it. When the outcome would not be met, or the entry is dropped, it is a change of direction and needs a follow-up RFC. A deferral names what picks the entry up: the key of the task that will deliver it, or the milestone that receives it when that milestone has no tasks yet. "Later" is not a place. The receiving milestone's breakdown reads the other plans for entries that name it.
- An assumption never stands in for something a contract's consumers rely on. The milestone the RFC names delivers that, even when the data behind it arrives later.
- Every "all", "every" and "each" from the RFC is a named list in the coverage table, and every item on it is in a task.
- Every task delivers at least one entry, or enables tasks that do. A task that traces to nothing is scope the RFC did not ask for. Remove it, or raise it with the person.

**Tasks**

- No blocking question is open for a task that was written, no task waits on an experiment that could have been run now, and every assumption used is cited. The one exception is a question the person deferred, which the task carries under "Ready to start when".
- Every task is complete: something can be used when only its pull request has merged, and its criteria pass without later tasks.
- Every split has a reason the plan names, and no task shows a sign of a split that went too far. When the repository sets a size limit, every task fits it or states its exception.
- Migrations are ordered, and split where data is live. Unfinished visible work is guarded.
- A closing task exists only when something is left to prove.
- No task contains line numbers or step-by-step implementation.
- No task edits the accepted RFC, an "Amendments" section of an older RFC included. A measured result, a checked assumption or a clarification is reported in the task's pull request, and gets a decision record beside the RFC when it will outlive the change.
- A task whose merge must wait for the person's approval says so in an acceptance criterion that names what is approved, and only when the person asked for it. Without one, its pull request merges by the repository's own rules.

**Independent review.** When the list reaches the independent review setting and your tool can run a separate read-only session, have a reviewer that has not seen this conversation check the list against the RFC and the checks above. Before starting it, unless the independent review model setting names one, ask the person which model the reviewer should use, and name the options your tool offers. Use their answer for the rest of the session without asking again. Tell the reviewer to report only what affects correctness, coverage or parallel safety. Fix and re-check, up to the review rounds setting. If the last allowed round still reported findings, the fixes for them have had no review: say so in the Checks, list those findings, and ask the person whether to run one more round or accept your own check of the fixes. If no such review is possible, say that the checks are a self-check only.

### 8. Review the list with the person

Show the list and lead with what is expensive to get wrong:

- the coverage table;
- open questions and the list of assumptions;
- contracts between tasks, and the risky tasks (migrations, security, rollout);
- what you claim can run in parallel;
- anything outside the settings, any stacked pull requests, and where the count differs from the RFC's estimate.

Adjust until they agree, and run the affected checks again after each change. They decide the final split, including merging or splitting tasks. How many tasks run at once is also their call: by default every task that is not blocked may start.

Nothing is created in a tracker before the person approves.

### 9. Hand over

- Deliver the agreed list in the place and form the person asks for. If they name none, show it in your reply and ask where they keep tasks. Do not pick a place for them. Creating items in a tracker is their call and uses their tools. When the `task-publishing` skill is available, it is the way to put the tasks on a GitHub Project: write the plan to `00-plan.md` and each task to its own file in one folder for the milestone, and hand that folder over.
- Whatever the place, the coverage list, the assumptions and answers, and the tasks must stay readable later, because reconciling and closing start from them.
- Tell the person what keeps the list true. Every task starts with its own reconcile, which is its "Start" section. They come back when a pull request reports effects on later tasks or a task fails, and after the last merge so the milestone can be closed. All of it is in [references/after-the-split.md](references/after-the-split.md).
- Do not start implementing in the same step unless asked.

## When a planning item runs the breakdown

When the RFC has a backlog from the `rfc-breakdown` skill, each milestone has a planning item, and that skill's Continue mode runs this one for the milestone. Then:

- use the Area values, the shared names and the way a task is started from the milestone's plan, and give the first task the next unused key number you were given. Report any Area or shared name you needed that is not on the list;
- read the plans of the other milestones for work they moved into this one: every deferral and closing entry that names this milestone. Each is an entry of the coverage list;
- run through the checks in step 7 and stop. The review with the person and the hand-over (steps 8 and 9) are steps of Continue, which also checks the list against the other milestones.

## When the breakdown and the RFC disagree

This holds at every step and in every mode. The code will differ from what the RFC pictured. What to do depends on what differs.

**Detail differs, the direction holds.** A contract needs another field, operation or error case. A shape comes out differently from the RFC's illustration. A piece of work fits better in the next milestone, and this milestone still delivers its outcome. An order between two milestones is needed that the RFC does not state, and no outcome changes. Settle it in the breakdown: record it in the plan under "Differs from the RFC" with the reason, tell the person in the review, and write the tasks on it. A choice that will outlive the milestone also gets a decision record in the RFC's folder. No follow-up RFC.

**The direction does not hold.** An agreed decision would have to be reversed. The milestone's outcome cannot be delivered as stated, or needs scope the RFC does not give it. A boundary would move. A hard-to-reverse step would be done differently. A contract cannot give its consumers what the RFC says they rely on. Stop that part, explain what you found, and propose a follow-up RFC for the person to approve (the `feature-rfc` skill covers it). Do not work around it inside the task list.

When you cannot tell which it is, ask the person: would they say "that is not what I approved"?

An RFC accepted earlier may mark a contract "frozen" or "provisional". Read either mark as "consumers rely on this", and apply the same two cases.

## Rules that always hold

- Never invent facts about the code. Read it, and cite file paths for claims about the current state.
- Every task can be merged and verified on its own.
- Never tell an implementing agent to drop a criterion, weaken a test or add a placeholder to get past a problem.

## Unattended mode

Needs: task-publishing

Applies when the instruction that started this skill, or the skill that runs it, says `in unattended mode`; without those words nothing here applies and every owner point above waits for the person. Say `in unattended mode` to every skill this one runs, a child agent included. Only the session the runner started asks and publishes; a subagent or a reviewer returns its questions and findings to it. Every question named here is asked through the runner and waited for, as `openspec/decision-policy.md` says, and recorded with its answer in `conductor-questions.md` beside `00-plan.md`: never on the issue, and `00-plan.md` holds only what the answer decided. These win over owner waits written in a planning item's Steps.

A plan item run in this mode is a close run and follows [references/unattended-close.md](references/unattended-close.md).

### Independent review model

Settings "Independent review model" is never asked. It is the reviewer selection operation's choice (`openspec/schemas/superspec/entrypoints/reviewer-selection.md` when present, else the Review rule in `openspec/schemas/superspec/rules/review.md`): the runner's review model, else a separate child on the session's model, so a runner that gives no model still gets a review.

### How a task is started

Step 2's "how a task is started here" comes from the repository's instructions; a repository that does not say is a question.

### Blocking questions and follow-up findings

Step 3's blocking questions, a spike too large to run during the breakdown among them, step 5's overrun choice and any finding for a follow-up RFC are asked, the waiting tasks unwritten.

### The review

Step 8 "Review the list with the person" is replaced by the independent review, whatever the task count, through the Superspec breakdown review operation (`openspec/schemas/superspec/entrypoints/breakdown-review.md` when present, else the Superspec Review rule in `openspec/schemas/superspec/rules/review.md`) and the procedures it links, with the number of rounds the runner gives and findings classed critical, high or low. A review that cannot run for good, or that ends with a critical or high finding open, is a question, and nothing is published before the answer. The review's records (reviewer, rounds, outcome and open findings) go into the milestone plan's checks in `00-plan.md` and the run's last message. Step 7's independent review and step 8 are this one review: the "Independent review rounds" setting is the runner's number of rounds, and step 7's ask whether to run one more round or accept your own check, with the self-check fallback, is replaced by the question rule above.

### Where tasks are kept

Step 9's "ask where they keep tasks" is the tracker the planning item is on, through `task-publishing`.

### Milestone close

Close step 5's "Tell the person the result. When they agree" is the close run's question and the owner's yes to it, recorded in `conductor-questions.md`. A "not checked" entry of step 1, work carried forward without which the milestone's outcome is not met, with no approved follow-up RFC (step 4), and a coverage entry that needs a real device or account are gaps named in that question: a close run never parks, and the home devices are not tried. Step 6's next milestone, and whether its planning item would become ready, or that the RFC is fully built, go into the question and the run's last message. A yes counts only when the owner gives it where the run asked, after the closing entry was shown there; a yes reported from anywhere else closes nothing.

## Output

- **Break down:** a task list for one milestone in the template's format, with the coverage table, the assumptions and open questions, the result of the checks, and any findings that need a follow-up RFC.
- **Reconcile:** for one task before it starts, the facts filled in, or what goes back to the person. For the remaining tasks, the updated tasks and a short note of what changed in the plan and why, or a new breakdown of the remaining work when a trigger fires.
- **Close:** the coverage list checked against the code, what is carried forward, and the closing entry in the plan that marks the milestone done.
