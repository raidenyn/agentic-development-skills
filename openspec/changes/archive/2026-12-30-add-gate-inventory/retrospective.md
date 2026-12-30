# Retrospective

## Wins

- The inventory's test has a failing fixture for each kind of problem, so the check has its own negative controls.
- One test shows a run that ends right over a forbidden step (`shipped-rules.test.mts`).

## Misses

- The first whole-branch review found seven rows or controls of the inventory that were not true, and six smaller points (fixed in `496fecfc`). The rows had been written without a test of what each one claims.

## Plan deviations

- None in scope. Two test files changed after a failed run, and a reviewer that edited nothing accepted them (see "Decided without you").

## Skill and workflow compliance

- Executor `executing-plans`, one reviewer for the whole branch in two rounds: the second had 0 critical, 0 high and 1 low finding.

## Surprises

- Biome pads Markdown table cells, so a test that matches a table header by exact spacing fails after formatting.
- A pipe in a command name splits a table cell, also inside backticks.

## Promote candidates

- None.
