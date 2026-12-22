# Retrospective

## Wins
- The engine, the generic rules, the conductor guards and the Superspec guards now install apart, and
  `scripts/modules/crossings.json` is empty (`verify.md`: full check, plugin and skill validation pass).
- The whole-branch review found two high defects that every task test missed: a broken plug-in was not reported to
  an open session, and migration could drop the writable-child guard. Both are fixed (`apply.md` range).

## Misses
- Task 2.3 left the writable-child texts leading with the engine's name; found in 3.1.
- The documents and the code still differ on which denials leave out the broken plug-in report (deferred minor).

## Plan deviations
- `main` gained protected paths (#218) during apply; the merge moved them into `rule-engine` and added deltas.
- Several tests moved to other folders than planned, so that no engine test names a plug-in.

## Skill/workflow compliance
- Inline execution with one review loop of three rounds. In task 4.5 the tests were written with the code; their
  failure was shown afterwards by putting the old production files back.

## Surprises
- `node_modules/@biomejs` was empty after a reviewer's temporary worktrees; a frozen-lockfile install restored it.

## Promote candidates
- Tell reviewers that work in temporary worktrees not to link `node_modules`.
