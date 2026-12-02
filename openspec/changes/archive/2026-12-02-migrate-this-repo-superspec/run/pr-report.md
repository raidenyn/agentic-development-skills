## Owner's confirmation

Asked in the session before the migration commit, recorded in
[`run/questions.md`](openspec/changes/archive/2026-12-02-migrate-this-repo-superspec/run/questions.md):

> Are the 4 migration questions and your answers recorded as you gave them? … — **"Yes, recorded as given"**
> (commit approval: **"Approve the commit"**)

Answers: Q1 `repo-superspec-finalize.md` "Keep as a pointer" · Q2 `openspec-stop-reminder/spec.md:153` "Stays: tool
text (Recommended)" · Q3 B-archive-in-pr "Schema already holds it (Recommended)" · Q4 reminder template line "Drop the
line (Recommended)".

## Acceptance criteria

Evidence paths are under `openspec/changes/archive/2026-12-02-migrate-this-repo-superspec/run/`.

- [x] **Base `e1c8f41`.** The report `openspec/superspec-updates/2026-12-02-1469308.md` says `Exact match:
  e1c8f417ee3601208416d988ba3b37d83ddb63f2` (exact tree match, tree `9dec85e`).
- [x] **A row for every V and F item.** `rows-check.md` maps each of V-schema … V-stamp and every list F file to its
  report row with kind, destination and answer; none missing or "later".
- [x] **A row for every W item.** `schema.yaml (W-main-checkout)`, `(W-pull)`, `(W-worktree-cleanup)`,
  `(W-merge-locally)`: each `taken from the fork`, placed in the v6 schema copy; none contradicted a rule here.
- [x] **Single source.** `single-source.md`: each rule's sentence in one counted file. The stop line paraphrase at
  `openspec-stop-reminder/spec.md:153` stays by the owner's explicit ruling (Q2); see "Differs from this task".
- [x] **Hooked rules point only.** `repo-superspec-finalize.md` now says "After the last apply task, and at a turn end
  before `finalize.md` exists, run `openspec instructions apply --change <name>` and follow it."; the reminder's three
  lines each name a place (fix `7d6b030b`).
- [x] **List B traced.** `trace.md`: each of B-finalize-continuation, B-finalize-stop, B-repo-rules-at-steps,
  B-push-verified, B-archive-in-pr, B-session-checkout with its home, the instruction output, rule or policy that
  reaches it, and the trigger check (front matter and the named integration tests).
- [x] **Validators.** `validators-before.md` (on `b50dd792`, equal to `main` outside the change folder) and
  `validators-after.md` (on the migration commit): `openspec schema validate superspec`, `openspec validate --all`,
  hooked-rules `check` and `pointers --check` all exit 0.
- [x] **One revertible commit with the stamp.** `b1ddea85 chore: migrate the Superspec schema to 1469308` (14 files);
  the stamp's `commit` is `1469308f193bc406487da8403900051df0960652`, equal to the report's `Fork commit`;
  `git revert --no-commit` of it gives schema tree `9dec85e` (`validators-after.md`).
- [x] **Owner confirms the questions and answers.** Given in the session before the commit, quoted above.
- [x] **Skill fixes with evidence, migration made with the fixed skill.** `findings.md` F1 → `7d6b030b`; the final
  attempt ran the skill from this worktree after that commit.
- [x] **Standard checks.** `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check` pass.

## Contracts and areas changed

- Contracts consumed, none changed: Schema source (frozen), Ship flow (provisional), Single source (provisional; the
  verdict in `findings.md` is that it can leave "provisional").
- `openspec/schemas/superspec/` (fork `main` `1469308`, stamp), `openspec/decision-policy.md`,
  `openspec/superspec-updates/`, `.agents/hooked-rules/` (finalize rule now a pointer, reminder added), `AGENTS.md`
  pointer block.
- `skills/superspec-setup/references/superspec-reminder.md` and its test: the reminder only points.
- Specs: new `superspec-migration-proof`; `hooked-rules-delivery` "This repository delivers hooked rules" names both
  rules at the stop.

## Differs from this task

- **Owner's confirmation recorded by quotation.** It was given in the session before the migration commit and is
  quoted here, not given as an act on this PR: v6's ready gate cannot hold the PR for it.
- **The finalize rule stays as a pointer** (Q1), against migrate's recommendation to delete it. Both it and the
  reminder fire at the stop; neither restates the step.
- **`openspec-stop-reminder/spec.md:153` stays** as the shipped tool's fixed text (Q2); the tool change is proposed
  below.
- **The reminder template changed for every repository** (F1): onboard and migrate now install a reminder without
  "Never offer the next step".
- **Rows for W and B-archive-in-pr** were added to the report by hand with migrate's kinds (F3).
- **Executor:** in-session `superpowers:executing-plans` instead of the schema's subagent path, because the owner
  answered live.
- Assumptions held: the change stayed readable on v6 (Migrated in place), no behavior of list B was replaced, and the
  reminder followed the harness branch with `pointers` regenerated (Harness delivery).

## Effects on later tasks

- **#51 (`veles-android`)** has no prior proof run on its own setup: its custom rule runtime (migrate step 4's
  "own rule runtime" branch and the `repo-superspec-reminder.md` name), its 40-line `AGENTS.md` cap and its
  9,000-byte trigger budget were not exercised here. It gets the fixed reminder (F1). This run's question set is a
  template for its own lists, which need W and B rows added by hand as here (F3).
- **#37 (`line-mcp`)**: same procedure and the fixed reminder; nothing here was specific to it.

## Proposed tasks

- **Hooked-rules stop line points instead of restating** (F2): change `src/hooked-rules/lib/deliver.mts:58` to point to
  `openspec instructions apply --change <name>`, with `openspec-stop-reminder` spec line 153, the pinned tests, a
  `tool.json` bump and `harness:update`.
