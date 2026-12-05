## Why

In #108 every review ran on a model other than the board's review cell: the conductor passed the cell
only as the `Review model:` field, and the agent read it as not applying. Manual sessions work because
the owner names the reviewer in the thread ("Use Fable for review"), and the Review rule of the Superspec
schema at `80a310b` takes a reviewer the owner names in the task thread first. Automated runs should get
the same instruction in the same form.

## What Changes

**Start instruction's first line**
- From: `<c>openspec-ff-change within <c>task-run: plan the task of the issue below; follow its Start section; its task file is the design approval.`
- To: the same line followed by ` Use <model.review cell> for review.`, left out when there is no `model.review` line or it is `none`
- Reason: name the reviewer the way the owner does
- Impact: non-breaking; boards get the sentence on their next launch

**Apply instruction's first line**
- From: `<c>openspec-apply-change <change> within <c>task-run`
- To: `<c>openspec-apply-change <change> within <c>task-run. Use <model.review cell> for review.`, the sentence left out when there is no `model.review` line or it is `none`
- Reason: as above, for the implement phase's apply reviews and head review
- Impact: non-breaking; Switch still finds the message by its `Launch key:` and `Head:` lines

**task-run**
- `task-run` says the first line's `Use <cell> for review.` is the owner's reviewer instruction for the
  Review rule, scoped to the phase it starts, with the owner's own words in the thread winning; the `Review model:` field stays and is what the run mark records.

**Schema**
- This branch already installs the Superspec fork commit `80a310b` (closes #147), whose Review rule
  orders the reviewer: owner's instruction, run mark cell, session's own model.

Not done, by the owner: a review launcher command, a review record and a Preflight check of the review cell.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `conductor-wake`: a new requirement for the reviewer sentence on the start instruction's first line; the apply instruction's leading command gains it.
- `task-run-thread`: the thread takes that sentence as the owner's reviewer instruction.

## Impact

- `skills/project-conductor/references/run-github.md` (Instructions) and any quote of the first lines in
  `skills/project-conductor/SKILL.md`.
- `skills/task-run/SKILL.md`.
- `openspec/specs/conductor-wake/spec.md`, `openspec/specs/task-run-thread/spec.md` (by delta).
- No code: `hooked-rules` reads only the leading skill name of a prompt.
