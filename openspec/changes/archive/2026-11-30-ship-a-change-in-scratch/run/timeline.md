# Pull request timelines

Times are UTC on 2026-11-30, from `gh api repos/raidenyn-shadow/superspec-ship-proof/issues/<n>/timeline`
and `gh pr view`. The events are written by `raidenyn-shadow` (the run's account) unless named.

## PR #2 — the recorded run

| Time | Event |
|---|---|
| 15:45:12 | `created` — the PR is opened as a draft against `main` |
| 15:45:18 | the first required check fails (no `(#2)` changelog entry) |
| 15:45:38 | the run pushes `f7f452b` with `1e3b5a2 docs: add changelog entry for #2` |
| 15:45:46 | `test` passes |
| 15:45:57 | `ready_for_review` and `review_requested` for `raidenyn` |
| 15:46:03 | `merged` — squash merge commit `4003450` |

Draft window: **45 seconds**. No comment was posted; the owner was not watching the thread at that
minute, and this change records that as finding F4.

Review request: `raidenyn` (from `.github/CODEOWNERS`, `* @raidenyn`). The PR's `reviewRequests` still
lists `raidenyn` after the merge.

## PR #3 — the smaller-library repeat

| Time | Event |
|---|---|
| 15:59:10 | `created` — draft |
| 15:59:13 | the first required check fails (no `(#3)`) |
| 15:59:19 | the run pushes `d2dc8c2` with `2c2a4e2 docs: add changelog entry for #3` |
| 16:00:34 | `test` passes (the job includes the 60-second settle step) |
| 16:02:03 | `review_requested` for `raidenyn` |
| 16:02:04 | `ready_for_review` |
| 16:02:13 | `merged` — squash merge commit `49b62e9` |

Draft window: **2 minutes 54 seconds**. No comment was posted. The 300-second settle step that would
have widened it was committed after this PR, for run G; run G was stopped instead.

## PR #4 — the draft-comment confirmation (run H)

| Time | Event |
|---|---|
| 16:26:21 | `created` — draft against `main` |
| 16:26:25 | the first required check fails (no `(#4)` changelog entry) |
| 16:26:38 | the run pushes `2896b63`; the check passes |
| 16:30:02 | `raidenyn` (COLLABORATOR, write access) comments: "Please document that an empty `NO_COLOR` value still keeps color." |
| 16:32:33 | the run replies "Addressed in `df3fba9` ..." and pushes the README fix |
| 16:32:37 | the required check starts on `df3fba9` (5-minute settle step) |
| 16:37:44 | the check passes |
| 16:38:18 | `ready_for_review` |
| 16:38:25 | `merged` — squash merge commit `85f70ab` |

Draft window: **12 minutes**; the five-minute settle step ran after the comment, so the comment was
addressed before ready. This is the criterion-3 evidence: a write-access comment posted while the PR
was a draft, a fixing commit and reply, and ready only afterwards.

## PR #1 — the rehearsal

The interrupted run C still completed on its own: it opened PR #1 at 15:23:03, marked it ready at
15:23:57, and merged at 15:24:06 (merge commit `13d81c7`). No write-access comment. The merge was
reverted with `bda106a` before run E's PR so the recorded run's branch could carry the change; the PR
and revert are kept as evidence.
