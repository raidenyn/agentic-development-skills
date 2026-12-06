# Retrospective

## Wins
- The live check settled the open question: the object form launched and switched on the first call, and the read after a switch returned the array form (`[{"id": "effort", "value": "low"}]`).
- The batched planning review caught the one real risk: a read-back that trusted only the array form. The plan then added the live check.

## Misses
- A first spec draft modified "Models are resolved, never substituted" and hit the validator's length warning. Split into two ADDED requirements.

## Plan deviations
- Tasks 1–2 ran as one implementer unit (same file, dependent wording). The controller ran Task 3 itself, because the live check needs the T3 tools.

## Skill/workflow compliance
- Reviews ran on `claude -p --permission-mode plan` (session's own model), as the Apply reviews section asks; no in-session reviewer.

## Surprises
- `t3_thread_launch` echoes `options` back in the array form even when it was given an object.
- `pnpm run check` failed once on a timing test in `tests/integrations/verify-gate/telemetry.test.mts`, and passed on rerun.

## Promote candidates
- The telemetry "stalled receiver" test is timing-sensitive (1008 ms against its budget); worth a follow-up issue if it recurs.
