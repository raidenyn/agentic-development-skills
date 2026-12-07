## Why

When the owner changes `model.review` on the board while a task is in planning, the run keeps the old cell: in #108 the planning reviews kept calling a model that was out of quota. The schema now retries once and falls back to the session's own model, but it still tries the old cell first at every review. The owner's choice should reach a run that is still in planning.

## What Changes

- The conductor's wake gains the step **Refresh**, right after Stuck. For each working run in "Run phase" plan, it compares the review cell the run was told last with the board's `model.review`. When they differ, it sends the thread one refresh message with the new cell.
- `task-run` gains the section **Review refresh**: on that message, the thread updates the run mark's `reviewModel`, takes the new sentence as the owner's reviewer instruction for the planning reviews, and goes on with its work. It sends no report and does not restart planning.
- The wake report lists the result of Refresh.

**A message from the conductor in planning**
- From: only a start or apply instruction changes anything
- To: a refresh message for this run also changes the reviewer
- Reason: the running turn is the only place where the reviewer can be changed
- Impact: non-breaking

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `conductor-wake`: the Refresh step and its message, the wake order and the wake report.
- `task-run-thread`: the refresh message, the run mark's `reviewModel`, and which messages from another thread count.

## Impact

- `skills/project-conductor/SKILL.md`, `skills/project-conductor/references/run-github.md`
- `skills/task-run/SKILL.md`, `skills/task-run/references/run-mark.md`, `skills/task-run/references/care-github.md`
- `README.md` (the two skills' rows)
- A new integration test, `tests/integrations/project-conductor/refresh.test.mts`
- No shipped tool, schema, policy or dependency changes.
