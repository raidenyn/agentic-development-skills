## 1. Conductor

- [x] 1.1 An "In review" item, in any letter case, counts like an "In progress" one in every step of the conductor and in the check before a write; unit tests cover the predicate, the slot count, the fresh claim, the sweep and the thread table with a branch that is behind (evidence: unit tests of modules/execution/src and typecheck at 3618d6a)

## 2. Agent

- [x] 2.1 `care-github.md` tells the agent to update a branch that is behind before arming and on later wakes, only at the pull request stage, and not to wait for checks that marking the pull request ready re-ran; the skill tests cover the text and run its commands (evidence: integration tests of modules/execution at 686b948)

## 3. Documentation

- [x] 3.1 `task-run`'s `SKILL.md` and the `project-conductor` skill say that "In review" counts and how the owner takes a task over; `pnpm run check` passes (evidence: pnpm run check, skills validate and claude plugin validate at 28d298a)

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
