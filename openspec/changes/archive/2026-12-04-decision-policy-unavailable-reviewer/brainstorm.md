## Design Summary

Input: issue [#135](https://github.com/raidenyn/agentic-development-skills/issues/135) ("Decision policy: point the
unavailable-reviewer case to the schema rule"), a follow-up to #133. The issue is detailed enough to serve as the
design input. The owner ran `/openspec-ff-change` on it, so the planning artifacts are written in one pass and the
plan is the review point.

What exists today:

- This repository's schema copy (`openspec/schemas/superspec/`) is stamped at fork commit `d8c3247`. Its "Separate
  review" paragraph still says "when the host cannot start a child agent on that instance, model and effort, decide by
  the policy". `openspec/decision-policy.md` has no row for that case, so "No row fits → Ask" applies.
- The fork `raidenyn/superspec` has since merged three schema changes to `main` (now `749ba1c`):
  - PR #5 (`review-model-unavailable`): a round fails on a non-zero exit, a missing `Verdict:` line or a child that
    cannot start. A failed round is retried once. Then the rest of the review runs on the session's own model, and
    the switch is listed under "Decided without you". When a reviewer already on the session's own model fails a
    round and its retry, the run stops and asks in the task thread. The "decide by the policy" sentence is gone.
  - PR #6 (`contain-opencode-writable-fix`): the writable fix after the cap is contained, and a stray write stops the
    step.
  - PR #7 (`batch-artifact-review`): the review rule moves to the shared `rules/review.md`, the schema gains
    `rules/question-boundary.md` and `rules/stop-check.md`, `schema.yaml` delegates to them, and
    `templates/brainstorm.md` gains the Review mode section. The review rule keeps PR #5/#6's retry, fallback and
    stray-write text.
- The issue's precondition ("once the fork change is merged") holds, so the schema update is in scope. The fork's
  `main` moved from `4b5cccd` to `749ba1c` after planning; the owner chose to retarget to `749ba1c` rather than pin
  the older commit, so the update installs PR #7 too.
- The policy template `skills/superspec-setup/references/decision-policy.md` matches this repository's policy line for
  line. The `unattended-run-setup` spec requires the policy to hold every template line, and allows extra rows only
  as the repository's own.

The change:

1. Update the schema copy from `d8c3247` to fork commit `749ba1c` (the fork's `main` today) through `superspec-setup` update mode. This
   installs PRs #5, #6 and #7, writes the update report in `openspec/superspec-updates/` and rewrites the stamp.
2. Add one row to `openspec/decision-policy.md`, placed before the "In a conductor run" rows (it applies in every
   session) and so before "No row fits". The row covers a review round, or the writable fix after the cap, that fails
   while its reviewer is not on the session's own model, from the first failure on (the retry included); a child that
   cannot start counts as failing, as in the schema. Its action is to follow the schema's "Review rule", with
   no policy decision. The row names the case it leaves out, a round or fix whose reviewer is already on the
   session's own model (the fallback included): the schema's rule applies there too. Every stop of the rule that
   waits for the owner (the stop-and-ask, and the writable fix's "stop as on a stray write") counts as an Ask under
   the policy, in both cases, so a conductor run handles it by the "a row's action is Ask" row (found by the whole-change
   review).
3. Add the same row, worded the same, to the `superspec-setup` template, so a repository onboarded later gets it and
   this repository's policy stays equal to the template plus its own rows.

## Alternatives Considered

### Alternative A: Row in this repository's policy only
- **Approach**: Add the row to `openspec/decision-policy.md` and leave the `superspec-setup` template alone.
- **Pros**: Exactly the issue's wording; touches one file besides the schema update.
- **Cons**: Every other repository on the fork schema has the same gap. The row would sit in this repository as a
  local row although nothing about it is local.
- **Why not chosen**: The case comes from the fork schema, which the template is installed alongside, so the row
  belongs to the template.

### Alternative B: Restate the retry and fallback in the policy row
- **Approach**: The row's action spells out "retry once, then use the session's own model, list the switch".
- **Pros**: A policy reader sees the behaviour without opening the schema.
- **Cons**: Two homes for one rule; they drift as the fork changes the rule. The `superspec-onboarding` spec says the
  template SHALL NOT restate a step the schema holds.
- **Why not chosen**: Conflicts with that requirement. The issue asks for a row that *points to* the rule.

### Alternative C: Add the row before updating the schema
- **Approach**: Land the policy row first; update the schema in a later change.
- **Pros**: Smaller diff.
- **Cons**: The row would point to a rule the repository's schema copy does not have yet, and the old copy says
  "decide by the policy", which the row would answer the wrong way.
- **Why not chosen**: The fork change is merged, so both land together, schema first.

### Alternative D: Pin `4b5cccd`
- **Approach**: Install only the planned commit, using a temporary local mirror so update mode sees `4b5cccd` as `main`.
- **Pros**: Keeps the change to PR #5/#6 and the original plan.
- **Cons**: Needs an exception to update mode's "merge fork main" rule; the copy would be one commit behind main; a
  later update would install PR #7 anyway.
- **Why not chosen**: The owner chose current `main` (`749ba1c`) and accepted the larger update.

### Alternative E: Stop and wait
- **Approach**: Deliver no schema update or policy row until the fork's `main` settles.
- **Pros**: No scope growth.
- **Cons**: Issue #135 stays undelivered; the policy gap remains.
- **Why not chosen**: The owner chose to retarget and finish the change.

## Agreed Approach

Update the schema copy to fork `main` (`749ba1c`) through `superspec-setup` update mode, then add one pointer row to both the
template and this repository's policy. This follows the issue and uses the template choice from Alternative A's cons.
The row points to the schema and restates none of the rule. It names the session's-own-model failure as not covered,
so the schema's stop-and-ask stays the answer there and nobody reads the row as permission to continue.

## Key Decisions

- Row text (both files):
  `| A review round or the writable fix after the cap fails, or that fix makes a stray write, while its reviewer is not on the session's own model (a child that cannot start counts as failing) | Follow the schema's "Review rule"; it decides the retry, the fallback and the listing. Every stop of that rule that waits for the owner, a stray write and the writable fix's "stop as on a stray write" included, is an Ask under this policy. This row does not cover a round or fix whose reviewer is already on the session's own model: follow the schema's rule there too, its stops being Asks the same way |`
- The row goes after "A procedural question from a framework skill…" and before the first "In a conductor run" row.
  It applies in and out of conductor runs.
- The schema update takes the whole fork `main` (PRs #5, #6 and #7), because update mode installs a fork commit, not a
  single change.
- The owner chose `749ba1c` after the fork moved past `4b5cccd`; the update therefore installs PR #7 as well, and the
  policy row points to the new "Review rule" section.
- The fork commit is `749ba1c`, the fork's `main` when the change was retargeted. If `main` has moved again when the
  change is built, stop and ask rather than install unreviewed commits.
- Specs: in `superspec-onboarding`, an ADDED requirement for the template row, and the "conductor run rows"
  requirement MODIFIED to match the template: its text gains the "task's Start section or a gate in the plan" row and
  its scenario says five rows instead of four (the template has five; the count was already wrong). In
  `unattended-run-setup`, an ADDED requirement for this repository's policy row, and "Superspec copy at the fork's
  main" MODIFIED with scenarios that `rules/review.md` has the Review rule, retry/fallback and stray-write stop, and
  the schema folder has no "decide by the policy" sentence.

## Decided without you

- The row also goes into the `superspec-setup` template, not only this repository's policy (the issue names only the
  repository's policy). Reason: the case comes from the fork schema, which every repository with the template uses.
  This is an additive extension of the template contract.
- The schema update takes the fork's PRs #5, #6 and #7, because update mode installs the fork's `main` commit as a
  whole. PR #6 adds stops: a stray write by the writable fix, or a fix that fails for good, stops the step whatever
  the policy says. PR #7 moves the review rule to `rules/review.md` and adds the shared rule files.
- The `superspec-onboarding` "conductor run rows" scenario says "four rows starting 'In a conductor run'"; the
  template has five, and the requirement text leaves out the "task's Start section or a gate in the plan" row.
  Both are corrected in this change, since the requirement is touched anyway.
- The plan first said no code changes. `tests/integrations/superspec-setup/reminder.test.mts` counts the template's
  rows, so the change updates that test before adding the row (found by the tasks review).
- Follow-up, out of scope: in a conductor run, `task-run`'s Ask flow copies the owner's answer under "Questions to
  the owner", not onto a `Stopped:` line, so a stray-write stop clears only when the owner appends `, cleared`
  themselves. Letting the run clear it belongs to the fork or `task-run` (found by the whole-change review).
- Head review (1 round, Opus): L1 fixed — the finalize receipt's next step now names the head review and ready step;
  the archive is complete. L2 deferred — the `superspec-setup` Superpowers-name check scans `schema.yaml` and
  `templates/` but not the new `rules/` folder; today the rules name no `superpowers:` skill, so this is a follow-up.
  L3 deferred — the new test phrases use `text.includes` rather than the reviewer row; the phrases are unique to the
  row today.

## Open Questions

None.
