# Retrospective: ask-owner-in-task-thread

## Wins
- Five Fable review rounds on the plan found a hole before any code: a conductor `blocked` set *before* the question would have been removed on answer. The fix is the `Label blocked was already set.` marker.
- The handshake commands were run on sample data before they went into the skill (`evidence/handshake-commands.txt`), and once against a real scratch issue (`evidence/manual-ask-run.md`); no command in the skill needed a change after the live run.

## Misses
- The final-review fix agent truncated `evidence/slots-output.txt`, dropping the GREEN runs. The controller caught it by reading the diff; a scoped re-review then caught a lost `}` in the rebuilt script.
- Fable hit its usage limit mid-flow, which delayed one scoped re-review until it reset.

## Plan deviations
- The policy test's row count changed from 10 to 14 (planned, reported).
- The final review added a guard the delta spec does not name: the answer runs the comments verdict only while `handoff` is `waiting`, and an unreadable mark counts as `leave`. It only narrows when `blocked` is removed.
- Apply step 1 of `task-run` now says a policy ask before the mark rewrite is a plain stop.

## Skill/workflow compliance
- Every task went through an implementer and a Fable task review; the whole branch had a Fable final review and a scoped re-review of the fix wave.
- The manual run replays the section's commands; it is not a live conductor thread (disclosed in verify.md and the PR).

## Surprises
- `jq` with a missing file prints nothing and exits non-zero, so a two-word "print X or Y" check needs an explicit fallback.

## Promote candidates
- For evidence files that record a script and its output, regenerate the whole file from the script in one run rather than editing sections by hand.
