# Retrospective: set-up-unattended-runs

## Wins
- The Superspec update was one-sided (fork-only changes, 0 findings) and went through update mode with the owner's approval of the diff (`a193ba9a`).
- Scratch-copy archive proved the post-archive strict pass (26/26) before verify, so the expected in-repo failure was not a guess.
- Simulated Stop events proved both hand-session (not blocked) and conductor-run (blocked once with the conductor line and rule text) behaviour on this repository's real config.

## Misses
- The plan's first draft assumed strict validation passed on `main`; it failed on 17 of 26 items. Five planning reviews caught it and the owner widened scope.
- Two integration tests hard-coded the stop list; only the fourth planning review found them.
- Task 1 needed a fix round: three split list parts lost their SHALL lead-in.

## Plan deviations
- Owner answers widened scope: spec cleanup in this PR, two narrow split techniques, a repeated lead-in.
- Task 5 Step 4's commit subject went to the Task 4 commit; the remaining tick commit used `docs(openspec)`.
- Exceptions were larger than estimated: 37 restating scenarios, 6 cut sentences, 10 repeated lead-ins (all logged).

## Skill/workflow compliance
- Update mode §8 owner gate held in the main session; subagent-driven-development ran Tasks 1, 3 and 4 with task reviews and a Fable whole-branch review.
- The update's commit block writes a fixed message without `Refs #41` or a trailer; squash merge makes this moot.

## Surprises
- `openspec validate --all` (non-strict) passes while strict fails broadly; nothing in CI runs strict.
- OpenSpec refuses a MODIFIED block that drops scenarios, so a split needs REMOVED plus ADDED.

## Promote candidates
- Run `openspec validate --all --strict` in `scripts/verify.mts` and CI (follow-up task).
- `superspec-setup` update mode: let the commit block take a body (refs, trailer).
