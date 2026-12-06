# Finalize Receipt

> Receipt of the finalize ship flow or its escape hatch. After the draft pull
> request is created, it is updated once, at its archived path, with the PR URL,
> final state and archive.
> Its times are those of the commits that changed it (`git log --follow --format=%cI -- <file>`).

**Change**: `harness-contract-unattended-acknowledge`
**Outcome**: `pr-created`

---

## Branch state

- **Branch**: `feat/openspec-ff-issue-150`
- **Base branch**: `main`
- **Final state**: `pr-open`
- **PR URL**: `https://github.com/raidenyn/agentic-development-skills/pull/155`
- **Archive**: `openspec/changes/archive/2026-12-05-harness-contract-unattended-acknowledge/`, specs synced: yes

---

## Workspace

- **Worktree**: `/home/dev/.t3/worktrees/agentic-development-skills/t3-c1f9bcfe-662e60f048000867`

---

## Orientation

- **Orientation**: `PR body`

---

## Tests

- **Baseline status at finish**: `passing` (the change's tests: `scripts/affected.test.mts`, `scripts/verify.test.mts`, `node scripts/harness-contract.mts check`; full `pnpm run check` fails only on load-dependent timing tests outside the diff, listed under "Decided without you")

---

## Next step

Continue the ship flow at step 6 (archive); on a later entry, at the first step not done.
