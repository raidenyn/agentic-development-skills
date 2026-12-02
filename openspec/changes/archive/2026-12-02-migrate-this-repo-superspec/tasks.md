## 1. Baseline on main

- [x] 1.1 Record `openspec schema validate superspec`, `openspec validate --all`, `node .agents/harness/hooked-rules/cli.mjs check` and `node .agents/harness/hooked-rules/cli.mjs pointers --check` on the tree equal to `main` (`1a2eae44`) in `run/validators-before.md`; commit.
- [x] 1.2 Confirm `git rev-parse HEAD:openspec/schemas/superspec` is `9dec85e` and note the fork `main` commit at prepare.

## 2. Run migrate and fix what it proves

- [x] 2.1 Run `references/migrate.md` prepare and plan; copy `$work/plan` and `$work/dropped.diff` into the evidence drafts folder `<git dir>/superspec-migrate-evidence/` (nothing in the working tree changes until the commit block, and these boxes are ticked only after it); check `$work/exact-match` is `e1c8f41` and the plan's files against list V (add any extra file as a row).
- [x] 2.2 Find Superspec rules over list F; put each rule, its kind and recommendation to the owner, one at a time, including each W step that contradicts v6, where B-archive-in-pr goes, and the two workflow specs (`hooked-rules-delivery`, and `openspec-stop-reminder` whose `:153` stop line restates verify-then-finalize; its text is hard-coded in `src/hooked-rules/lib/deliver.mts:58`: recommend "stays" plus a finding and proposed task); record questions and answers word for word in the drafts folder's `questions.md`.
- [x] 2.3 On any skill bug: record it in the drafts folder's `findings.md`, leave by migrate's exit for that point (before apply: delete `$work`; after apply: record then undo; else the manual restore), fix `skills/superspec-setup/` (with a test where one covers it) and commit the fix with `run/findings.md`, and restart at 2.1, reusing recorded answers whose rule did not change.
- [x] 2.4 Apply, carry out the answers (schema edits, rule rewrites or deletions, policy, reminder via the harness branch, `pointers` regenerated, `delivery.test.mts` and other pinning checks updated), list `$work/extra`, record.
- [x] 2.5 Guard: `openspec status --change migrate-this-repo-superspec`, `openspec validate`/`show publish-skills-releases` (never `status --change` on it, which adds it to the stop set) and `openspec validate --all` on the migrated tree; check the installed reminder says only when and where and does not restate the schema (known: its "Never offer the next step…" line), fixing the template and `reminder.test.mts` under 2.3 if not; if either breaks, stop and ask the owner.
- [x] 2.6 Run migrate's checks and `pnpm run check`; write the report with a row, and one of migrate's kinds, for every V, F and W item (V-stamp, non-rule F items `kept`, W steps `taken from the fork` or `contradiction`, B-archive-in-pr `placement`; "rules found" counts rule rows only) and B-archive-in-pr, checked against the lists before the report block; show the owner the diff and the recorded questions, append their confirmation verbatim to `questions.md`; on approval run the commit block (one commit).

## 3. Evidence

- [x] 3.0 Copy the drafts into `run/` and tick the finished boxes.
- [x] 3.1 Write `run/rows-check.md`: each V, F and W item → its report row, kind, destination and answer.
- [x] 3.2 Write `run/single-source.md`: each rule's distinctive-sentence `git grep` over the repository (excluding `openspec/changes` and the skill's shipped templates in `skills/superspec-setup`), hits classified by list F, schema copy, policy and reminder, other hits (tests, fixtures) listed as not counted; deleted F files marked absent.
- [x] 3.3 Write `run/trace.md`: each B item → home, what reaches it, and its trigger check (rule front matter against the step, or the integration test); on the migrated tree, quote `openspec instructions apply` and `verify` for B-finalize-continuation and `openspec instructions finalize` for B-archive-in-pr.
- [x] 3.4 Record the four validators on the migrated tree in `run/validators-after.md`, and `git show --stat` of the migration commit with the stamp.
- [x] 3.5 Add the run's policy-listed calls to `brainstorm.md` `## Decided without you`; record the skill path and commit used for the final attempt in `run/findings.md`. Name the stop rule file the report placed in the `hooked-rules-delivery` delta.

## 4. Verify and ship

- [x] 4.1 `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check`, `openspec validate --all` pass.
- [x] 4.2 Walk every acceptance criterion of #113 against the evidence; mark any unmet one "not done" with the reason; record the Single source verdict (leaves provisional, or a follow-up RFC finding) and the Lost customization check in `run/findings.md`.
- [x] 4.3 Draft the issue's PR report sections in `run/pr-report.md` (the owner's confirmation quoted from `run/questions.md`, noted under "differs" as recorded by quotation, criteria with evidence, contracts and areas changed, differences, effects on #51 and #37, proposed tasks).

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
