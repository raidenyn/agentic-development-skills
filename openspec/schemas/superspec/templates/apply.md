# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `<change-name>`
**Iteration**: `1`
**Applied at**: `YYYY-MM-DD HH:mm`
**Executor**: `subagent-driven-development` | `executing-plans`

---

## Workspace

- **Worktree**: `<apply worktree path: .worktrees/<change-name>/, or the session checkout when it is its own worktree>`
- **Branch**: `<branch-name>`
- **Session checkout**: `<path>`
- **Session branch**: `<branch-name or detached HEAD>`

---

## Commits

- **Range**: `<from-sha>..<to-sha>` (or `none` if nothing committed yet)
- **Count**: `<n>`

---

## Tasks

- **Completed**: `X of Y` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `<list ids of unfinished tasks, or "none">`

---

## Next step

`<e.g., "Produce verify.md per openspec instructions verify --change <change-name>" or "Re-run apply to address <issue>">`
