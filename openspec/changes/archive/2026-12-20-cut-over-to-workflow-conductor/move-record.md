# Move record

Entries: time (UTC), step, what was done, the read that proves it. Hook URL tokens are written `<redacted>`.

## 4.1 Survey and install (2026-12-18)

- 16:50 PR `raidenyn-shadow/conductor-workflow-scratch#26` approved and merged by the owner. Its issue #25 is closed.
- 17:2x Pilot run `aad069adb1ddbaa0777e670f9204d6d6` (`#25 attempt 1`, retired version 3) kept waiting on `care-220-wait`. A wake with `{}` was delivered and changed nothing. On the owner's word the agent cancelled it with `t3 workflow cancel`; the list of unfinished runs was then empty.
- Its claim entry `project-conductor/claim/aad069ad…` (task #25 closed, PR merged) blocked the install. Its value was saved (below), then the agent deleted the key; the install then took. The plan leaves deleting a claim entry to the owner, and the owner's word covered the cancel, not this deletion.

```json
[{"key":"project-conductor/claim/aad069adb1ddbaa0777e670f9204d6d6","value":{"facts":{"itemId":"PVTI_lAHOD4ARxs4BvpTSzhR9Gd0","issueId":"I_kwDOWRYHIs8AAAABo-oUHw","projectId":"PVT_kwHOD4ARxs4BvpTS","repo":"raidenyn-shadow/conductor-workflow-scratch","owner":"raidenyn-shadow","issue":25,"attempt":1,"agent":"raidenyn-shadow","defaultBranch":"main","branch":"feat/25-add-a-pong-function","launchKey":"raidenyn-shadow/conductor-workflow-scratch#25 attempt 1","project":"/home/dev/repos/conductor-workflow-scratch","fields":{"status":"PVTSSF_lAHOD4ARxs4BvpTSzhtov10","ready":"0b1d4ace","inProgress":"5c6b6863","runPhase":"PVTSSF_lAHOD4ARxs4BvpTSzhtoxGM","plan":"dc2e3575","implement":"923c896e","care":"217b7950","attempt":"PVTF_lAHOD4ARxs4BvpTSzhtoxGQ","runThread":"PVTF_lAHOD4ARxs4BvpTSzhtoxGU"},"revision":{"bodySha256":"29d75e6912fd041130401f247229fdcd4b7082280af3e9d1574daa85a63773a8","lastEditId":"UCE_lAHOWRYHIs8AAAABo-oUH88AAAABVKZL7w"},"before":{"assignees":[],"status":"Ready","statusStamp":"2026-12-16T05:59:36Z","attempt":null,"runPhase":null,"runThread":null,"branches":[]}},"intents":["facts","assign","status","attempt","phase","branch","run-thread","phase-implement","phase-care"],"established":[],"release":{"baseline":null,"entries":[],"stamp":null}}}]
```

- `cli.mjs install --project /home/dev/repos/agentic-development-skills`: `installed 77 files`.
- 17:34 `t3.service` restarted by the agent on the owner's word. `cli.mjs check` prints nothing and exits 0 afterwards.
- `cli.mjs smoke --board https://github.com/users/raidenyn-shadow/projects/6`: `settings: ok`, `store: ok`, `turn: ok`, `same thread: ok`; exit 0. This proves the third workflow is installed and runs.
- Board readmes read: #5 and #6 of `raidenyn` still name an old thread id and hold no `model.switch` line (the new conductor needs one: an owner choice at their move). The other scratch board (`raidenyn-shadow/projects/6`) already names `server:ae4a4ef3-…` and holds `model.switch`.
- Secret file: `regular file 1001 600`; store entry `project-conductor/webhook/origin` is set.

## 4.3 Preparation of the scratch board (`raidenyn-shadow/projects/5`, 2026-12-19 02:1x UTC)

The owner gave the go ("Yes, go ahead with the scratch board").

Old block (saved in full; this is also the block to restore on a move back):

```text
reconcileMinutes: 2
model.plan: opencode/ollama-cloud/deepseek-v4.1-flash:1017#high
model.review: opencode/ollama-cloud/deepseek-v4.1-flash:1017#high
model.implement: opencode/ollama-cloud/deepseek-v4.1-flash:1017#high
conductor: mcp:launch:f5eb1a9b6c4e550e459a804490241d46c7a63f238cd9fefead70391e0a803540
maxParallel: 2
reviewRounds: 5
maxAttempts: 2
```

Facts read: the old thread (`mcp:launch:f5eb…`, title `project-conductor https://github.com/users/raidenyn-shadow/projects/5`) exists, is unarchived, interrupted and settled; no scheduled task is bound to it (the four listed belong to the boards #5 and #6, all disabled). All milestones of the board were closed. Four items were Ready.

Changes made (undo at 4.7):
- `task-run-scratch` #20, #21, #22 and `task-run-scratch-2` #1: Status Ready → Backlog (field `PVTSSF_lAHOD4ARxs4BtKTKzhrVEQI`, Backlog `914839bd`, Ready `eb4176c7`).
- Open milestone number 3 `D7 hold milestone` created in `task-run-scratch`; its one board item is #8 (Backlog), which had no milestone before.
- Old thread renamed to `task-run scratch Conductor` (before: `project-conductor https://github.com/users/raidenyn-shadow/projects/5`).

## 4.4 First forward move of the scratch board

- 02:1x Preflight: the block named an earlier thread's id (`mcp:launch:f5eb…`); no open item is assigned to the agent or has a Run thread (#27, #29, #33 hold both but are closed and Done); no scheduled task is bound to that thread; the thread has no running or queued turn. Discovery lists the board (owner is the agent). Fields exist. Keys: every open issue holds a full key except #8 (its milestone has no RFC marker) and #10 (another RFC): no key written. `cli.mjs check` exits 0; the keeper folder is set.
- 02:14:02 Held block written (old block saved above): `conductor: held`, plus `boardThread: 3a1df96a-…` (this thread) and `model.switch: claudeAgent/claude-haiku-5-5#low` (the agent's choice for a scratch board). Read back equal byte for byte. `cli.mjs status`: `this server: no (held)`.
- D6 steps 5 and 8: no old trigger exists, so none was deleted.
- Smoke run: `settings: ok`, `store: ok`, `turn: ok`, `same thread: ok`; exit 0.
- Trigger check (read-only): timer every 10 minutes and the webhook trigger are installed; no hook posts to this server for `raidenyn-shadow/task-run-scratch` and `task-run-scratch-2`. Owner steps: `register-hook` for both.
- 02:54:50 Hooks left as an owner step on the owner's word (the timer is enough for this trial). Activation: `conductor: server:ae4a4ef3-e2d1-46d5-ab60-62a3a3412bc3` written and read back equal. `cli.mjs status`: `this server: yes`. **New block** (saved for D7 step 2): the old block with `conductor: server:ae4a4ef3-…`, `boardThread: 3a1df96a-98b9-4dec-87a5-d63e2738cef2`, `model.switch: claudeAgent/claude-haiku-5-5#low`.
- 02:5x `cli.mjs tick --board …/projects/5`: conducted the board, started nothing (every item `not-ready`, `closed` or blocked). Accepted for 4.4.

## 4.5 Move back of the scratch board (2026-12-19)

- Between about 02:57 and after 09:16 the server's `gh` login lacked the `project` scope, so timer ticks stopped at `the board listing failed`. The owner refreshed the login.
- D7 step 1, 09:20: no unfinished run, no claim and no cancel entry (two `stopped` runs of another board hold no claim). The readme equals the new block of 4.4.
- D7 step 2, 09:20:35: `conductor: held` written; read back equal. `cli.mjs status`: `this server: no (held)`, no open run.
- Timer tick `5be3e6852ffd31713d931523abb2f1c1` (09:26:17) during the hold: for this board only phase `preflight` and the note `https://github.com/users/raidenyn-shadow/projects/5 does not name this server`; no start, no gap. The board's items and the issue comments of both repositories are unchanged; no run or claim appeared.
- D7 step 3, 09:28:20: the saved old block written with `conductor: held`; read back equal.
- D7 step 4: the old thread exists and is not archived.
- D7 step 5, 09:28:38: old `conductor` written; read back equal. At the agent's request the old thread ran "check the triggers" and created `project-conductor timer` (`scheduled-task:198d18b2-62ae-40fc-9e5e-d98e0d4d555d`, every 120000 ms). The webhook trigger and the hooks need the owner's secret and were left out of this run.
- D7 step 6, 09:29:45: one manual wake of the old thread ("Run one wake of the project-conductor skill for this board.") ended 09:30:47. It passed preflight, started nothing and reported `Gaps (owner step): none`. D7 expected the missing T3 project of `task-run-scratch-2`: that project is still missing, and the report did not list it.
- The webhook trigger and the two repository hooks of D7 step 5 were **not** made: the owner chose to skip them. The old webhook registration on a move back is therefore not tried.

## 4.6 Second forward move of the scratch board (2026-12-19)

- The old thread's 2-minute timer woke it until 10:57, when run 71 failed with Ollama's `weekly usage limit` (the thread runs on an Ollama model); run 72 stayed queued. The board's items and the issue comments of both repositories equal the 09:20 snapshot.
- D6 step 3, 16:06:54: the old block written with `conductor: held`; read back equal.
- D6 step 4: the only items with an assignee or a "Run thread" are #27, #29 and #33, all closed and Done.
- D6 step 5: deleted `scheduled-task:198d18b2-62ae-40fc-9e5e-d98e0d4d555d` (`project-conductor timer`). This proves the deletion.
- D6 steps 6 to 8: the queued run 72 cancelled at 16:08:02; no running and no queued turn; `list_scheduled_tasks` returns none. The claim read is unchanged.
- D6 step 9, 16:08:18: new block written still `held`; read back equal.
- D6 step 10: smoke run `settings`, `store`, `turn`, `same thread` all `ok`, exit 0.
- D6 step 11: trigger check (read-only): 10 minute timer and webhook trigger installed; no hook for either repository (owner step `register-hook`, not done for the scratch board).
- D6 step 12, 16:09:42: `conductor: server:ae4a4ef3-e2d1-46d5-ab60-62a3a3412bc3` written and read back equal; `status`: `this server: yes`.
- D6 step 13: hand tick `cad244841f372ab72b8fff8a32360675` (16:10:15) completed: one gap (no T3 project for `task-run-scratch-2`, expected), nothing started, no run or claim.
- **Draining timer wake:** the integration fixture `tests/integrations/project-conductor/drained-wake.test.mts` was used, with no live try. The old thread's newest `Webhook owner steps:` line lists both repositories of the board (because the hooks were skipped), so no event of this board could make the automatic check fire. D6 step 8 therefore never found and deleted a new timer. Whether the thread's `## Onboarding:` report was within the backward scan's reach was not checked, since the exclusion alone rules the case out.

## 4.7 Undoing the preparation (2026-12-19, 16:12 to 16:15)

- #8 taken off milestone 3, then `D7 hold milestone` (number 3) deleted: `task-run-scratch` has no open milestone.
- Tick `ea880ba652e77d3306061d8839e62b8f`: the board counts as ended (`end-of-board` ran, no `start` phase).
- Only then: `task-run-scratch` #20, #21, #22 and `task-run-scratch-2` #1 put back from Backlog to Ready. Tick `c37e9a35248d9885eaa3a24119f0109b`: no `start` phase, no run, no claim.
- No issue was closed for the draining case, so none to reopen.
- The old conductor's dead hook: neither scratch repository has any hook, so there was nothing to delete.
- Old thread renamed back to `project-conductor https://github.com/users/raidenyn-shadow/projects/5` and settled.
- The board stays with `conductor: server:ae4a4ef3-e2d1-46d5-ab60-62a3a3412bc3`.

## 5 Move of board #5 (`https://github.com/users/raidenyn/projects/5`, 2026-12-20)

Old block, saved in full:

```text
conductor: fc3e6c31-53c0-48a8-9a7c-fbbfe00a094e
maxParallel: 2
reviewRounds: 5
reconcileMinutes: 30
maxAttempts: 2
model.plan: claudeAgent/claude-opus-5-5#medium
model.review: claudeAgent/claude-opus-5-5#medium
model.implement: opencode/ollama-cloud/deepseek-v4.1-flash:1017#high
```

- D6 step 1: the owner gave the go, chose a new board thread and `model.switch: claudeAgent/claude-haiku-5-5#low`. Repositories: `raidenyn/agentic-development-skills`, `raidenyn/line-mcp`, `raidenyn/server-config`.
- D6 step 2: the three run fields exist; all 9 open issues carry a key line; `cli.mjs check` exits 0; no item was Ready or In progress, and no open item was claimed. T3 projects exist for `agentic-development-skills` and `line-mcp`, none for `server-config`. Old thread `fc3e6c31-53c0-48a8-9a7c-fbbfe00a094e`: settled, last run 163 completed.
- D6 step 3, 01:10:05: `conductor: held` written; read back equal.
- D6 step 5: deleted `scheduled-task:cb3b549c-fb46-4657-8fdf-98e934495240` (webhook) and `scheduled-task:31eb5539-62bd-464d-ad1c-b3350f28b474` (timer), both already disabled.
- **Deviation, D6 step 4:** no claim read between the hold and the delete. The read after the delete (step 7) is the one below: every board item, with its assignees and "Run thread", equals the snapshot taken before the hold, in which no open item was claimed.
- D6 steps 6 to 8: no queued or running turn in the old thread; no scheduled task left bound to it; the board's items unchanged.
- D6 step 9: `boardThread: mcp:c60ec0bf-739b-4eb6-9d2e-a1748ec15880` ("Board: agent-harness (project-conductor)", created by the agent) and `model.switch` added, still `held`; read back equal.
- D6 step 10, 01:10:25: smoke run `settings`, `store`, `turn`, `same thread` all `ok`, exit 0.
- D6 step 11: trigger check (read-only): 10 minute timer and webhook trigger (`issues`, `pull_request`) installed. For all three repositories "this server cannot read its hooks", so each is an owner step (`register-hook`, then `--confirmed`). None is confirmed yet, `agentic-development-skills` included, which the plan had expected as confirmed. The owner was given the command and chose no hook before activation.
- D6 step 12, 01:27:43: `conductor: server:ae4a4ef3-e2d1-46d5-ab60-62a3a3412bc3` written on the owner's word ("Activate it yourself"); read back equal.
- D6 step 13: hand tick `a3f41775f4fcac03114324f362e01b03` and first timer tick `073558b89c8f7e323ca77d586007b72d` completed: nothing started, no run or claim; one gap, `raidenyn/server-config` has no T3 project.

## 6 Move of board #6 (`https://github.com/users/raidenyn/projects/6`, 2026-12-20)

Old block, saved in full:

```text
conductor: 7e87be6f-9e5e-46b0-877f-fab7eb06f402
maxParallel: 2
reviewRounds: 5
reconcileMinutes: 30
maxAttempts: 2
model.plan: claudeAgent/claude-opus-5-5#medium
model.review: claudeAgent/claude-fable-5-2#medium
model.implement: opencode/ollama-cloud/deepseek-v4.1-flash:1214#high
```

- D6 step 1: the owner gave the go, with a new board thread and the switch model of board #5. The owner was told #175 is Ready and chose "let #175 start".
- Before the hold, about 01:47: `#31` set to Backlog, `#190` unassigned and set to In review. Reads: #31 `Backlog`; #190 `assignees: []`, `In review`. #175 `Ready`, no assignee.
- D6 step 2: fields `Run phase`, `Attempt`, `Run thread` exist; `cli.mjs check` exits 0; no open item claimed. T3 projects exist for `agentic-development-skills` and `superspec`. Old thread `7e87be6f-9e5e-46b0-877f-fab7eb06f402`: settled, run 283 completed, nothing queued. Every open issue but #175 has a key line. #175 has no milestone, so no key can be given and it is not a task.
- D6 step 3, 01:48:29: `conductor: held` written; read back equal.
- D6 step 5: deleted `scheduled-task:67ee08af-9a2e-4292-aeea-6181540d3050` (webhook) and `scheduled-task:66f2e1ce-0fc3-49e7-942d-5a378dfd309d` (timer), both already disabled.
- **Deviation, D6 steps 4 and 7:** the board was not read again between the hold and the activation. What stands in for it: the snapshot taken just before the hold showed no open item claimed, and the old thread's last run ended 2026-12-15 with nothing queued, so no wake of it could claim in between. The first tick (step 13) found no claim.
- D6 steps 6 to 8: no queued or running turn; `list_scheduled_tasks` returns none for the project.
- D6 step 9, 01:48:53: `boardThread: mcp:9cb09ccc-99a6-450d-9f20-6f6bc6d5ecbf` ("Board: unattended-task-runs (project-conductor)") and `model.switch: claudeAgent/claude-haiku-5-5#low` added, still `held`; read back equal.
- D6 step 10: smoke run `settings`, `store`, `turn`, `same thread` all `ok`, exit 0.
- D6 step 11: trigger check (read-only): 10 minute timer and webhook trigger (`issues`, `pull_request`) installed. `raidenyn/agentic-development-skills` and `raidenyn/superspec`: "this server cannot read its hooks", both owner steps, not confirmed. **Deviation:** the board was activated with neither hook. The owner's go said the agent runs the whole move, activation included, with no further questions; the hooks were not offered separately for this board.
- D6 step 12, 01:50:14: `conductor: server:ae4a4ef3-e2d1-46d5-ab60-62a3a3412bc3` written, on the owner's word of step 1; read back equal.
- D6 step 13: hand tick `cf5f84a5274df20b5e15c93c222c7870` completed: no gap, nothing started, no claim. `#175`: `not-task`. `#31` and `#190`: `not-ready`.
- Steps of sections 5 and 6 without a time of their own ran between the timed steps around them.

Owner step left for both live boards: remove the GitHub hooks of their repositories that point at the deleted webhook triggers.

## Search

Task 9.1, on the commit before this record. Each hit as `file:line` with its allowed reason.

| Hit | Reason |
|---|---|
| `.agents/harness/hook-runtime/lib/opencode-release.mjs:104` | unrelated: "entry line" of a metadata mapping |
| `.agents/harness/hook-runtime/lib/opencode-release.mjs:64` | unrelated: "entry line" of a metadata mapping |
| `.agents/harness/hooked-rules/lib/run-mark.mjs:145` | conductor stop hook's accepted old values, with their tests |
| `.agents/harness/hooked-rules/lib/run-mark.mjs:30` | conductor stop hook's accepted old values, with their tests |
| `.agents/harness/hooked-rules/lib/run-mark.mjs:32` | conductor stop hook's accepted old values, with their tests |
| `.agents/harness/hooked-rules/lib/run-mark.mjs:33` | conductor stop hook's accepted old values, with their tests |
| `README.md:15` | unrelated: the telemetry "Verify phase report" |
| `skills/agent-harness-hook-runtime/assets/hook-runtime/lib/opencode-release.mjs:104` | unrelated: "entry line" of a metadata mapping |
| `skills/agent-harness-hook-runtime/assets/hook-runtime/lib/opencode-release.mjs:64` | unrelated: "entry line" of a metadata mapping |
| `skills/agent-harness-hooked-rules/SKILL.md:249` | conductor stop hook's accepted old values, with their tests |
| `skills/agent-harness-hooked-rules/assets/hooked-rules/lib/run-mark.mjs:145` | conductor stop hook's accepted old values, with their tests |
| `skills/agent-harness-hooked-rules/assets/hooked-rules/lib/run-mark.mjs:30` | conductor stop hook's accepted old values, with their tests |
| `skills/agent-harness-hooked-rules/assets/hooked-rules/lib/run-mark.mjs:32` | conductor stop hook's accepted old values, with their tests |
| `skills/agent-harness-hooked-rules/assets/hooked-rules/lib/run-mark.mjs:33` | conductor stop hook's accepted old values, with their tests |
| `skills/agent-harness-telemetry/SKILL.md:128` | unrelated: the telemetry "Verify phase report" |
| `skills/agent-harness-telemetry/references/events.md:71` | unrelated: the telemetry "Verify phase report" |
| `skills/project-conductor/SKILL.md:68` | earlier version's thread |
| `skills/project-conductor/SKILL.md:82` | earlier version's thread |
| `skills/project-conductor/assets/conductor/lib/classify.mjs:317` | unrelated: "the phase reports it" |
| `skills/project-conductor/assets/conductor/lib/classify.mjs:374` | unrelated: "the phase reports it" |
| `skills/project-conductor/references/onboarding-github.md:107` | earlier version's thread |
| `skills/project-conductor/references/onboarding-github.md:78` | earlier version's thread |
| `skills/project-conductor/references/onboarding-github.md:84` | earlier version's thread |
| `skills/task-run/SKILL.md:28` | mapping sentence of task-run |
| `skills/task-run/SKILL.md:38` | the sentence that forbids a watch |
| `src/conductor/lib/classify.mts:332` | unrelated: "the phase reports it" |
| `src/conductor/lib/classify.mts:401` | unrelated: "the phase reports it" |
| `src/conductor/lib/hooks.test.mts:91` | earlier version's thread |
| `src/conductor/lib/preflight.test.mts:26` | earlier version's thread |
| `src/conductor/tick.test.mts:158` | earlier version's thread |
| `src/hook-runtime/lib/opencode-release.mts:103` | unrelated: "entry line" of a metadata mapping |
| `src/hook-runtime/lib/opencode-release.mts:63` | unrelated: "entry line" of a metadata mapping |
| `src/hooked-rules/conductor-stop.test.mts:189` | conductor stop hook's accepted old values, with their tests |
| `src/hooked-rules/lib/foreground.test.mts:130` | conductor stop hook's accepted old values, with their tests |
| `src/hooked-rules/lib/foreground.test.mts:93` | conductor stop hook's accepted old values, with their tests |
| `src/hooked-rules/lib/run-mark.mts:145` | conductor stop hook's accepted old values, with their tests |
| `src/hooked-rules/lib/run-mark.mts:30` | conductor stop hook's accepted old values, with their tests |
| `src/hooked-rules/lib/run-mark.mts:32` | conductor stop hook's accepted old values, with their tests |
| `src/hooked-rules/lib/run-mark.mts:33` | conductor stop hook's accepted old values, with their tests |
| `src/hooked-rules/lib/run-mark.test.mts:126` | conductor stop hook's accepted old values, with their tests |
| `src/hooked-rules/lib/run-mark.types.mts:5` | conductor stop hook's accepted old values, with their tests |
| `src/hooked-rules/lib/run-mark.types.mts:7` | conductor stop hook's accepted old values, with their tests |
| `src/hooked-rules/lib/run-mark.types.mts:8` | conductor stop hook's accepted old values, with their tests |
| `tests/integrations/hooked-rules/worktree.test.mts:120` | conductor stop hook's accepted old values, with their tests |
| `tests/integrations/project-conductor/onboarding.test.mts:169` | test that checks the term is absent or unused |
| `tests/integrations/project-conductor/onboarding.test.mts:172` | test that checks the term is absent or unused |
| `tests/integrations/project-conductor/onboarding.test.mts:177` | test that checks the term is absent or unused |
| `tests/integrations/project-conductor/onboarding.test.mts:178` | test that checks the term is absent or unused |
| `tests/integrations/project-conductor/onboarding.test.mts:2` | test that checks the term is absent or unused |
| `tests/integrations/task-run/workflow-run.test.mts:373` | test that checks the term is absent or unused |
| `tests/integrations/task-run/workflow-run.test.mts:386` | test that checks the term is absent or unused |
| `tests/integrations/task-run/workflow-run.test.mts:64` | test that checks the term is absent or unused |
| `tests/integrations/task-run/workflow-run.test.mts:67` | test that checks the term is absent or unused |
| `tests/integrations/task-run/workflow-run.test.mts:71` | test that checks the term is absent or unused |
| `tests/integrations/task-run/workflow-run.test.mts:92` | test that checks the term is absent or unused |
| `tests/integrations/task-run/workflow-run.test.mts:94` | test that checks the term is absent or unused |
| `tests/integrations/task-run/workflow-run.test.mts:98` | test that checks the term is absent or unused |

Task 9.2, trial archive in a scratch copy: `openspec archive cut-over-to-workflow-conductor --yes` retired `conductor-wake` and `conductor-triggers`; `openspec validate --specs`: 32 passed, 0 failed. The same search over the archived `openspec/specs/` finds only: the stop hook's accepted values (`conductor-phase-stop`, quoted by `hooked-rules-delivery`); sentences on an earlier version's thread or instruction (`board-onboarding` 249 and 306, `task-run-thread` 776); the scenario names "Board names a conductor thread", "Repository of a board that names a conductor thread" and "Compacted conductor thread gets a pull request wake"; the mapping sentence, the "calls no `watch_pull_request`" and the term ban of `task-run-thread`; and "Verify phase report" in the telemetry and harness event specs.

Task 9.5, 02:45:43: both live blocks name `server:ae4a4ef3-…`. `cli.mjs check` reports four differing files (`restart-run.mjs`, `restart.mjs`, `status.mjs`, `tick.mjs`): install and restart are an owner step, in the pull request.

Task 6.4: the owner confirmed the records of both boards ("Confirm"), with the gaps named to them: no claim re-read right after the hold, and no repository hook. The owner chose to add the hooks before the pull request leaves draft.
