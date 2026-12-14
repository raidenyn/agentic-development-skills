Closes raidenyn/agentic-development-skills#187

A T3 workflow, `project-conductor-task`, runs one Ready task of a board that names this server: claim, plan turn, switch to the implement model in the same thread, apply turn, wait for the merge, end. No conductor thread takes part. It is installed by hand with `node skills/project-conductor/assets/conductor/cli.mjs install`. Nothing runs until a person installs it and a board's settings block says `conductor: server:<environment id>`, so live boards, which name the old conductor's thread, are not touched. The real run on the scratch board is in [`real-run.md`](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/changes/archive/2026-12-14-run-task-as-workflow/real-run.md).

## Acceptance criteria

| Criterion | State | Evidence |
|---|---|---|
| One run per task and attempt; subject the issue URL, tag the board URL, thread title the launch key | done | `src/conductor/lib/run-key.test.mts`; `server.test.mts` (`startRun` with `--key`); the real run's subject, tag and thread title |
| Look before claiming (Ready, unclaimed, trust rule incl. an untrusted edit), today's claim in today's order, finish or undo its own half-made claim, cancel releases only empty work, guard before every later write | done | `claim-look.test.mts` (untrusted body edit), `claim-owned.test.mts`, `claim-guard.test.mts`, `ledger.test.mts`, `ledger-release.test.mts`, `task-run-claim.test.mts`; real run: both claims went through, and a retried `claim-branch` returned `skip` |
| Each result kind takes its route; a done only after today's Advance checks; `waiting` gets its own wait; `stopped` ends with the reason and no further write | done | `result.test.mts` (a plan done with no head is refused), `advance.test.mts`, `task-run-routes.test.mts`; real run: `waiting` (background command, subagents), `question`, `done` |
| Switch: apply only after the thread reports the implement model with its effort and the fresh-session turn ended; half-done switch repeated; persistent failure stops with the plan kept; settings read anew each time; review cell and rounds passed unresolved | done | `switch.test.mts`, `task-run-switch.test.mts` ("an implement effort edited after the confirmation switches again before the apply turn"); real run: claudeAgent / Sonnet plan, Haiku switcher, opencode / DeepSeek apply in the same thread; in the second run an effort edited while the server was down (`#max` → `#low`) was the one the switch used |
| Templates: every placeholder filled or the render fails, outside text put in once; all fifteen in `skills/project-conductor/templates/` | done | `messages.test.mts` renders each of the fifteen |
| `task-run` with a `Run:` line: one step result per agent turn, none for the signal-only turn and the fresh-session reply, no watch, no report, plain stop as `stopped`, no task work on a person's message; stop hook accepts the new hand-offs; `Conductor thread:` unchanged | done, with one recorded limit (Sender, below) | `tests/integrations/task-run/workflow-run.test.mts` (24 tests), the added cases in `src/hooked-rules/conductor-stop.test.mts` and `run-mark.test.mts`; existing `task-run`, conductor and stop-hook tests pass, the only change to them being the version pins listed under Deviations |
| Install: entry file, modules and templates written; a second install removes dropped files; check reports a differing file | done | `src/conductor/lib/install.test.mts`, `cli.test.mts`; `pnpm run build:check` inside `pnpm run check` |
| Real run on the scratch board: claim to merged pull request, no conductor thread, two providers, a `waiting` turn; the record; Restart, Sender and Cost answered | done; `real-run.md` checked claim by claim against the recorded evidence in `evidence/` | [`real-run.md`](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/changes/archive/2026-12-14-run-task-as-workflow/real-run.md): two full runs (scratch pull requests #5 and #6), an idle run, a claim check after the fix |
| The guard holds before going on, after a wait, an answer, a retry and a server restart | done, with two restart gaps the owner accepted (Guard gaps) | Unit tests, each asserting nothing more is sent or written: `task-run-routes.test.mts` ("a board that names another server after an answer gives no answer turn and writes nothing"), `task-run-switch.test.mts` ("an apply guard that fails stops with its reason and gives no turn", "the agent unassigned before the second switch guard stops the run with no further write", "a restart before the apply turn runs phase-implement and its guard as new ops"), `task-run-claim.test.mts` ("replay walks the same path, and a journal runs no step again") |
| One pull request and follow-ups on the workflow path | done | `workflow-run.test.mts`: "one pull request is reused and the follow-up comes before it", "plain stops return stopped, and a failed branch check writes no mark" |
| Standard checks pass | done | `pnpm run check`, `node scripts/skills.mts validate` (0 errors; the 2 length warnings are on files this change does not touch), `claude plugin validate .` |

## Guard gaps

A guard runs as the code step right before every agent step, and every write step guards, writes and reads back inside one step. Two cases stay outside the run's control, because the engine has no hook between a step and the agent step after it:

1. **A server restart in the gap between a guard step and its agent step.** The turn starts on a guard that is older than the restart. This was not reproduced (the window is milliseconds wide); it is a known gap.
2. **A turn that dies in a restart is resumed by T3 itself, not by the run.** In the first real run, the server stopped during `turn-6`. T3 cancelled the thread's turn and, at start-up, queued it again with the notice "T3 Code restarted and resumed this turn". The workflow kept the step at attempt 1, so the resumed turn ran with no new guard. The run's next step (`check-6`) read the board again before the run wrote anything more. The resumed turn itself went on with its own work: it pushed, marked the pull request ready and merged it. No side effect repeated: the agent checked its tree and reran only a read-only reviewer.

The owner accepted both gaps for this pull request. Nothing written after a turn skips a guard; only the turn itself can start on an old guard.

**Recovery, one step.** If you took a task away while the T3 server was down (unassigned it, moved its Status, or pointed the board's `conductor:` line at another server), then once the server is back, cancel that task's run: in Workflows, open the run titled `<owner>/<repo>#<issue> attempt <n>` and press Cancel. From a shell, `t3 workflow cancel <run id>` does the same; `t3 workflow list` shows the id.

The cancel stops the resumed turn. The board stays as you left it, and anything the turn already pushed stays on the task branch. Checked on scratch issue #7 with an ordinary plan turn, not a resumed one: after the cancel the run is `cancelled`, its turn step `failed`, the thread interrupted, and nothing was written after the claim. Without the cancel, by design (not tested), the resumed turn finishes, and the run stops at its next step without writing anything.

A possible later improvement: ask T3 for a hook that sends a resumed agent step back through the run, so that it is guarded again.

## Contracts and code changed

- **New tool `src/conductor/`**, built to `skills/project-conductor/assets/conductor/`:
  - 21 modules and 27 test files, plus the fakes in `tests/support/conductor/`;
  - the entry `conductor.mts` and the command line `cli.mts` (`install`, `check`, `remove`, `start`);
  - the templates in `skills/project-conductor/templates/`;
  - it has no `tool.json` and no harness install (AGENTS.md says so).
- **Contracts:**
  - Run key: `<repo>#<issue> attempt <n> ready <stamp>`; the launch key `<repo>#<issue> attempt <n>` stays the thread title.
  - Step result: `done`, `question`, `waiting`, `stopped`.
  - Board registration: `conductor: server:<environment id>`, optional `boardThread`, and a new `model.switch` line.
- **`task-run`:** `SKILL.md` and the references `workflow-run.md` (new), `run-mark.md`, `ask-owner-github.md` and `follow-up-github.md` gain the workflow path, whose `step-*` hand-offs go into the run mark. The `Conductor thread:` path is unchanged.
- **`hooked-rules` 0.13.0 → 0.14.0:** `run-mark.mts` accepts the `step-*` hand-offs; the stop hook treats them as ended turns. (The branch first bumped 0.12.0 → 0.13.0; #191 then released 0.13.0 on `main`, so after the merge of `main` this pull request bumps to 0.14.0.)
- **Specs:** a new capability `conductor-workflow`; changes to `task-run-thread` and `conductor-phase-stop`.
- **Unchanged:** `skills/project-conductor/SKILL.md`, `references/run-github.md`, `references/triggers-github.md` and the old conductor's triggers.

## Size

Estimate: large, about 15 source modules with their tests, 15 templates, 2 skills and 3 specs.

Actual: 21 modules and 27 test files in `src/conductor/` (14,074 lines added in `src/` and `tests/`, most of them tests and fakes), 15 templates, 2 skills, 3 specs, 134 files in all. The modules are more than estimated because the functions have to stay within the lint limits.

## Open questions of the RFC

Answered in [`real-run.md`](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/changes/archive/2026-12-14-run-task-as-workflow/real-run.md):

- **Restart:**
  - A turn cut by a restart is resumed by T3 once, without the run.
  - The workflow does not resend the step.
  - No side effect repeated.
  - An open question survives a restart.
  - The run reads the board again after a restart: a board edit made while the server was down was used at the next guard and switch.
- **Sender:**
  - On both providers, the agent did no task work on a message from a person or from another thread.
  - A message from the `t3 thread send` CLI is queued behind a running turn and runs as its own turn.
  - A message from the MCP tool carries `senderThreadId` and is steered into the running turn.
  - **Limit:** the `Run:` line is the only check where a provider shows no message role. It proves a message belongs to the run, not who sent it.
- **Cost:**
  - The run's own steps spend no tokens. The only model it adds to a task is the switcher, 0.34–0.40M cache read on Haiku.
  - Today a task also needs the wakes that answer its reports, switch it and settle it, at a median 1.76M (Opus) or 4.31M (DeepSeek) each.
  - An idle run is one 4-second code step and 0 tokens.

## Left to task 2 (#188)

The issue copy of a question and its answer, and the label `blocked`, as the task says. Here a question is the engine's question only. In the second real run it was answered with `t3 workflow signal`.

## Assumptions that proved wrong

- **The scratch repository's auto-merge:** the plan expected `gh pr merge --auto` to fail there, since auto-merge is off, so that the owner would merge. With no required checks, `gh` merged at once, so the task agent merged both scratch pull requests itself, five to eight seconds after marking them ready (evidence `merge-commands.txt`, `pull-requests.json`). On a repository without branch protection, `task-run`'s finalize merges its own pull request.
- **`gh issue develop` needs no local git:** wrong. It creates and links the branch, then fetches it in the current folder, and fails outside a git checkout. The server's folder is not one, so the claim paused about five minutes until the engine retried the step: in both runs (5 min 13 s each), with the error recorded in the second. Fixed in this pull request: the claim now uses `createLinkedBranch` and needs no local git. Checked with a claim on scratch issue #7.
- **A 300-second foreground `sleep` in a plan turn:** Claude Code blocks it. The agent asked the owner instead, which exercised the question path.

## Discovered work, proposed as new tasks

- **The smoke test is blind to import failures.** In `tests/integrations/build/smoke.test.mts`, "every shipped .mjs is an importable module" passed while `claim.mjs` failed to import: its loop stops silently after `hook-runtime/send.mjs`. Proposal: import each `.mjs` in its own process, or find what ends the loop. During this task, every built module was imported on its own after each change.
- **Status Done after a merge:** the run sets no Status Done; the board's built-in "item closed" workflow does that on the live board. A board without that workflow keeps the item In progress. Proposal: let task 2's settle check that the workflow is on, or set Done itself.

## Deviations

- **Existing tests changed:**
  - `tests/integrations/hooked-rules/cli.test.mts`: the version pins `0.13.0` → `0.14.0` (against `main`), because `hooked-rules` got a new version. No assertion's logic changed.
  - `src/hooked-rules/conductor-stop.test.mts` and `src/hooked-rules/lib/run-mark.test.mts` only gained cases.
  - No other test that exists on `main` changed.
  - Tests written in this branch were changed in its own review rounds (the whole-branch fixes B1, B2, B4, 4.1, A11, 3.1) and by the claim fix: `board-writes`, `task-run-claim` and `ledger-release` now expect `createLinkedBranch` instead of `gh issue develop`.
- **The owner's steps in the real run were done by the implementing agent, at the owner's request:** the restart, the board edit, the messages and the merge.
  - The first run's plan phase ended before that, so its restart fell in the apply turn.
  - A second run covered the plan phase. There the restart fell in the wait for a question, not in a busy plan turn, because Claude Code refused the busy-wait the task asked for.
- **One fix after the review loop:** the claim branch fix (`createLinkedBranch`), found in the real run, is its own commit with tests.

## Effects on later tasks

- **Task 2 (#188):**
  - starts runs with the same `start` payload and run key;
  - must post the question and answer copies;
  - owns the restart and stuck cases this task leaves to T3's own resume (Guard gaps).
- **Task 3 (#189):** care turns replace the care pause; the templates for care and refresh are already installed.
- **Task 4 (#190):** onboarding writes `conductor: server:<id>` and `model.switch`.
