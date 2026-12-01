# Retrospective — send-versions-at-session-start

## Wins

- All 12 tasks landed with TDD evidence and a clean task review; the final branch runs 704 tests green.
- The whole-branch review caught two product defects before merge: a FIFO at the settings path could block a hook forever, and a miss-derived provisional identity could report a child as a root. Both are now guarded and covered.
- The test-isolation preload went beyond the plan's XDG cache/data preservation: it keeps pnpm's configured `cacheDir`/`storeDir` (via `XDG_CONFIG_HOME`) and pins Git's global/system config, closing two routes to the developer's real home.

## Misses

- The first OpenCode wiring (`void reportSessionStart(...)`) was thought to be enough; an async body still runs its synchronous prefix on the hook's stack. A reviewer caught it and the reporter now yields one turn and has an overall budget.
- Endpoint normalization initially stripped embedded credentials and would have posted unauthenticated; the re-review caught it, and `readEndpoint` now refuses such URLs.
- Two test-rigor gaps survived into the final fix: one integration test seeds after startup instead of during it, and one awaits a potentially missing handler without a bound. They are parked with rulings, not silently dropped.

## Plan deviations

- No nested worktree: the t3 session already ran in a dedicated worktree on `feat/openspec-ff-issue-104`, so the implementation ran directly on the feature branch.
- `tests/support/isolate-home.mts` also preserves `XDG_CONFIG_HOME`, sets `USERPROFILE`, and pins `GIT_CONFIG_GLOBAL`/`GIT_CONFIG_NOSYSTEM`.
- `postEvent` gained an optional timeout (remaining budget) and `SessionStartReport` an optional `now` seam; both are internal.
- Design D4 gained the no-credentials rule after review.
- The plan's live two-host check was skipped: neither host can be started from inside this agent session. The local-receiver integration cases are the evidence.

## Skill/workflow compliance

- subagent-driven-development throughout: a fresh implementer per plan task, a reviewer per task, a whole-branch review, one fix wave, then one targeted follow-up on the breaker's ruling.
- Every task review verdict and every controller ruling is in `.superpowers/sdd/plan/progress.md` (scratch, not shipped).

## Surprises

- `node --test` runs each test file in its own process and does not propagate the runner's mutated env, so the marker yields per-file temporary homes even though the runner also loads the preload.
- `fetch` refuses a URL with credentials; without an explicit refusal, normalizing to `origin` would silently send unauthenticated.

## Promote candidates

- Keep the isolated-home preload as the default for every test command (done here).
- Add "no blocking synchronous filesystem calls on a hook path" to the hook-runtime review checklist.
- Consider a worker-based reporter if telemetry grows beyond a few small file reads.
