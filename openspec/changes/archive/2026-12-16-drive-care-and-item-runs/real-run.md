# Pilot evidence — drive-care-and-item-runs

Pilot board: https://github.com/users/raidenyn-shadow/projects/6
Pilot repository: `raidenyn-shadow/conductor-workflow-scratch`
Owner acts: `raidenyn` (account the run cannot use). Agent account: `raidenyn-shadow`.

## Step 1 — end open runs, install branch build, record versions (2026-12-15)

- `cli.mjs status --board ...` before: no open runs, no parked, no taken over, no gaps; this server: yes.
- Existing stale open pilot item #9 was closed as not planned and unassigned so the single pilot slot is free; issue #9 had been taken over by the owner on 2026-12-15T06:30:55Z with no open run.
- Installed the branch build with `node skills/project-conductor/assets/conductor/cli.mjs install`:
  - output: `installed 74 files`; no restart prompt because this was a fresh install.
- `node skills/project-conductor/assets/conductor/cli.mjs check`: exit 0, no missing/differing/extra lines after install.
- Installed `~/.t3/workflows/project-conductor/conductor.mjs` carries task workflow `version: 3` (line 40) and tick workflow `version: 2` (line 53).

## Step 2 — require branches to be up to date on main

- Before: `required_status_checks` `{ strict: false, contexts: ["test"], checks: [{"context":"test","app_id":null}] }` (`/tmp/opencode/protection-before.json`).
- Updated with `gh api -X PATCH repos/raidenyn-shadow/conductor-workflow-scratch/branches/main/protection/required_status_checks -F strict=true -f contexts[]=test`.
- After: `{ strict: true, contexts: ["test"], checks: [{"context":"test","app_id":null}] }`.
- The setting is to be restored to `strict: false` at the end of the pilot.

## Task 11 — pilot care task (Steps 7.3–7.6, 7.9)

- Issue 11 "Pilot care: add a triple function", task key `pilot-care/workflow-scratch/11`, `Phase: Feature`, `Status: Ready`, no assignee.
- Added to project item `PVTI_lAHOD4ARxs4BvpTSzhRvUPM`; Phase set to Feature, Status set to Ready.

### Run `72f0db2b58e6340b3880be2ea5d88f64` (issue 11 attempt 1)

- Run version: 3; task workflow installed build.
- Started 2026-12-15T15:03:54.237Z; look 15:05:37Z; plan turn 1 returned `done` phase `plan` head `9d10173deaca1474307bf3cdcb010e1fec7a3880`; switch to implement model; apply turn `done` phase `implement` head `1f5fce1786ed85f6fba1d302abf8af71d1f3febe` pull request https://github.com/raidenyn-shadow/conductor-workflow-scratch/pull/12 at 15:19Z.
- PR #12 marked ready; head review done; auto-merge armed (`enabledAt` 2026-12-15T15:20:00Z, `mergeMethod: SQUASH`, `enabledBy` raidenyn-shadow) with approval still missing (`mergeStateStatus: BLOCKED`, `reviewDecision: REVIEW_REQUIRED`).
- `test` check on head `1f5fce17`: completed 2026-12-15T15:19:41Z, conclusion SUCCESS.
- `phase-care` write step failed its immediate read-back at 2026-12-15T15:20:13Z (board showed `Run phase: care` by the time it was inspected); run paused with `phase-care: ... read-back phase-care failed`, pauses=1, automatic resume scheduled 2026-12-15T15:25:13.521Z.

### Step 7.3 — failed required check fixed by a care turn (run 72f0db2b58e6340b3880be2ea5d88f64)

- Outside-the-thread commit `49b78bbbc628707b76c5d5a875c139f18d6ca209` changed `src/triple.mjs` to `return n * 2`, making the required `test` check fail and the head uncovered.
- Run `72f0db2b58e6340b3880be2ea5d88f64` woke from its care wait: `care-3` read head `49b78bb` with `autoMerge: true`, `covered: false`, required `test` check bucket `fail`; `care-3-auto-off` turned auto-merge off (done); `care-4` read `autoMerge: false`; care turn `turn-6` (phase `care`) ran and returned `done` with new head `cc5840f6705bae6800cfdf999ac1ad523db6826a`; `care-4-turn-end` at `2026-12-15T15:40:24.689Z`; `care-5` read the new head covered, test bucket `pass`, `autoMerge: false`; `care-5-arm` turned auto-merge on (done); `care-6` read `autoMerge: true`; `care-6-wait` at `2026-12-15T15:40:43Z`.
- PR body records the care fix (`7841b9e` restored `n * 3`, ledger listed under `## Conductor run`), the new head review clean (`Head review: ... clean, head cc5840f6...`), and auto-merge re-enabled at `2026-12-15T15:40:32Z`.
- PR timeline: `auto_merge_disabled` 2026-12-15T15:33:53Z; `auto_squash_enabled` 2026-12-15T15:40:33Z.
- `test` check on head `cc5840f6`: started 2026-12-15T15:40:11Z, completed 2026-12-15T15:40:18Z, conclusion SUCCESS.

### Step 7.4 — owner commit on an armed PR with approval withheld (run 72f0db2b58e6340b3880be2ea5d88f64)

- Owner `raidenyn` (commit author Yuriy Nagaev) pushed `41e709a2d65fffc409af15317347e99348ff8649` (`docs: add testing notes`) at 2026-12-15T18:36:21Z; `test` completed SUCCESS 2026-12-15T18:36:37Z; head became uncovered.
- `care-25` read head `41e709a2` with `autoMerge: true`, `covered: false` at 18:44:06Z; `care-25-auto-off` returned `{ kind: 'done' }` at 18:44:16Z; timeline `auto_merge_disabled` 18:44:15Z.
- `care-26` read `autoMerge: false`, `covered: false`, checks `pass`; care turn `turn-7` ran 18:44:23Z–18:47:06Z (phase `care`, review only) and returned `done`, head `91fa7c1ea7817ba2ec5bea900c8b078754e6d016`.
- `care-27` read head `91fa7c1e` `covered: true`, `autoMerge: false`; `care-27-arm` returned `{ kind: 'done' }` at 18:47:15Z; `care-28` read `autoMerge: true`; `care-28-wait` started 18:47:20Z. Timeline `auto_squash_enabled` 18:47:14Z; PR `autoMergeRequest.enabledAt` 2026-12-15T18:47:14Z.
- PR body records the care turn review clean for head `41e709a` and final head review clean for `91fa7c1e`.

### Step 7.3 — owner comment found by a care turn (run 72f0db2b58e6340b3880be2ea5d88f64)

- Owner comment on PR #12 by `raidenyn` at 2026-12-15T18:55:36Z: "Please add a short note about triple() to README.md." (id `IC_kwDOWRYHIs8AAAABzbZK_w`).
- Next care round `care-30` started 2026-12-15T19:04:08Z (from tick signal; previous read `care-29` at 18:54:14Z preceded the comment); it saw the comment.
- Care turn `turn-8` ran 19:04:15Z–19:07:03Z and returned `done`, head `3276f6b52302218d525f3c2337d949109e47d9e2`; thread comment at 19:04:44Z says README updated in `c70cc7d`.
- `care-31` read head `3276f6b5`, covered true, autoMerge false, test check pass; `care-31-arm` returned done at 19:07:12Z; `care-32` read autoMerge true; `care-32-wait` at 19:07:18Z. PR autoMerge enabledAt 2026-12-15T19:07:11Z.
- PR body records the comment addressed in `c70cc7d` and head review clean for `c70cc7d`/`3276f6b5`.

### Step 7.3 — owner review with changes requested (run 72f0db2b58e6340b3880be2ea5d88f64)

- Owner review on PR #12 by `raidenyn` at 2026-12-15T19:41:57Z: state CHANGES_REQUESTED, body "Chmage requested" (no inline comments); PR reviewDecision CHANGES_REQUESTED.
- `care-36` at 2026-12-15T19:44:17Z read `review: CHANGES_REQUESTED`, `reviewerAsked: true`, head `3276f6b5`; care turn `turn-9` ran 19:44:24Z–19:45:00Z and returned a question: the review states no change; options (a) tell the change, (b) typo, (c) take over. The run asked via `ask-1` (askedAt 19:45:14.700Z) and waits with `blocked` label on issue 11.

### Step 7.3 — owner review question answered and fixed (run 72f0db2b58e6340b3880be2ea5d88f64)

- Because the owner's CHANGES_REQUESTED review body ("Chmage requested") named no change, care turn `turn-9` returned a question (`ask-1`, askedAt 2026-12-15T19:45:14.700Z). The issue got `blocked`, the question comment and the board notice.
- Owner answer (via `t3 workflow signal` to `ask-1` with `answer`: "Add a test for triple(1.5) returning 4.5.") delivered 2026-12-16T02:41:23Z; `answer-1-comment` posted the answer, `answer-1-label` removed `blocked` (decision `removed`), `question-1-release` set the label state released; answer turn `turn-10` ran 02:41:31Z–02:43:31Z and returned `done`, head `25599c557b3daf0dbede8701da82ed5eb620e6b5`; thread comment at 02:41:57Z says commit `3d28389` added test `triples a fraction` (`triple(1.5) === 4.5`), `node --test src/` 10/10.
- `care-37` read head `25599c55`, covered true, autoMerge false, test pass; `care-37-arm` returned done at 02:43:41Z; `care-38` read autoMerge true; `care-38-wait` at 02:43:46Z. PR `autoMergeRequest.enabledAt` 2026-12-16T02:43:40Z; `test` on `25599c55` completed SUCCESS 2026-12-16T02:43:32Z.
- Finding (pre-existing, outside this change's code): `cli.mjs answer <run id>` refused an open question with "the run ... asks nothing" because `controlCheck` in `status.mts` matches an open ask step by `status === 'waiting'`, while T3 0.1.15 reported the open `ask-1` step as `status: 'running'` in `t3 workflow show --json` even though the run was `waiting` at `ask-1` and `t3 workflow questions --json` listed it. The pilot answered via `t3 workflow signal --run <id> --wait ask-1 '{...}'`.

### Step 7.5 — branches behind, approval withheld, no update (run 72f0db2b58e6340b3880be2ea5d88f64)

- Owner turned auto-merge off on PR #12 by hand at 2026-12-16T03:00:29Z (timeline `auto_merge_disabled`, actor `raidenyn`); `autoMergeRequest` read back `null`.
- Base move: PR #14 (`docs: add pilot base move note file`, head `5b964d48`) was created on a new file after PR #13's `README.md` move conflicted with PR #12's README edits; the conflict was handled by care round `care-41` and care turn `turn-11` (read at 03:05:11Z saw `behindBy: 2`, `mergeable: CONFLICTING`, `mergeState: DIRTY`, `autoMerge: false`; thread merged `origin/main`, pushed `9682a06` and review head `8ab86891`; run re-armed auto-merge at 03:10:18Z). PR #14 was approved and merged by the owner at 2026-12-16T03:47:14Z; `main` is `3b9c54fd0d8e23bcf6aafbc69975808e2ea59a7a` (03:47:13Z).
- After main moved, PR #12 head `8ab86891`, `baseTip` `3b9c54fd`, `behindBy: 1`, `mergeable: MERGEABLE`, `mergeState: BEHIND`, `review: CHANGES_REQUESTED`, `autoMerge: false`.
- Care round `care-48` (03:48:11Z–03:48:17Z) and care round `care-49` (03:48:59Z–03:49:05Z) each read `BEHIND` / `autoMerge: false`; neither produced an update or arm step, each went to its care wait (`care-48-wait`, `care-49-wait`). Two ticks from the timer/webhook and manual `cli.mjs tick` drove them (tick output: item #11 `not-ready`, no start); no branch update occurred while approval is missing.

### Step 7.5 — approval, branch update, arm and merge (run 72f0db2b58e6340b3880be2ea5d88f64)

- Owner approved PR #12 at 2026-12-16T03:56:49Z (review state APPROVED; reviewDecision APPROVED; old CHANGES_REQUESTED remains in history).
- `care-51` at 2026-12-16T03:57:59Z read head `8ab86891`, `behindBy: 1`, `mergeState: BEHIND`, review `APPROVED`, `autoMerge: false`; `care-51-update` returned `{ kind: 'done' }` at 03:58:08Z (no care turn; no new `Head review:` line for the updated head).
- `care-52` at 03:58:08Z still read old head `8ab86891` (`mergeState: UNKNOWN`, checks []), and `care-52-wait` waited on the care channel 03:58:13Z–04:00:26Z (2 minutes).
- PR #12 head became `d488b5ebc5e719fbc94de68cf1f70e5dae092da4` (update-branch merge of `main`); `test` completed SUCCESS at 03:58:22Z; `mergeStateStatus: CLEAN`, `mergeable: MERGEABLE`, review `APPROVED`, `autoMerge: false`, `covered: true` (clean base merge, no new review turn).
- `care-53` at 04:00:26Z read the new head with checks `pass`; `care-53-arm` returned `{ kind: 'done' }` at 04:00:39Z; `care-54` at 04:00:40Z read `{ state: 'merged' }`, `settled` read issue CLOSED, `onEnd` completed; run ended `completed` at 2026-12-16T04:00:41Z. PR #12 merged at 2026-12-16T04:00:38Z (merge commit `e6af2ffa62b32b3c3d696de2d4e4bd4adad749cd`); issue #11 closed 04:00:39Z. PR body still has only the earlier `Head review: ... head 8ab86891...` line; no new `Head review:` line was written for `d488b5eb`.

### Step 7.6 — check delivery delay measurements

Measurements from `test` check `completedAt` to the next care round start:

| Head | Check completedAt | Next care round | Delay |
|---|---|---|---|
| `49b78bb` (failing commit) | 2026-12-15T15:26:31Z | `care-3` 15:33:44Z | 7m13s |
| `41e709a2` (owner commit) | 2026-12-15T18:36:37Z | `care-25` 18:44:06Z | 7m29s |
| `8ab86891` (conflict-resolution review head) | 2026-12-16T03:09:55Z | `care-42` 03:10:09Z | 14s (check ended during the thread's own turn) |
| `d488b5eb` (updated head) | 2026-12-16T03:58:22Z | `care-53` 04:00:26Z | 2m04s (includes the 2-minute post-update wait) |

Judgement: under 12 minutes (tick interval plus its work); fast enough, so no `check_run`/`check_suite` webhook events are added in this pilot. The two heads that waited for a tick after the check ended (49b78bb, 41e709a2) took about 7m13s–7m29s; the updated head was acted on after its 2-minute update wait.

### Step 7.8 — planning item setup and first attempt

- Added accepted scratch RFC `openspec/design/archive/2026-12-pilot-planning/rfc-pilot-planning.md` via PR #15 (approved and merged by owner by hand at 2026-12-16T04:23:27Z; main at `53ec70da`). Created repository milestone `Pilot planning`, plan issue #18, outline issue #17 (`Phase: Outline`, Status Backlog, blocked by #16), planning item issue #16 (`Phase: Planning`, Status Ready; task key `pilot-planning/pilot-planning/2`).
- A tick started planning run `80c11b5d7a51a7c5564939ef5bc1f191` at 2026-12-16T04:15:37Z (before the RFC merged, when item #16 was already Ready) and it stopped `before-claim`/plain stop with: "The rfc-breakdown, milestone-breakdown and task-publishing skills (installed versions up to 1.5.0) have no 'In a conductor run' section, so item-run step 2 fails. No mark written." Installed local copies of those skills (and task-run) were updated from this branch; failed thread `workflow:decea...` archived; branch `chore/16-break-down-pilot-planning-into-tasks` deleted to drop the issue's linked branch; item #16 reset to Ready with run fields cleared.
- First reset tick hit GitHub API rate-limit responses; waiting for GraphQL limits to clear before retrying.
- Finding (observed on run 72f0...): `cli.mjs answer` refuses an open question because `controlCheck` looks for an ask step with `status === 'waiting'`, while T3 0.1.15 reports the open ask step with `status: 'running'` in `t3 workflow show --json` although the run is waiting at the ask and `t3 workflow questions --json` lists it; the pilot answered with `t3 workflow signal --run ... --wait ask-1`.

### Step 7.8 — planning item run and review-model refresh (run 073b562222d1d2e60b9992ac8577fe76)

- Attempt 1 (`fb0464bd...`) failed its first turn ("Workspace preparation fail..." from the pre-existing local branch/worktree) and stopped; tick restarted the planning item as attempt 2 with conductor restart comment 7759747789 at 04:56:07Z (restart's own `blocked` label). Attempt 2 (`073b562222d1d2e60b9992ac8577fe76`) started 04:57:09Z, proved the restart, launched thread `workflow:2628c3b9...`; first guard recorded (record: `told: opencode/ollama-cloud/deepseek-v4.1-flash:1017#high`, `reviewModel: ...1017#high`).
- During the first turn (turn-1 running 04:57:36Z–05:02:26Z), at 04:59:04Z the board readme `model.review` was changed from `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high` to `claudeAgent/claude-opus-5-5#medium`.
- A manual tick at 05:00:19Z–05:01:22Z (tick run `d3d1fa79...`) set the run record `refreshing: "sending"` while `told` was still the old cell and queued the refresh message to the planning thread. The first turn finished at 05:02:26Z with `{"kind":"done","phase":"item"}` after publishing task #19, closing the planning item #16 as completed (retiring outline #17 as not planned and replacing plan #18's body with the full task plan) and restoring the tasks folder from the tracker.
- The refresh message arrived after the plan ended, as the thread's next turn (ordinal 2, message text "The board's review model changed while this run is in planning: follow Review refresh ... Review model: claudeAgent/claude-opus-5-5#medium", run `073b...`); the thread answered "The plan is already finished: the run mark's `handoff` is `step-done`. The review refresh changes nothing..." and changed nothing: the worktree mark's `reviewModel` stayed `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high`, `handoff` stayed `step-done`; the run record later had `told: null`, `refreshing: "sending"` (item-check had removed told).
- Attempt 2 finished restart steps 12 to 14 (`restart-thread`, `restart-comment`, `restart-label` removed the restart's `blocked`) and `item-check-1` read the issue CLOSED; run ended completed at 05:02:44Z. Published task issue #19 "Add a ping function" (key `pilot-planning/pilot-planning/3`, Phase Feature, Area Functions, Status Ready, parent plan #18); plan issue #18 remains open with full plan; outline issue #17 closed NOT_PLANNED; planning item #16 closed COMPLETED.
- T3 showed the thread status `waiting` detail `agent turn-1` during the first turn; the conductor run's record showed the first guard's model and told cell.

### Step 7.7 — long wait in care (run 5faf3f73430d598b9cd8863f7ab050b8)

- Task issue #19 (`pilot-planning/pilot-planning/3` "Add a ping function") started as run `5faf3f73430d598b9cd8863f7ab050b8` at 2026-12-16T05:03:43Z (attempt 1). Implement turn finished; PR #20 opened (`https://github.com/raidenyn-shadow/conductor-workflow-scratch/pull/20`, head `456740358de5a82430197b7cfab810d16854ca3a`); `phase-care` written 05:13:15Z; `care-1-reviewer` at 05:13:19Z; `care-2` at 05:13:22Z; `care-2-wait` started 05:13:27Z.
- Baseline at 2026-12-16T05:13:42Z: run waiting at `care-2-wait`; journal/trace = 34 steps, `t3 workflow show --json` size 31250 bytes; run record `waiting: { kind: "care", pr: 20, wait: "care-2" }`; PR #20 has approval withheld (auto-merge armed).
- Waiting 24 hours from this point; next measurement to record journal size and one wake duration.
- After the refresh proof, the board readme `model.review` was restored from `claudeAgent/claude-opus-5-5#medium` to `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high` at 2026-12-16T05:15Z (read back true).

### Reinstall and repeated proofs after whole-branch review fixes (2026-12-16T05:45Z–)

Whole-branch review found 4 high and 3 low; code fixes `e0d1434f` and `fcb510d6` changed refresh send/read-back, care guard model resolution (all care turns), `cli.mjs answer` ask detection, update recheck, instant-wait marking, and the covered-head snippet. Re-review rounds 2 and 3 were run (round 3: code clean, only pilot proof open). Per tasks.md 7.6, the affected pilot steps were repeated on the final build:

- Ended old task run `5faf3f73...` with `cli.mjs cancel` at 05:45:33Z (it was at `care-4-wait`, 38 steps); waited for the scheduled tick run `369d4da6...` to finish; `cli.mjs install` at 05:46Z installed 74 files (`If a run does not use the new code, restart the T3 server.`), `cli.mjs check` exit 0. Installed `~/.t3/workflows/project-conductor/conductor.mjs` has task version 3 and tick version 2. Local installed skill copies of `task-run/references/care-github.md` were also synced from the branch.
- Branch protection for `main` remains `strict: true`, required `test` check, one approving review (`GET .../branches/main/protection` at 05:47Z). Temporary protection adjustments used while adding the scratch RFC fixture were restored to strict true / review count 1; GitHub now records the required `test` check with `app_id: 15368` (GitHub Actions) instead of `null` (the context name is unchanged). Restore to `strict: false` at pilot end as planned.
- Step 7.8 refresh proof repeated on run `26ef4ff781a46a0509df841566a135b2` (planning item #24 for new scratch milestone "Pilot refresh", RFC commit `031373d` on scratch main):
  - Setup: milestone `Pilot refresh` (milestone 2), plan issue #22, outline issue #23, planning item #24 (`Phase: Planning`, Status Ready, board item `PVTI_lAHOD4ARxs4BvpTSzhR8-R4`), item #19 moved to Backlog and its run fields cleared to free the single slot.
  - Run `26ef4ff7...` started 05:52:52Z; `claim-branch` finished 05:53:28Z; `guard-1-1` 05:53:28Z–05:53:29Z recorded (actual record `told: opencode/ollama-cloud/deepseek-v4.1-flash:1017#high`); `turn-1` started 05:53:29Z on thread `workflow:92d6cc88...`.
  - Board readme `model.review` changed at 05:53:31Z from `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high` to `claudeAgent/claude-opus-5-5#medium` (read back true) while `turn-1` was running.
  - Manual tick `43b96227...` ran 05:53:38Z–05:54:50Z. Its refresh steps for #24: entry 05:54:34Z, search 05:54:36Z–05:54:37Z found thread `workflow:92d6cc88...`, check 05:54:37Z–05:54:39Z returned `{ok: true, cell: "claudeAgent/claude-opus-5-5#medium"}`, sending 05:54:39Z, send 05:54:40Z–05:54:41Z returned true, sent 05:54:41Z, told 05:54:41Z. Run record after tick: `told: "claudeAgent/claude-opus-5-5#medium"`, `refreshing: "sent"`, while `turn-1` was still running. No read-back was attempted and the record kept `sent`.
  - Scheduled tick `10114087...` ran 05:54:54Z–05:56:21Z while `turn-1` was still running; it did not send a second refresh for #24 (no refresh step for #24; record stayed `refreshing: "sent"`, `told` unchanged).
  - `turn-1` finished 06:00:06Z with `done` phase `item`; it published task issue #25 "Add a pong function" (Ready, `pilot-refresh/pilot-refresh/3`) and closed planning item #24 as completed; `run-thread` 06:00:06Z–06:00:11Z; `item-check-1` read CLOSED 06:00:11Z; run completed 06:00:11Z.
  - The queued refresh message arrived as thread `workflow:92d6cc88...` turn ordinal 2 (message text "The board's review model changed while this run is in planning: follow Review refresh of the task-run skill. Use claudeAgent/claude-opus-5-5#medium for review."), after `turn-1` ended; the thread answered "The plan for this run is already finished (the run mark reads `step-done`), so the review-model refresh changes nothing." The worktree mark stayed at hand-off `step-done`; thread status completed with 7 messages. The run record at end had `told: null`, `refreshing: "sent"`.
  - Board readme restored to `model.review: opencode/ollama-cloud/deepseek-v4.1-flash:1017#high` at 06:01Z (read back true).

### Step 7.7 — long wait in care on final build (run aad069adb1ddbaa0777e670f9204d6d6)

- After the whole-branch fixes were installed, task issue #25 "Add a pong function" (`pilot-refresh/pilot-refresh/3`) started as run `aad069adb1ddbaa0777e670f9204d6d6` at 2026-12-16T06:01:49Z. PR #26 opened (`https://github.com/raidenyn-shadow/conductor-workflow-scratch/pull/26`, `feat/25-add-a-pong-function`, head `5ae038d2646e9fe019bc817611b7d736e8a4cefd`).
- `phase-care` written 06:21:56Z; care-1/auto-off at 06:21:56Z–06:22:06Z; care turn 4 06:22:14Z–06:25:27Z; care-3 06:25:27Z–06:25:33Z; care turn 5 06:25:34Z–06:28:26Z; care-4 failed 06:28:26Z–06:28:28Z on a transient GitHub GraphQL rate limit (`gh pr checks: exit 1: GraphQL: API rate limit already exceeded for user ID 260051398.`). The run paused twice (resume at 06:33:28Z failed at 06:33:31Z–06:33:33Z; resumed after the 06:44:47Z quota reset at 06:53:34Z), then completed care-4 (06:53:34Z–06:53:38Z), care-4-arm (done 06:53:38Z–06:53:42Z), care-5-reviewer (done 06:53:46Z–06:53:49Z), care-6 (06:53:49Z–06:53:53Z), and started `care-6-wait` at 06:53:53Z.
- Baseline at 2026-12-16T06:54:49Z on the final build: run `waiting` at `care-6-wait`, journal 40 steps, `t3 workflow show --json` size 39,477 bytes; run record `waiting: { kind: "care", pr: 26, wait: "care-6" }`. One wake measured by a care signal: command issued 06:54:49.844Z, delivered 06:54:51.290Z, wait ended 06:54:51.458Z and the next round `care-7` started 06:54:51.476Z (about 1.6s from CLI start, about 0.2s from delivery to the next step). `care-7` read the unchanged pull request and started `care-7-wait` at 06:54:55Z.
- Final waiting state left on the pilot board: run `waiting` at `care-7-wait`, journal 42 steps, `t3 workflow show --json` size 40,566 bytes; run record `waiting: { kind: "care", pr: 26, wait: "care-7" }`. The one-day observation is left running on the pilot board; this session completed the remaining change work now on the owner's instruction rather than waiting out the full 24 hours, so the day-long journal growth figure is not measured here.
- The earlier baseline on run `5faf3f73430d598b9cd8863f7ab050b8` (05:13:42Z, 34 steps / 31,250 bytes, PR #20) was superseded when the review fixes required a fresh install; that run was cancelled at 05:45:33Z.

### Pilot cleanup

- Board readme `model.review` restored to `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high` at 06:01Z (read back true).
- Scratch repository `main` branch protection restored to `strict: false` at 06:55Z (`GET .../branches/main/protection`: strict false, contexts ["test"], checks [{"context":"test","app_id":15368}], required approving reviews 1, enforce_admins true). The required check app id changed from null to GitHub Actions 15368 when protection was restored after the temporary fixture push; the context name and review rule are unchanged.
- Final pilot run `aad069adb1ddbaa0777e670f9204d6d6` (PR #26) is left waiting in care at `care-7-wait` (42 steps, 40,566 bytes) for the day-long wait observation.


### Owner instruction to complete now (2026-12-16T06:54Z)

- The owner instructed: "Leave it waiting 24 hours — WTF? We have to complete it now!" The full 24-hour long-wait observation and a new-build repeat of the older-build care/comment/branch-update proofs (7.3 and 7.5) were therefore not waited out or rerun; the pilot evidence from the older build stands, the final build repeated the refresh proof and recorded the long-wait baseline and one wake, and the pilot run `aad069ad...` is left waiting in care at `care-7-wait`.
- Head review of PR #196 then found two high findings and four low findings. The code fixes (board-thread notice on refused auto-off, close-session null/empty guard, `--body-file -` for comments, keeping an earlier `sent` refresh mark) and the corresponding tests are committed on the PR head; the pilot board was not reinstalled again after them because the owner had asked to complete the task now. The pilot proof items 7.6/7.7 are recorded with this owner waiver.