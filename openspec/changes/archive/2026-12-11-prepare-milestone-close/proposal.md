## Why

When the last task of a milestone merges, the board automation sets the milestone's plan item to Ready, but the
conductor skips it (`skip plan-item`), so the milestone waits until the owner starts `milestone-breakdown`'s Close by
hand, and with it the next milestone's planning item. Task #48, the second part of the RFC's M4, makes the loop
prepare the close and ask the owner, while the close itself still needs the owner's yes (the RFC keeps "Milestone
close" with the owner). It completes M4: after this, a milestone no longer waits for the owner to start its close.

## What Changes

**Plan items in the Ready filter**
- From: a Ready plan item prints `skip plan-item` ("not handled yet") and is never started.
- To: a Ready, trusted, untaken plan item prints `start` and is claimed as an item run, like a planning item: the
  same Ready conditions, start guards, slot and seven writes, on the plan model, with a `chore/` branch. Its thread
  gets a new **close instruction**. The item's kind is read from its first line (the plan marker), since a plan
  item has no Phase.
- Reason: the RFC's Board reading: "a plan item prepares the milestone close".
- Impact: non-breaking; the reason `plan-item` disappears from the filter's output.

**The item run's later steps for a plan item**
- Repair's scope takes an issue whose first line is a plan marker as well as a task key, so a claimed plan item is
  repaired, listed `skip blocked` while it waits for the owner, and reaches Stuck, Refresh and Automatic restart.
- The Judge answers a close run's stray report `report-only item-run`; Settle settles its thread when the plan item
  is closed with no pull request; Restart resumes it only in `plan`, with the close instruction. Same rules as a
  planning item, keyed by item kind instead of Phase alone.

**The close run (`task-run`)**
- New `skills/task-run/references/close-run.md`. The thread checks the branch and the two skills it needs, writes
  the mark, brings the worktree to the default branch and restores the tasks folder (as `item-run.md` steps 1 to 5
  do), runs `milestone-breakdown` › Close the milestone, and
  asks the owner by Ask the owner, with the proposed closing entry in full, what is carried forward and where,
  anything not done, and the next milestone. It closes nothing before the answer.
- On the owner's yes it writes the closing entry and runs `task-publishing` › Close a milestone (the tracker
  milestone, then the plan item last), reports the planning items that became ready, and records `item-closed`.
- An answer that changes the entry is applied and asked again; any other answer is followed under the Decision
  policy and the run asks again. A milestone the check finds not done is a question with the gaps and the options,
  never a close.
- A restarted attempt (2 or more) takes the owner's yes as given only when the plan item's body already holds the
  closing entry verbatim, that entry was shown by the agent's newest question comment (a `Close question:`), and
  the newest answer comment follows it (the body is written only after a yes), and then continues Close a milestone at its first step not yet true; otherwise it
  checks and asks again. Attempt 1 never reads an existing entry as a yes. The question and answer comments it reads
  are the agent account's (`Question from the task thread.`, `Answer from the task thread.`).
- The plan item's state is read before the first close write and after the plan item's close. Closed by anyone
  before the run's own close: no further write, record `item-closed`, say so. A failed read, or the item still open
  after its close, records no `item-closed`: the run repeats the close and asks the owner when it fails again.
- The tasks folder's `<rfc-slug>` comes from the plan marker.
- A review refresh reaching a close run sets the mark's `reviewModel` and changes nothing else: a close run has no
  review.

**Breakdown skills in a conductor run**
- `milestone-breakdown` › In a conductor run gains "Milestone close": the owner's yes in the thread is Close step 5's
  agreement; gaps are a question.
- `task-publishing` › In a conductor run gains "Milestone close": the owner's yes is "the person agreed"; the
  plan item is closed after the tracker milestone, so the write that ends the run comes last; a child that fails
  step 1 is a question. The section's existing rules (board automation read from the item's repository, no Status
  moves) apply to the plan item's repository. Its GitHub reference gives the commands in that order for a
  conductor run.

Not changed: planning items and Publish unasked; `openspec/decision-policy.md`, its template and the
`superspec-onboarding` spec (the row "a breakdown's owner point that its skill's conductor-run section names: act as
that section says" covers the new close subsections, and the conductor-run Ask row covers the question); no new Settings key, field, option or name; no new dependency; no
close without the owner's yes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `conductor-wake`: plan items are no longer "not handled"; a Ready plan item is started as an item run with the
  close instruction; Repair's scope, the Judge, Settle and Restart rules of item runs cover plan items; every
  requirement that lists the instructions (Items that are not tasks, the Claim launch, the command character,
  Restart) names the close instruction.
- `task-run-thread`: the item run covers the close instruction; new requirements for the close run (check, the
  question, answers, the close and its end, restart, review refresh) and the breakdown owner points of a close;
  the requirements that list the instructions (Skill exists, Skill holds only the protocol, Run mark, Messages told
  apart in a conductor run) and "Item run: review refresh" (scoped to planning items) name it.

## Impact

- `skills/project-conductor/references/run-github.md`: Ready filter and reasons, Claim branch fence and write 6,
  Instructions (new `### Close`), Judge route and not-a-task list, Settle, Resume phase, Restart preconditions and
  launch. `skills/project-conductor/SKILL.md`: in-place wording only, no net growth (501 lines).
- `skills/task-run/`: `SKILL.md` in place with no net growth (85 lines; description, Rules exception, `**Item.**`
  paragraph), new
  `references/close-run.md`, a pointer in `references/item-run.md`, `references/run-mark.md` (the close instruction
  writes the mark with phase `plan`), `references/care-github.md` Routing wording for
  the new instruction.
- `skills/milestone-breakdown/SKILL.md`, `skills/task-publishing/SKILL.md`: new subsections of "In a conductor run";
  `skills/task-publishing/references/github-project.md` › Closing a milestone: the conductor-run order (body, tracker
  milestone, then the plan issue alone, then the state read).
- Specs `conductor-wake` and `task-run-thread`.
- Tests: `tests/integrations/project-conductor/` gains close-instruction cases (field lines identical to Start's,
  no review sentence, the attempt 2+ paragraph) and plan-item cases (Ready filter: `start`, and `skip untrusted` for
  an untrusted plan item; Repair scope, branch fence, Judge, Settle, Resume phase, Restart preconditions, for an item with no Phase). Two
  assertions of `planning-item.test.mts` change because the requirements they prove change: the Ready filter's
  `skip plan-item` becomes `start`, and the Restart preconditions' forbidden list loses `plan-item`.
- The pull request's contract check names where each part of the Item run lives, for both kinds, starting from the
  list in `brainstorm.md` › Reconcile.
- `task-run-thread` requirements "Skill exists" (trigger list) and "Skill holds only the protocol" (reference list)
  name the close run; the spec `conductor-phase-stop` is unchanged (it lists hand-off values only).
- `README.md`: the `task-run` row names the close run.
- Installed copies of `task-run`, `milestone-breakdown`, `task-publishing` and `project-conductor` must be updated
  together; a close run with an old breakdown skill stops plainly before the mark, naming the skill.
