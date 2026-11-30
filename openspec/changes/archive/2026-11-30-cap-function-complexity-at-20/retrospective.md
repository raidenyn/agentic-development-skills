# Retrospective — cap-function-complexity-at-20

## Wins

- The bounded baseline is real: 24 overrides (max 69) and 5 length overrides became 14
  complexity-only entries at most 20, with zero length overrides; the two rules are errors again.
- The 864-line `setup` became seven modules plus a types file without a behaviour change the tests or
  the path-by-path review could find. The final review read the old adapter against every new module.
- Every task landed with its own tests, and the review loop caught four real issues the tests did not:
  a line-vs-branch blind spot in the baseline, a vacuously passing delivery-timeout test, a
  generation/identity read split, and four type comments that shipped orphaned.

## Misses

- The Task 1 baseline first reported "no gap" for 21 functions from line coverage; the per-task
  review found that same-line branches were hidden, and the report had to be re-cut from raw V8 data.
- The Task 2 TDD step committed a deliberately red test commit; the review made us squash it so every
  commit on the branch is green.
- The Task 6 delivery-timeout test passed with a release-on-timeout mutant because the adapter and
  runtime used different clocks; the fix and its mutant evidence came only in review.
- The Task 7 flake was a race in a test added on this branch, not a pre-existing failure; the report's
  first wording said otherwise.

## Plan deviations

- `processProject` takes the raw project-number token, not `number`, so `project ${n}:` logs stay
  verbatim for tokens with leading zeros. No behaviour change.
- Task 4 grouped four file refactors into one commit (plus a test commit and an install chore); each
  file was still measured and set separately, and the branch stays bisectable at the commit level.
- `tests/integrations/hooked-rules/cli.test.mts` had its 0.4.0 literals updated to 0.4.1 because the
  mandated bump and "existing tests are not edited" cannot both hold; no assertion was weakened.
- After Task 2's history rewrite, `review-package` could not diff the old head (non-descendant), so
  the re-review package was hand-built from the new commit list and empty tree proofs.

## Skill/workflow compliance

- Subagent-driven development: one implementer per plan task, an Opus 5.5 review per task, a scoped
  re-review per fix round, and one final whole-branch review at high effort. All 30 task checkboxes
  are ticked, with the ledger recording each round and ruling.
- Strict TDD where the plan required new behaviour (`applyDecisions`); characterization tests passed
  on the old code before each refactor.
- `pnpm run check`, the Python checks, `claude plugin validate`, three installed tool checks, the
  verify gate and the vendored test all pass on the final tree.

## Surprises

- The review's independent mutant run was the only thing that proved the delivery-timeout test was
  vacuous; ordinary pass counts could not distinguish it.
- The benchmark comparison is noisier than expected: a consistent +7 % on claude-code across three
  post-refactor runs, still not separable from wall-clock noise with 20 events.
- A test added for the spawn-kill race passed 30 loaded runs before its fix and still failed once in a
  full check; the code reasoning plus the one observed failure settled it.

## Promote candidates

- Make the coverage baseline report same-line zero-count arms from the first run, not after review.
- Add a build/verify check that no comment above a type survives into the emitted `.mjs`; the final
  review found four by reading, and a mechanical check would have caught them at the edit.
- Consider reading the expected tool version from `tool.json` in integration tests so a mandated bump
  does not edit a version literal.
