# Retrospective

## Wins
- Every task review on Opus was clean in one round (3, 4, 2 and 2 low findings), and the whole-branch review was clean in round 2 after one fix wave.
- The planning reviews (batched, then three Fable rounds) caught the two real design holes before code: a HEAD move on a clean tree and a denied shell call leaving a `.fp`. Both shipped with tests.
- The 16 existing tests that expect a block needed only a `markAgentEdited` call; no assertion was weakened.

## Misses
- The plan put the `tool.json` bump in Task 2, but the repo's own verify gate (`tests/integrations/build/vendored.test.mts`) fails as soon as a new module exists in `src/` without the installed copy. The bump had to move into Task 1.
- The design said "an agent without a marker" takes fingerprints; the root's session-wide rule was only applied to fingerprints in the fix wave (`countsAsEditing`).

## Plan deviations
- Version bump and `harness:update` in Task 1 instead of Task 2 (ruled, one bump in total).
- Fix wave added `countsAsEditing` for the root, a `.fp` version check, and two docs sentences in `SKILL.md`.

## Skill/workflow compliance
- Implementers followed TDD with RED and GREEN evidence; reviewers ran through `claude -p --model opus --permission-mode plan` as the Apply reviews section requires.

## Surprises
- Two timing tests (`hooked-rules/delivery.test.mts`, `verify-gate/telemetry.test.mts`) fail under the load of a full run with concurrent hooks and pass alone.

## Promote candidates
- Plans for a new module under `src/<tool>/` should bump `tool.json` and run `harness:update` in the task that creates the module, since `vendored.test.mts` checks the installed copy at every turn end.
