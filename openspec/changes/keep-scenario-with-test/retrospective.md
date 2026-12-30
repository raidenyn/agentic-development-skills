# Retrospective

## Wins
- A prototype built at planning time, with tests identical to the plan's, made each task a red-then-green step (commits 2cd84b4e to 2f0d17f7).
- `pnpm run check` passed on the first run after the last task.

## Misses
- The whole-branch review found two test forms the plan's tests did not cover, a title on the line below the call and a call without parentheses (fixed in f87070b0).

## Plan deviations
- Implementation bodies came from the planning prototype (ledger ruling); no other deviation.

## Skill/workflow compliance
- Executor `executing-plans`; apply review ran 2 rounds on claudeAgent/claude-opus-5-6#medium.

## Surprises
- A parameterised title on its own line is ordinary formatter output in this repository, though the plan's `each` cases all kept it on one line.

## Promote candidates
- A plan for a text parser should list the formatter's line breaks among its language forms.
