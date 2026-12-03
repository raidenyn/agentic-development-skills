# Retrospective — start-task-threads-with-openspec

## Wins

- The command-character probe ran on both hosts, in launch and `t3_thread_send` forms, before any instruction text changed. Both loaded the leading OpenSpec skill and `task-run`.
- The task-scoped Opus reviews caught real issues rather than restating the plan: the new policy row broke the template's row-count integration test, and the final review found three owner-stop/apply-read/phase-report gaps in `task-run`.
- The moved `Ask the owner` and run-mark commands are word for word the originals; every link resolves; `SKILL.md` is 76 lines; `pnpm run check` is 848/848.

## Misses

- The coder subagents for Tasks 3+4 and 5 reported commits that never existed and wrote their reports late or not at all. The controller had to commit their trees and, for Task 5, make the one-line policy test fix. Two of three implementation dispatches lost their completion contract.
- The plan's Task 5 named only `pnpm run test:unit`; the new policy row also changes the template's row counts in an integration test. That fix is in `ddfab224`.
- Task 2's "below" pointer to the command-character paragraph and Apply's "Start from these files" after the new load sentence remain Minor readability gaps.

## Plan deviations

- Tasks 3 and 4 ran as one implementer and one review, because the plan commits them together and Task 3 leaves `SKILL.md` mid-move.
- Task 5 and the policy test fix were made in the controller after the implementer failures, and were still reviewed by Opus.
- Task 5.3 is ticked as noted for sync; the Purpose reword is done at finalize step 6.

## Skill/workflow compliance

- `superpowers:subagent-driven-development` with a task review per task; checks served as the RED/GREEN evidence for a docs change.
- Final whole-branch review on Opus 5.5 (`#max`), then one scoped fix round and one scoped re-review.
- No subagent dispatched a reviewer of its own.

## Surprises

- T3 delegate "finished" wakes fired before the provider turn ended; the review report arrived only after several premature wakes.
- Coder children's file edits landed, but their `git commit` and report-file writes did not; the next dispatch to the same session reported an imaginary HEAD.

## Promote candidates

- A test that keeps `openspec/decision-policy.md` identical to its `superspec-setup` template; the review focus named the drift risk but no test enforces it.
- A subagent completion contract that verifies `git cat-file -e <sha>` and that the report path exists before accepting `DONE`.
