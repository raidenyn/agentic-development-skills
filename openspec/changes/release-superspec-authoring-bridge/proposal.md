## Why

This repository's Superspec copy is at `b75471c`, which moved the step text into `entrypoints/`, `procedures/`, `references/` and `rules/` and removed `rules/review.md`. `task-run`, both breakdown skills, the reminder rules and two living specs still point at the old files, so conductor runs and breakdown reviews point at files that are not there. `superspec-setup` checks too few Superpowers skills, names an old OpenSpec version, forbids machine-wide skills and never registers the lifecycle action the new schema expects. The released skills need the bridge (#195).

## What Changes

- Apply the tested C1–C16 bridge patch, adapted to current `main`: skills, specs and reminder rules name the new entry points and operations, and fall back to the old paths when a repository's schema copy has no entry points.
- `superspec-setup` checks every `superpowers:<name>` in the whole schema folder.
- **OpenSpec version** (D19)
  - From: 2.2.0 named as tested; warns on any other 2.x.
  - To: 2.3.0 or newer recommended (the lifecycle action needs it), 2.3.0 tested; warns below 2.3.0, still stops only on a major version other than 2.
  - Reason: owner decision; the lifecycle action needs 2.3.0.
  - Impact: non-breaking.
- **Skill scope at onboard** (D30)
  - From: `--scope project` only; stop when skills land in a machine-wide folder.
  - To: project scope is the default and recommended; machine-wide (`--scope global`) when the user asks.
  - Reason: owner decision.
  - Impact: non-breaking.
- **Lifecycle action** (A5)
  - From: setup writes no lifecycle action; only the closing line of `tasks.md` carries the post-tick step.
  - To: onboard, update and migrate ensure the block below in the consumer's `openspec/config.yaml`, keeping what is there; this repository's config gets it too.
  - Reason: owner decision.
  - Impact: non-breaking; a consumer's config gains a block.

  The block, as `raidenyn/superspec` at `b75471c` gives it (`docs/guides/installation.md`):

  ```yaml
  lifecycle:
    actions:
      superspec-apply-completed:
        title: Finish Superspec apply
        description: Write the apply receipt and verify the change
        instructions: |
          After the last task, follow `openspec/schemas/superspec/entrypoints/apply-completed.md`.
    triggers:
      - on: change.apply.completed
        action: superspec-apply-completed
        mode: auto
  ```

  An action counts as already there when its id is `superspec-apply-completed` or its instructions name `entrypoints/apply-completed.md`. Setup then makes sure one `change.apply.completed` trigger names that action's id (adding the action, the trigger or both as needed), and keeps every other action and trigger.

Already done, not redone here: the child-role markers (#194) and the required-checks-only Ready gate (D23), both in #197. Releasing is the existing manual workflow, run after the merge; after it, a comment on #195 gives the merge commit, the pull request and the release tag (the issue's item 4).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `superspec-onboarding`: tested OpenSpec version, skill scope, the Superpowers name check, the reminder's pointer after archive, and a new requirement for the lifecycle action.
- `superspec-migration`: update and migrate ensure the lifecycle action; the reminder pointer a rewritten rule gets.
- `task-run-thread`: the reviewer instruction, care turn (also the workflow run's care turns), fix count, restart and breakdown requirements name the new entry points and operations.
- `hooked-rules-delivery`: "Stop rules in this repository" also lets the finalize rule point to the schema's top-level `apply:` instruction.
- `unattended-run-setup`: what this repository's Superspec copy must contain, and the lifecycle action in its config.

## Impact

- `skills/superspec-setup/` (`SKILL.md`, `references/migrate.md`, `references/update.md`, `references/superspec-reminder.md`), `skills/task-run/` (`SKILL.md`, `references/{care-github,item-run,workflow-run}.md`), `skills/rfc-breakdown/SKILL.md`, `skills/milestone-breakdown/SKILL.md`.
- `.agents/hooked-rules/{superspec-reminder,repo-superspec-finalize}.md`, `openspec/config.yaml`.
- In `superspec-setup/SKILL.md` also: the workflow cheat sheet's `finalize` pointer, and every text that forbids machine-wide skills ("Before you start", step 2's stop, "Do not"); the Superpowers check also searches the machine-wide `~/.claude/skills` and `~/.agents/skills`.
- Text added since the patch's base (#196: the workflow run's care turns, "A covered head") is swept for the old layout too.
- The decision policy rows keep the name "Review rule": the new procedures still use it.
- Tests under `tests/integrations/` that pin the changed text.
- No code under `src/`, no dependency, no generated asset.
- External: `raidenyn/superspec`'s installation guide says the lifecycle action is tracked in #195; updating that line is a follow-up there.
