# Retrospective

## Wins
- The proof on the real hosts found what every test with a fake host missed: OpenCode 2.7.0 sends a plugin no usage event for a title (commit `fix(hook-runtime): take OpenCode title usage from the session's running total`).
- The whole-branch review found two ways the new running-total rule counted a history twice (import, move); both got a failing test first.

## Misses
- The plan named `session.usage.recorded` from reading the host's code, without a live event.
- One unit test copied a file time and was flaky (`claude-usage.test.mts`).

## Plan deviations
- The OpenCode title rule, recorded in `design.md` and the delta spec.
- Task 2 wrote test and code in one step.

## Skill and workflow compliance
- Test first per task except Task 2; one whole-branch review with one fix round.

## Surprises
- OpenCode zeroes the price of its free models, so cost needed a mock model.
- Claude Code's `modelUsage` counts calls no transcript shows.

## Promote candidates
- Probe a host event live before a plan builds on it.
