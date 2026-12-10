# Retrospective — `foreground-host-subagents`

## Wins

- The planning reviews caught the two hard parts before code: the ownership/claim gaps and the conflict with the `writable-child-guard` spec's search and completion rules. The final implementation needed no production-code changes after either task review.
- Both task reviews and the whole-branch review came back with 0 critical and 0 high on their first round. The only whole-branch fixes were the reviewer's three one-line coverage pins.
- The integration test exercises the installed Claude Code entry in a linked worktree, with no rule file, and proves the hook did not fail open by finding the retry's call id in the session file.
- The example copy in `skills/agent-harness-hooked-rules/SKILL.md` is checked byte-for-byte against `.agents/hooked-rules/repo-conductor-run.md`, so the documentation cannot drift silently.

## Misses

- The plan did not list `tests/integrations/hooked-rules/cli.test.mts`, whose hard-coded `0.10.0` expectations break on the required `0.11.0` bump. The Task 1 implementer found it and flagged it; the fix was mechanical and every earlier bump did the same.
- The OpenCode host left a finished background subagent marked as running in the writable-child session state, which blocked the reviewer. The controller closed it with a synthetic `turn.end` (`backgroundIds: []`) through the guard; the guard state was the only thing touched. This is a host/hook-runtime timing gap, not a code defect in this change.

## Plan deviations

- Task 1 edited the version literals, one title and one regex in `cli.test.mts` (accepted; no behaviour assertion changed).
- Task 2 split the Step 7 acceptance line and 2.4 tick into a second `docs(openspec)` commit because Step 8's add list did not include those files.
- The whole-branch fix wave added the reviewer's recommended one-line test pins plus the accepted-ownership-gaps line for the PR body; the helper-duplication and version-less-wording lows were left per the reviewer.

## Skill/workflow compliance

- Apply ran through `subagent-driven-development` (2a): a fresh implementer per task, TDD evidence for the module, handler and pinning test, a task review after each, and a whole-branch review.
- Every review used the owner's instruction: Opus via `claude -p --model opus --permission-mode plan`, read-only in the apply worktree.
- The task reviews and the whole-branch review used the reviewer's review package and the Verdict line; the whole-branch loop ran round 1 and the fix re-review as round 2.

## Surprises

- The final `pnpm run check` hit pre-existing load-sensitive timing tests twice during task work; both passed alone, and the final full run passed 1240/1240.
- The repo's commit gate denied the first commit attempt twice with the Conventional Commits notice and accepted the identical retry each time; no message was weakened.

## Promote candidates

- When a shipped tool version bumps, add its hard-coded version-expectation test file to the task's file list.
- The OpenCode hook runtime could close a finished background child on the subagent-stop signal, so a controller does not need a turn-end repair before starting the reviewer.
