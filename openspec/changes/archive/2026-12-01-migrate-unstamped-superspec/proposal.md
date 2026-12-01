## Why

`superspec-setup` refuses a schema copy without an install stamp and says migration comes later, so the owner's
older and hand-edited Superspec copies (`line-mcp`, veles) cannot reach the fork, and their Superspec rules stay
restated across `config.yaml`, hooked rules and docs. Migrate completes the RFC's setup skill: the copy becomes the
fork's version and each rule ends in one file.

## What Changes

- New migrate mode in `superspec-setup`, in `references/migrate.md`: preflight, a migration plan of the copy
  against the fork's `main`, a search for Superspec rules outside the schema folder with an owner answer for every
  duplicate, contradiction and placement, the replace (fork wins), restating hooked rules turned into reminders, the
  decision policy and reminder, a stamp, checks, a report and one commit with an undo.

**Unstamped copy**
- From: kept unchanged; "needs migration, which comes later".
- To: onboard and update point to migrate; migrate replaces the copy with the fork's `main` after showing the plan.
- Reason: owner's call to prioritise the fork's version over a three-way merge from a guessed base.
- Impact: non-breaking; local schema edits are dropped but recorded in the report.

- `SKILL.md` description, "When to use", "Modes", step 3 and "Do not", `update.md`'s no-stamp stop, the `README.md`
  Skills row and the `superspec-onboarding` Purpose name migrate; no "comes later" remains.
- An integration test runs migrate's marked blocks against temporary repositories; a recorded fixture run proves the
  rule placement.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `superspec-migration`: adds migrate requirements (plan, replace, rule placement, reminders, policy, stamp, report,
  commit); the update preflight's no-stamp message points to migrate.
- `superspec-onboarding`: "Existing schema kept" points an unstamped copy to migrate.

## Impact

- `skills/superspec-setup/SKILL.md`, new `skills/superspec-setup/references/migrate.md`,
  `skills/superspec-setup/references/update.md`, `README.md`, `.claude-plugin/marketplace.json` description if it
  mentions migration.
- New `tests/integrations/superspec-setup/migrate.test.mts`.
- `openspec/specs/superspec-onboarding/spec.md` and `openspec/specs/superspec-migration/spec.md` Purpose.
- Deviates from the RFC decision "Migrate and update" (three-way from the closest upstream commit) for unstamped
  copies, by the owner's decision; no shipped tool, dependency or template change.
