## Design Summary

Issue #161: the conductor builds `modelSelection.options` as an array of `{id, value}` pairs
(`skills/project-conductor/references/run-github.md` › Models › step 5 "Build" and its example
table). `t3_thread_launch` now rejects that with `modelSelection.options: Expected object`, so
Claim's launch (write 6) fails and leaves a half-made claim. In the #110 run the conductor guessed
the object form, and the launch then went through.

Observed in this session (2026-12-06):

- The input schemas of `t3_thread_launch` and `t3_thread_configure` both declare
  `modelSelection.options` as `{"type": "object"}`. Both tools take the same written form.
- A read of `t3_thread_configure` with no `modelSelection` (this thread) returns
  `"options": [{"id": "fastMode", "value": false}]`, an array of `{id, value}`. The read-back form
  is therefore different from the written form.

The fix:

1. Models › Build writes `{"instanceId": "<providerInstanceId>", "model": "<model id>",
   "options": {"<option id>": "<effort>"}}`. The three example cells change to match.
2. Models states the two forms: both tools take `options` as an object keyed by option id. A
   `t3_thread_configure` read lists them as an array of `{id, value}`.
3. The read-back in Switch › Act, step 2 "Switch the model" accepts both forms: `instanceId` and
   `model` are equal, and `options` holds the option id with the effort as value, as an array entry
   `{id, value}` or as an object key. Other entries the host adds, such as `fastMode`, are ignored.
4. The wake spec adds two requirements, one for the written form and one for the read-back rule,
   with scenarios.

## Alternatives Considered

### Alternative A: Object form when writing, array-aware read-back (chosen)
- **Approach**: Write the object form both tools declare. Compare the read-back by option id and value.
- **Pros**: Matches the tools' schemas. The first launch and the first switch succeed. The read-back stays
  strict about instance, model and effort.
- **Cons**: The procedure has to describe two forms.
- **Why not chosen**: Chosen.

### Alternative B: Try the array form, fall back to the object form on a schema error
- **Approach**: Keep the documented array form and add a retry with the object form.
- **Pros**: Would also work on an older T3 that took arrays.
- **Cons**: Every launch wastes a call on a known failure. The retry has to tell a schema error from
  other launch errors. Claim's idempotent `clientRequestId` makes a retry harder to reason about.
- **Why not chosen**: Both tool schemas declare an object today. Supporting a form no host takes adds
  failure paths and buys nothing.

### Alternative C: Object form everywhere, including a literal read-back comparison
- **Approach**: Change the written form and keep "its `modelSelection` has the `options` of
  `<implement model>`" as a literal equality.
- **Pros**: Smallest text change.
- **Cons**: The read returns an array, so a literal comparison of object to array always fails. The
  switch would then report a failed read-back even when it worked.
- **Why not chosen**: It moves the failure from the launch to the switch's read-back.

## Agreed Approach

Alternative A. It follows the tools' declared input schema and handles the read form observed in this
session. The issue's "If both forms must stay supported, say which tool takes which form" is answered
like this: both tools take the object form, and only the configure read returns the array form.

## Key Decisions

- Both `t3_thread_launch` and `t3_thread_configure` get the object form. Their schemas are identical
  for `modelSelection`.
- The read-back accepts the array and the object form, ignores extra option entries (such as `fastMode`), and checks only the effort option. The array form was seen only on a thread that had not been switched (batched review, high finding).
- No skill version bump: skills here carry no `version` field. A release version comes from the
  Conventional Commit (`fix(project-conductor): …`) in the generated Pages marketplace. The issue's
  "Bump the skill version once" maps to that commit type.
- The Claim launch and the Restart launch both use `<plan model>`. They change only through the
  Models definition, and their JSON templates stay as they are.

## Review mode

Mode: batch
Source: criteria
- Scope (2 or fewer capabilities): holds — only `conductor-wake` is modified
- No breaking spec change: holds — two requirements are ADDED; nothing is removed or renamed
- No migration: holds — doc-only skill change; no data, config or install migration
- Small work (8 or fewer checkboxes): holds — 6 checkboxes in tasks.md
- No sensitive area: holds — no security, permissions, money or irreversible action; no Ask or Stop row of the policy applies
Re-check: holds
Batched review: 2 rounds, clean

## Decided without you

- Review mode: batch (by criteria).
- Re-check: holds
- Batched review: 2 rounds, clean. Round 1: 1 high (the read-back trusted only the array form, not checked against a real switch), fixed by accepting both forms and adding a live check (tasks 3.2). 3 low fixed (anchor, grep quoting, plan ending). Round 2: 4 low fixed (live-check arguments, effort chosen by Models, receipt order, the "Advance step 2" name).
- Reviewer: claude-opus-5-5, a separate child on the session's own model (no run mark, no owner instruction).
- Apply reviews: task review and whole-branch review on claude-opus-5-5 via `claude -p --permission-mode plan` (session's own model; no run mark, no owner instruction). Whole-branch review: 1 round, 0 critical, 0 high, 3 low; one low deferred (Act step 2 sentence length, plan-prescribed wording).
- Unrelated failing check: `pnpm run check` failed once on a timing test in `tests/integrations/verify-gate/telemetry.test.mts`; it passed on retry and the full rerun passed.
- Live check at apply: the object form launched and switched on the first call; the read-back after a switch returned the array form and passed.
- No skill version field to bump. The `fix:` commit type drives the release version (an assumption in
  the issue that the code contradicts, with an obvious fix inside scope).
- The read-back compares option id and value in either form that `t3_thread_configure` may return
  and ignores other entries.
- Head review: 1 round on claude-opus-5-5 (`claude -p --permission-mode plan`, the session's own model), 0 critical, 0 high, 1 low, not fixed: the Act step 2 read-back sentence in `run-github.md:1348` is long, and "(the form seen so far)" may go out of date (the same low as the whole-branch review).

## Open Questions

- None. Resolved at apply (task 3.2, 2026-12-06): a live launch with `options` `{"effort": "medium"}`
  and a switch to `{"effort": "low"}` both passed on the first call. The read after the switch returned
  `"options": [{"id": "effort", "value": "low"}]`, the array form, and the new read-back rule passed.
