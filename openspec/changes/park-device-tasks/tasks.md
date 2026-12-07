## 1. Park in the task thread

- [ ] 1.1 Add the section Park to `skills/task-run/references/ask-owner-github.md`, point to it from `skills/task-run/SKILL.md` › Ask the owner, and point both decision policies' Park row to it

## 2. Parked in the wake

- [ ] 2.1 Add the section Parked with its three fences (Read, the set reported last, Decide) to `skills/project-conductor/references/run-github.md`, test first, with the fixtures of `tests/integrations/project-conductor/parked.test.mts`
- [ ] 2.2 Add the step Parked to `skills/project-conductor/SKILL.md`: the wake order, the step and the wake report's Parked list

## 3. Finish

- [ ] 3.1 Update the two rows in `README.md`
- [ ] 3.2 Run `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .`, and fix what they report

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
