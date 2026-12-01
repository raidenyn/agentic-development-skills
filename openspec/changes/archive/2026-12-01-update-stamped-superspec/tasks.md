## 1. Update mode

- [x] 1.1 Add `tests/integrations/superspec-setup/update.test.mts`, failing: one-sided changes, add and delete, contradiction, conflict, unfinished-merge and ignore guards, preflight stops, up to date, undo, CRLF, `sh`, one commit and revert
- [x] 1.2 Add `skills/superspec-setup/references/update.md` with the seven marked shell blocks so the test passes
- [x] 1.3 Add the instructions between the blocks: neighboring edits, contradictions, consistency check, checks, report format, diff review and stop conditions

## 2. Wording

- [x] 2.1 Update `SKILL.md`: description, intro, "When to use", "Modes", step 3, "Do not" and cheat sheet text; only migration comes later
- [x] 2.2 Update the `README.md` Skills row, the marketplace description and the Purpose of `openspec/specs/superspec-onboarding/spec.md`

## 3. Proof

- [x] 3.1 Record a run in `run/`: scratch repository at a fork commit older than `2a0763a` with an unchanged-area local edit and a clashing edit; commands, the owner's question and answer, report, diff, check output, `git log -1 --stat`, revert
- [x] 3.2 Record the unstamped-copy refusal in the same run
- [x] 3.3 Run `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check`
