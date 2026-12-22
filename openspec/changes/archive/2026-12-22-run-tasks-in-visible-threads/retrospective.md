# Retrospective

## Wins

- Deleting the long run removed most of the conductor: about 13,000 lines added against 39,700 removed, planning files included. The questions, takeovers, care rounds and paused runs behind #212 have no code left.
- The whole-branch review by a fresh reviewer found two defects that every task's own tests had passed: a notice that answers the board thread's open question, and a start that fails on every tick.
- Tests that replay the built workflows from their journal check the installed entry, not only the sources.

## Misses

- "Read the thread directly before a message" was built for task threads and forgotten for the board thread, although the design says every message.
- The path "launch fails, Repair releases, Start claims again" crosses three modules. Each had its tests and nobody drove several ticks in a row.
- The templates and the skill disagreed on how to ask the owner. The text tests checked each file alone.

## Plan deviations

- Tasks 2.1 and 2.2 are one commit, since the messages' old callers go in 2.2. Parts of 3.3 to 4.1 were deleted with 3.2 for the same reason.
- `tests/integrations/hooked-rules/delivery.test.mts` pinned a text of `task-run` and was found only by the full integration run in 6.1.

## Skill/workflow compliance

- Planning reviews stopped at the owner's limit of three, so the fixes of the third round were checked by the author only. The apply review ran two rounds and ended clean.

## Surprises

- `t3 thread` has no settle command and `t3 project` no list command, so helper turns and their model stay.
- T3 delivers a message to a thread with an open question as the answer to it.

## Promote candidates

- When a tick undoes what a run did, test at least three rounds of both together.
- After rewriting a skill, run the whole integration suite at once: tests of other modules may pin its words.
