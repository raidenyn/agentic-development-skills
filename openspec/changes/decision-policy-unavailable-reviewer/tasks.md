## 1. Update the schema copy to fork `749ba1c`

- [x] 1.1 Run section 1 (Prepare) of `skills/superspec-setup/references/update.md` with `openspec/schemas/superspec/` clean, starting with its `openspec validate --all` check (stop if it fails) before the prepare block. Compare the printed `theirs:` line with `749ba1c482da108572b6cc341ab8a36570e4eaf4`; if it differs, delete `$work` and stop for the owner before the merge block (owner gate: "`main` moved").
- [x] 1.2 Run sections 2–4 (Merge, Resolve, Consistency check). Expect `from-fork` for `INTEGRATION.md`, `README.md`, `schema.yaml`, `rules/question-boundary.md`, `rules/review.md`, `rules/stop-check.md` and `templates/brainstorm.md`; `unchanged` for the other 8 templates; no consistency finding. Any clash, `contradiction` or finding is an owner gate: stop and ask, write nothing for it before the answer.
- [x] 1.3 Run sections 5–7 (Apply, Checks, Report). When drafting the report, add under its header the line `- Fork PRs: raidenyn/superspec#5 (review-model-unavailable), raidenyn/superspec#6 (contain-opencode-writable-fix), raidenyn/superspec#7 (batch-artifact-review)`, and give each "taken from the fork" row a one-line description of what that file gained, as `openspec/superspec-updates/2026-12-03-d8c3247.md` does. A failed section 6 check or an `unapproved change` is an owner gate.
- [x] 1.4 Check the result:
  - the stamp's `commit` is `749ba1c482da108572b6cc341ab8a36570e4eaf4`;
  - the report `openspec/superspec-updates/<date>-749ba1c.md` has the fork-PR line and one "taken from the fork" row for each of the 7 changed files;
  - `git grep -n "decide by the policy" -- openspec/schemas/superspec` prints nothing (exit status 1 is expected);
  - `grep -c "Retry a failed round once" openspec/schemas/superspec/rules/review.md` prints `1`;
  - `grep -q "## Review rule" openspec/schemas/superspec/rules/review.md` passes;
  - `openspec schema validate superspec` passes.
- [x] 1.5 Owner gate: show the owner the schema diff and the report, and wait for approval (section 8). The section 7 report block already records the report's hash; if the report changes after it, show it again and rerun that block. Then run the section 8 block, which records the schema folder and the report as one change.

## 2. Add the unavailable-reviewer row (test first)

- [x] 2.1 In `tests/integrations/superspec-setup/reminder.test.mts`, test "policy template has the required rows": change the row count from 15 to 16 (message "the sixteen decision rows, plus a header and separator"); add the phrases `'a child that cannot start counts as failing'` and `"whose reviewer is already on the session's own model"` and `'is an Ask under this policy'`, `'or that fix makes a stray write'`, `'Review rule'` to the required-phrases list; and assert that the row containing `a child that cannot start counts as failing` comes right after the row starting `| A procedural question from a framework skill` and before the first row starting `| In a conductor run`. Run `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/superspec-setup/reminder.test.mts` and confirm this test fails.
- [x] 2.2 In `skills/superspec-setup/references/decision-policy.md`, insert this line right after the row starting `| A procedural question from a framework skill` and before the first row starting `| In a conductor run`:
  `| A review round or the writable fix after the cap fails, or that fix makes a stray write, while its reviewer is not on the session's own model (a child that cannot start counts as failing) | Follow the schema's "Review rule"; it decides the retry, the fallback and the listing. Every stop of that rule that waits for the owner, a stray write and the writable fix's "stop as on a stray write" included, is an Ask under this policy. This row does not cover a round or fix whose reviewer is already on the session's own model: follow the schema's rule there too, its stops being Asks the same way |`
- [x] 2.3 Insert the same line, byte for byte, at the same place in `openspec/decision-policy.md`.
- [x] 2.4 Check: `diff openspec/decision-policy.md skills/superspec-setup/references/decision-policy.md` prints nothing; `git diff` shows one added line per policy file and no other change to them; `| No row fits | Ask |` is still the last row of both; `grep -c '^| In a conductor run' skills/superspec-setup/references/decision-policy.md` prints `5`; the same command now passes the test from 2.1.
- [x] 2.5 Record the test and the two policy files as one change with a Conventional Commits message (for example `docs(superspec-setup): point the unavailable-reviewer case to the schema rule`).

## 3. Checks

- [ ] 3.1 `openspec validate decision-policy-unavailable-reviewer --strict` and `openspec validate --all` pass. `--all --strict` already fails on `spec/board-onboarding` before this change; report it in the PR as an unrelated failing check.
- [ ] 3.2 `node scripts/skills.mts validate` and `claude plugin validate .` pass.
- [ ] 3.3 `pnpm install --frozen-lockfile` then `pnpm run check` pass.

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
