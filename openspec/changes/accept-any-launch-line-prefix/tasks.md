## 1. Test first

- [ ] 1.1 Add `tests/integrations/project-conductor/launch-line.test.mts` as design.md › Decisions › Test says, with the cases of plan.md › Task 1 (no `package.json` change; the existing glob picks it up)
- [ ] 1.2 Run it and see exactly the six accept rows that start with `$`, `!` or `x` (rows 2, 3, 5, 6, 7, 8) fail against the current `sed`

## 2. Launch line

- [ ] 2.1 In `run-github.md` › Identity, change the `sed`'s leading `^/` to `^[^[:space:]]`, then rewrite the rule statements and owner messages of that section as design.md › Decisions › Wording lists them
- [ ] 2.2 Rewrite the rule statements and owner messages of `onboarding-github.md` step 3 and `SKILL.md` as design.md › Decisions › Wording lists them, then `grep -n '/project-conductor <' skills/project-conductor` and confirm every remaining hit is an owner-message example followed by the note
- [ ] 2.3 Run the test from 1.1 and see it pass

## 3. Checks

- [ ] 3.1 Run `node scripts/skills.mts validate`, `claude plugin validate .` (or `pnpm dlx @anthropic-ai/claude-code@2.1.330 plugin validate .` as CI does) and `pnpm run check`

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
