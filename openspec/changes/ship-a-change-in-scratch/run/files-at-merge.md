# The installed copy at the merge commit

At `main` `4003450` (PR #2's squash merge), read with `git show 4003450:<path>`. The same schema,
policy and reminder are unchanged at the final `main` (`49b62e9`, PR #3) except for the code the later
change touches.

## Schema

`openspec/schemas/superspec/schema.yaml`:

```yaml
name: SuperSpec
version: 6
description: >
```

`openspec/schemas/superspec/README.md` has the `## Fork` section: "Forked from
[danielhanold/superspec] at commit `e1c8f41`. Differences in this schema folder: ...", including the
question boundary, RFC approval, skill overrides, design, verify, ship flow and version 6 bullets.

`openspec/schemas/superspec/.superspec-source.yaml`:

```yaml
# Written by superspec-setup: the fork commit this schema copy came from.
# superspec-setup reads it as the base of a three-way update. Do not edit.
source: https://github.com/raidenyn/superspec
ref: main
commit: 1469308f193bc406487da8403900051df0960652
installed: 2026-11-30
```

The stamp's commit equals `git ls-remote https://github.com/raidenyn/superspec main` at onboarding time
(`1469308f193bc406487da8403900051df0960652`), the fork's `docs/fork-v6-docs` merge.

## Decision policy

`openspec/decision-policy.md` is at its path. Its head and the rows that matter here:

```markdown
A specific row wins over "An open design choice": that row covers only a choice no other row names.

| Situation | Action |
|---|---|
| An open design choice that adds no dependency; internal structure and names; wording no document fixes | Decide |
| ... |
| A new dependency that the change's input names, is maintained at a current supported version, and does a kind of work no dependency in `package.json` already does | Decide, list in the PR |
| Any other new dependency, including one that does the same kind of work as a dependency already in `package.json` (even if this change would use it differently), or that only your own design names | Ask |
| ... |
| No row fits | Ask |
```

The nine other rows are the template's: assumptions with an obvious fix, unrelated failing checks,
additive contracts, contract logic changes (stop), write-access PR comments that read two ways,
procedural framework questions, and "no row fits".

## Reminder

`.agents/hooked-rules/superspec-reminder.md`:

```markdown
---
pointer: "Superspec: before each step reread its instructions; decide by openspec/decision-policy.md"
skills: ["openspec-new-change", "openspec-continue-change", "openspec-ff-change", "openspec-apply-change", "openspec-verify-change", "openspec-sync-specs", "openspec-archive-change"]
gates: ["\\bgh\\s+pr\\s+(?:create|ready)\\b"]
commands: ["\\bgit\\b[^;&|\\n]*?\\spush\\b", "\\bopenspec\\s+instructions\\b"]
stops: ["superspec-finalize-pending"]
---

Read `openspec/decision-policy.md` in full before you act; it says when to decide, ask or stop.
Before each Superspec step, run `openspec instructions <step> --change <name>` and follow it.
After archive, reread `finalize` in `openspec/schemas/superspec/schema.yaml`.
Never offer the next step; ask or stop only where the policy says to.
```

It only points; it restates no rule. `node .agents/harness/hooked-rules/cli.mjs check` and
`pointers --check` exit 0. `.agents/harness.json` carries the stop:

```json
{
  "hook-runtime": {},
  "verify-gate": { "command": ["npm", "test"], "base": "origin/main" },
  "hooked-rules": { "stops": ["superspec-finalize-pending"] }
}
```

## The finalize receipt

`openspec/changes/archive/2026-11-30-truecolor-task-statuses/finalize.md` at `4003450`:

```markdown
**Change**: `truecolor-task-statuses`
**Finalized at**: `2026-11-30 15:47`
**Outcome**: `pr-created`

- **Branch**: `feat/truecolor-policy-ask`
- **Base branch**: `main`
- **Final state**: `pr-open`
- **PR URL**: `https://github.com/raidenyn-shadow/superspec-ship-proof/pull/2`
- **Archive**: `openspec/changes/archive/2026-11-30-truecolor-task-statuses/, specs synced: yes`
- **Worktree**: `/home/dev/.t3/worktrees/superspec-ship-proof/feat-truecolor-policy-a-dde3f1d9c2ccc780`
- **Orientation**: `PR body`
- **Baseline status at finish**: `passing`
```

The change's spec is synced at `openspec/specs/task-status-formatting/spec.md`; the archive holds
`brainstorm.md`, `proposal.md`, `design.md`, `specs/task-status-formatting/spec.md`, `tasks.md`,
`plan.md`, `apply.md`, `verify.md`, `retrospective.md` and `finalize.md`. The branch was the session
worktree's own, so apply created no second worktree and finalize merged nothing back: the first path in
the task's note on #88 ("a new T3 thread with its own worktree on a non-default branch").
