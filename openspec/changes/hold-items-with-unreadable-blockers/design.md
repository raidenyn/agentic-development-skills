## Context

`scripts/project-ready.mts` reads every item of the boards in `PROJECT_NUMBERS` with one GraphQL
query (100 items per page, up to 100 `blockedBy` nodes per issue), decides each item's Status with
the pure function `decide()`, and applies changes through `applyDecisions()`. `PROJECT_TOKEN` is a
personal access token. When it cannot read a blocking issue, GitHub returns `null` in
`blockedBy.nodes` but still counts the issue in `totalCount`. `decide()` read `b.state` on every
node and threw.

## Goals / Non-Goals

**Goals:**
- A run never fails because a blocker is unreadable.
- An item with an unreadable blocker is never set to Ready.
- The person reading the run sees which items have unreadable blockers.

**Non-Goals:**
- Changing the token or its scopes.
- Reading hidden blockers another way, or changing the GraphQL query.
- Changing how readable blockers or start conditions are judged.

## Decisions

- **`null` is part of the item model.** `Item.blockers` is typed `(Blocker | null)[]`, so `decide()`
  stays the one place that judges blockers and the case is unit-testable without GitHub. Filtering
  nulls in `readProject()` would hide the case from `decide()` and from the tests.
- **Unreadable is checked first.** `decide()` counts `null` blockers before open and
  not-completed ones and returns Backlog with `N blocker(s) not readable with this token`. That
  makes the logged reason name the real cause. Treating it as "open" was considered; it would
  log a misleading reason.
- **Ready items go back to Backlog.** Ready means every blocker is completed; with a hidden blocker
  that cannot be shown, so the same rule as a reopened blocker applies.
- **Warning from the decision loop.** `applyDecisions()` logs
  `::warning::<ref> has a blocker this token cannot read; it is held in Backlog` through its `log`
  callback for each item that `decide()` manages and that has a `null` blocker, before it skips
  unchanged items. Without it an item already in Backlog would be held silently. Warning while
  reading the board was rejected: it would also warn about closed and In progress items, for which
  "it is held in Backlog" is false. The `log` callback writes to stdout, where Actions reads
  annotations, and keeps the warning unit-testable.

## Risks / Trade-offs

- [An item stays in Backlog until the token can read its blocker] → the warning names it on every
  run; the fix is to let the token read the blocker's repository, or a person can still set Ready by hand, and the next
  run moves it back while the blocker stays unreadable.
- [The warning repeats on every run] → wanted: it lasts as long as the gap does.

## Migration Plan

Merge; the next issue close or nightly run uses the new script. Rollback is a revert.

## Open Questions

None.
