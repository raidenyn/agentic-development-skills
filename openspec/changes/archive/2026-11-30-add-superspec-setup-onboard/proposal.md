## Why

Superspec is installed today by `superspec-init` and an old `superspec-setup` skill in `~/.config`. They copy the
upstream schema, which still uses `/opsx`, and never write a decision policy, so after brainstorm the
agent has no permission to decide anything. The accepted RFC moves the schema to the fork `raidenyn/superspec`
v6 and makes a `superspec-setup` skill in this repository the only installer. This task ships its onboard
mode, which M1's end-to-end run starts with.

## What Changes

- New instruction-only skill `skills/superspec-setup/` (onboard mode). It keeps every item of the RFC's onboard
  inventory, installs the schema from the fork's `main` with an install stamp, sets `schema: superspec`,
  checks that the schema validates and that every Superpowers skill it names is installed, creates
  `openspec/decision-policy.md` from a generic template, and adds the Superspec reminder (a hooked rule, or one
  `AGENTS.md` line without the harness).
- Templates in `skills/superspec-setup/references/`: the decision policy and the reminder rule file.
- An integration test checks that the reminder template passes hooked-rules `check` and `pointers --check`.
- Marketplace entry in `.claude-plugin/marketplace.json` and a row in the README Skills table.
- Not in this change: migrate and update modes (M2), the conductor-only policy rows (#39), and onboarding any
  of the owner's repositories, this one included.

### Design constraints

- **RFC:** [Own the Superspec schema in a fork](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-superspec-fork/rfc-own-the-superspec-schema-in-a-fork.md) · **Milestone:** M1 Onboard and ship
- **Task:** https://github.com/raidenyn/agentic-development-skills/issues/87
- **Decisions this task implements:** Policy home; Single source; Schema source; the superspec-setup skill with instructions only ([Decisions to approve](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-superspec-fork/rfc-own-the-superspec-schema-in-a-fork.md#decisions-to-approve))
- **Contracts:** Schema source (frozen), produced in part (the stamp) and consumed; Single source (provisional), produced in part; Ship flow (provisional), consumed
- **Conditions:** none
- **Rule:** Follow the frozen contracts and agreed decisions as written. If one turns out wrong, stop and propose a follow-up RFC. Do not diverge in this change's own design.

### Reconciliation with the code (2026-11-30)

- Depends on Fork schema v6 (raidenyn/superspec#1): closed, merged in raidenyn/superspec#2 and #3. Fork
  `main` is `1469308`, `version: 6`, and the schema names `openspec/decision-policy.md`.
- Ready to start: the old skill and installer were moved to `~/.config/superspec-old/` and the
  `~/.claude/skills/superspec-setup` link was removed (done by the agent at the owner's request).
- The task's check commands are the retired Python ones; this repository now runs
  `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` (#97).
- The fork's `finalize` already states the feature-branch and worktree fallbacks, so the policy template
  does not repeat them.

## Capabilities

### New Capabilities

- `superspec-onboarding`: the `superspec-setup` skill's onboard mode: preflight, OpenSpec init, schema install
  from the fork with an install stamp, config, checks, the decision policy file from its template, the reminder,
  and the final review and commit.

### Modified Capabilities

None.

## Impact

- New files: `skills/superspec-setup/SKILL.md`, `skills/superspec-setup/references/decision-policy.md`,
  `skills/superspec-setup/references/superspec-reminder.md`, `tests/integrations/superspec-setup/reminder.test.mts`.
- Changed: `.claude-plugin/marketplace.json`, `README.md`.
- No shipped tool, no dependency, no change to `src/` or `.agents/`.
- The skill ships at the next manual release; the recorded runs load it from this branch through a
  `~/.claude/skills/superspec-setup` link.
