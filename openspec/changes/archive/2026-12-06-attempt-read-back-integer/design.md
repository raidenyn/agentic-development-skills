## Context

The conductor reads the board's "Attempt" field through GraphQL (`ProjectV2ItemFieldNumberValue { number }`). GitHub returns it as a float literal, `1.0`. jq 1.7 and later keep the literal of a number they do not compute on, so `"\(.attempt.number)"` and `"\(.attempt.number // 1)"` print `1.0` (checked with jq 1.8.1). Arithmetic such as `floor` produces a computed number, which prints as `1`.

`skills/project-conductor/references/run-github.md` prints the attempt in:

1. "The facts of one item" (Repair): `attempt=\(.attempt.number // "")` and the launch key `attempt \(.attempt.number // 1)`;
2. the Claim read-back: `attempt=\(.attempt.number)`, against which claim write 3 expects `attempt=1`;
3. the Release writes, which reuse the Claim read-back: write 3 ("Clear Attempt") expects `attempt=null`;
4. the Switch facts: `<attempt>` of the Switch paragraph was taken from `board.json` with no jq that printed it, so the apply message's `Launch key: … attempt <attempt>` could read `1.0`; the new fence prints `attempt=\(… floor)`;
5. the Restart facts: `attempt=\(.attempt.number // "")`, which decide the restart's preconditions. Restart write 6 ("Attempt" `<n>`) is read back through the Claim read-back, and expects `attempt=<n>`.

Everything else either compares numbers (the Judge's `.attempt < ($i.attempt | val)`, where `1 == 1.0` holds) or compares two raw reads of the same field (Repair's fact diff), so it is not affected.

## Goals / Non-Goals

**Goals:**
- Every jq line that prints `.attempt.number` prints a whole number; an unset field prints as before (empty in the facts, `null` in the Claim read-back).
- The launch key printed by the facts is `<repo>#<issue> attempt 1`, never `attempt 1.0`.
- A test fails if a later edit brings back the raw interpolation.

**Non-Goals:**
- Changing how "Attempt" is written, stored or compared.
- Rewriting `board.json` or the re-read files.

## Decisions

- **Format at print time with `floor`.** Facts lines use `(.attempt.number | if . == null then "" else floor end)`; the launch key uses `(.attempt.number // 1 | floor)`; the Claim read-back uses `(.attempt.number | if . == null then . else floor end)`, so an unset field still prints `attempt=null`, which Release write 3 ("Clear Attempt") expects, like `run-phase=null` from Release write 2, and never fails on `null | floor`. `tostring` and `tojson` were rejected: both keep `1.0`. Normalising `board.json` was rejected: the re-reads build their own files, so it saves no edits, and it changes the data the Repair diff compares.
- **Test the doc, not a copy.** A new `tests/integrations/project-conductor/attempt-print.test.mts` pulls each fence out of `run-github.md` by a marker the fix leaves in it (as `judge.test.mts` finds the Judge fence), fills the placeholders, and runs `jq` on an item file written as text with `"number": 1.0`. It asserts `attempt=1`, `attempt=2`, `launch-key=o/r#1 attempt 1`, an empty `attempt=` in the facts and `attempt=null` in the Claim read-back for an unset field. Writing the JSON as text matters: `JSON.stringify` would turn `1.0` into `1` and hide the bug.
- **Spec states the output.** The added requirement in `conductor-wake` names the printed forms, not the jq.

## Risks / Trade-offs

- [A future jq line prints `.attempt.number` raw again] → the test covers the four fences; the spec requirement names the rule for new lines.
- [Older jq (1.6) already prints `1`] → `floor` is a no-op there, so the fix is safe on every jq the conductor may run.
- [A fractional "Attempt" set by hand, such as 1.5] → prints 1; the conductor only writes whole numbers, and the restart precondition already requires an integer.

## Migration Plan

None. The change is to text the conductor reads at its next wake; no board or install change.

## Open Questions

None.
