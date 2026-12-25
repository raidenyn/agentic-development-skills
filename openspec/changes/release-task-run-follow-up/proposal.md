## Why

Since #239 every item the planning skills publish is Ready, and the blocker links give the order. The follow-up task that `task-run` creates for work that does not fit is still put in Backlog, so it is the one item that waits for a person to release it.

## What Changes

- `task-run`'s follow-up task is set to Ready as its last write, after its links are read back and its key is checked.
- It is set to Backlog only when it names a start condition the owner has not confirmed, and the pull request then names it as held.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `task-run-thread`: the Status of a follow-up task and when it is written.

## Impact

- `modules/execution/skills/task-run/references/follow-up-github.md`.
- Boards: a follow-up starts by itself when the task that created it is closed. No tool code changes.
