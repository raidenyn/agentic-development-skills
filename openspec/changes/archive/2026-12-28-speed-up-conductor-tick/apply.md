# Apply Receipt

**Change**: `speed-up-conductor-tick`
**Iteration**: `1`
**Executor**: `executing-plans`

---

## Workspace

- **Worktree**: the session checkout, which is its own worktree (`t3-74dcf194-3b89849c8e2b4800`)
- **Branch**: `perf/speed-up-conductor-tick`
- **Session checkout**: the same worktree
- **Session branch**: `perf/speed-up-conductor-tick`

---

## Commits

- **Range**: `36be7902..44428488`
- **Count**: `4`

---

## Tasks

- **Completed**: `8 of 8`
- **Remaining**: none

## Timing (task 4.2)

One read-only run of the new source at `e0861660` against `https://github.com/users/raidenyn/projects/4`, next to the steps T3 recorded for the tick of 2026-12-28 01:59 UTC:

| Read | Before | After |
|---|---|---|
| Discovery | 13.3 s | 5.0 s |
| The board's items | part of the next row | 4.8 s |
| The claims with their threads | 37.1 s with the items | 5.4 s |
| Settle | 552.7 s, 55 items | no item left: all 56 items closed in the last 7 days are finished |

The claims read made one `t3 thread list` and no `t3 thread show`. A whole tick with the new code has not run yet: it needs the conductor installed on the server.

---

## Next step

Produce `verify.md`.
