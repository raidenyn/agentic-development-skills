## Context

The workflow conductor (`src/conductor/`, specs `conductor-tick` and `conductor-workflow`) is complete and conducts a
pilot board. Both live boards, #5 and #6, still name an old conductor thread. Their old triggers are disabled, so nothing
runs for them now. `proposal.md` holds the named lists; `brainstorm.md` holds the owner's decisions.

Facts of the merged code this design builds on:

- A board is conducted only when its block's `conductor` equals `server:<environment id>` (`lib/preflight.mts`,
  `lib/settings.mts`). With any other value the tick reads nothing more and writes nothing. Every write asks again.
- The old wake writes nothing, Repair and Settle included, when the block's `conductor` is not its own thread id
  (`run-github.md`, Identity). An unknown key is a settings gap for it: Advance and Start stop, Repair and Settle do not.
- `register-hook` refuses a board that does not name this server (`freshBoard` in `lib/hooks.mts`).
  `status --check-triggers` without `--repair` reads any board.
- `install` refuses while a workflow run is unfinished or a claim entry is in the store. A changed definition needs a
  restart of the T3 server, which also interrupts running threads, so it is the owner's step.
- The agent is not an admin of `raidenyn/*` repositories. It is one of the scratch repositories.
- Task threads load `task-run` from the skills installed at account level. The released version already has the workflow
  path, so a board can move before this change is released.

## Goals / Non-Goals

**Goals:**
- Onboarding puts a board on the workflow with every check of today, and proves the platform before the board is active.
- Boards #5 and #6 move with one writer at any time, and the way back is tried before the first of them moves.
- Nothing of the old conductor is left in the skills, specs, hooked rules and tests, and no living rule is lost.

**Non-Goals:**
- New behavior of the tick or the task run.
- Moving board #4, or preparing other repositories.
- Changing the conductor stop hook, the decision policy or the Superspec copy.

## Decisions

### D1: `held` is a value of `conductor`

`conductor: held` means that no conductor acts on the board. `settings.mts` gets `isHeld(settings)`, true only for the
exact value. Only `freshBoard` in `hooks.mts` uses it: a hook may be registered when the board names this server or is
held. `status` prints `this server: no (held)`. `preflight`, `stillOurs` and every tick write stay as they are, so a held
board is as foreign to a tick as another server's board, and to an old wake as another thread's.

Alternatives are in `brainstorm.md`. A separate key was rejected too: the old conductor reads an unknown key as a gap,
and then its Repair and Settle still write.

### D2: The smoke run is a third workflow

`src/conductor/smoke.mts` holds a generator over the same operations as the tick, and `conductor.mts` registers it as
`project-conductor-smoke`, version 1, no trigger and no `onEnd`. `WORKFLOWS` in `server.mts` gains the name, so an install
waits for it too. Its payload is `{ board }`. In order, stopping at the first failure:

1. **settings**: read the board's readme, resolve `model.plan`, `model.implement` and `model.switch`, and verify the
   keeper folder. `model.switch` and the keeper folder are what the turns below need.
2. **store**: write, read back and delete the entry `project-conductor/smoke/<run id>`.
3. **turn**: one agent turn in a new thread on `model.switch` in the keeper folder, limit 5 minutes. The brief gives a
   random word and asks for it back with `t3_submit_output`. Code compares it.
4. **same thread**: a second turn with that turn's thread handle asks for the word of the first message, which its brief
   does not repeat, and to settle the thread. Code compares the word. Same limit of 5 minutes. A thread left unsettled is
   reported, not a failure.

It ends with `{ ok, checks: [{ name, ok, detail }] }`. `cli.mjs smoke --board <url>` starts it under a fresh key, waits as
`tick` does but for up to 15 minutes, prints one line per check and exits 1 unless `ok`. When the wait runs out it prints
the run id and that the smoke run has not finished, and exits 1. It writes nothing on GitHub. The engine adapter gets an
agent kind `smoke` whose result schema is `{ word: string }`; the two briefs are templates (`smoke.md`, `smoke-again.md`).

It does not exercise `ask`, the pull request wait or a trigger. A webhook or timer break shows in the trigger check and
in the first tick, which onboarding and every move record.

### D3: Onboarding

It takes the board URL and runs in any thread. The survey, the plan, the agreement and the dry run are as today. The
write order after the agreement:

| # | Step | Writes | Today's checks it keeps |
|---|---|---|---|
| 1 | Preflight | none | login, scope, board, who conducts it |
| 2 | Fields | the three fields | all |
| 3 | Repositories | task keys | project, push, keys, trust, approval rule |
| 4 | Discovery | none | new, from `conductor-tick` "Board discovery" |
| 5 | Workflow | `cli.mjs check`, then `install --project <folder>` when files differ or no keeper folder is set | new |
| 6 | Settings block | the whole block with `conductor: held` | keys kept, models resolved and confirmed |
| 7 | Secret | none by the agent: the owner runs `cli.mjs secret` | no secret in a thread |
| 8 | Smoke run | none on the board | new |
| 9 | Hooks | the owner runs `register-hook` per repository | registration and its check |
| 10 | Activation | `conductor: server:<id>` | the block is read back byte for byte |
| 11 | Skills and report | none | skills confirmation, report, repeatability |

- **Who conducts it.** No block, no `conductor`, or `held`: go on. This server: the board is active, so steps 6 to 10 only
  compare: a difference, such as a missing `model.switch` or a new repository's hook, is planned and written as on a first
  run, without a hold. The smoke run is not repeated, and a run that finds no difference writes nothing. Another server: stop with the owner's step. Any
  other value is an old conductor's thread id: stop, unless no item is assigned to the agent or has a "Run thread", no
  scheduled task is bound to that thread, and it has no running or queued turn; then the plan shows `conductor` as a
  change. This is the rule board #4 will need.
- **Board thread.** `boardThread` defaults to the thread onboarding runs in. A value already there is kept unless the
  owner names another.
- **Waiting for the owner.** In steps 7 and 9, and in step 5 when an install replaced files, the agent prints what the
  owner must do (the secret, the hooks, the restart of the T3 server) and ends its turn. An install refused because a run
  of another board is unfinished is reported with the run ids, and onboarding waits there; it never cancels a run. Any failure up to step 9
  leaves the board held, and the report says which step to repeat.
- **Discovery.** A check with no write. The discovery lists a board when the agent can reach a repository of the board's
  owner. A link is no remedy: GitHub links a board only to a repository of the same owner, which the discovery then finds
  anyway. A board it cannot list stops with the owner's step: access to such a repository. The hint of a hand tick for
  such a board names the same step instead of a link.
- **Hook states.** `status --check-triggers` records when it ran, and a missed event from before that time is no longer
  diagnosed. So the survey, a dry run and a repeat run use a new `--read-only` form that writes no store entry.
- **Outputs.** Every command's output that could hold the hook URL stays in the owner's terminal. The agent runs only
  `status --check-triggers`, whose output is redacted.

### D4: The specs

- `conductor-rules` receives the requirements of `conductor-wake` that `conductor-tick` and `conductor-workflow` cite, with
  their names unchanged, so each citation changes only its capability name. "Wake" becomes "tick", the T3 tool names that
  only a thread can call become the result they must have, and sentences on reports, the launch line and the conductor
  thread go. It also receives the content of the instructions, which no other spec holds, as the templates are today.
- `conductor-tick` states the hook registration, the trigger check, the missed event and the three end conditions in full.
- OpenSpec refuses a MODIFIED requirement that drops or renames a scenario. So a scenario whose name is old but whose case
  is still true keeps its name with new text, such as "Old conductor run unchanged", which now says that such an
  instruction starts nothing. A requirement whose cases are gone is removed, and a new one with another name holds what stays.
- The delta cannot change a spec's Purpose. The Purposes of `task-run-thread`, `board-onboarding` and `conductor-tick` are
  edited in `openspec/specs/` with the removal, and the one the archive makes for `conductor-rules` right after it.
- `conductor-wake` and `conductor-triggers` get REMOVED entries for every requirement. This change's `.openspec.yaml`
  sets `retire_capabilities: true`, without which the archive stops on an empty spec.

Where the behavior of a requirement that is not moved lives now:

| Removed | Now |
|---|---|
| Wake procedure exists; Wake message; Wake order | `conductor-tick`: Tick workflow; Board lock and tick order |
| Model selection options as an object; Model switch read-back | `conductor-workflow`: Model resolution; Switch with a fresh session |
| Parallel limit | `conductor-tick`: Slots and Start |
| Claim order: thread launch and failures | `conductor-workflow`: Claim writes |
| Start instruction: attempt; review lines; Apply instruction: leading command | `conductor-rules`: Start instruction; Apply instruction; Instruction command character; `conductor-workflow`: Run key; Restart run |
| Reports: judged, blocked, order, stops, handled, act, not idle, mismatches, care, half-done switch, dropped | `conductor-workflow`: Step result; Result routes; Checks of a done result; Switch with a fresh session; Care rounds |
| Wake report and its parts; Restart a task: report | `conductor-tick`: Status and controls; Board thread notices; Restart |
| The wake checks its own identity | `conductor-tick`: Preflight fails closed; Tick writes are guarded |
| Stuck threads: reports come first | `conductor-tick`: Stuck threads; Protections come before Repair, Stuck and restarts |
| Parked message and its parts | `conductor-tick`: Board thread notices; Status and controls |
| Refresh, its thread, message and fence | `conductor-tick`: Refresh the review model of a planning run |
| The documented fences | the unit tests in `src/conductor/` |
| Item run reports are reported only | `conductor-workflow`: Item run |
| `conductor-triggers`, whole | `conductor-tick`: Webhook verification; Webhook coalescing; Webhook secret file; Register the webhook; Trigger check and missed events; End of the board |

### D5: `task-run`

The workflow run becomes the only conductor run. A mark without `run` is a leftover: the thread does no task work on it
and says that the owner controls the task from the board thread. `workflow-run.md` is folded into `SKILL.md`'s routing but
keeps its file, so links hold. What changes in meaning:

- The two phases end with the `done` result. `care-github.md` keeps the rules a care turn follows and loses the entry
  line, the report, the watch and the routing.
- Every owner question is the `question` result. `ask-owner-github.md` keeps Park and the brainstorm entry, and loses the
  comment, label and answer commands, which the run's code makes. `conductor-workflow` "Owner question on the issue" states
  the comment's form and the safeguards itself.
- One sentence maps older texts: where the policy or a schema step says to ask in the task's T3 thread, return `question`;
  where it names the phase report, return `done`.
- The mark's old `handoff` values are no longer written. The stop hook still accepts them, unchanged.
- The spec keeps the names "Workflow run: …", so the delta stays readable. References to removed requirements go.

### D6: One move

The record of every step, with its time and the read that proves it, goes into `move-record.md` in this change folder, and
a summary of it into the pull request. The thread that runs this change makes the moves.

1. Ask the owner for the go and for the board thread. Save the old block in the record.
2. Run the checks of onboarding steps 1 to 5 (fields, keys, projects, installed files), so the hold is short.
3. Write `conductor: held`, read it back. Nothing but the old conductor's own running turn can still write.
4. No open item is assigned to the agent or has a "Run thread". A claim found here: put the saved block back, let the old
   conductor finish it, woken by hand as in step 7 while its triggers are disabled, and start again at 3.
5. Delete the two old triggers, with their ids in the record.
6. The old thread has no running and no queued turn.
7. Repeat the read of step 4. A claim found here was made by a wake that was already running at the hold, and the triggers
   are gone. Put the old block back and wake the old thread by hand ("Run one wake …") whenever the claim needs it, until
   the claim has ended. No trigger is made again for this. Then start again at 3; step 5 then finds nothing to delete.
8. The thread's scheduled tasks are still none. When one is back, delete it and repeat 6 to 8.
9. Write the new block, still `held`: `boardThread` and `model.switch` added, every other valid key as it was.
10. Smoke run.
11. The owner registers the hooks in their terminal; the agent runs the trigger check.
12. Write `conductor: server:<id>`, read it back. This ends the hold.
13. Record the next tick of the board: a task it started, or that it found nothing to do.

While a move waits for a claim to end, in either direction, the board's current conductor still starts tasks. So its startable
Ready items are set to Backlog first; the record lists them, and they are set back after the move.

Before step 3 for board #6: set #31 to Backlog, unassign #190 and set it to In review. Both are the owner's decision. #31
stays in Backlog afterwards until the owner sets it Ready.

### D7: Moving back

Tried on the agent-owned board "task-run scratch" (`https://github.com/users/raidenyn-shadow/projects/5`) before board #5
moves. The board first moves forward by D6, then back, then forward again.

The board has to be prepared, with the facts read on 2026-12-17: all its milestones are closed, so the old conductor sees an
ended board, disables its triggers and skips the automatic check; four of its items are Ready; and the old thread has the
old title form. Its two old triggers are gone, so the first forward move deletes none, and the second one proves the
deletion. Before the first forward move: create an open milestone on `task-run-scratch` that holds one board item in
Backlog, set `task-run-scratch` #20, #21, #22 and `task-run-scratch-2` #1 to Backlog, and rename the old thread to
`task-run scratch Conductor`. `task-run-scratch-2` has no T3 project: a repository gap, expected in every report. The
record lists the changes, and they are undone at the end.

1. The board has no unfinished run and no claimed item, an ended run with a claim left included. While one exists the board
   keeps naming this server, because a run's guard, its release and the owner's controls all refuse a board that does not.
   Wait for it, or let the owner cancel it.
2. Save the new block. Write `conductor: held`. Wait until every tick and task run that started before it has ended, since a
   write whose check passed just before the hold can still land. Then read runs and claims again. One found here: write `server:<id>` back and
   start again at 1. A timer tick that comes now must write nothing: the record holds its run id and its result for the
   board.
3. Write a block the old conductor accepts: the saved old one, with the old thread id, the original `reconcileMinutes`
   and neither `boardThread` nor `model.switch`, but with `conductor: held` until step 5.
4. The old thread must exist and be unarchived, else the move back stops here.
5. Write the old `conductor`. The old thread makes its two triggers again by "Check the triggers", with a secret the owner
   gives it, and registers the repository's hook for the new URL.
6. One manual wake passes preflight and its report names no gap but the repository gap above. No item of the board is Ready, so it starts nothing.

Step 5 comes after the old `conductor` is written because the old trigger check runs only in an onboarded conductor
thread. Between the two only the old conductor can write, so there is still one writer.

The case "a draining timer wake makes the timer again" is arranged on the same board during a forward move: with
`reconcileMinutes: 2` and the hook disabled, an issue is closed; when the next timer wake has passed its identity check, the
hold is written and the triggers are deleted while that wake still runs. The open milestone keeps the board from counting
as ended, which would skip the check. Step 8 must find and delete the new timer. When
three tries do not hit that window, an integration fixture runs the documented automatic check on a thread without a
timer, and the record says which of the two was used. The fixture is retired with the removal.

### D8: Tests

Tests follow the order of the work. New code is written test first: unit tests for `isHeld`, the hook guard, the smoke
generator and the command; an integration test `onboarding.test.mts` that reads the skill text (steps, order, no launch
line, no secret card, every `cli.mjs` command it names exists). Retired tests are mapped in the pull request, one row per
test case, from this start:

| Retired | What stays is proved by |
|---|---|
| `attempt-print` | `lib/run-key.test.mts`, `lib/board.test.mts` |
| `judge` | `lib/result.test.mts`, `task-run-routes.test.mts` |
| `launch-line` | `lib/run-key.test.mts` for the board URL; the line itself is removed |
| `parked` | `lib/status.test.mts` |
| `plan-item`, `planning-item` | `lib/ready.test.mts`, `item-run.test.mts`, `lib/messages.test.mts`, `lib/settle.test.mts` |
| `refresh` | `lib/refresh.test.mts`; its checks of `run-mark.md` move to `tests/integrations/task-run/` |
| `restart-recovery` | `lib/repair.test.mts`, `lib/stuck.test.mts`, `lib/restart.test.mts`, `lib/restart-table.test.mts`, `lib/admission` cases in `task-run-admission.test.mts` |
| `switch-care` | `lib/switch.test.mts`, `task-run-switch.test.mts`, `lib/care.test.mts` |

A case whose behavior stays and that no unit test proves gets one before its old test goes.

## Risks / Trade-offs

- [A hand-made wake on board #6 before its move releases #190 and starts its own run] → the triggers are disabled and the
  owner was told not to wake it; #190 is unassigned before the move.
- [A held board has nobody to repair a claim] → the hold is written only after the preparations, and a claim found puts
  the old block back.
- [An install needs a T3 restart, which interrupts this thread and others] → the owner makes it, asked once, when no
  workflow run is unfinished. The plan continues from the record.
- [The old scratch thread is gone] → checked before the trial. Then the `conductor` line is taken out of the scratch
  board's block and the owner starts a new old-style conductor there from the released skill.
- [Moved text changes a rule by accident] → the deltas are generated from the current specs with a list of exact
  replacements, and a check compares every moved scenario name with its source.
- [Platform break in a part the smoke run skips] → trigger check, first tick and the RFC's accepted Labs risk.
- [Board #4 has no conductor after the merge] → the owner knows; the pull request says it, and onboarding can take it.
- [The change is large] → the size was the owner's decision; the pull request has three parts that are reviewed in order.

## Migration Plan

1. Code and onboarding; `pnpm run check` passes. Commit, open a draft pull request.
2. Install the branch's build. It is refused while a run is unfinished: on 2026-12-17 the pilot run
   `aad069adb1ddbaa0777e670f9204d6d6` (`conductor-workflow-scratch#25 attempt 1`) was waiting. The owner answers or cancels
   such a run; the agent does not. Then the owner restarts T3, and `cli.mjs check` prints nothing.
3. Scratch board: forward with the smoke run, back, forward. This is also the board onboarded from the branch.
4. Board #5, then board #6, each after the owner's go.
5. Removal of the old conductor, its specs and tests. `pnpm run check` passes.
6. Before the merge: read both live blocks again; neither names an old thread.

**Rollback.** Until step 5 is merged, a board goes back by D7 with main's files. When the change is abandoned, every moved
board goes back, main's build is installed again, and the branch is dropped. After the merge there is no way back but the
git history.

## Open Questions

None. The go and the board thread of each move are asked at that moment.
