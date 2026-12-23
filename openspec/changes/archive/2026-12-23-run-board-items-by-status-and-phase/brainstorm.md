## Design Summary

The conductor stops reading marker comments in issue bodies to decide what it may run. An open issue on the board whose Status is `Ready` and that no open issue blocks is Ready. Its Phase decides how it runs: `Planning`, `Outline` and the new `Close` are item runs, every other Phase is an ordinary task. The skill of an item run comes from the board's settings block (`skill.Planning`, `skill.Outline`, `skill.Close`), no longer from a line in the body.

The planning skills keep the task key and the plan marker for their own use: to recognise a published item. They set Phase `Close` on plan items and write no run line any more.

## Outcome

Outcome: ready
Authority: the owner's decisions of 2026-12-23 in Key Decisions
Assumptions:
- The value of the task key is used by no conductor code — `ready.mts`, `claim.mts`, `items.mts`, `repair.mts` and `restart-read.mts` only test that it is there; claims, branches and threads are named by `<repo>#<n>` (`run-key.mts`).
- The trust check does not depend on the key — `trustReason` in `admission.mts` compares the author and every editor with the agent and the repository owner.
- Blockers are already read from GitHub's "Blocked by" relation — `blockedBy` in `board.mts`, tested in `ready.mts` and again in `claim.mts`.
- The board already records the thread of a run — the text field "Run thread", written and read back by the start run.
- Only issues reach the Ready rule — `board.mts` puts pull requests and drafts among the board's other items.
- An unknown key in the settings block is a gap that stops Start — `entryGaps` in `settings.mts`; so the new version must be installed before the new keys are written.
- Today a claim can break off without a trace of the conductor: "Claim order" sets "In progress" before "Attempt", and "Release order" clears "Attempt" before it sets Ready — `ORDER` in `claim.mts`, `releaseWrites` in `repair.mts`. Both orders can change: the claim compares each field with the writes made so far (`expectedSnapshot`), whatever their order, and the whole claim runs inside the board's lock.
- The repository's board automation sets unblocked Backlog items to Ready without looking at the key — `decide` in `scripts/project-ready.mts`, nightly and on every issue close or reopen. Without a change it would start hand-written issues that nobody released.
Constraints: `planning` and `execution` name no skill of each other (`openspec/specs/board-task-contract/spec.md`); the conductor names no such skill in code, templates or skill texts (`conductor-rules`, "The skill an item names"); functions at most 80 lines and complexity 15 (`AGENTS.md`); `dist/` and `.agents/harness/` are not edited; the conductor has no `tool.json` and no version bump (`modules/execution/AGENTS.md`).

## Approach and alternatives

Phase and board settings decide the run. Alternatives:

- **Make the markers optional.** Leaves two ways to say the same thing, and a hand-written planning item would still need a comment line. Rejected by the owner's request to use Phase.
- **Map Phase to a skill in code.** The conductor would name skills of the `planning` module, which the contract forbids, and a board could not use its own skills.
- **A new board field "Skill".** One more column to fill per item; the skill depends on the Phase alone.

## Key Decisions

- 2026-12-23, owner: "can we remove the requirement completely and keep executor work only with the task statuses."
- 2026-12-23, owner: "Can we use Phase column to identify milestone close item and skills for planning?" The assistant proposed the Phase option `Close`, the three `skill.<Phase>` settings, the hold for a Phase without a skill, the hold for a plan marker without Phase `Close`, onboarding setting `Close` on existing plan items, no change to "Blocked by" and "Run thread", and repair that only reports an issue without "Attempt" and "Run phase". The owner answered: "Yes, proceed."
- 2026-12-23, owner, on reviews: "Use Opus 5.6 Medium for review."

## Work decisions

Design: detailed — the hold for old plan items, runs in flight at the upgrade and the repair rule each allow incompatible readings.
Planning: detailed — tasks-only planning is not opted in by `openspec/decision-policy.md`.
Execution: direct — the tasks change the same conductor files and test support in sequence, so no split has disjoint write scopes from the start.

## Review mode

Mode: per-artifact
Source: criteria
- Downstream cost: holds — the approach is settled by the owner.
- Reversible: fails — six onboarding requirements are removed and existing boards are migrated.
- No staged review required: holds — the owner approved the contract change; no other Ask or Stop row applies.

## Decided without you

- Review mode: per-artifact (criteria: Reversible fails).
- Reviewer: claude-opus-5-6 at medium effort for all reviews (owner instruction: "Use Opus 5.6 Medium for review")
- A plan item already running at the upgrade keeps being judged as a close run by its marker, whatever its Phase; only a new start is held until the Phase is `Close`.
- "Attempt" is written before Status in a claim and cleared after Status in a release. So an item in work without "Attempt" and "Run phase" is never the conductor's: repair only reports it, and no claim or release that breaks off in the new order needs the owner. One that broke off under the old order is listed by onboarding for the owner to set back.
- A `Ready` issue assigned to the agent with neither field, no branch and no pull request is released, which only takes the agent off it: it is a claim that broke off at its first write or a release at its last, or a person assigned it, and `Ready` asks for a start in every case.
- `scripts/project-ready.mts` moves a Backlog item to Ready only when it has blockers and all are completed. An item without any blocker waits for a person. `task-publishing` sets such items Ready itself when it publishes them, and when an update removes an item's last blocker. A hand-written issue with blockers still becomes Ready when they are completed: whoever links a blocker asks for that, and a "Ready to start when" condition holds it back.
- One install changes the rules of every board of the server, so before an install onboarding lists the items that will start on each of them. No board needs a hold for the upgrade.
- The follow-up a close run creates gets Status Ready instead of Backlog: the owner has just asked for it, and without a blocker no automation would move it.
- A board with an open `Ready` issue does not count as ended, so an issue without a milestone starts also after the last milestone is closed.
- Onboarding creates no Phase field: on a board without one that has plan items it reports the owner's step.
- An invalid value of a `skill.<Phase>` line is a gap of the settings block, like any other invalid value; a missing line holds only the items of that Phase.
- Onboarding proposes the skill that the old run lines of the board's open items of a Phase name, when they agree, and asks otherwise.
- Onboarding stops without a write when it cannot read the board's own issues: neither the repositories nor the items that will start are known then.
- `task-publishing` stops writing run lines. A leftover run line is no edit by someone else, is no difference of its own, and is dropped when the body is next written for another reason. Phase `Close` on an existing plan item is set by onboarding, or as part of a replacement's own update of the plan item. So an unattended publish has nothing new to ask about.
- The conductor row of the decision policy that names "a run line added to an open item" keeps its wording: it allows something that no longer happens, and a new wording would need a pull request in every repository of every board.
- Apply, whole-branch review: round 1/5 at 310d19db, 0 critical, 1 high, 2 low, all fixed; round 2/5 at 7b91f054, 0 critical, 0 high, 0 low (reviewer: claude-opus-5-6 at medium effort).
- Head review: 1 low finding, a leftover note about the run line in `outline-template.md`, fixed with a test (reviewer: claude-opus-5-6 at medium effort).

## Open Questions

None.
