# Retrospective — run-planning-items

## Wins

- One Ready filter and one claim path, with Phase read only where the item kind changes behaviour (branch type,
  instruction, Judge, Settle, Restart); every such reader has a fixture test.
- The whole-branch review found one real gap the task reviews missed: `milestone-breakdown` step 7's own review cap
  survived the conductor-run override, which would have stopped unattended breakdowns of six or more tasks. The
  round's fix closed it (`bb21a8ce`).
- The planning instruction is compared field-by-field against the start instruction by test, so the two templates
  cannot drift silently.

## Misses

- `tasks.md` was ticked only after Task 10, not per task as the apply loop asks. The ticks landed in one commit
  (`957dd3a5`), outside the checked tree, so nothing shipped unchecked, but the progress trail was absent during
  the run.
- The item run's end rules needed a third bullet (closed after step 7 for a reason other than completed); the spec
  and design shared the same gap. The reviewer caught it; it is fixed in `item-run.md`.

## Plan deviations

- None material. Task 7 also fixed the `task-run` hand-off sentence the Task 1 review had left to it.
- The whole-branch fix wave added the step 7 review override, the end-state bullet and the Stuck route list; the
  first two were review findings, the third a one-word route-list completion.

## Skill/workflow compliance

- Apply ran as subagent-driven-development: one fresh implementer per plan task, a task review by
  claudeAgent/claude-fable-5-2#medium after each, a whole-branch review at the cap head, one fix wave and one
  scoped re-review. Task reviews: 0 critical, 0 high. Whole-branch: round 1 had 1 high, round 2 clean.
- The unrelated load-sensitive `verify-gate/telemetry.test.mts` "stalled receiver" case failed once under the full
  `pnpm run check`; it passed alone (18/18) and the full rerun passed (1249/1249), per the decision policy's
  "unrelated failing check" row.

## Surprises

- The full suite's timing tests are load-sensitive enough that running `claude plugin validate` or another heavy
  process beside them changes the outcome.
- `fenceStartingWith` matches only column-0 fences, so the two new Settle fences end the numbered list in
  `run-github.md`; that is a known, accepted rendering cost.

## Promote candidates

- A test that executes the documented fence (as these do) is the cheapest guard for procedure-as-markdown.
- Deferred low findings are useful as a review lens, but the list grows; a per-change cap on carried lows would keep
  the whole-branch review focused.
