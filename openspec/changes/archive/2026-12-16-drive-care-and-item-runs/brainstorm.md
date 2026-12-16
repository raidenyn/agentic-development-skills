## Design Summary

Input: task https://github.com/raidenyn/agentic-development-skills/issues/189 ("Care and item runs"), task `workflow-conductor/conductor-as-workflows/3` of the accepted RFC `openspec/design/archive/2026-12-workflow-conductor/rfc-run-the-conductor-as-t3-workflows.md` and its layout ADR. The task file is the design approval. This file settles only what the task leaves open, by `openspec/decision-policy.md`. Size: large, by the owner's decision of 2026-12-13 (one pull request for the whole RFC task).

Start reconcile (2026-12-15):
- Dependencies #187 (pull request #192) and #188 (pull request #193, commit `ab476ab6`) are merged. `main` is the base of this branch.
- "Ready to start when" did not hold at first. The owner chose on 2026-12-15 that the agent prepares the pilot repository `raidenyn-shadow/conductor-workflow-scratch`. It is now public, allows auto-merge, and its `main` needs the check `test` and one approval. The account `raidenyn` approves, reviews and comments by hand when the proof asks for it.
- "Who answered" (#188): an answer given on the Workflows page carries `answeredBySession`. An answer sent with `t3 workflow signal` does not, and its `answeredBy` is a label the sender can choose. The owner decided on 2026-12-15 that only a Workflows-page answer may close a milestone.
- No acceptance criterion, dependency or contract intent has to change. The Step result gains the phase `care`, and a done of an item run has no head. Both are additive.

After this change a task run does not pause when its pull request needs work:
- The run reads the pull request on every tick. It updates the branch, switches auto-merge and requests the reviewer in code, and gives the task thread a care turn only for work that needs a model.
- Planning items and plan items are started by the same tick and run as item runs: plan only, no switch, no pull request.
- The tick sends a changed review model to a thread that is planning.

## Alternatives Considered

The open question with the largest effect is what wakes a run that waits in care.

### Alternative A: The engine's pull request wait alone
- **Approach**: keep `pullRequests.wait(until: 'checks' | 'merged')` in a loop, as the code of #187 does, with a short timeout as the polling interval.
- **Pros**:
  - No change in the tick.
  - The engine ends the wait on a merge or a close by itself.
- **Cons**:
  - The wait does not see a comment, a review or a head that fell behind (RFC, Care spike).
  - With no pending check, `until: 'checks'` returns at once, so it cannot pace the loop.
  - The run would not react to a webhook.
- **Why not chosen**: it misses "on every tick and on a webhook event" and finds reviews only by polling.

### Alternative B: The run waits on a channel and the tick signals it (chosen)
- **Approach**: a run in care waits on `<run id>/care`. Every tick, by timer or webhook, signals each run whose record shows that wait. The run reads the pull request and decides. While required checks are pending, it waits with `until: 'checks'` and a 10 minute limit instead.
- **Pros**:
  - It is the pattern the hold signal already uses, with the same guard and the same fake.
  - The decision stays in one place, the run, which holds the claim, the thread and the cut-off.
  - A merge, whose webhook starts a tick, ends the run within that tick.
- **Cons**:
  - A pull request that stays open for days adds about 144 rounds a day to the run's journal.
  - The run depends on the tick; the 24 hour limit of the wait is the only fallback.
- **Why not chosen**: chosen.

### Alternative C: The tick reads every pull request and signals only on a change
- **Approach**: the tick keeps a fingerprint per pull request in the store and signals the run only when it differs.
- **Pros**:
  - The journal of a quiet run does not grow.
- **Cons**:
  - The care read exists twice, in the tick and in the run, and the two can disagree.
  - A signal lost after the fingerprint was saved is never repeated.
  - An open obligation with no change on GitHub, such as an update refused once, is never looked at again.
- **Why not chosen**: it saves journal rows and adds a way to miss work. It stays possible later without a contract change.

## Agreed Approach

Alternative B. The run decides, the tick only wakes it. One pure function takes the pull request read and the run's care state and returns one action: end, care turn, auto-merge off, update the branch, arm, request the reviewer, wait for checks, or wait. Each action that writes is its own step behind the guard of #187 and a fresh read of the head. The existing turn loop carries care turns, item runs, questions, waits and takeovers, so none of them gets a second implementation.

## Key Decisions

Where the proposal or the design differs from these decisions, the proposal and the design win.

1. **Layout** (ADR as direction). New files in `src/conductor/lib/`: `care.mts` (the decision and the care writes), `coverage.mts` (whether a head is covered by a review), `refresh.mts` (the tick's refresh). New generators `src/conductor/care-run.mts` and `src/conductor/item-run.mts` take the care loop and the item run out of `task-run.mts`, which is 1328 lines. `pr.mts` keeps the reads.
2. **Order of one care round.** The first row that holds decides.

   | # | The read shows | The run does |
   |---|---|---|
   | 1 | Merged, or closed | Ends completed, or ends stopped, as today |
   | 2 | A foreign `blocked` on the issue, or a claim that no longer holds | Holds or stops, by the guard of #187; nothing is written |
   | 3 | Auto-merge on for a head no review covers | Turns it off and reads it back |
   | 4 | A case that needs a model and was not handled yet | A care turn |
   | 5 | Required checks pending | Waits for checks, at most 10 minutes |
   | 6 | Behind the base and otherwise ready | Updates the branch |
   | 7 | Auto-merge off for a covered, ready head that was not tried | Arms it and reads it back |
   | 8 | No reviewer requested and no review | Requests the repository owner, once |
   | 9 | Anything else | Waits on `<run id>/care` |

3. **Cases that need a model**, each with a key, so that one event gives one turn:
   - a failed required check, keyed by the head, the check's name and its run, so a new failure of a rerun counts;
   - a conflict, keyed by the head;
   - a comment, an inline comment or a review after the cut-off from an account with write access that is not the agent, keyed by its id. An approval with no text is not a case;
   - a draft, or a head no review covers, keyed by the head, once no required check is pending. The failure of the `head-review` check is not a case while the head is not covered.

   A case whose turn returned `done` is not repeated for the same key. If it is still open after that turn, the board thread gets one notice and the run goes on waiting.
4. **Otherwise ready** (row 6): not a draft, `mergeable` is `MERGEABLE`, required checks passed or none exist, the review decision is `APPROVED` or empty, the merge state is not `BLOCKED`, the head is covered, and no case is open. A missing approval therefore prevents the update.
5. **A covered head.** A head is covered when a `Head review:` line of the pull request body names it, or when it is a clean merge of the base onto a covered head. Clean means what `head-review-coverage` › "exempt commits" says: the second parent is an ancestor of the base tip, and `git merge-tree --write-tree` of the parents gives the merge's own tree. Any other newer head is not covered. An uncleared `Head review stopped` line means not covered.
6. **All GitHub writes go through `gh`, not through the engine's pull request actions.** `PUT /pulls/<n>/update-branch` takes `expected_head_sha` and `gh pr merge --auto` takes `--match-head-commit`, so GitHub itself refuses a write for a head that moved after the read. The engine's `act` has no such argument.
7. **Arming is tried once per head.** The tried head is kept in the run's state. The head the implement `done` reports counts as tried, since that phase ends only when auto-merge is armed or cannot be armed. In care only the run arms; the thread only turns auto-merge off before a push.
8. **The care turn** uses the same thread on the implement model, with the template `care.md` and the phase `care` in its result. Its `done` names the head the thread saw. The thread keeps the fixes, their ledger in the pull request body, the ready gate and the head review. It brings its worktree to the remote head first: by fast-forward, or by rebasing local-only commits onto it, and never by merging the branch into itself.
9. **Item runs.** A planning item gets `planning.md`, a plan item `close.md`, both on the plan model. "Run phase" stays `plan`, nothing is switched and no pull request is expected. The result is `{"kind":"done","phase":"item"}` with no head. The run accepts it only when a fresh read shows the issue closed. A restart resumes only in `plan`.
10. **The owner's yes for a close.** A question whose first line starts `Close question:` is a consent question. The choice `take over` counts from every route, as today. The choice `answer` with no `answeredBySession` is not given to the thread and not posted as the answer: the run tells the board thread that only the Workflows page counts, and asks again. Every other question keeps "any answer".
11. **Refresh.** After Stuck and before Start, the tick compares the board's review cell with the cell the run was told last. When they differ and the thread is working in `plan`, it queues `refresh.md` with `t3 thread send`. The told cell is kept in the run record, because `t3 thread show` returns only the latest messages. The message reaches the thread after its running turn, so a running turn keeps the old reviewer.
12. **Owner table, row 1.** A run in the care wait whose own pull request merged is signalled, not cancelled, so it ends `completed` by its own read. An item run whose issue is closed is not cancelled while its turn works, because it closes that issue itself; while it waits, it is cancelled and settled as today.

## Review mode

Mode: per-artifact
Source: criteria
- Scope (2 or fewer capabilities): fails — `conductor-workflow`, `conductor-tick` and `task-run-thread` change
- No breaking spec change: fails — the care pause and the skip of item runs are removed
- No migration: holds — no stored data changes shape in a way an old record cannot be read with; live boards stay on the old conductor
- Small work (8 or fewer checkboxes): fails — more than 20 are expected
- No sensitive area: fails — the run merges through auto-merge, and a close acts on the owner's consent

## Decided without you

- Review mode: per-artifact (criteria).
- Reviewer: opus for all reviews (owner instruction: "Use Opus for review.").
- The pilot repository was prepared by the agent on the owner's choice of 2026-12-15: made public, auto-merge allowed, a required check `test` and one required approval. `raidenyn` is the approver.
- A run in care is woken by a signal from each tick, not by its own polling and not by a fingerprint in the tick (Alternative B).
- No event is added to the webhook now. The pilot measures the delay between the end of the checks and the run going on; the events for finished checks are added only when that delay is judged too slow, as the task says.
- The wait for checks ends after 10 minutes at the latest, the tick's interval, so a comment is found as early as without pending checks.
- GitHub writes use `gh` with the expected head, not the engine's pull request actions.
- An approval with no text gives no care turn.
- A case that is still open after its care turn gives one notice to the board thread, in place of the pause of #187.
- An answer to a close question that did not come from the Workflows page is refused before the thread sees it.
- The cell a run was told last is kept in the run record, not read from the thread's messages.
- Review of proposal: reviewer `claude-opus-5-5` at effort medium (the session's own model), 2 rounds, clean. Accepted and fixed: 1 high (a working item run would have been cancelled when it closed its own issue) and 5 low.
- Review of design: the same reviewer, 5 rounds and a check round, clean. Accepted and fixed: 13 high and 12 low. Fixed after the cap by the author: the thread write of an item run whose issue is already closed (D7), the refresh in the first planning turn (D9), and two low ones (D2). The check round had three low findings: marks of a wait are written only in recorded steps, the `care` mark is removed before the question about auto-merge, and a restart's own `blocked` does not stop a refresh. They and the specs review's findings on D6 and D9 were added to `design.md` with the specs, after its review.
- Review of specs: the same reviewer, 3 rounds, clean. Accepted and fixed: 4 high (an old takeover comment would have stopped a later run; the takeover comment's own guard; a refresh mark that was never finished; a paused run exempt from its cancel) and 9 low.
- Review of tasks: the same reviewer, 2 rounds, clean. Accepted and fixed: 1 high (the setup of the branch update proof) and 9 low.
- Review of the plan: the same reviewer, 4 rounds, clean. Accepted and fixed: 4 high (what a restarted run's repeated first guard may judge, the takeover check in the switch guard, a merge after a restart, and the tick's cancel of a restarted run queued for its proof) and 13 low.
- `cli.mjs answer` refuses an answer to a close question, because it could not count.
- The vendored Superspec schema is not changed. The clean-merge exception for a conductor run is stated in `task-run`, which already overrides finalize there.

- Whole-branch review: Opus, rounds 1–3; code findings fixed in `e0d1434f` and `fcb510d6`; round 3 found only the controller-owned pilot proof open.
- Head review of PR #196: 3 rounds, reviewer opus, clean, head 767c4c7b. Round 1 found 2 high (a refused auto-off gave no board-thread notice; pilot proof 7.6/7.7 gaps recorded without owner waiver) and 4 low; fixed in `24a582a1` and `767c4c7b` with tests. Round 3 found no critical, high or low finding.
- Owner instruction of 2026-12-16 to complete the task now was recorded as the decision on the 7.6 repeats and 7.7 day wait; the gap is stated in `tasks.md`, `verify.md`, `real-run.md` and PR #196.
- Finalize/archive: PR #196 created, delta specs synced to `openspec/specs/` at archive, pilot branch protection restored `strict: false`, board readme restored.

## Open Questions

None blocks the proposal. Four are answered by the pilot and recorded in the pull request: reviews as a wake for care, the auto-merge actions, the delay after checks, and what a refresh does to a running planning turn.
