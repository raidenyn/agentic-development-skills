# Finalize Receipt

> Receipt of the finalize ship flow or its escape hatch. After the draft pull
> request is created, it is updated once, at its archived path, with the PR URL,
> final state and archive.
> Its times are those of the commits that changed it (`git log --follow --format=%cI -- <file>`).

**Change**: `restart-task-attempt`
**Outcome**: `pr-created`

---

## Branch state

- **Branch**: `feat/issue-151-openspec-change`
- **Base branch**: `main`
- **Final state**: `pr-open`
- **PR URL**: `https://github.com/raidenyn/agentic-development-skills/pull/157`
- **Archive**: `openspec/changes/archive/2026-12-05-restart-task-attempt/`, specs synced: yes

---

## Workspace

- **Worktree**: `/home/dev/.t3/worktrees/agentic-development-skills/t3-131b6b0f-165030dd246ddecb`

---

## Orientation

- **Orientation**: `PR body`

---

## Tests

- **Baseline status at finish**: `passing` for this change's tests (`judge.test.mts` 8/8, project-conductor integration, validators, Biome, tsc); `pnpm run check` fails only on unrelated load-dependent timing tests (a different set each run, each passing alone), reported in the PR under the decision policy's "unrelated failing check" row

---

## Next step

Continue the ship flow at step 6 (archive); on a later entry, at the first step not done.
