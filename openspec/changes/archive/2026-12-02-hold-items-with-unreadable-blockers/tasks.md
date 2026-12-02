## 1. Decide on unreadable blockers

- [x] 1.1 Add a unit test in `scripts/project-ready.test.mts`: a Backlog item with a completed and a `null` blocker stays in Backlog with the reason `1 blocker(s) not readable with this token`, and a Ready item with a `null` blocker goes to Backlog; watch it fail with the `TypeError`
- [x] 1.2 Type `Item.blockers` as `(Blocker | null)[]` and make `decide()` return Backlog for unreadable blockers before the open and not-completed checks; update the header comment

## 2. Warn while reading the board

- [x] 2.1 Add an `applyDecisions` test with Ready, Backlog, closed and In progress items that have `null` blockers, expecting the warning only for the managed ones; then log the warning from `applyDecisions()` and use a type guard instead of a cast in `decide()`
- [x] 2.2 Run `pnpm run check` and a `--dry-run` of the script against boards 5 and 6

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
