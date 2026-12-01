## 1. Migrate blocks

- [ ] 1.1 Add `tests/integrations/superspec-setup/migrate.test.mts`, failing: preflight stops (stamped copy, dirty folder, dirty `AGENTS.md`, failing validate, missing fork `main`), plan kinds for an upstream copy plus a local edit and a local-only file, nothing written before apply, apply equals fork plus stamp, commit holds only migration paths and leaves staged work, a file changed after record blocks commit and undo until record runs again, record refuses a path dirty at prepare and unsafe paths, update points an unstamped copy to migrate, undo restores, revert restores
- [ ] 1.2 Add `skills/superspec-setup/references/migrate.md` with the marked blocks `migrate:prepare`, `plan`, `apply`, `record`, `report`, `commit`, `undo` so the test passes
- [ ] 1.3 Add the instructions between the blocks: rule search places and kinds, recommendations, answers before edits, reminder rewrite, other runtime's reminder, policy and reminder install, checks, report format with dropped diff, review and stop conditions

## 2. Wording

- [ ] 2.1 Update `SKILL.md`: description, intro, "When to use", "Modes", step 3, "Do not"; onboard points an unstamped copy to migrate; no "later"/"not yet" line about migration
- [ ] 2.2 Update `references/update.md`'s no-stamp stop (keeping "needs migration"), intro and bullet to point to migrate
- [ ] 2.3 Update the `README.md` Skills row, the marketplace description, and the Purpose of `openspec/specs/superspec-onboarding/spec.md` and `openspec/specs/superspec-migration/spec.md` (texts in plan.md Task 3)

## 3. Proof

- [ ] 3.1 Record a fixture run in `run/`: scratch repository with an unstamped copy of `e1c8f41` plus a local edit, a `config.yaml` rule restating a schema step, a hooked rule restating the same step, a doc holding a Superspec rule found nowhere else, a repository hooked rule firing at a Superspec step; the plan, the questions and answers, the report, the rule-text search, the final hooked rule, the checks, `git log -1 --stat`; the doc rule placed into the schema copy with its diff; a second fixture with its own rule runtime and an existing reminder kept
- [ ] 3.2 Run `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check`
