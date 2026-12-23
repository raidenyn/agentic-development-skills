# Retrospective

## Wins
- The whole-branch review found three high findings the 332 integration tests did not: a changed `base` switched the guard off, a large base update could time out a tiered turn end, and a baseline stayed on the old branch (`3ef2ead9`).

## Misses
- The design trusted the configured `base` of the current run, a value the guarded agent can edit.
- `scripts/verify.test.mts` lists the tests it expects and failed only in the full check.

## Plan deviations
- `configErrors` needed a table of optional keys to stay under the complexity limit (`1edd8626`).
- Design D4, D6 and D7 and the spec were amended after the review.

## Skill/workflow compliance
- Direct execution with TDD, two review rounds by claude-opus-5-6 medium, verify iteration 1.

## Surprises
- One rule-engine unit test about a cutoff failed once and passed on two reruns.

## Promote candidates
- In a guard design, list each value it compares against and who can change it.
