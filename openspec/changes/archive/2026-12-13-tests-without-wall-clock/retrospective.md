# Retrospective

## Wins
- 10 of 10 integration runs pass with every core busy (1358 tests each).
- The work found two real defects: both `build/smoke.test.mts` tests had been silently skipped since #92,
  and a marker-file race in `supervisor.test.mts` that is also on `main`.

## Misses
- The full run got slower (148.9 s to 159.5 s median), so the owner's merge condition is not met. Run
  time was not measured until the end.

## Plan deviations
- Task 14 grew a test-side clock mock (design D7) after fixed hook budgets turned out to be unreachable
  by raising test limits.

## Skill/workflow compliance
- One implementer was lost to a provider usage limit; its uncommitted work was checked, committed and
  reviewed.

## Surprises
- Waiting out real budgets (30 s host deadline, 15 s send budget) dominates the slowest tests.

## Promote candidates
- Measure suite time before and after any change that raises test time limits.
