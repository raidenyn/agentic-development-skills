## Why

Since 2026-11-30 every `Project ready` run on `main` fails. Issues in a private repository the
workflow token cannot read became blockers of board items, GitHub returns them as `null` blocker
nodes, and `scripts/project-ready.mts` crashes on the first one. No board item has had its Status
updated since. One hidden blocker should hold its own item back, not stop both boards.

## What Changes

**Unreadable blocker**
- From: a `null` node in an item's `blockedBy` list throws a `TypeError` and the run exits 1.
- To: a managed item is set to or stays in Backlog with the reason `N blocker(s) not readable with
  this token`, the run prints a `::warning::` naming the item, and the other items and boards are
  processed as before.
- Reason: the script cannot show such an item's blockers are complete, and one item must not stop
  the rest.
- Impact: non-breaking. Items with only readable blockers are decided exactly as before.

The existing Backlog/Ready rules of the script are written down as a spec for the first time, so
the new behavior has a home.

## Capabilities

### New Capabilities
- `board-ready-sync`: how `scripts/project-ready.mts` moves board items between Backlog and Ready
  from their blockers and start condition, including blockers the token cannot read.

### Modified Capabilities

None.

## Impact

- `scripts/project-ready.mts` and `scripts/project-ready.test.mts`.
- `.github/workflows/project-ready.yml` is unchanged; its runs stop failing on unreadable blockers.
- No new dependency. Letting `PROJECT_TOKEN` read the private repository stays a manual step for
  the owner: the token's account needs read access to it, or a fine-grained token needs it listed.
