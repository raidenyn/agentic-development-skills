# Move record

Entries: time (UTC), step, what was done, the read that proves it. Hook URL tokens are written `<redacted>`.

## 4.1 Survey and install (2026-12-18)

- 16:50 PR `raidenyn-shadow/conductor-workflow-scratch#26` approved and merged by the owner. Its issue #25 is closed.
- 17:2x Pilot run `aad069adb1ddbaa0777e670f9204d6d6` (`#25 attempt 1`, retired version 3) kept waiting on `care-220-wait`. A wake with `{}` was delivered and changed nothing. On the owner's word the agent cancelled it with `t3 workflow cancel`; the list of unfinished runs was then empty.
- Its claim entry `project-conductor/claim/aad069ad…` (task #25 closed, PR merged) blocked the install. Its value was saved in the session scratchpad, then the key was deleted; the install then took.
- `cli.mjs install --project /home/dev/repos/agentic-development-skills`: `installed 77 files`.
- 17:34 `t3.service` restarted by the agent on the owner's word. `cli.mjs check` prints nothing and exits 0 afterwards.
- `cli.mjs smoke --board https://github.com/users/raidenyn-shadow/projects/6`: `settings: ok`, `store: ok`, `turn: ok`, `same thread: ok`; exit 0. This proves the third workflow is installed and runs.
- Board readmes read: #5 and #6 of `raidenyn` still name an old thread id and hold no `model.switch` line (the new conductor needs one: an owner choice at their move). The scratch board already names `server:ae4a4ef3-…` and holds `model.switch`.
- Secret file: `regular file 1001 600`; store entry `project-conductor/webhook/origin` is set.

## 4.3 Preparation of the scratch board (`raidenyn-shadow/projects/5`, 2026-12-19 02:1x UTC)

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

## 4.4 First forward move of the scratch board (in progress)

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
