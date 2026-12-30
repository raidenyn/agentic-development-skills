# Retrospective

## Wins

- Probing the real Codex 0.180.0 against a mock model before the design gave recorded fixtures and a live check that needed no account.
- Moving the host-independent entry first, with the Claude Code tests unchanged, kept that host's behaviour as it was (confirmed by the whole-branch review).

## Misses

- The tool version bumps broke version strings written into the commits and instruction-files tests; the integration ones were found only when run by hand, since the verify gate runs none.

## Plan deviations

- The FIFO transcript case moved from a unit test to the entry integration test, because unit tests may start no program.

## Skill/workflow compliance

- One executor session, test-driven tasks, one whole-branch review (round 1: no critical or high finding), verify PASS.

## Surprises

- The search-first and commit-message rules deny a command once, which also drops the rest of a chained command.

## Promote candidates

- None.
