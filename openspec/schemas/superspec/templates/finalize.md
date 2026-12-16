# Finalize Receipt

> Receipt of the finalize ship flow or its escape hatch. After the draft pull
> request is created, it is updated once, at its archived path, with the PR URL,
> final state and archive.
> Its times are those of the commits that changed it (`git log --follow --format=%cI -- <file>`).

**Change**: `<change-name>`
**Outcome**: `merge-locally` | `pr-created` | `pr-updated` | `kept-as-is` | `discarded`

---

## Branch state

- **Branch**: `<branch-name>`
- **Base branch**: `<main / master / etc.>`
- **Final state**: `pending` | `merged` | `pr-open` | `pr-updated` | `kept-open` | `discarded`
- **PR URL**: `<https://github.com/.../pull/N>` | `pending` | `N/A` (non-PR outcomes)
- **Archive**: `pending` | `<openspec/changes/archive/YYYY-MM-DD-change-name/>, specs synced: <yes / no>` | `N/A` (`kept-as-is`, `discarded`); `merge-locally` stays `pending`

---

## Workspace

- **Worktree**: `<apply worktree path or N/A>`

---

## Orientation

- **Orientation**: `PR body` | `N/A (no PR)`

---

## Tests

- **Baseline status at finish**: `passing` | `N/A (no test runner)`

---

## Next step

`<varies by outcome:>`

- `merge-locally`: "Ship flow step 6 (archive) on the integration branch; the flow ends there."
- `pr-created`: "Continue the ship flow at step 6 (archive); on a later entry, at the first step not done."
- `pr-updated`: "Continue the ship flow at step 6 (archive); on a later entry, at the first step not done."
- `kept-as-is`: "No further action: the flow is over. The branch and worktree are kept."
- `discarded`: "No further action: the flow is over. The change directory may be discarded if appropriate."
