## 1. Conductor instructions

- [ ] 1.1 In `skills/project-conductor/references/run-github.md`, Instructions: end the Start text's first line with `<start review sentence>` (` Use <cell> for review.`) and the Apply text's first line with `<apply review sentence>` (`. Use <cell> for review.`), and say in the placeholder paragraph how both are filled from `.model.review` as written and are empty (no extra space or `.`) when it is null or `none`
- [ ] 1.2 Search `skills/project-conductor/` and `skills/task-run/` for other quotes of the two first lines (`openspec-ff-change within`, `openspec-apply-change <change> within`) and bring each in line with 1.1

## 2. task-run

- [ ] 2.1 In `skills/task-run/SKILL.md`, add to the fields table's `Review model` row, or as a rule, that a first line ending `Use <cell> for review.` is the owner's reviewer instruction of the Review rule (`openspec/schemas/superspec/rules/review.md`, step 1) scoped to the phase it starts (`planning reviews`; `apply reviews, head review`), that the owner's own instruction in the thread wins over it (also one listed earlier as a `Reviewer:` line: for the reviews it covers the owner's line wins, and the sentence is listed only for the rest), and that the `Review model` field still goes to the run mark

## 3. Checks

- [ ] 3.1 Run `node scripts/skills.mts validate`, `claude plugin validate .` and `openspec validate --all`; fix what fails
- [ ] 3.2 Run `pnpm run check`; fix what fails

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
