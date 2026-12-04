## Why

The superspec fork now says what a run does when its review model cannot run: retry the failed round once, then run
the rest of the review on the session's own model and list the switch. If a reviewer already on the session's own
model fails, the run stops and asks. This repository's decision policy has no row for the case, so a policy reader
applies "No row fits → Ask" and stops a run the schema would carry on. Our schema copy also predates the rule: it still
says "decide by the policy". The fork's `main` is now `749ba1c`, which carries the rule in `rules/review.md` along with
PR #7's shared rule files; the owner chose to retarget this change there after the fork moved past `4b5cccd`.

## What Changes

**Schema copy**
- From: `openspec/schemas/superspec/` at fork commit `d8c3247`, whose review paragraph says to decide by the policy
  when a reviewer cannot start.
- To: fork commit `749ba1c`, the fork's `main` today (with PR #5, the unavailable-reviewer rule, PR #6, the contained
  writable fix, and PR #7, the shared Review rule and rule files), installed through `superspec-setup` update mode,
  with an update report in `openspec/superspec-updates/`.
- Reason: the policy row must point to a rule the copy actually has.
- Impact: non-breaking for the files of this repository. The review rule now lives in `rules/review.md`; `schema.yaml`
  delegates to it, and the new `rules/stop-check.md`, `rules/question-boundary.md` and `templates/brainstorm.md`
  Review mode come with it. Later planning steps follow the fork's Review rule, and also stop on a stray write by the
  writable fix or on a fix that fails for good (PR #6). The update report records PRs #5, #6 and #7.

**Decision policy row**
- From: no row; "No row fits → Ask" applies.
- To: one row, before the conductor rows: a review round or the writable fix after the cap that fails, or a writable
  fix that makes a stray write, while its reviewer is not on the session's own model (a child that cannot start counts as failing) follows the schema's
  "Review rule", from the first failure on. The row says it does not cover a round or fix whose reviewer is
  already on the session's own model and points to the schema for that case. Every stop of the schema rule that waits
  for the owner counts as an Ask under the policy, so a conductor run asks in the task thread with `blocked`.
- Reason: a policy reader finds the answer in the policy and does not stop a run the schema continues.
- Impact: non-breaking; added to `openspec/decision-policy.md` and, worded the same, to the `superspec-setup`
  template `skills/superspec-setup/references/decision-policy.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `superspec-onboarding`: the policy template gains the unavailable-reviewer row and its scope (what it leaves out,
  and that the rule's stops are Asks); the "conductor run rows" requirement gains the "task's Start section or a gate
  in the plan" row and its scenario counts five rows, as the template has.
- `unattended-run-setup`: this repository's policy holds the unavailable-reviewer row, and the "Superspec copy at the
  fork's main" requirement gains scenarios that `rules/review.md` has the fork's Review rule, retry/fallback and
  stray-write stop, and the schema folder has no "decide by the policy" sentence.

## Impact

- `openspec/schemas/superspec/` (`schema.yaml`, `INTEGRATION.md`, `README.md`, `rules/question-boundary.md`,
  `rules/review.md`, `rules/stop-check.md`, `templates/brainstorm.md`, `.superspec-source.yaml`) and a new report in
  `openspec/superspec-updates/`.
- `openspec/decision-policy.md`.
- `skills/superspec-setup/references/decision-policy.md` (shipped in the `superspec-setup` skill).
- `tests/integrations/superspec-setup/reminder.test.mts`: the template row count goes from 15 to 16, and the new row's
  wording, its "Review rule" pointer and its place are checked.
- No shipped tools, dependencies or marketplace entries change.
