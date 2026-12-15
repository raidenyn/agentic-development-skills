Every code task is test-first: write the failing unit tests named by the spec scenarios, then the code. Tests use the fake engine and injected `Deps` and clock; none starts an outside program or reads wall-clock time. All source is in `src/conductor/`; never edit `skills/project-conductor/assets/` by hand, run `pnpm run build`.

## 1. Probes (run before planning, 2026-12-14)

The engine probes and both spikes ran on this server before this list was written; design D2, D4, D9, D9a and D10 hold the results, and no stop condition fired. One step is left:

- [ ] 1.1 Copy the probe results of design D2 into the pull request report (10.5).

## 2. Keys, operations, store records

- [x] 2.1 `lib/run-key.mts`: the canonical board URL and tag, `try <k>`, the restart key, the launch key; tests for the URL forms and "Restart started again by the owner".
- [x] 2.2 `lib/ops.mts` and `engine.mts`: the operations `within`, `start`, `runs`, `cancel`, `signal`, `awaitEnd`, `skip`, store `update` and `entries`, and the webhook payload; extend the fake engine so two generators can interleave.
- [x] 2.3 Payload schema with the two variants (ordinary: `ready`, attempt 1; restart: `resume`, `restart`, `branch`, optional `worktree` and `takeoversSeen`, attempt of at least 2; optional `admittedBy`); tests for every refused mix. Raise the workflow `version`.
- [x] 2.4 Run record `project-conductor/run/<run id>` (spec "Run record"): fields, claim state written with the ledger change, the end written before the ledger is deleted, the thread id, the deletion rule.
- [x] 2.5 Stop reason codes: one code per stopped exit, with the test that drives the run to every exit.

## 3. Task run changes

- [x] 3.1 Look and the claim writes inside the board's pool; the recount that leaves out the run and its item; `skipped` with "no free slot"; the hold check skipped inside the pool. This task creates the shared in-use count in `lib/ready.mts`, which 5.5 reuses.
- [x] 3.2 Guard: the `blocked` hold on `<run id>/hold` with the 24 hour bound, the run's own question label and the restart's own label exempt.
- [x] 3.3 Cancel purposes in `onEnd`: `{purpose, nonce}` matched against the cancel reason; `settled`, `restart`, `stopped` keep the claim; `released` runs the release decision; no purpose keeps the claim and posts the takeover record. Replace #187's release on a hand cancel and its tests.
- [ ] 3.4 Takeover record (`Taken over by the owner.`, `Attempt: <n>.`, `Run: <run id>.`): on the choice "take over" with the choice recorded first, on an owner's cancel of a run holding a claim, the pre-proof verification of a cancelled restart run, once per attempt.
- [x] 3.5 Owner question on the issue: the six steps, the label states `foreign`, `adding`, `own`, `none`, `released`, the replay by label events, the answer comment and the label decision; the choices `answer` and `take over`; the parked route (the `Parked: <reason>.` line, the parked reason in the ledger and the notice). This task creates the notice send in `lib/owner.mts` with the once-only entry `notice/<run id>`, which 8.1 reuses, using the templates of 3.6; the run also sends its wait-timeout and care-pause notices, each tested once.
- [ ] 3.6 Templates for the question, answer, takeover and restart comments and every `board-notice.md` reason; one-pass rendering tests.
- [x] 3.7 Restart run: the proof inside the pool (with the trust check, `takeoversSeen` and the label events), `restartLabel` `held` or `foreign`, the proof again after a hold, the label check in every guard up to step 14, established transitions, the first turn for `plan`, `implement` and `care`, steps 12 to 14 before the result is routed.
- [x] 3.8 Switch, checks of `done` and the merge wait for a restart run: both `resume: implement` and `resume: care` make no switch; an implement restart expects Run phase `implement` in its guards and `done` checks and then writes `care` for the merge wait; a care restart expects `care` and writes no Run phase. When `model.implement` changes before such a run's apply turn returns, the run ends stopped with `switch-failed` and makes no switch; one test.
- [x] 3.9 Guard tests of the task run's new writes (question comment, `blocked`, answer comment, label decision, takeover comment, notices, restart steps 12 to 14): each made with a valid claim and refused after a competing change.

## 4. Webhook

- [ ] 4.1 `lib/webhook.mts`: a request that is not a `POST` refused first; the secret file checks, HMAC with a constant-time compare of equal-length buffers, the event filter, a valid `closed_at` no older than 10 minutes; refusals of the secret or the signature counted in `webhook/refused/`, filter and age refusals not; the time of every accepted delivery, also one that is then coalesced, written to `webhook/repo/<repo>`, which a refusal never changes; the secret never in a journaled value.
- [ ] 4.2 Trigger key `github/<x-github-delivery>`, a delivery without that header skipped under the fixed key `github/none` with no clock read; coalescing by an atomic update of `webhook/hook/<hook id>` after verification (120 seconds).
- [x] 4.3 `cli.mjs secret` with `--stdin` and `--replace`; nothing of the secret is printed.

## 5. The tick: boards, preflight, slots, start

- [x] 5.1 `project-conductor-tick`: its registration and the timer and `github` triggers in `conductor.mts`, the generator in a new `tick.mts`, a hand tick for one named board with no discovery, no agent step except the keeper turns of 5.3a.
- [x] 5.2 `lib/boards.mts`: discovery by design D4 (the agent's boards, its organizations' boards, and for each reachable repository its linked boards and its owner's boards), every page, each board once, nothing cached; a failed listing ends the tick, a failed readme skips the board.
- [x] 5.3a `lib/keeper.mts` and the template `keeper.md`: the helper turn on `model.switch` for `t3_project_list`, for one `t3_thread_organize` call and for `t3_thread_interrupt` on every old thread still running with no run to end (an old-conductor claim, or a claim whose run already ended), its result never trusted (spec "Threads are archived and settled by a helper turn"); tests for a failed turn, a timeout, a success without effect, and an old-conductor thread still in a turn.
- [x] 5.3b `lib/projects.mts`: the store entry `project/<repo>`, the check in code (folder, `origin`, `t3 thread list --project`), the helper turn only without a verified entry; the keeper folder of `install --project <folder>` in `keeper`, its check and the gaps "no keeper project" and "no switch model"; tests "Known project", "Helper names a wrong folder", "Project moved", "No keeper folder", "Switch model unresolved, no project entry".
- [x] 5.3 `lib/preflight.mts`: identity first, whole-board gaps, repository gaps (also a repository without exactly one T3 project), models by conductor-workflow's resolver.
- [x] 5.4 The board lock and the tick order inside it; test two ticks of one board and the two URL forms. Every step inside the lock returns its failure as a value and ends the board's part without a pause, the primitives behind `start`, `runs`, `cancel`, `signal` and the store calls included, each with a failure variant; test "A step of the tick fails inside the lock", driving a failing `runs` inside `within`.
- [x] 5.5 `lib/ready.mts`: the Ready rule and start guards; in use as the owner decided (every claimed item whose thread is not settled or archived, whatever its labels, plus unfinished runs by tag and under the Ready items' run keys; an unreadable thread counts); start order; the hint only in the result; `try <k>` and its two cases; no start after an owner's cancel.
- [x] 5.6 Admission tests with `maxParallel: 1`: a hand start and a timer tick at once with one free slot; a second tick before the first run's first claim write and one after it; a raw `t3 workflow start` with the board full.
- [x] 5.7 A board with a task, a planning item and a plan item all Ready: only the task is started. Planning and plan items listed as skipped. A claimed planning or plan item with a dead or missing thread counts as in use, is reported as skipped by Repair and by Stuck, and gets no restart write; one test.
- [x] 5.8 "End of the board" in `lib/triggers.mts`: three conditions, recomputed on every tick; an ended board skips Start, automatic restarts and the trigger check while Repair, Settle and reconcile run; tests "Milestone reopened" and "Open issue still assigned".
- [x] 5.9 One test per requirement of the proposal's Start list that has no scenario in the delta spec, such as "Waiting for Ready is reported" and "Taken items are left alone: fork pull requests".

## 6. The tick: Repair, Settle, reconcile, ended runs

- [x] 6.1 The classifier of "Protections come before Repair, Stuck and restarts" as one shared function: five rows, the authoritative record, the takeover comment's run line, the unfinished restart.
- [x] 6.2 `lib/repair.mts`: today's Repair rules over runs and threads, leaving out items of unfinished runs. A Repair stop on an item whose run is open first uses the `stopped` cancel of 6.4 (see 7.2).
- [x] 6.3 `lib/settle.mts`: today's Settle rules, the thread by the run record or the launch-key search, items with an open run left out; the thread settled by the helper turn of 5.3a and read back.
- [x] 6.4 `lib/reconcile.mts`: the owner table, the cancel entry and reason, the hold signal, the cancel entry deleted on a failed call and after the run ended.
- [x] 6.5 Ended and paused runs: owner-table rows 1 and 2 first, then by outcome, purpose and stop code; the pause limit (`resumesAt` null and `pauses` at 3, then 60 minutes after `updatedAt`); no restart under a foreign `blocked`. The gate and Stuck are called through the interface that 7.1 and 7.2 fill in.
- [x] 6.6 Leftover claim of an ended run: the release from the run record with its progress, resumed whatever the eligibility says later, none when the cleanup's ledger holds a release snapshot.
- [x] 6.7 One test per named requirement of conductor-wake that Repair and Settle apply, per owner-table row, and per run state of the proposal's state table (open, waiting, held, paused, ended by each outcome).
- [x] 6.8 Guard of every tick write (spec "Tick writes are guarded"): one test of the write after its check and one of the refusal after a competing change, for the writes of sections 5 and 6 here; the guard tests of each later write are written with its task (7.2, 7.3, 8.1, 8.5, 8.6).

## 7. The tick: Stuck and Restart

- [x] 7.1 `lib/stuck.mts`: the 60 minute idle limit, the exemptions, an open run whose thread is missing or archived, claims without a run through Repair.
- [x] 7.2 `lib/restart.mts`: the gate, once per attempt, admission before the first write, steps 1 to 10 with the purpose `restart` and the 10 minute wait, the start of the restart run; step 3 waits at most 10 minutes until the cancelled run has ended and its thread is no longer `running`; a thread still running with no run to end and none cancelled in step 3 is interrupted first, waited for and then archived; the archive uses the helper turn of 5.3a and is read back; when the wait runs out the restart stops after step 2 with `blocked` kept. A gate stop or a Repair stop on an item whose run is open first records the purpose `stopped` and cancels the run, guarded, then writes the stop; test: attempts used up with a run in an agent turn. One test per requirement of the proposal's Stuck and restart list.
- [x] 7.3 The restart-state table: the reads, the replacement candidates, rows 1 to 6, Attempt still `n-1`, the step-14 decision with label events recorded in `restart/<restart comment id>`, takeovers before and during the restart.
- [x] 7.4 `cli.mjs restart --board <url> <repo>#<issue> attempt <n>`: the tick with the request, the wait of at most 10 minutes, the final or pending report.

## 8. Notices, status, controls, triggers

- [x] 8.1 Board thread notices: `boardThread` read fresh, one notice per numbered reason, the notice entry and its deletion, no notice without a board thread, the next notice to a replaced board thread.
- [x] 8.2 `lib/status.mts` and `cli.mjs status --board`: runs, parked tasks, taken-over tasks, gaps, trigger diagnosis, refused deliveries, skipped kinds; the report from the board alone; one test per requirement of the proposal's Parked list.
- [x] 8.3 `cli.mjs tick`, `start --issue` (a tick with a hint), `answer` with `--choice` and `--take-over`, `cancel`, `resume`, each refusing a run of another board or server; the hook URL redacted.
- [x] 8.4 "Answers to a parked question": any answer resumes; `answeredBy` and `answeredBySession` kept in the journal; the two scenarios.
- [ ] 8.5 `cli.mjs register-hook --board <url> <repo> --origin <url>`: full-URL match, the secret set on every run, `--replace-hook`, `--confirmed`, the owner's steps without admin or without the token scope `admin:repo_hook` (naming `gh auth refresh -h github.com -s admin:repo_hook`), the origin stored.
- [ ] 8.6 `lib/triggers.mts`: the trigger check and its remedies, `status --board <url> --check-triggers` in the unattended form and `--check-triggers --repair` after a fresh board read, the missed-event diagnosis with its bounds in `triggers/<repo>`; one test per requirement of the proposal's Triggers list, "events that do not count" included.
- [ ] 8.7 Install and remove: both workflows, the refusals, `remove` keeping the hooks, the secret file and the `run/` and `restart/` records.

## 9. Skill, references and specs in the repository

- [ ] 9.1 `skills/project-conductor/references/board-thread.md` and `workflow-triggers.md`; an integration test that the board-thread reference names only the seven commands.
- [ ] 9.2 Update `skills/project-conductor/SKILL.md`: its description with the board-thread control triggers, and links to `board-thread.md` and `workflow-triggers.md`. Add tests of the four device-first skill-text outcomes of design D10, and in `tests/integrations/task-run` skill-text tests for the apply instruction as the first message of a restarted thread and for replacing an earlier attempt's mark. Update `skills/task-run/references/workflow-run.md` for the restart apply instruction and the mark rule of task-run-thread.
- [ ] 9.3 `pnpm run build`; `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` pass.

## 10. Pilot proof before the merge

- [ ] 10.1 Install the branch's build on this server, create or check the secret with `cli.mjs secret`, confirm the scratch board names this server and has `boardThread` set, and register the hook for `raidenyn-shadow/conductor-workflow-scratch` on the scratch board (https://github.com/users/raidenyn-shadow/projects/6). If GitHub cannot reach the hook URL, stop and report.
- [ ] 10.2 Repeat the measurement of who answered (design D10) with the installed build: the Workflows page, `t3 workflow signal` with and without a thread, the board thread's relay and another thread's answer; record the table in the pull request.
- [ ] 10.3 Run the proof of "Pilot proof before the merge": a timer tick and a genuine webhook delivery each start a Ready task; the 10 minute interval; a wrong token and a bad signature reach no board processing; an idle tick starts no model; whether a notice reached the owner's phone. Record the evidence in the pull request: the run ids, the claims and the owner's confirmation.
- [ ] 10.4 After any code change made during the pilot: `pnpm run build`, reinstall, rerun the affected proof and the three checks of 9.3.
- [ ] 10.5 Write the pull request report the task file asks for: each criterion with its evidence; the departure from "a claimed task labelled `blocked` holds no slot" with the owner's decision of 2026-12-14; the probe results; the provider limit on message roles; the effects on #189 and #190.

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
