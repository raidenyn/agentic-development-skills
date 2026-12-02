# Migrate this repository's Superspec Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task, in
> this session: the owner answers the migration's questions live, so it cannot be handed to fresh subagents. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move this repository from its unstamped Superspec v4 copy onto the fork's `main` with `superspec-setup`
migrate, in one revertible commit, with evidence that every V, F, W and B item has a single place.

**Architecture:** Run `skills/superspec-setup/references/migrate.md` block by block on this branch (state in
`<git dir>/superspec-migrate`). A skill bug stops the attempt: record it, leave by migrate's exit for that point, fix, rerun. After the migration commit,
write the evidence files in `run/` and the delta specs.

**Tech Stack:** OpenSpec CLI, `sh` blocks from migrate.md, hooked-rules harness CLI, Node 26 test runner, `pnpm`.

**Spec:** `openspec/changes/migrate-this-repo-superspec/specs/superspec-migration-proof/spec.md`,
`specs/hooked-rules-delivery/spec.md`, `design.md`; input issue #113 (lists V, F, B, W are defined there).

## Global Constraints

- Base: `e1c8f41` (copy tree `9dec85e`); `main` measured at `1a2eae44`.
- Run the skill from this worktree, never via the Skill tool (`~/.claude/skills/superspec-setup` links to the main checkout's `main` copy, which lacks this branch's fixes): read `skills/superspec-setup/SKILL.md` and `references/migrate.md` here, and use `<skill>` = `$(git rev-parse --show-toplevel)/skills/superspec-setup`. Record that path and `git log -1 --format=%H -- skills/superspec-setup` for the final attempt in `run/findings.md`, as the proof that the migration commit used the fixed skill.
- `publish-skills-releases` is another in-flight change: never run `openspec status --change publish-skills-releases` (it adds that change to the session's stop set), and answer any finalize-pending stop that names it by saying so; never run its verify or finalize.
- Executor: in-session `superpowers:executing-plans`, not the schema's subagent path, because the owner answers live; listed under `## Decided without you` in `brainstorm.md`.
- The migration is one commit, made by migrate's commit block; `git revert` of it restores v4.
- Superspec hooked rules left after the migration say only when to look again and where, never what.
- Repository rules `repo-commit-types.md`, `repo-function-size.md`, `repo-search-first.md`, `repo-push-verified.md` are `kept`, unchanged.
- Owner's answers recorded word for word; never answer a migrate question on the owner's behalf.
- Skill fixes: only ones the run proves; together at most about 300 changed lines; each committed before the migration commit.
- No new dependencies. Conventional Commits. Before every push: `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check`.
- Between prepare and the commit block the working tree changes only where migrate writes: evidence drafts go to `$ev` = `$(git rev-parse --absolute-git-dir)/superspec-migrate-evidence/` (outside `$work`), and `tasks.md`/`plan.md` are not ticked; `record` refuses any other changed path (migrate.md "Record").
- Leaving an attempt uses migrate's exit for that point: before `apply`, `rm -rf "$work"`; after `apply`, run `record` then `undo`; when `record` cannot pass, the manual restore under Apply's "Stop if".
- After changing a shipped tool: bump `src/<tool>/tool.json` once and run `pnpm run harness:update` (only if a fix touches `src/`).

## Review Focus

- In-flight changes opened on v4 (`publish-skills-releases`, this change) become unreadable on v6 → Task 3 Step 5 guard stops and asks.
- `delivery.test.mts` pins `repo-superspec-finalize.md` → it fails after the rule is deleted unless updated in the same commit (Task 3 Step 3).
- `pointers --check` fails after the reminder is added → regenerate with `node .agents/harness/hooked-rules/cli.mjs pointers` (Task 3 Step 3).
- The plan prints a file list V lacks → it gets a row, never dropped (Task 2 Step 2).
- A path the answers write is already dirty at prepare → migrate's apply precheck stops; commit evidence before prepare (Task 1 Step 3).

---

### Task 1: Baseline on main

**Files:**
- Create: `openspec/changes/migrate-this-repo-superspec/run/validators-before.md`

- [ ] **Step 1:** Confirm `git rev-parse HEAD:openspec/schemas/superspec` prints `9dec85eacf0fa14c351083ecbfe75e514df61570` and `git diff --stat origin/main -- . ':!openspec/changes/migrate-this-repo-superspec'` is empty.
- [ ] **Step 2:** Run the four validators (`openspec schema validate superspec`, `openspec validate --all`, `node .agents/harness/hooked-rules/cli.mjs check`, `node .agents/harness/hooked-rules/cli.mjs pointers --check`); write each command, exit code and output to `run/validators-before.md` with the commit SHA. Expected: all exit 0.
- [ ] **Step 3:** Commit the change folder so far (`docs(openspec): plan migrate-this-repo-superspec`), so the tree is clean before prepare.

### Task 2: Prepare, plan and questions

**Files:**
- Create (drafts in `$ev`, copied to `run/` in Task 4): `plan.txt`, `dropped.diff`, `questions.md`, `findings.md`

**Interfaces:**
- Produces: `$work` = `<git dir>/superspec-migrate` with `plan`, `dropped.diff`, `exact-match`, `theirs-commit`; recorded answers in `run/questions.md` (one section per rule: file and lines, kind, options, recommendation, owner's words).

- [ ] **Step 1:** Run migrate's prepare block. Expected: `source:`, `fork:`, `work:`, `report:` printed, no `stop:`.
- [ ] **Step 2:** Run the plan block; copy `$work/plan` and `$work/dropped.diff` into `$ev/`. Expected: `$work/exact-match` is `e1c8f41…`; each file of list V appears; any extra file is noted for its own row.
- [ ] **Step 3:** Find Superspec rules over list F per migrate's "Find Superspec rules"; classify each (`duplicate`, `contradiction`, `placement`, `kept`). Include W-main-checkout, W-pull, W-worktree-cleanup, W-merge-locally and B-archive-in-pr as items to place. Classify both workflow specs and put them to the owner: `openspec/specs/hooked-rules-delivery/spec.md` (names `repo-superspec-finalize.md`; recommend `placement`, destination this change's delta `specs/hooked-rules-delivery/spec.md`) and `openspec/specs/openspec-stop-reminder/spec.md` (`:153` "The stop line SHALL tell the agent to run verify if it has not run, then finalize" restates B-finalize-continuation as the harness's fixed stop line; the line specifies text hard-coded in the shipped hooked-rules tool, `src/hooked-rules/lib/deliver.mts:58`, pinned by `tests/integrations/hooked-rules/worktree.test.mts:24`, so a spec delta alone cannot change it and a tool change is outside this task's scope and budget; recommend "stays, describes the shipped tool's fixed text" plus a finding and a proposed task to make that line point instead of restate; if the owner rules it a workflow rule that must move, record the single-source criterion "not done" for it with that proposed task, never as an exception).
- [ ] **Step 4:** Ask the owner one rule at a time, with file and lines, kind, options and recommendation; record each answer verbatim in `$ev/questions.md`. Do not write anything for a rule before its answer.
- [ ] **Step 5:** On any block printing `stop:` or behaving against migrate.md, write the finding (step, command, output) to `$ev/findings.md`, leave by migrate's exit for that point (Global Constraints), check `git status --short` is clean, and go to Task 2b.

### Task 2b (repeat as needed): Fix `superspec-setup`

**Files:**
- Modify: `skills/superspec-setup/references/migrate.md` or `skills/superspec-setup/SKILL.md` (as the finding shows)
- Test: `tests/integrations/superspec-setup/migrate.test.mts` or `tests/integrations/superspec-setup/reminder.test.mts`, whichever covers the block

- [ ] **Step 1:** Write or extend a test reproducing the finding; run `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test <that file>` and see it fail.
- [ ] **Step 2:** Make the minimal fix; rerun the test; it passes.
- [ ] **Step 3:** Copy `$ev/findings.md` to `run/findings.md` and commit it with the fix as `fix(superspec-setup): <finding>`, so the fix carries its evidence.
- [ ] **Step 4:** Restart at Task 2 Step 1, reusing recorded answers whose rule text did not change.

### Task 3: Apply, carry out answers, commit

**Files:**
- Modify: `openspec/schemas/superspec/**` (by apply), `.agents/hooked-rules/*` (per answers), `AGENTS.md` (pointer block), `.agents/harness.json` (if answers change the stop), `tests/integrations/hooked-rules/delivery.test.mts:1615-1618` (if `repo-superspec-finalize.md` moves or goes)
- Create: `openspec/decision-policy.md`, `.agents/hooked-rules/superspec-reminder.md`, `openspec/superspec-updates/<YYYY-MM-DD>-<fork7>.md`

- [ ] **Step 1:** Run the apply precheck over the paths the answers will write, then the apply block. Expected: no `stop:`.
- [ ] **Step 2:** Carry out the answers in migrate's order (schema edits, rule rewrites or deletions, policy, reminder via the harness branch, other rule files).
- [ ] **Step 3:** Update pinning checks: in `delivery.test.mts`, the finalize assertions follow the placed rule (for a deleted rule, assert `superspec-reminder.md` loads with `stops: ['superspec-finalize-pending']` and its `skills` include `openspec-apply-change`, `openspec-verify-change`, `openspec-archive-change`); run `node .agents/harness/hooked-rules/cli.mjs pointers`; then `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/hooked-rules/delivery.test.mts` (the `test:integration` script ignores extra paths). Expected: pass.
- [ ] **Step 4:** Write `$work/extra`; run the record block. Expected: manifest written, no `stop:`.
- [ ] **Step 5:** Guard: `openspec status --change migrate-this-repo-superspec`, `openspec validate publish-skills-releases`, `openspec show publish-skills-releases`, `openspec validate --all`. If either change no longer resolves, stop and ask the owner.
- [ ] **Step 6:** Run migrate's checks and `pnpm run check`. Expected: all pass. Then check the installed reminder `.agents/hooked-rules/superspec-reminder.md` (known finding: its last line "Never offer the next step; ask or stop only where the policy says to." says what to do and paraphrases v6's "do not offer it or ask whether to"; M1 installed it unchanged) against "says when to look again and where, never what", and `git grep -nF` each of its sentences against `openspec/schemas/superspec/`, reading for paraphrases too; draft the result into `$ev/single-source.md`. If a sentence states what to do or restates the schema (expected: the line above), record a finding, leave by migrate's exit, fix `skills/superspec-setup/references/superspec-reminder.md` and `tests/integrations/superspec-setup/reminder.test.mts` under Task 2b, and rerun, so the migration commit uses the fixed reminder; if the owner rules that line a contract matter instead, record the criterion "not done" with a follow-up RFC finding.
- [ ] **Step 7:** Draft the report per migrate's "Report" (header, one row per plan entry and rule, the extra paths, the dropped diff). Every row gets one of migrate's kinds. Add a row for V-stamp (`openspec/schemas/superspec/.superspec-source.yaml`, kind `taken from the fork`, change "install stamp written by apply"); W rows are `taken from the fork` with destination `openspec/schemas/superspec/schema.yaml` finalize, or `contradiction` with the owner's answer; non-rule F rows are `kept`, unchanged; B-archive-in-pr is `placement`. "Rules found" counts only rule rows. Add a row for every F item that is not a rule (`openspec/config.yaml`: template only, no `rules` or `operations`; the `AGENTS.md` pointer line; `.agents/harness.json`; the specs `superspec-onboarding`, `superspec-migration`, `superspec-ship-proof`: "stays, not a workflow rule"), one row per W item (W-main-checkout, W-pull, W-worktree-cleanup, W-merge-locally) with its place, one for B-archive-in-pr, and the rows for `hooked-rules-delivery` and `openspec-stop-reminder` specs with the owner's answers. Draft `$ev/rows-check.md` against lists V, F, W now and fix any missing row before running the report block (the report is hash-locked after it).
- [ ] **Step 8:** Show the owner the folder diff, each extra path's diff, the report and `$ev/questions.md`; ask them to confirm that the questions and answers are recorded as they gave them, and append their confirmation verbatim to `$ev/questions.md`. On approval run the commit block. Expected: one commit; `git show --stat HEAD` lists only the folder, the report and the extra paths. If the `repo-commit-types.md` gate denies the block's `git commit` once (rule not yet delivered), nothing was committed: run `git restore --staged -- <dir> <report> <extra paths>` if the block says so, and rerun it; this is not a skill finding.

### Task 4: Evidence and specs

**Files:**
- Create: `run/rows-check.md`, `run/single-source.md`, `run/trace.md`, `run/validators-after.md`
- Modify: `specs/hooked-rules-delivery/spec.md` (if answers differ from it); no `openspec-stop-reminder` delta: `:153` stays (shipped tool text, `src/hooked-rules/lib/deliver.mts:58`), with a finding and a proposed task

- [ ] **Step 0:** Copy every draft from `$ev/` into `run/`, then tick the finished boxes in `tasks.md`.
- [ ] **Step 1:** `rows-check.md` (finalized from the Task 3 Step 7 draft): table `List item | Report row (source file) | Kind | Destination | Owner's answer`, one line each for V-schema … V-stamp (+ extras), every F file, W-main-checkout, W-pull, W-worktree-cleanup, W-merge-locally. Expected: no blank cells except `-` answers.
- [ ] **Step 2:** `single-source.md`: for each Superspec rule, `git grep -nF '<distinctive sentence>' -- . ':!openspec/changes' ':!skills/superspec-setup'` (the skill's shipped templates are the source of the installed policy and reminder, outside the criterion's scope) and its hits, classified by list F file, schema copy, `openspec/decision-policy.md` and the reminder; a deleted F file is listed as "deleted (absent)". Hits in tests, fixtures or other files outside list F, the schema copy, the policy and the reminder are listed as "outside scope, not counted". Expected: one counted file each, or a named skill override in its schema step; record the `openspec-stop-reminder/spec.md:153` and reminder-line paraphrases (a fixed-string search misses them, so check them by reading) and the owner's rulings; `:153` counts as met only by the owner's explicit ruling that it describes shipped tool text and is not a Superspec rule, listed under "differs from this task" in `pr-report.md`, otherwise "not done"; add the reminder's sentences from Task 3 Step 6.
- [ ] **Step 3:** `trace.md`: table `Behavior | Home | Reaches it | Trigger check` for B-finalize-continuation, B-finalize-stop, B-repo-rules-at-steps, B-push-verified, B-archive-in-pr, B-session-checkout; quote `openspec instructions <step> --change migrate-this-repo-superspec` output where it is the deliverer, on the migrated tree: for B-finalize-continuation, `openspec instructions apply` (step 4: after the receipt, verify, then go on to `finalize`) and `openspec instructions verify` (PASS → go on to `finalize`), plus the steps' "go on to the next one: do not offer it or ask whether to" boundary for the same turn; for B-archive-in-pr, `openspec instructions finalize` (archive before the draft PR). These outputs do not depend on the steps having run, so the trace is complete before verify; for hooked behaviors name the front matter entry and the test. Note that `publish-skills-releases` is not in the session change set, because nothing passes `--change publish-skills-releases`; if a stop names it, record which earlier call added it.
- [ ] **Step 4:** `validators-after.md`: the four validators on the migration commit, plus `git show --stat <migration commit>` and the stamp file. Expected: all exit 0; stamp `commit` equals the report's `Fork commit`.
- [ ] **Step 5:** Revert check in a throwaway worktree: `git worktree add --detach <scratchpad>/revert-check <migration commit>`, there `git revert --no-commit HEAD` (a default `Revert "…"` message fails the commit-msg hook), then `git rev-parse "$(git write-tree)":openspec/schemas/superspec` is `9dec85e…`; record in `validators-after.md`; `git worktree remove --force` it.
- [ ] **Step 6:** Add every policy-listed call made during the run to `brainstorm.md` `## Decided without you` (v6 finalize copies that list into the PR body). Align the delta specs with the answers (name the stop rule file the report placed, and the reminder `superspec-reminder.md` if the run installed it); `openspec validate migrate-this-repo-superspec`. Commit `docs(openspec): record the Superspec migration evidence`.

### Task 5: Verify and ship

- [ ] **Step 1:** `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check`, `openspec validate --all`. Expected: all pass.
- [ ] **Step 2:** Walk #113's acceptance criteria against the evidence; mark any unmet one "not done" with the reason. Also write two verdicts into `run/findings.md`: Single source leaves "provisional" (or a finding for a follow-up RFC, with evidence), and risk "Lost customization" checked (copy held no local edit per exact match `e1c8f41`; `dropped.diff` holds only fork changes; every `kept`/`placement` row has a home).
- [ ] **Step 3:** Draft the issue's PR report sections (the owner's confirmation quoted from `run/questions.md`, with a "differs from this task" line that it is recorded in the PR by quotation, criteria with evidence, contracts and areas changed, differences and wrong assumptions, effects on #51 and #37, proposed tasks) in `run/pr-report.md`, and tick the last box.

After the last box (not a task: v6 finalize requires every box ticked): the change now runs on v6. Run only steps 3 and 4 of its `apply:` block (never step 2, which would rerun this plan): write `apply.md` with Worktree and Session checkout = this T3 worktree, Branch and Session branch = `feat/openspec-ff-issue-113`, Range = this change's commits, Iteration 1; then verify. Then follow `openspec instructions finalize --change migrate-this-repo-superspec` (after its archive step, reread `finalize` in `schema.yaml`). When finalize opens the draft PR, write `run/pr-report.md` into the body outside the `<!-- superspec:orientation -->` markers; it quotes the owner's confirmation from `run/questions.md`, which records the criterion "owner confirms" in the PR. No PR-level hold: v6's ready gate cannot be held by a comment, and the confirmation was already given before the migration commit. Links in `run/pr-report.md` use the archived path `openspec/changes/archive/<date>-migrate-this-repo-superspec/`.
