# Retrospective

## Wins
- The owner cut the change from a review launcher (new tool, skill, fork PR, Preflight probe) to three lines of skill text by asking what the launcher bought over what manual sessions already do. The schema at `80a310b` carried the reviewer order; the conductor only had to say the reviewer the way the owner does.
- Every review ran on Fable through `claude -p --permission-mode plan`, as the owner asked and as the Apply reviews section requires.

## Misses
- The brainstorm went three rounds deep into the launcher design (two written designs, a builder check) before the owner questioned the premise. Asking earlier what the record would be used for, given the fork commit already fixes model choice, would have saved that.
- The planning review needed three rounds: `none` written in the block, phase scope of the sentence, and an earlier owner line were all missed in the first draft.

## Plan deviations
- Tasks 1-3 ran as one batch. Two extra commits came from review lows (833ed01f, 5d10f15b) and a spec delta change (0bccbd5f, 1ae27608) that split a requirement for `--strict`.

## Skill/workflow compliance
- Followed: stop check, question boundary, batch review mode with Re-check, Batched review, Apply reviews on a CLI reviewer, checked tree.
- A commit hook rejected multi-line `-m` messages; commits used `-F <file>`.

## Surprises
- `pnpm run check` failed once on a timing test in `tests/integrations/verify-gate/telemetry.test.mts`; two retries passed.

## Promote candidates
- None.
