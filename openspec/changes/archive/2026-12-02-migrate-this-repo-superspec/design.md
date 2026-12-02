## Context

This repository runs its own OpenSpec workflow on an unstamped Superspec copy: upstream v4, tree `9dec85e`, equal byte
for byte to fork commit `e1c8f41`, so it holds no local edit. Superspec rules also live outside the copy:
`.agents/hooked-rules/repo-superspec-finalize.md` (after apply, verify then finalize), its pointer line in `AGENTS.md`,
the `superspec-finalize-pending` stop in `.agents/harness.json`, and specs that name them
(`hooked-rules-delivery`, `openspec-stop-reminder`). The integration test
`tests/integrations/hooked-rules/delivery.test.mts` pins `repo-superspec-finalize.md` by name, front matter included.

`superspec-setup` gained a migrate mode in #118 (`skills/superspec-setup/references/migrate.md`). It prepares in
`<git dir>/superspec-migrate` (`git rev-parse --absolute-git-dir`; in this worktree that is under `.git/worktrees/<name>/`), plans, asks the owner about each rule, applies the fork's `main`, records, checks, writes the
report under `openspec/superspec-updates/`, commits once, and can undo. The owner decided on 2026-12-02 that this
repository is the milestone's test case.

## Goals / Non-Goals

**Goals:**
- This repository on the fork's `main` schema with an install stamp, `openspec/decision-policy.md` and the reminder,
  in one revertible commit.
- A report row for every item of lists V, F and W; a trace for every item of list B; each Superspec rule's text in
  one file.
- The validators pass before and after, with both outputs recorded.
- Every `superspec-setup` fix the run proves, with its evidence, made before the final migration commit.

**Non-Goals:**
- Migrating `veles-android` or `line-mcp` (#51, #37).
- A live change run on the migrated workflow beyond this change.
- Changing the fork or the RFC's contracts; a problem there becomes a finding.
- Unproven `superspec-setup` fixes; they become proposed tasks.

## Decisions

- **D1 Real run, rerun by the right exit.** Each attempt runs `migrate.md` from prepare. A skill bug stops the
  attempt: record the evidence, leave by the exit migrate gives for that point (before `apply`: delete `$work`; after
  `apply`: `record`, then `undo`; when `record` cannot pass: the manual restore under Apply's "Stop if"), fix the skill
  in its own commit together with its finding (with a test where the skill has one), and start again. Rejected: a rehearsal clone (no gain over undo), a hand migration (proves nothing).
- **D2 Commit order.** `validators-before.md` first (on the tree equal to `main`), then skill fixes, then the migration
  commit, then evidence and delta specs. The migration commit holds only what the commit block stages, so `git revert`
  of it restores v4.
- **D3 Rules that point.** A Superspec hooked rule left in place keeps its front matter and says only when to look again
  and where. When the reminder (`.agents/hooked-rules/superspec-reminder.md`) fires at a superset of a rule's moments,
  migrate's recommendation is to delete the rule; the owner decides. A check that pins a moved or deleted rule file
  (the delivery integration test) is updated in the same commit, and listed in `$work/extra`.
- **D4 Repository rules stay `kept`.** `repo-commit-types.md`, `repo-function-size.md`, `repo-search-first.md` and
  `repo-push-verified.md` fire at Superspec steps but are not Superspec rules: report rows of kind `kept`, files
  unchanged. Their triggers are checked in the trace.
- **D5 W steps.** Each W item gets a report row: the schema copy (v6 replaces the step), a named environment script, or
  the owner's answer where it contradicts v6 (v6 uses the session checkout, removes no worktree or branch, and never
  updates the local integration branch).
- **D6a Drafts outside the tree while migrate runs.** `record` refuses any changed path outside the schema folder,
  the report and `$work/extra`, and listing evidence in `extra` would put it into the migration commit. So between
  prepare and the commit block, nothing in the working tree changes except what migrate writes: evidence drafts live
  in `<git dir>/superspec-migrate-evidence/` (outside `$work`, which undo removes), and `tasks.md` is not ticked. They
  are copied into `run/` after the migration commit. A skill fix is the exception: it happens only after leaving the
  attempt, with a clean tree, and commits the finding with it.
- **D6 Evidence layout.** `run/` holds `validators-before.md`, `validators-after.md`, `plan.txt`, `dropped.diff`,
  `questions.md` (the owner's words), `rows-check.md` (V/F/W item → report row), `single-source.md`, `trace.md`,
  `findings.md`. The report stays at the path migrate writes.
- **D7 Single-source check.** For each Superspec rule, `git grep -nF` its distinctive sentence over the repository
  (excluding `openspec/changes` and `skills/superspec-setup`, whose shipped templates are the installed policy's and
  reminder's source), classifying hits by list F, the schema copy, the policy and the reminder (other hits, such as tests asserting the
  reminder's text, are listed and not counted); exactly one hit, or two where one is an override of an OpenSpec or Superpowers skill
  in the schema step that runs it.

## Risks / Trade-offs

- [In-flight changes unreadable on v6: this change and `publish-skills-releases` were opened on v4] → before the
  migration commit, run `openspec status` and `openspec validate` on both; if either breaks, stop and ask the owner.
- [The delivery integration test or the `stops` check fails after a rule is deleted] → update the test and the
  `hooked-rules-delivery` delta in the same commit; run `pnpm run check` before committing.
- [`pointers --check` fails after the reminder is added] → regenerate with
  `node .agents/harness/hooked-rules/cli.mjs pointers` as the harness branch says.
- [A rerun needs the owner again] → record answers in `run/questions.md` as given, and reuse them on a rerun unless the
  rule's text changed.
- [Work exceeds about 300 changed lines of skill fixes] → stop and split per the issue's "If it does not fit".

## Migration Plan

Run migrate on the branch; review the diff with the owner; commit; push after verify passes. Rollback:
`git revert --no-commit <migration commit>` and a commit titled `revert: …` (the hook rejects git's default
`Revert "…"` title) restores the v4 copy and the old rule files.

Finishing: after the last task this change runs on v6, so its `apply`, `verify` and `finalize` instructions finish it;
apply runs only its receipt and verify steps (never rerunning the plan). Finalize opens the draft PR. The owner confirms the
recorded questions and answers in the session before the migration commit (appended verbatim to `run/questions.md`),
and the PR body quotes that confirmation outside the orientation markers; v6's ready gate holds nothing for it. The
PR's "differs from this task" section says the confirmation is recorded in the PR by quotation, not by the owner's own
act on the PR.

## Open Questions

- The owner's answers for each rule and contradicting W step (asked in the run).
