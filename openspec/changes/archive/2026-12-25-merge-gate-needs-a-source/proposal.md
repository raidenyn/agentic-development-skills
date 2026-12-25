## Why

A conductor run held a finished pull request (`raidenyn/line-mcp#246`) for about five hours for an owner approval that its task never asked for. The planning session had copied the gate from another task, and no rule says that a run may not add its own merge gate.

## What Changes

- The conductor's decision rows get a tenth row: the merge waits for the owner only for a gate with a source outside the run's own planning files.
- `task-run` writes no merge gate into a plan without quoting its source, ignores one without a source before it arms auto-merge, and asks in the thread for one that has a source.
- The planning skills say that no task edits an accepted RFC, an "Amendments" section of an older RFC included, and that an approval a merge must wait for is an acceptance criterion the person asked for.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `task-run-thread`: what may hold a merge for the owner, and how a gate with a source is asked.
- `board-onboarding`: the shipped conductor rows are ten.
- `rfc-design-direction`: a task leaves the accepted RFC unchanged and names an approval only when the person asked for it.

## Impact

- Skills: `task-run`, `project-conductor` (`decision-policy-rows.md`), `milestone-breakdown`, `feature-rfc`.
- This repository's `openspec/decision-policy.md`.
- Other repositories on a board: the next onboarding shows the new row as an addition by pull request. No tool code changes.
