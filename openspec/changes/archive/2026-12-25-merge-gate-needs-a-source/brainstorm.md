## Design Summary

A conductor run held a finished pull request for about five hours for an approval nobody had asked for. `raidenyn/line-mcp#246` (task #237) was ready at 10:38 UTC on 2026-12-25 with its required checks green, a clean head review and a base branch that requires no approval. It merged at 15:34, after the owner wrote "Merge the PR".

The gate came from the run's own planning. Task #237 says only that a clarification "is proposed" in the RFC's Amendments. The planning session wrote in `brainstorm.md`: "The owner's approving review of the pull request accepts it, as for #236, so auto-merge stays off until that review." Task #236 did ask for that in an acceptance criterion; #237 did not. The implementing session obeyed its plan and recorded `pr-armed`, which is for settled auto-merge, so nothing showed that the run waited for the owner.

## Outcome

Outcome: ready
Authority: the owner, 2026-12-25, on the plan shown in the thread: "Go with PR 1".
Assumptions:
- No text forbids a run to add its own merge gate — read in `openspec/decision-policy.md`, `task-run` and the schema's `monitor.md` and `project-checks.md` on 2026-12-25.
- Tasks still edit an accepted RFC through an old "Amendments" section — line-mcp #199, #226, #236 and #237 ask for it, although the planning skills dropped amendments in #6.
Constraints: `AGENTS.md` (skill conventions, module contracts); `task-run` holds only the conductor protocol; `SKILL.md` of `task-run` has at most 85 lines (its test).

## Approach and alternatives

- Chosen: say in the decision policy which sources may hold a merge, apply it in `task-run` when planning and before arming, and stop the planning skills from writing tasks that edit an accepted RFC.
- Not chosen: a hook that blocks the hand-off. It cannot tell a required approval from an invented one.

## Key Decisions

- A merge waits for the owner only when the task's text, the owner's own message, the base branch or a written rule of the repository requires it. The run's planning files and another task's precedent are no source.
- The implementing session checks the source again, so a plan already written with such a gate does not hold its pull request.
- An approval that only the base branch requires is not asked for in the thread: auto-merge is armed and GitHub waits.
- Any other required approval is a question in the thread, asked once the ready gate holds and the head is covered. It is never recorded as `pr-armed`.
- A change of the RFC's direction still stops and asks. This change does not touch that.
- The row in `raidenyn/line-mcp` is a separate pull request, not part of this change.

## Work decisions

Design: inline — the decisions above settle the behavior; only wording is left.
Planning: detailed — no opt-in row for tasks-only planning; the plan is short because the change is text.
Execution: direct — four small text edits that share their wording.

## Review mode

Mode: batch
Source: criteria
- Downstream cost: holds — text in a few files, no decision that later work builds on.
- Reversible: holds — requirements are added or modified, none removed or renamed.
- No staged review required: holds — no Ask or Stop row covers the planned work.
Re-check: holds
Batched review: 3 rounds, clean

## Decided without you

- Review mode: batch, by the criteria.
- Re-check: holds
- Batched review: 3 rounds, clean
- The question about a merge gate is the turn's last message, not a question tool call, so that an approval on GitHub wakes the thread (planning review, round 2).
- The implementation gets one independent review, the head review, as in #242: the change is text in a few files.
- Head review, run before the push: 1 round, no critical or high finding. One low finding, fixed: `SKILL.md` and the spec now except a gate that only the base branch sets.
- The verify gate asked for an acceptance of `care-auto-merge.test.mts`, which was reformatted after its expected first failure. The reviewer accepted it: the file only gains one helper and three tests.

## Open Questions

None.
