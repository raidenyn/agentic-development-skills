# Retrospective — hold-conductor-run-turn

## Wins

- Seven plan tasks landed as 12 commits with TDD in every code task; the final `pnpm run check` passed 794/794 on the receipt head.
- Opus task reviews caught two real defects before merge: the finalize part firing for a switched-off predicate (`31479476`), and a hand-off one-liner that depended on a shell variable from an earlier call (`fa78d0f3`).
- The final whole-branch review found no correctness, concurrency or compatibility defects; its one fix wave (`05e74d39`) closed the wording, test-evidence, stale-Purpose, fast-path and temp-file findings.
- Backward compatibility held: session `version` stayed 1, `runStops` is optional, and an older handler reads and drops it without a reset.

## Misses

- The `switched on without a rule` test initially wrote no mark, so it proved a missing mark instead of a missing rule; the final review caught it and `05e74d39` made it write an open mark.
- The first docs wording said a hand-started session is never held, but the mark belongs to the worktree; the final review corrected it to "a checkout with no run mark is never held".
- `stop()` briefly called `sessionOf()` before knowing any rule existed, so a repository without a resolvable common dir threw where it used to pass; `05e74d39` restored the fast path with a regression test.

## Plan deviations

- No scope deviation. The integration test file's `0.5.0` version pins moved to `0.6.0`, as the plan and #114 required; the PR body lists it.
- The `task-run` description changed from "plan by the repository's process" to "plan by the schema's steps" in the skill, README and marketplace entry; the PR body lists it.
- The final review's optional lock-free `runStops` peek (avoid taking the session lock when the phase is already recorded) was deliberately deferred as an optimization.

## Skill/workflow compliance

- Apply ran through `openspec-apply-change` with `subagent-driven-development`: one fresh implementer per plan task, one task-scoped review each, and two fix rounds where a review found a Critical/Important issue.
- Every implementer was told to follow TDD; RED/GREEN evidence is in the task reports.
- Opus performed every review as the owner asked; the final whole-branch review used max effort.
- `harness:update` regenerated the asset and installed copies after every `src/hooked-rules/` change; no generated file was hand-edited.

## Surprises

- The generated handler copies make the no-rule fast path a behaviour change, not just a refactor: `sessionOf()` can throw and now ran on every turn end with `stops` switched on.
- The hand-off command is run in a fresh shell many tool calls after the mark write, so shell variables do not survive; the snippet had to repeat the `mark=` assignment.
- A failed `jq` write left `conductor-run.json.tmp` behind while keeping the old mark; the cleanup branch now removes it without hiding the failure status.

## Promote candidates

- Task-review prompts should require that each new test fail for the intended reason, not merely fail before the code exists.
- Skill snippets that run in a later shell must be self-contained; call out variable scope when a section writes and later rewrites a file.
- When adding a predicate to an existing handler, check the no-rule fast path explicitly; a new pre-lock call can make a pass path throw.
