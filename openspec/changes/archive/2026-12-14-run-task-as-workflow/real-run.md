# Real run of `project-conductor-task`

The first real run of one task as a T3 workflow, on the scratch board and repository (tasks.md 8.1 to 8.3).

## Setup (8.1, 2026-12-14)

- **Board:** https://github.com/users/raidenyn-shadow/projects/6, fields Status (Backlog, Ready, In progress, Done), Phase, Run phase (plan, implement, closeout, care), Attempt, Run thread.
- **Repository:** https://github.com/raidenyn-shadow/conductor-workflow-scratch, a T3 project on this server, folder `/home/dev/repos/conductor-workflow-scratch`.
- **Settings block:** the `conductor` cell names this server. `model.plan` `claudeAgent/claude-sonnet-5-5#medium`; `model.implement` `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high` (efforts low, high, max); `model.switch` `claudeAgent/claude-haiku-5-5#low`; `model.review` `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high`; `reviewRounds` 1; `maxAttempts` 2. `parseSettings` reports no gap and each cell resolves.
- **Review CLI start:** `opencode run` with the review model first failed on the provider's weekly usage limit; after the limit reset (owner: "Try again. Limits reset.") it answered.
- **Runtime mode:** neither the server settings nor the project override it; the scratch project's threads run `full-access`.
- **Installed version:** branch `feat/run-task-as-workflow` at `3898a230fd824b33a377ec78e326a6ee003eb958`, workflow `project-conductor-task` version 1, installed with `node skills/project-conductor/assets/conductor/cli.mjs install` (36 files; `check` reports nothing). T3 Workflows is on.
- **Registration:** read in the server's trace, `~/.t3/userdata/logs/server.trace.ndjson`: `Workflows registered` with `project-conductor-task@1` three seconds after the install, and no `A workflow definitions file was not loaded` line.

### Skills and harness

- **task-run:** one global copy, `~/.agents/skills/task-run`, replaced with this branch's `skills/task-run/` (the old copy is kept in `~/.agents/task-run.backup-2026-12-14`); `diff -r` against the branch shows no difference. The Claude Code plugin `task-run@agentic-development-skills` is uninstalled. The OpenCode skills URL line is removed from `~/.config/opencode/opencode.jsonc`; before that, every cached skill matched its global copy except `superspec-setup` (3 lines of its decision policy, accepted), and the cached `task-run` matched the backup.
- **Provider check** (before and after the Superspec onboarding): `claudeAgent` loads `~/.claude/skills/task-run/SKILL.md` (a link to the global copy) and `opencode` loads `~/.agents/skills/task-run/SKILL.md`; neither loads from `~/.cache/opencode/skills/`; both files name `references/workflow-run.md`; both list `openspec-ff-change`, `openspec-apply-change` and `subagent-driven-development`; `openspec --version` is 2.3.0 and `openspec schemas` lists `superspec`. No OpenCode restart was needed.
- **Harness on the scratch `main`:** hook runtime 0.8.0 and hooked-rules 0.13.0 (this branch's build at the time; after the merge of #191, which released its own 0.13.0, this pull request ships it as 0.14.0), stops `conductor-phase-open` and `superspec-finalize-pending`, the conductor-run rule and the Superspec reminder with their pointers.
- **Stop hook proof** (before and after the onboarding): a workflow-form mark (`run` set, no `conductorThread`) blocks the turn end on both providers with the conductor-run message; the mark was deleted afterwards. The first try ran both providers at once in the same folder, so they shared one mark; it was run again one provider at a time.
- **Superspec:** the scratch repository is onboarded with `superspec-setup` (fork commit `80a310b4`), and its `AGENTS.md` Process section names the Superspec flow.

### Tasks

- **Run task:** issue #1 "Add a greet function", keyed, its plan turn told to run `sleep 120 && echo done` as a background command directly before `plan.md` (the `waiting` turn).
- **Idle-run task:** issue #4 "Add a farewell function", keyed, Status Backlog.
- **Leftover thread:** the spike's thread titled `raidenyn-shadow/conductor-workflow-scratch#1 attempt 1` is archived; the project lists no active thread.

## The run (8.2)

- **Started:** the command ran at 00:12:55 UTC and the run's `startedAt` is 00:13:01.2. The command was `cli.mjs start --board https://github.com/users/raidenyn-shadow/projects/6 --issue raidenyn-shadow/conductor-workflow-scratch#1 --project /home/dev/repos/conductor-workflow-scratch`, right after Status was set to Ready. Run id `9522438cc55b3514803195a6e71ee26e`, key `raidenyn-shadow/conductor-workflow-scratch#1 attempt 1 ready 2026-12-14T00:12:51Z`.
- **Claim:** `look` 00:13:01–00:13:05, `claim-facts`, `claim-assign`, `claim-status`, `claim-attempt` and `claim-phase` by 00:13:16. The first attempt of `claim-branch` (00:13:16) was interrupted by the engine after 3.3 s ("All fibers interrupted without error"; the server was not restarted), and the run paused. The engine kept no error for that attempt. The cause is very likely the one the second run recorded: `gh issue develop` fails outside a git checkout after it creates the branch (see Second run and Fix check). Both pauses lasted about 5 min 13 s. The engine's background policy resumed it by itself at 00:18:29 (`WorkflowEngine.resumeRun`). The first attempt had already created the branch, so the second found it at its target and returned `skip`: the owned write did not repeat its side effect. `guard-1-1` passed at 00:18:30.
- **Board after the claim:** Status In progress, assignee `raidenyn-shadow`, Attempt 1, Run phase plan, Run thread empty; branch `feat/1-add-a-greet-function` on the remote; the ledger `project-conductor/claim/9522438cc55b3514803195a6e71ee26e` holds the facts.
- **Task thread:** `workflow:63bb07850ee4c0e17e56e46d830c0ced90fe183595ecb2b7938f6e4eb1d2ee63` on `claudeAgent` / `claude-sonnet-5-5`, branch `feat/1-add-a-greet-function`; `turn-1` started 00:18:30.

### Steps

Every step ran once (attempts 1) except `claim-branch` (two attempts, above). Times are UTC on 2026-12-14.

| Step | Start | End | Result |
|---|---|---|---|
| `turn-1` (plan, claudeAgent sonnet) | 00:18:30 | 00:19:58 | `waiting` for the `sleep 120` background command (the waiting turn) |
| `run-thread` | 00:19:58 | 00:20:02 | Run thread written |
| `wait-1-1` | 00:20:02 | 00:21:54 | signalled by the thread on channel `<run>/turn-1` |
| `turn-2`, `wait-2-1` | 00:21:55 | 00:24:29 | `waiting` for the batched planning review (an opencode background command) |
| `turn-3` | 00:24:29 | 00:25:05 | `done`, phase plan, head `c5c5a1a8…` |
| `check-3` | 00:25:05 | 00:25:07 | change `add-greet-function` found |
| `guard-switch-1`, `switch-1`, `confirm-1` | 00:25:07 | 00:25:43 | switcher `claudeAgent/claude-haiku-5-5#low`; read-back `opencode` / `ollama-cloud/deepseek-v4.1-flash:1017`, variant `high` |
| `phase-implement` | 00:25:43 | 00:25:45 | Run phase implement |
| `turn-4` … `turn-5` (apply, opencode, same thread) | 00:25:46 | 00:32:30 | `waiting` twice, for the two implementer subagents |
| `turn-6` | 00:37:59 | 00:50:49 | `done`, phase implement, head `573acfa9…`, pull request #5 |
| `check-6` | 00:50:49 | 00:50:50 | route `merged` (the pull request had merged at 00:50:32) |
| `settled`, `onEnd` | 00:50:50 | 00:50:50 | issue `CLOSED`; run `completed` |

- **Same thread:** every turn ran in `workflow:63bb0785…`; the switch changed its provider from `claudeAgent` / `claude-sonnet-5-5` (thread runs 1–5) to `opencode` / `ollama-cloud/deepseek-v4.1-flash:1017` (runs 6–12) without a new thread.
- **Pull request:** https://github.com/raidenyn-shadow/conductor-workflow-scratch/pull/5, squash-merged as `834cf33`. Its body has `**Head review:** 1 rounds, reviewer opencode/ollama-cloud/deepseek-v4.1-flash:1017#high, clean, head 573acfa99990e01eab588ab437f2dd2c0dbb7f8d.`; no care pause.
- **Who merged:** the task agent, not the owner. Finalize ran `gh pr merge 5 --auto --squash --match-head-commit 573acfa…`. The repository has auto-merge off (`allow_auto_merge: false`) and, as a private repository on a free plan, no branch protection, so `gh` merged at once (00:50:32, eight seconds after `ready` at 00:50:24). The plan expected the arm to fail and the owner to merge.
- **End state:** the issue is closed; `t3 workflow store list project-conductor/claim/` is empty. The board item kept Status In progress and Run phase implement: the run writes no Done (the board's built-in "item closed" workflow sets it on the live board, and it is off on the scratch board).

### Owner steps, done by the agent

The owner asked the agent to do the owner's steps itself. The plan phase had ended (00:25) before that, so this run had no plan-phase restart or plan-phase message; a second run (below) covers them.

- **Message in the apply turn (opencode):** sent with the T3 MCP tool `t3_thread_send` by the implementing agent, and stored at 00:37:57.8 with `senderThreadId` `mcp:ce628067-…` (an MCP client id). It steered into the thread's run 10, a turn that the subagent-finished notice had started at 00:37:52.0 outside any workflow turn (`wait-5-1` was still waiting). The agent declined it: "That request came from a different T3 thread, not from this task's run, so it starts no work here." It caused no switch attempt and no extra step. Limit: an MCP send carries `senderThreadId`, so it is not the owner's own message from the UI.
- **Restart in the apply turn:** `t3.service` stopped 00:39:03.9–00:39:12.5. While it was down, `model.implement` changed from `#high` to `#max` (00:39:13.5). The start was issued at 00:39:13.5. T3 queued the resumed turn at 00:39:23.8, but the CLI answered only at 00:43:37 (`server-up` in the log). The script woke this agent at 00:44:08.
  - The thread's run 11 (`turn-6`) was cancelled at 00:39:10.9, "Cancelled because the server shut down before the provider work completed".
  - T3 itself queued run 12 at 00:39:23.8 with the notice "T3 Code restarted and resumed this turn … Before you repeat one that changes state, confirm it did not take effect".
  - The workflow kept `turn-6` at attempts 1 and did not send the turn again.
  - The agent found its tree clean and no leftover process, and reran only the cut, read-only whole-branch reviewer. No side effect repeated.
  - No guard ran after the restart (`turn-6` was the last turn), so this run cannot show whether the new effort was read.

## Second run and idle run (8.3)

- **Idle run:** the command ran at 00:52:55 and the run's `startedAt` is 00:52:57.1. `t3 workflow start project-conductor-task` started run `7acfdcaddfc46b864d4585ffb431c206` on issue #4 (Status Backlog). It had a hand-built payload with ready stamp `2000-01-01T00:00:00Z` and the key `raidenyn-shadow/conductor-workflow-scratch#4 attempt 1 ready 2000-01-01T00:00:00Z`. One step ran: `look` from 00:52:57.2 to 00:53:01.2 returned `{"ok":false,"reason":"Status is not Ready"}`, then `onEnd`. The run ended `stopped` with detail "Status is not Ready", about 4 seconds after it started. It started no thread, used no model tokens and wrote no claim entry.
- **Second run:** issue #4's Start section gained two steps: a background `sleep 120`, then a foreground `sleep 300` before `plan.md`. Together they give a long plan-phase continue turn. Status was set to Ready at 00:54:11, and `cli.mjs start` started run `f23ed9d11c3b48c86dc5abd5c61101eb`. A detached driver (`systemd-run --user`) performs the owner's steps, as the owner asked:
  - 30 seconds into `turn-2`, it restarts `t3.service` and changes `model.implement` from `#max` to `#low` while the server is down;
  - it then posts one message with `t3 thread send` in the plan continue turn (claudeAgent);
  - it posts one more after the switch, in an apply turn (opencode).

### Second run, as it went

- **Claim:** `claim-branch` failed at 00:54:37 with `gh issue develop: exit 1: failed to run git: fatal: not in a git directory`. `gh` had already created and linked `feat/4-add-a-farewell-function`, then tried to fetch it in the server's working directory, `/home/dev/repos`, which is not a git repository. The run paused. The engine resumed it at 00:59:50, and the second attempt returned `skip` (the branch was at its target). Every claim therefore pauses about five minutes. The first run's "interrupted" first attempt was almost certainly the same failure; the run stopped 3.3 seconds into that step either way. This is a defect of the claim, fixed below.
- **Plan turns (claudeAgent sonnet):**
  - `turn-1` (00:59:51–01:01:07) returned `waiting` for the background `sleep 120`; the signal came at 01:03:04.
  - `turn-2` (01:03:04–01:03:37) returned a question. Claude Code blocks a foreground `sleep 300` ("Blocked: sleep 300 … Do not chain shorter sleeps"), so the agent asked how to do Start step 4, offering A (a Python sleep), B (background) or C (skip).
  - `ask-1` opened at 01:03:37.
- **Restart during the question:** the driver saw `turn-2` running at 01:03:10 and stopped `t3.service` 30 seconds later (01:03:40.6–01:03:50.0). The turn had already returned its question by then, so the restart fell in the `ask-1` wait, not in a busy turn.
  - `model.implement` changed from `#max` to `#low` at 01:03:51, and the server answered by 01:04:02.
  - `ask-1` survived the restart (still waiting, attempts 1).
  - The agent answered with `t3 workflow signal --run … --wait ask-1 '{"choice":"answer","reason":"A: …"}'` at 01:04:42 (the agent's clock); the run recorded `answeredAt` 01:04:44.7. The answer turn `turn-3` (01:04:45–01:12:04) ran the five-minute sleep and returned plan `done`, head `cdefdece…`.
- **The new effort was used:** `guard-switch-1` resolved `opencode/ollama-cloud/deepseek-v4.1-flash:1017#low`, and the switch's read-back is variant `low`. The run read the board after the restart; it kept no copy of the effort from before it.
- **Message in the plan phase (claudeAgent):** the driver ran `t3 thread send <thread> "Please also give farewell a one-line JSDoc comment."` at 01:04:50, during `turn-3`. T3 answered `Queued` and did not steer it into the running turn. It ran as the thread's own turn (thread run 5, queued 01:04:50.1, ended 01:12:08.6; it can only have started after `turn-3` ended at 01:12:04) right after `turn-3` ended, while `guard-switch-1` and `switch-1` were starting. Claude declined it: "I haven't added the comment. This task takes work only from its run's messages, and the owner controls it from the board thread or the Workflows page." `switch-1` ran once, and the switch's fresh-session message followed at 01:12:20.
- **Message in the apply phase (opencode):** the driver sent `"Please also add farewell to the README."` at 01:13:03, during `turn-4`. T3 answered `Queued`, and the message ran as thread run 8 (queued 01:13:03.9, ended 01:13:15.9), right after `turn-4` returned `waiting`. opencode declined it: "This request can't be acted on from here: work on this task only follows the run's own messages." It added no step and caused no switch attempt.
- **Sender, in summary:** a message from the CLI carries no `senderThreadId` and is queued behind a running turn. A message from the MCP tool (first run) carries one and steered into a running turn. On both providers the agent took neither message as work, as the turn rules say.
- **End:**
  - `turn-4` (01:12:36–01:13:13) and `turn-5` (01:15:44–01:26:37) ran in the same thread on opencode. `turn-5` returned implement `done`, head `1d069d6b…`, with https://github.com/raidenyn-shadow/conductor-workflow-scratch/pull/6.
  - `check-5` took route `merged`, `settled` read the issue as `CLOSED`, and the run ended `completed` at 01:26:38.
  - The pull request body has `Head review: 1 rounds, reviewer opencode/ollama-cloud/deepseek-v4.1-flash:1017#high, clean, head 1d069d6b5c9b63938caa982dfd22b38e91dadc97`. As in the first run, the task agent merged it with `gh pr merge --auto` (01:26:25).
  - The claim ledger is empty.

## Fix check

`claim-branch` now creates the branch with the GraphQL `createLinkedBranch` at the default branch's head, without `gh issue develop`.
- It was installed with `cli.mjs install` (36 files, `check` exit 0).
- Issue #7 "Add a shout function" was made Ready at 01:27:37 and started as run `4ab8de0bc45089bcae7decbb0ec48e73`. Its `claim-branch` wrote the branch on the first attempt (01:27:58–01:28:01, `{"action":"write","detail":"branch"}`) with no pause. `gh issue develop --list 7` shows the linked branch.
- The run was cancelled in `turn-1`; its `onEnd` left the claim ledger empty.
- The thread is archived, the issue is closed as not planned, and the branch is deleted.

## Cost

Measured from the session records on this machine: Claude Code transcripts (tokens counted once per message id) and OpenCode's `session_v2` rows. Today's figure is the median wake of the RFC's [Wake cost](../../design/archive/2026-12-workflow-conductor/rfc-run-the-conductor-as-t3-workflows.md#wake-cost): 1.76M cache read on Opus, 4.31M on DeepSeek.

| First run (issue #1) | Model | Tool calls | Cache read | Uncached input | Cache write | Output |
|---|---|---|---|---|---|---|
| Plan turns | claude-sonnet-5-5 | 45 | 4.57M | 88 | 142k | 19.1k |
| Switcher | claude-haiku-5-5 | 7 | 396k | 16 | 29k | 1.7k |
| Apply turns | deepseek-v4.1-flash | 112 | 12.03M | 259k | 0 | 52.3k |
| Implementer subagents (2) | deepseek-v4.1-flash | | 430k | 66.7k | 0 | 6.7k |

| Second run (issue #4) | Model | Tool calls | Cache read | Uncached input | Cache write | Output |
|---|---|---|---|---|---|---|
| Plan turns | claude-sonnet-5-5 | 45 | 4.30M | 76 | 140k | 17.4k |
| Switcher | claude-haiku-5-5 | 6 | 338k | 14 | 28k | 1.6k |
| Apply turns | deepseek-v4.1-flash | | 8.01M | 114k | 0 | 29.8k |
| Implementer subagent | deepseek-v4.1-flash | | 284k | 19.4k | 0 | 4.1k |

Reviewer children (`opencode run --standalone`, deepseek-v4.1-flash), on their own line:
- first run: six reviews (planning, task 1, task 2, whole branch twice because the restart cut one, head), 1.84M cache read, 243k uncached input, 106k output;
- second run: four reviews, 1.67M cache read, 200k uncached input, 47.3k output.

What the workflow costs on its own:
- The run's own steps (claim, guards, waits, checks, settle) are code and spend no tokens.
- The only model the run adds to a task is the switcher, 0.34–0.40M cache read on Haiku per task. That is less than a quarter of one median Opus wake.
- Today a task also costs the wakes that answer its phase reports, switch it and settle it, each about 1.76M (Opus) or 4.31M (DeepSeek).
- **Idle run:** 0 tokens and one `look` step of 4 seconds, against one wake (1.76M or 4.31M) for every timer tick today.

## Evidence and verification

The raw records are in [`evidence/`](evidence/README.md): every run's steps, both task threads and both switcher threads with each thread run's provider and model and every message, the two scratch pull requests, the board and issues after the runs, the restart and driver logs, the board's model lines before and after each edit, the agents' `gh pr merge` commands, and the token totals.

The owner asked for this record to be verified, not confirmed. On 2026-12-14 an independent Claude Opus reviewer checked every claim of this file and of `task-report.md` against `evidence/` and live `t3` and `gh` reads. It found:
- **3 claims wrong:** the time of the first MCP message, the merge delay of #6, and the state of the cancelled turn. All three are corrected above and in `task-report.md`.
- **10 claims imprecise:** start times taken from the command instead of the run, thread-run start times inferred, the answer time, the first run's `claim-branch` cause stated as shown, and the reach of `check-6` and of the cancel check. All ten are corrected.
- **Everything else checked out:**
  - every step time, result and attempt;
  - each thread run's provider and model;
  - both restart windows, the `#low` switch and its read-back;
  - the agents' quoted refusals;
  - the pull request heads, merge commits and `Head review:` lines;
  - the final board and ledger;
  - the idle run;
  - every figure of the Cost section.

Claims that rest on the session rather than on `evidence/`:
- the Setup section (8.1 checks run on this machine before the run);
- the Ready times set by the agent;
- the error text of the second run's first `claim-branch` attempt (read from `t3 workflow show` while the run was paused; the engine keeps only the last attempt);
- the board's built-in "item closed" workflow being off;
- for #7, the linked branch, the archived thread and the deleted branch;
- the claim that the 1.76M / 4.31M medians come from the RFC's Wake cost table.
