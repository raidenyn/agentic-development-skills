## Design Summary

`task-run` creates a follow-up task for work that does not fit, and puts it on the board in Backlog. Since #239 the planning skills publish every item as Ready and let the blocker links give the order: the conductor skips a Ready item whose blocker is open. A follow-up in Backlog is the one item nobody releases, so it waits for a person although it is blocked by the current task and could start by itself when that task closes. The owner asked: "Fix task-run too."

## Outcome

Ready. The follow-up is set to Ready as its last write, after its links are read back and its key is checked. It is set to Backlog only when it names a start condition the owner has not confirmed.

## Approach and alternatives

- Chosen: the same Status rule as `task-publishing`, stated in `task-run`'s own reference, because `task-run` must work without the planning skills installed.
- Not chosen: keep Backlog and have the board sync script release it. That script is not part of every board.

## Key Decisions

- Status moves from step 3 (before the links) to the end, after the key check: a Ready item whose blocker link is not written yet could be started.
- The case "a blocker that delivered nothing" of `task-publishing` does not arise here: the only blocker is the current task, which is open.

## Work decisions

- Design: inline. Planning: short. Execution: direct.

## Review mode

Batch, by the criteria: one requirement text and one reference file change.

## Decided without you

- The follow-up names a held condition in the pull request under "Work discovered".
- Review: one head review on the session's model before ready.
- Head review round 1: no critical or high finding. Three low findings in `follow-up-github.md`, fixed: the step 3 read-back does not compare Status, the Order list names the Backlog case, and section 6 names the ids to use.

## Open Questions

None.
