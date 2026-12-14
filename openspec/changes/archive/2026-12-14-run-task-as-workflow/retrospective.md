# Retrospective: run-task-as-workflow

## Wins

- Two real runs on the scratch board went from claim to merged pull request in one task thread each (`real-run.md`, `evidence/run1.steps.json`, `evidence/run2.steps.json`). A server restart during an apply turn and one during an owner-question wait both left no side effect repeated.
- The generator-of-operations design (D2) let the whole run order be tested with a fake driver. The real runs found one defect the fakes could not see, and none in the run order.
- The idle run stopped at the first look with no write and no tokens (`evidence/idle-run.steps.json`).

## Misses

- `claim-branch` paused about 5 minutes in both real runs. `gh issue develop` needs a git checkout, and the T3 server's working directory is not one. The fake GitHub answered the command for any working directory, so no test could catch it. Fixed with GraphQL `createLinkedBranch` and checked on scratch issue #7 (`evidence/claim-check.steps.json`).
- Two `commandCaller` tests waited on real timers, and one asserted on elapsed time. The merge of #191 (tests without wall-clock time) brought the rule; they now run on mock timers.
- The `real-run.md` first draft had 3 wrong and 10 imprecise claims. All were found by checking it against the recorded evidence before it shipped.

## Plan deviations

- `createBranch` uses `createLinkedBranch`, not the planned `gh issue develop` (`plan.md:418-419`).
- The `cli.test.mts` version pins moved for the hooked-rules bump, finally to `0.14.0`: #191 released `0.13.0` on `main` while this branch had bumped to the same number, which the head review caught; listed in the task report.

## Skill/workflow compliance

- Superspec flow followed; verify ran twice (iteration 1 before the merge of main, iteration 2 after the clock fix), PASS_WITH_WARNINGS.
- The owner's steps of the real run (restart, board edit, messages, merge) were done by the agent at the owner's request; `real-run.md` names each.

## Surprises

- T3 resumes a turn cut by a server restart by itself; the workflow step keeps attempt 1.
- A `t3 thread send` CLI message is queued without a sender thread, while an MCP thread message is steered and carries one. Only the second is refused by the run's message check.
- On a repository with no protection and auto-merge off, `gh pr merge --auto` merges at once.

## Promote candidates

- Fakes of outside commands should check the conditions the real command needs (here: a git working directory). Record it for the test-support fakes of task 2.
- A real run on a scratch board belongs in the plan of any task that changes how the conductor calls `gh` or `t3`.
