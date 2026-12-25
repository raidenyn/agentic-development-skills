## 1. Conductor

- [ ] 1.1 Add the row to `decision-policy-rows.md` and `openspec/decision-policy.md`; the row counts in `tests/unit/decision-policy.test.mts` and `onboarding.test.mts` are ten, a policy that lacks only this row is shown it alone, and both tests pass
- [ ] 1.2 `task-run`: `SKILL.md` says that a plan holds no merge gate without its source, its "Ask the owner" excepts a merge gate without one, and `care-github.md` applies the rule in item 4 of a care turn, before auto-merge is armed; `care-auto-merge.test.mts` and `task-run.test.mts` check both and pass

## 2. Planning skills

- [ ] 2.1 `milestone-breakdown` and `feature-rfc` say that no task edits an accepted RFC, its "Amendments" section included, and that an approval a merge waits for is a criterion the person asked for; `planning-texts.test.mts` checks it and passes

## 3. Checks

- [ ] 3.1 `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` pass

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
