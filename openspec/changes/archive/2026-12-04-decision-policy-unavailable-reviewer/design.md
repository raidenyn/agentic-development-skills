## Context

- `openspec/schemas/superspec/` is stamped at fork commit `d8c3247` (`.superspec-source.yaml`) and has no local edits
  since that install. Its "Separate review" paragraphs and `INTEGRATION.md` say "decide by the policy" when the host
  cannot start a reviewer child.
- The fork's `main` is `749ba1c`. It carries PR #5 (a failed round is retried once, then the review runs on the
  session's own model, the switch is listed, and a reviewer already on that model that fails stops and asks),
  PR #6 (the writable fix is contained, and a stray write or a fix that fails for good stops the step) and PR #7
  (the review rule moves to `rules/review.md`, `schema.yaml` delegates to it, and `rules/question-boundary.md`,
  `rules/stop-check.md` and `templates/brainstorm.md`'s Review mode are added). None contains "decide by the policy"
  any more.
- `openspec/decision-policy.md` and `skills/superspec-setup/references/decision-policy.md` are identical. The
  `unattended-run-setup` spec requires the policy to hold every template line and allows extra lines only as the
  repository's own; the `superspec-onboarding` spec says the template SHALL NOT restate a schema step.
- `superspec-setup` update mode (`skills/superspec-setup/references/update.md`) is the only allowed way to change a
  stamped copy. It needs a clean `openspec/schemas/superspec/`, does a three-way merge (base = stamp commit, theirs =
  fork `main`), writes a report to `openspec/superspec-updates/<date>-<short sha>.md`, rewrites the stamp and makes
  one commit. It has owner gates: section 3 (Resolve) waits for the owner on every clash or `contradiction`,
  section 4 (Consistency check) asks about every finding, and section 8 (Review and commit) waits for the owner's
  approval before the commit block.

## Goals / Non-Goals

**Goals:**
- The schema copy has the fork's Review rule in `rules/review.md`, including the unavailable-reviewer rule.
- A policy reader who meets a failed or unstartable reviewer finds a row that sends them to the schema's Review rule instead of
  "No row fits → Ask".
- The row never covers a reviewer already on the session's own model, where the schema stops and asks.
- Template and this repository's policy stay line-for-line equal.

**Non-Goals:**
- Changing the fork, the retry count, the fallback or the listing format.
- Changing `task-run`, `project-conductor` or any shipped tool.
- Updating policy files in other repositories (they get the row when they next onboard, or by hand).

## Decisions

1. **Schema first, then the row.** The row points to a rule; landing it on the `d8c3247` copy would point to a rule
   that copy does not have, and its "decide by the policy" sentence would read the row as the decision. Alternative
   (row first, update later) rejected for that reason.
2. **Update through `superspec-setup` update mode at `749ba1c`.** The `unattended-run-setup` spec allows no other way.
   Update mode installs the fork's `main` as a whole, so PRs #5, #6 and #7 come along; that is listed in the PR. If
   the fork's `main` is no longer `749ba1c` when the update runs, stop and ask before the merge block: unreviewed fork
   commits are not installed by this change. Expected merge result: `from-fork` for `INTEGRATION.md`, `README.md`,
   `schema.yaml`, `rules/question-boundary.md`, `rules/review.md`, `rules/stop-check.md` and
   `templates/brainstorm.md`; `unchanged` for the other 8 templates. The report has one "taken from the fork" row per
   changed file. Any other status means the precondition broke: stop and report it.
   **`main` check.** The prepare block takes whatever `origin/main` is. After prepare, compare its `theirs:` line
   with `749ba1c482da108572b6cc341ab8a36570e4eaf4`; if they differ, delete `$work` and stop before the merge block.
   **Owner gates.** Every update-mode owner stop is the owner's decision, never a procedural one, and the plan
   carries each as an explicit gate: a section 3 clash, a section 4 finding, a section 6 failed check or
   `unapproved change`, the section 8 approval, and the "`main` moved" stop. Outside a conductor run they are asked in
   the session; in a conductor run, in the task's T3 thread by the policy's "Start section or a gate in the plan" row.
3. **One pointer row, not a restatement.** Exact text:

   `| A review round or the writable fix after the cap fails, or that fix makes a stray write, while its reviewer is not on the session's own model (a child that cannot start counts as failing) | Follow the schema's "Review rule"; it decides the retry, the fallback and the listing. Every stop of that rule that waits for the owner, a stray write and the writable fix's "stop as on a stray write" included, is an Ask under this policy. This row does not cover a round or fix whose reviewer is already on the session's own model: follow the schema's rule there too, its stops being Asks the same way |`

   Restating the retry and fallback was rejected: two homes for one rule drift, and the template must not restate a
   schema step. The row names the `## Review rule` section of `rules/review.md`, where the fork moved the rule at
   `749ba1c`. The parenthetical keeps "cannot start" from reading as a separate case without a retry. The closing
   clause keeps a reviewer on the session's own model on the schema's rule, so a reader does not ask on its first
   failure, before the retry the schema still requires. The row makes every stop of the rule that waits for the
   owner an Ask under the policy, for both cases: the stop-and-ask of a reviewer on the session's own model, the
   writable fix's "stop as on a stray write" after it fails for good, and a stray write itself. The schema's "whatever
   the policy says, undo nothing, retry nothing" still holds; the Ask only routes the question. The schema
   still clears a stray-write stop only when the owner has appended `, cleared` to its `Stopped:` line in
   `brainstorm.md`; in a conductor run the Ask tells the owner to do that, so in a conductor run the "a row's action is Ask" row applies: the question goes to the task's T3 thread,
   the issue carries `blocked`, and the run frees its slot. `task-run` routes only policy Asks and plan gates that
   way, not schema stops, so without this the stop would skip that handling.
4. **Placement:** after "A procedural question from a framework skill…" and before the first "In a conductor run"
   row. The case happens in and out of conductor runs, so it does not belong among the conductor rows, and it is more
   specific than "No row fits".
5. **Template and repository together.** The same line goes into
   `skills/superspec-setup/references/decision-policy.md` and `openspec/decision-policy.md`, keeping them equal.
   Repository-only was rejected because the case comes from the fork schema that every template user installs.
   `tests/integrations/superspec-setup/reminder.test.mts` counts the template's rows (15 today), so it changes first:
   16 rows, the new row's phrases, and its place between the procedural-question row and the conductor rows.
6. **Spec housekeeping:** the `superspec-onboarding` "conductor run rows" requirement is aligned with the template it
   describes: its text gains the "task's Start section or a gate in the plan" row, and its scenario counts five rows
   instead of four. The `unattended-run-setup` scenario now reads the Review rule in `rules/review.md` instead of the
   "Separate review" paragraphs in `schema.yaml`. The template already has five conductor rows, so no file outside
   `openspec/specs/` changes for that part.
7. **No version bump.** `skills/superspec-setup/references/` is a reference, not a tool under `src/`, so no
   `tool.json` bump or `harness:update` applies.

## Risks / Trade-offs

- [The fork's `main` moves before apply] → Decision 2: stop and ask instead of installing it.
- [PR #6 adds stops that halt a later planning run in this repository on a stray write] → Intended fork behaviour;
  listed in the PR so reviewers see it.
- [PR #7 moves the review rule to `rules/review.md` and rewrites `schema.yaml`] → The policy row points to the
  "Review rule" by name, and the update report lists the new rule files; the specs read the rule file, not the old
  `schema.yaml` paragraphs.
- [A reader takes the row as covering the fallback reviewer] → The row names the session's-own-model case as not
  covered; the fallback runs on the session's own model, so it is excluded.
- [Other repositories keep the gap until they re-onboard] → Accepted; out of scope.

## Migration Plan

Merge applies it. Before merge, roll back by reverting the policy change and the update-mode change (update mode
makes one revertible change; see its Undo section). Pull requests are squash-merged, so after merge roll back by
reverting the squashed change.

## Open Questions

None.
