## 1. Task thread

- [ ] 1.1 Add the section Review refresh to `skills/task-run/SKILL.md`, its command to `skills/task-run/references/run-mark.md`, and the refresh message to Told apart in `skills/task-run/references/care-github.md`

## 2. Conductor

- [ ] 2.1 Add the section Refresh with its fence to `skills/project-conductor/references/run-github.md` and the message text under Instructions, test first, with `tests/integrations/project-conductor/refresh.test.mts`
- [ ] 2.2 Add Refresh to `skills/project-conductor/SKILL.md`: the wake order, the part After Stuck and the wake report's list

## 3. Finish

- [ ] 3.1 Update the two rows in `README.md`
- [ ] 3.2 Run `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .`, and fix what they report

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
