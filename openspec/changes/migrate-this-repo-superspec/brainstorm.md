## Design Summary

Migrate this repository's own unstamped Superspec copy (`openspec/schemas/superspec/`, upstream v4, tree `9dec85e`,
equal to fork commit `e1c8f41`) onto the fork's `main` with `superspec-setup` migrate, on this branch, with the owner
answering the run's questions in the session. The migration is one revertible commit. The change folder keeps the
evidence that every item of the issue's lists V (copy vs fork differences), F (Superspec rules outside the copy),
B (behaviors this repository relies on) and W (checkout, worktree and integration-branch steps) has a place, and that
each rule ends in one file. Fixes to `superspec-setup` that the run proves are made in this pull request, before the
final migration commit.

Input: issue [#113](https://github.com/raidenyn/agentic-development-skills/issues/113). Prerequisite #112 is closed
by #118 (migrate mode); `origin/main` is `1a2eae44`, the commit the issue measured.

Approved by the owner on 2026-12-02 (short design, "Approve").

## Alternatives Considered

### Alternative A: Run the real migrate mode on this branch (chosen)
- **Approach**: run `references/migrate.md` block by block on this branch; on a skill bug, leave by migrate's exit for that
  point, fix `superspec-setup` and start again at prepare; the final run makes the migration commit.
- **Pros**: proves the skill on a real repository, which is the milestone's test; undo makes reruns cheap.
- **Cons**: the owner must be present for every rerun that reaches the questions.
- **Why chosen**: it is what the acceptance criteria prove.

### Alternative B: Rehearse in a scratch clone first
- **Approach**: clone this repository elsewhere, run migrate there until clean, then once here.
- **Pros**: keeps this branch free of failed attempts.
- **Cons**: duplicates the owner's answers; the undo block already restores the branch.
- **Why not chosen**: no gain over A.

### Alternative C: Migrate by hand
- **Approach**: copy the fork folder and edit the rules directly.
- **Pros**: fastest.
- **Cons**: proves nothing about `superspec-setup`; no recorded run.
- **Why not chosen**: defeats the task.

## Agreed Approach

Alternative A. Commit order: (1) validator output on `main` before the migration; (2) one commit per `superspec-setup`
fix with its evidence; (3) the single migration commit made with the fixed skill; (4) the evidence, the delta specs and
the rows/trace/single-source checks after it.

## Key Decisions

- Evidence lives in `openspec/changes/migrate-this-repo-superspec/run/`: `validators-before.md`,
  `validators-after.md`, `plan.txt`, `dropped.diff`, `questions.md`, `rows-check.md`, `single-source.md`, `trace.md`,
  `findings.md`. The migration report itself stays where migrate writes it,
  `openspec/superspec-updates/<YYYY-MM-DD>-<fork7>.md`. (Agent's call; open choice in the issue.)
- Single-source check: for each Superspec rule, a fixed-string `git grep` of its distinctive sentence over the repository
  (excluding `openspec/changes` and `skills/superspec-setup`), hits classified by list F, schema copy, policy and
  reminder, other hits listed and not counted; the output is recorded. (Agent's call.)
- Trace layout: one table row per B item: behavior, its one home, what reaches it (`openspec instructions` output,
  reminder, hooked rule or policy row), and the trigger check. (Agent's call.)
- Placements of `repo-superspec-finalize.md`, its stop predicate and B-archive-in-pr are decided by the owner in the
  run, not here.
- Guard: before the migration commit, this change and `publish-skills-releases` must still validate and resolve on v6;
  if not, stop and ask the owner.

## Decided without you

- Evidence file names and layout in `run/`, and the report staying at migrate's path (open choice in #113).
- Single-source check: repository-wide `git grep` of each rule's distinctive sentence, excluding `openspec/changes` and
  `skills/superspec-setup`, other hits listed and not counted (open choice in #113).
- Trace layout: one row per B item with home, deliverer and trigger check (open choice in #113).
- Executor: in-session `superpowers:executing-plans` instead of the schema's subagent path, because the owner answers
  the migration's questions live.
- The owner's confirmation of the recorded questions is taken in the session before the migration commit and quoted in
  the PR, not given as an act on the PR (v6's ready gate cannot hold for it).
- In the run: the four W steps recorded as `taken from the fork` without a question, since none contradicted a rule
  of this repository (migrate asks only for rules).
- In the run: the wording of `repo-superspec-finalize.md`'s pointer and body after Q1 "Keep as a pointer"; the
  `pointer` value changed with the body, while `skills` and `stops` stayed, so it fires at the same moments.
- In the run: the report's change text for the eight `replaced` schema files reused the M1 report's wording (same fork
  commit `1469308`).

## Open Questions

- None left: the owner answered Q1 to Q4 in the run (`run/questions.md`); no W step contradicted v6.
