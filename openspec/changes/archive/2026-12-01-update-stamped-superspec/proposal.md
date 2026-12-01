## Why

`superspec-setup` can only onboard. A repository that has a schema copy keeps it unchanged and is told that update
comes later, so the copy never receives the fork's later changes, and replacing the folder would lose the
repository's own edits. The RFC "Own the Superspec schema in a fork" (M2) asks for one three-way procedure. This
change delivers it for stamped copies; the migration task reuses it with a different base
([#111](https://github.com/raidenyn/agentic-development-skills/issues/111)).

## What Changes

- New update mode in `superspec-setup`, in `references/update.md`: preflight, a file-by-file three-way merge with
  `git merge-file`, owner answers for contradictions, a logical consistency check of the merged files, a new stamp,
  checks, a report and one commit.
- A report committed with each update under `openspec/superspec-updates/`.
- The skill's description, "When to use", "Modes", step 3 and "Do not" name update; only migration is still to come.
  The `README.md` Skills row matches.
- Onboard's existing-schema branch points to update for a stamped copy and says an unstamped one needs migration.
- An integration test runs the skill's shell blocks against temporary repositories.

## Capabilities

### New Capabilities

- `superspec-migration`: bringing an existing Superspec copy to the fork's current version without losing edits.
  This change adds the update requirements; the next task adds migration.

### Modified Capabilities

- `superspec-onboarding`: "Existing schema kept" says where a kept copy goes next. Its Purpose, which a delta
  cannot change, is edited directly.

## Impact

- `skills/superspec-setup/SKILL.md`, new `skills/superspec-setup/references/update.md`, `README.md`.
- New `tests/integrations/superspec-setup/update.test.mts`.
- `openspec/specs/superspec-onboarding/spec.md` (Purpose).
- No shipped tool, new dependency, or change to the fork, the policy template or the reminder template.
