## Design Summary

A tick that conducts a board takes minutes, and nearly all of it is spent on work that is already finished. The step timings T3 recorded since 2026-12-26 give one 666-second tick of the board `raidenyn/projects/4`: Settle 553 s, the two reads of the claims 37 s each, discovery 13 s, everything else under 30 s. Settle goes through every item closed in the last 7 days, about 10 s each, and in the two ticks examined 62 of 65 of them had a settled thread already.

Four changes, with the tick's order, its lock and its fresh checks before writes unchanged:

1. An item whose issue the board shows closed and whose own thread is already settled is finished: it is no claim any more, so no phase reads it further.
2. Which threads are settled comes from one `t3 thread list` per repository, in place of one `t3 thread show` per closed item. The `t3 thread show` calls that remain run at most four at once.
3. One check of an item lists the threads of its project once. Today the project check and the project id each run the same listing.
4. Discovery asks GitHub about up to four repositories, organizations or owners at once.

## Outcome

Outcome: ready
Authority: the owner's decision of 2026-12-28, recorded under Key Decisions
Assumptions:
- A listing covers the settled threads Settle re-checks — `t3 thread list --json` in the project of `raidenyn/line-mcp` returned 92 threads, 90 of them settled, and held all 54 threads the examined tick could read, each `settled: true` and titled with its launch key.
- The listing is cheaper than the reads it replaces — it took 4 to 10 s, against 37 s for about 55 `t3 thread show` at once.
- Fewer calls at once lose no throughput — four `t3 thread show` at once took 1.8 s, twelve took 4.7 s, on 6 cores. In the examined tick one of about 55 at once hit its 30 s limit, and its item was reported `unknown`.
- The reread protects nothing for a closed issue with a settled thread — `openspec/changes/archive/2026-11-26-conductor-owns-the-board/design.md`, decision "Settle": step 2 runs whatever the thread's state "so a wake that died between settling and labelling is finished by the next one", which concerns an open issue.
Constraints:
- Source in `modules/execution/src/conductor/`, erasable TypeScript, type-only declarations in `*.types.mts`; the conductor has no `tool.json` and no version bump (`AGENTS.md`, `modules/execution/AGENTS.md`).
- Functions stay under a complexity of 15 and 80 lines (`AGENTS.md`).
- Unit tests start no outside program and assert on no wall-clock time (`AGENTS.md`).
- Nothing about a board is cached between ticks (`conductor-tick`, "Board discovery"); a project folder is verified before use (`conductor-tick`, "Project of a repository").

## Approach and alternatives

- Chosen: leave a finished item out of the claims. Repair, Settle, the thread table and Start need no new case, and nothing is remembered between ticks.
- Not chosen: remember settled threads in the store. It saves the listing too, but adds state that goes stale when an owner reopens a thread.
- Not chosen: run Settle's items at once. It starts many more `t3` processes for work with no result.

## Key Decisions

- 2026-12-28, the owner, asked whether to go ahead with the four changes on the basis that the reread stays for an open issue and for a closed issue whose thread is not settled, and is skipped for a closed issue whose own thread is settled: "yes, go ahead with the OpenSpec change".
- An item is finished only on positive evidence from the listing. A missing thread, an unsettled one, one titled for another item or attempt, a repository without a verified project and a failed listing all keep the item a claim, read as today.

## Work decisions

Design: detailed — which code owns the single listing and where a finished item is dropped are contracts several files share.
Planning: detailed — the opt-in row for tasks-only planning is absent.
Execution: direct — the tasks edit the same few files in order.

## Review mode

Mode: batch
Source: criteria
- Downstream cost: holds — the one design choice, dropping finished items from the claims, touches one function and its two callers.
- Reversible: holds — no removed or renamed requirement, no migration, no stored state.
- No staged review required: holds — no Ask or Stop row of the decision policy covers the planned work.
Re-check: holds (apply)
Batched review: 1 rounds, clean

## Decided without you

- Review mode: batch, by the criteria.
- Re-check: holds (apply)
- Batched review: 1 rounds, clean
- The batched review named five low findings, all fixed: the restart read as a caller, the reopened issue, the "Settle step" of `conductor-tick`, the type `ownThread` takes, and the wording of a failed discovery.
- The listing does not show a thread's branch, so a settled thread on another branch than the item's claimed one counts as finished and is no longer reported in every tick. Nothing could be settled for it.
- The limit of simultaneous `t3 thread show` and discovery calls is four, by the measurements above.
- A finished item no longer appears as `already-settled` in the tick's notes.
- The session was in its own worktree, so apply made no second one.
- Whole-branch review: 2 rounds on the session's model, no critical or high finding. Three low findings of round 1 fixed: an empty "Run thread" never matches a listed row, and two tests were sharpened.

## Open Questions

None.
