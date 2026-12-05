# Retrospective: restart-task-attempt

## Wins
- The Judge test runs the documented `judge.jq` itself, so the doc and the test cannot drift; it caught the expected three red cases before the route was added.
- The Fable planning review (4 rounds) found the hard restart problems before any code: resume after the launch losing a plan report, a finished restart looking like an interrupted one, a branch unlinked by its closing PR, and the non-exhaustive thread search.

## Misses
- Apply task and whole-branch reviews found only low issues, while planning reviews found 9 high ones across rounds: the cost sat in planning, as intended, but the per-artifact reviews before Fable missed several of those highs.
- The controller put a Python helper in the SDD workspace and set `VERIFY_NO_CACHE=1` for a full run; both caused test failures that looked like regressions.

## Plan deviations
- None in scope. Fix wave added: `workspaceRoot` named, write 10 skips its 404 stop on a resume that reuses the new thread, one more Judge case (Attempt 1 → `check`).

## Skill/workflow compliance
- Followed the schema's apply flow with subagent-driven-development; reviewers ran as `claude -p` children on the owner's model (Opus for apply, Fable for the planning review).

## Surprises
- The machine's load (average 15–22) made unrelated timing tests fail in every full run, a different set each time.

## Promote candidates
- Timing assertions in `tests/integrations/hooked-rules/delivery.test.mts` ("gate pattern has no backtracking blow-up") and supervisor/telemetry budgets are load-sensitive; worth a follow-up issue.
