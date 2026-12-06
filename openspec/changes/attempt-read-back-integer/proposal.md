## Why

GitHub returns the board's "Attempt" number field as `1.0`, and jq 1.7 and later print that literal unchanged. The conductor's claim read-back then prints `attempt=1.0` after a write that worked, so a check written as the skill says (`attempt=1`) fails, and a strict conductor reports a half-made claim. The #110 run on 2026-12-06 hit it. The launch key built the same way could read `attempt 1.0`, which `task-run`'s run mark rejects.

## What Changes

**Attempt in printed facts and keys**
- From: `run-github.md` interpolates `.attempt.number` as GitHub returns it, so the item facts, the Switch facts, the claim read-back and the restart facts print `attempt=1.0`, and the launch key can print `attempt 1.0`.
- To: each of these jq lines prints the attempt as a whole number (`attempt=1`, `… attempt 1`); an unset "Attempt" prints as before (empty in the facts, `null` in the Claim read-back that Release write 3 checks), and the launch key still defaults to 1.
- Reason: the read-backs and the launch key are compared as text.
- Impact: non-breaking; only a trailing `.0` goes away. Number comparisons in the Judge are unchanged.

A regression test runs those doc fences on an item whose raw JSON holds `"number": 1.0`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `conductor-wake`: adds a requirement that the claim read-back, the item facts, the Switch facts, the restart facts and the launch key print "Attempt" as a whole number.

## Impact

- `skills/project-conductor/references/run-github.md`: five jq lines (item facts and launch key, Switch facts, Claim read-back, Restart facts); Release keeps its `attempt=null` read-back.
- `tests/integrations/project-conductor/`: a new test for those fences.
- No tool, dependency or board change. Skills carry no version in this repository; the `fix(project-conductor):` pull request title gives the patch release.
