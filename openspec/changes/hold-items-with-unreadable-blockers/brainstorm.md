## Design Summary

The `Project ready` workflow (`.github/workflows/project-ready.yml`) runs `scripts/project-ready.mts`
on issue close/reopen, nightly and by hand. Since 2026-11-30 16:43 UTC every run on `main` fails with
`TypeError: Cannot read properties of null (reading 'state')` in `decide()`. Issues in a private
repository became blockers of board items at 16:31; GitHub GraphQL returns
`null` in `blockedBy.nodes` for an issue the token cannot read, while `totalCount` still counts it.
The script assumed every node is an object, so one hidden blocker fails the run for both boards.
Pull requests never run this workflow, and the unit tests use hand-made items, so CI stayed green.

The fix makes the script tolerate an unreadable blocker:

- `decide()` treats a `null` blocker as one it cannot clear: the item is set to (or stays in) Backlog,
  with the reason `N blocker(s) not readable with this token`. This holds for Backlog and Ready items.
- The script prints a GitHub Actions `::warning::` naming every managed item held by an unreadable
  blocker, so the gap shows on the run page even when no Status changes.
- The run goes on to the other items and boards and exits 0.

Letting the token read that repository (the account behind a classic token needs read access; a
fine-grained token needs the repository in its list) is a separate, manual step for the owner;
this change does not depend on it.

## Alternatives Considered

### Alternative A: Only fix the token
- **Approach**: Give `PROJECT_TOKEN` access to every repository whose issues can block board items.
- **Pros**: No code change; blockers are judged on real data.
- **Cons**: The next blocker from a repository the token cannot see breaks every run again; the
  failure says nothing about which item or repository is the cause.
- **Why not chosen**: Leaves the crash in place. It is still recommended alongside this change.

### Alternative B: Skip unreadable blockers
- **Approach**: Drop `null` nodes and decide on the readable blockers only.
- **Pros**: Smallest change.
- **Cons**: An item blocked only by an open hidden issue would move to Ready, and the conductor could
  start work whose dependency is not done.
- **Why not chosen**: Unsafe; it trades a crash for a wrong Status.

### Alternative C: Fail the whole run with a clear message
- **Approach**: Throw an error that names the item when a `null` node appears.
- **Pros**: Forces someone to fix the token.
- **Cons**: One hidden blocker still stops Status updates for every other item on both boards.
- **Why not chosen**: Too wide a blast radius for a problem that affects one item.

## Agreed Approach

Hold the item in Backlog and warn (the user picked this, "option 2", over fixing only the token).
It is the only option that is both safe (never moves an item to Ready on unknown data) and local
(other items and boards keep updating).

## Key Decisions

- An unreadable blocker counts before open and not-completed blockers, so the reason names the
  real cause.
- A Ready item with an unreadable blocker moves back to Backlog: the script cannot show its
  blockers are complete, and Ready must mean "every blocker is completed".
- The warning is an Actions annotation printed on stdout (`::warning::`), not an error exit.

## Decided without you

- The reason wording `blocker(s) not readable with this token` and the warning text.
- The warning is printed from `applyDecisions()` through its `log` callback, only for items that
  `decide()` manages, so closed or In progress items with hidden blockers raise no false warning.

## Open Questions

None.
