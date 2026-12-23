## Design Summary

PR #222 (task #208) waited from 2026-12-22 19:16 to 2026-12-23 02:20 UTC and merged only after the owner wrote twice. Two seconds after the agent marked it ready, GitHub's built-in project automation moved the item from "In progress" to "In review". The conductor looks after "In progress" items only, so its branch update and its "continue" message never ran again. The agent itself had two gaps: it waited for a second "checks passed" wake on a head whose checks had already passed, and it armed auto-merge without looking whether the branch was behind.

The change:

1. The conductor treats an "In review" item exactly like an "In progress" one, slot count included.
2. The agent, at the pull request stage, updates a branch that is behind before it arms auto-merge, and does not wait for a second wake when marking the pull request ready only re-ran checks that had passed on that head.

## Outcome

Outcome: ready
Authority: the owner's decisions in this session, under Key Decisions
Assumptions:
- Every task's item goes to "In review" when its pull request becomes ready — the status events of #206, #207, #208 and #209 show it, each by `github-project-automation`; the workflow "Pull request linked to issue" is enabled on projects 5 and 6
- The tick skipped #208 because of that status — tick run 6938d047 (18:55) has `facts` and `upkeep` steps for #208; b4ed9f4f (19:23) and every later full pass until the merge have none
- The tick already updates a branch only at the pull request stage — `updateDue` in `modules/execution/src/conductor/lib/pulls.mts` needs a covered head, passed checks, no draft and an idle thread; `pulls.test.mts` holds a case for each
- The agent has no rule for a branch that is behind — `monitor.md` reads only `mergeable`; `monitor-fixes.md` merges the base only for a conflict; `care-github.md` only says that a clean base merge keeps a head covered
- GitHub's update-branch makes a clean merge commit, which keeps the head covered — "A covered head" in `care-github.md` and the care spike in `openspec/design/archive/2026-12-workflow-conductor/rfc-run-the-conductor-as-t3-workflows.md`
Constraints: `AGENTS.md` (shipped tools are strict TypeScript, tests inject the clock, function size limits); `modules/execution/AGENTS.md` (the conductor has no `tool.json` and gets no version bump); `task-run`'s `SKILL.md` has at most 85 lines (`task-run-thread`, "Wait by ending the turn")

## Approach and alternatives

Chosen: conductor and agent together. The agent handles the normal case at once; the conductor covers a base that moves after auto-merge is armed, which wakes no agent.

- Conductor only: the merge would wait for a full pass, up to about 30 minutes at the board's `reconcileMinutes`.
- Agent only: nothing wakes it when the base moves later.
- GitHub settings only: switching the automation off must be repeated on every board, and dropping the up-to-date rule lets untested combinations into `main`.

## Key Decisions

- 2026-12-23, owner, on whether an "In review" item takes a `maxParallel` slot: "Count it".
- 2026-12-23, owner: "Conductor should update the branch only on PR stage not at the middle of implementation." The tick's conditions stay as they are, are named as the pull request stage in the spec, and hold for the agent's own update too.
- 2026-12-23, owner: "No reply for testing. We will test it in the upcoming chnages." Read as "no replay": no replay of #208 and no live run; unit tests of the changed code stay.
- 2026-12-23, owner, on the design and the process: "Continue openspec fast forward to plan and review with Astra. Max 3 times. Continue implementation after that."
- To take a task over, the owner moves its item to another Status than these two, or unassigns the agent. Proposed to the owner before their go.

## Work decisions

Design: inline — the decisions above and the specs leave no two incompatible readings.
Planning: detailed — `openspec/decision-policy.md` has no tasks-only row.
Execution: direct — one predicate, one reference section and a few doc lines; no split gives a gain.

## Review mode

Mode: batch
Source: criteria
- Downstream cost: holds — the parts are small and independent
- Reversible: holds — no removed or renamed requirement, no migration
- No staged review required: holds — no Ask or Stop row covers the planned work
- Re-check: holds (apply)
- Batched review: 3 rounds, capped

## Decided without you

- Review mode: batch
- Re-check: holds (apply)
- Batched review: 3 rounds, capped
- Reviewer: openai/gpt-6.3-astra for all reviews (owner instruction: "review with Astra"). The newest Astra and the favorite one in T3, at its default effort
- Review cap: 3 for all reviews (owner instruction: "Max 3 times")
- "In review" is compared without case, because `task-publishing` creates the option as `In Review` and the boards hold `In review`
- The agent compares by the base branch's name, not by `baseRefOid`: whether that follows the base's tip is not proven, and a stale value would hide a branch that is behind
- Left open, low: a base branch name holding `#` or `%` is not URL-encoded in the comparison
- Head review, low, fixed: the definitions of the hand-offs `waiting` and `pr-armed` did not name the wait after a branch update (`task-run-thread`, `run-mark.md`)

## Open Questions

None.
