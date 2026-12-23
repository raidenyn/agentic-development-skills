# Retrospective

## Wins
- The planning review found the interrupted-turn case and the missing `waiting` record before any code was written.
- The whole-branch review found no critical or high finding.

## Misses
- Four low findings are deferred (listed in the pull request): a pull request on another branch, rows that alternate, one sentence of `task-run`, no tick-level merge test.

## Plan deviations
- The `open work` tests are two `describe` blocks, because of the function length limit.

## Skill/workflow compliance
- Tests were written and seen to fail before each behaviour change.

## Surprises
- The fake world had no worktree at all; it now serves a git dir, a commit and a run mark per path.

## Promote candidates
- None.
