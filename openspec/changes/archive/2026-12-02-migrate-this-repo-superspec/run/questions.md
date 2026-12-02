# Questions and answers

Asked in the session on 2026-12-02 during migrate's "Find Superspec rules", one at a time, with the AskUserQuestion
tool. The question is quoted as asked; the answer is the option the owner picked, verbatim.

## Q1 – `.agents/hooked-rules/repo-superspec-finalize.md`

- **Rule:** body lines 7–9: "After the last apply task, run `openspec-verify-change`, then the finalize artifact
  (`openspec instructions finalize --change <name>`), in the same turn. Stop only when verify fails or the user said to
  stop."
- **Kind:** `duplicate` (v6 `schema.yaml`: apply step 4 "PASS or PASS_WITH_WARNINGS → go on to the `finalize`
  artifact"; verify "PASS → go on to the `finalize` artifact"; each step's "go on to the next one: do not offer it or
  ask whether to").
- **Options:** Delete it (Recommended: the reminder fires at the same skills and stop; pointer regenerated, test and
  delta follow) · Keep as a pointer (front matter kept, body cut to a pointer; both it and the reminder fire at the
  stop) · Keep unchanged (single-source criterion "not done" for this rule).
- **Owner's answer:** "Keep as a pointer"

## Q2 – `openspec/specs/openspec-stop-reminder/spec.md:153`

- **Rule:** "The stop line SHALL tell the agent to run verify if it has not run, then finalize".
- **Kind:** `duplicate` in wording (v6 `schema.yaml` states verify-then-finalize), but it specifies text hard-coded in
  the shipped hooked-rules tool (`src/hooked-rules/lib/deliver.mts:58`, pinned by
  `tests/integrations/hooked-rules/worktree.test.mts:24`).
- **Options:** Stays: tool text (Recommended: not a Superspec rule; finding and proposed tool task; listed under
  "differs from this task") · It's a rule: not done (single-source criterion "not done" for it) · Fix the tool in this
  PR (tool change, tool.json bump, harness:update; beyond the budget).
- **Owner's answer:** "Stays: tool text (Recommended)"

## Q3 – B-archive-in-pr (no file in this repository states it)

- **Rule:** "sync and archive land in the same pull request before merge, not in a follow-up" (owner preference).
- **Kind:** `placement`. v6 finalize step 6 archives ("pending delta specs: Sync now") and commits
  `docs(openspec): archive <change-name>` on the feature branch before step 7 opens the draft PR.
- **Options:** Schema already holds it (Recommended: no new text; home is `schema.yaml` finalize steps 6–7) · Add a
  policy row (duplicates finalize step 6) · Add to config.yaml (duplicates the schema).
- **Owner's answer:** "Schema already holds it (Recommended)"

## Q4 – reminder template `skills/superspec-setup/references/superspec-reminder.md:12`

- **Rule:** "Never offer the next step; ask or stop only where the policy says to."
- **Kind:** `duplicate` and a "what" line in a hooked rule (v6 `schema.yaml` "go on to the next one: do not offer it or
  ask whether to", and the policy).
- **Options:** Drop the line (Recommended: fix the template and `reminder.test.mts` before migrating) · Keep it,
  finding (criterion "not done" for the reminder, follow-up RFC finding).
- **Owner's answer:** "Drop the line (Recommended)"

## Owner's confirmation (before the migration commit)

- **Question:** "Are the 4 migration questions and your answers recorded as you gave them? Q1 finalize rule: "Keep as a
  pointer". Q2 stop-reminder spec line 153: "Stays: tool text (Recommended)". Q3 archive in the PR: "Schema already
  holds it (Recommended)". Q4 reminder line: "Drop the line (Recommended)"."
- **Owner's answer:** "Yes, recorded as given"
- **Commit approval:** "Approve the commit"
