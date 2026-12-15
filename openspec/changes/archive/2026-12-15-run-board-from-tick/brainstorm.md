## Design Summary

Input: task https://github.com/raidenyn/agentic-development-skills/issues/188 ("Run the board from the tick"), task `workflow-conductor/conductor-as-workflows/2` of the accepted RFC `openspec/design/archive/2026-12-workflow-conductor/rfc-run-the-conductor-as-t3-workflows.md` and its layout ADR. The task file is the design approval. This file settles only what the task leaves open, by `openspec/decision-policy.md`. Size: large, by the owner's decision of 2026-12-13 (one pull request for the whole RFC task "The board runs itself").

Start reconcile (2026-12-14):
- Dependency #187 is merged (pull request #192, commit `e4773598`), and its "Effects on later tasks" names three things for this task: start runs with the same `start` payload and run key; post the question and answer copies; own the restart and stuck cases that #187 left to T3's own resume (its accepted "Guard gaps").
- Ready to start: the owner named the pilot board on 2026-12-14. It is the scratch board of #187, https://github.com/users/raidenyn-shadow/projects/6, with repository `raidenyn-shadow/conductor-workflow-scratch` ("Reuse scratch"). For the webhook check the owner answered "Agent may do. If not, let's fix it.": the agent registers the hook with `gh` where it is an admin of the pilot repository, and the owner steps in if it is not.

A second workflow, the **tick**, joins the task run of #187 in the same installation. It starts on a fixed 10 minute timer and on a GitHub webhook delivery, finds on GitHub the boards whose settings block names this server, and does the following for each one under a per-board lock:
- runs preflight, which fails closed;
- runs Repair and Settle in code;
- reconciles open task runs with the board (the owner table, stuck threads, restarts);
- starts one task run per Ready task while slots are free.

With nothing to do it ends without starting a model. The task run learns to ask the owner through the run and mirror the question and the answer on the issue, to be restarted as a new attempt that enters at its resume phase, and to pass the same admission as the tick when a person starts it by hand. When a run needs the owner, code sends the board thread one notice, and the board thread reads status and controls runs through the installer's command line. The old conductor and its triggers keep running every live board, which names a conductor thread and so is never touched by the tick.

## Alternatives Considered

### Alternative A: One tick run per board, started by a dispatcher run

- **Approach**: the timer or webhook run only discovers boards and `start`s a child run `project-conductor-board` per board, keyed by board and time window; each board run does the work.
- **Pros**: each board's run is visible on its own at `/workflows`; a failing board pauses only its own run.
- **Cons**: two workflows for one tick. A key per time window does not stop overlap when a board run lasts longer than the window, so a lock is still needed. The run list doubles for every board on every tick.
- **Why not chosen**: it adds a workflow and still needs the lock that Alternative B uses directly.

### Alternative B: One tick workflow, per-board lock with `within`, admission inside the same lock (chosen)

- **Approach**: the `project-conductor-tick` workflow has an `every("10 minutes")` trigger and a `webhook("github")` trigger. Its body is a pure generator like the task run's. For each board it enters `within("project-conductor/board/<board>", { limit: 1 })` and does preflight, Repair, Settle, reconcile and Start inside it. The task run does its look and claim writes inside the same pool, and counts its slot there.
- **Pros**:
  - the board stays the only registration; the store entries the design adds (notices sent, cancel purposes, webhook and trigger diagnosis) are this server's own records and caches, never needed to decide who conducts a board, and a lost entry only repeats a notice or delays a diagnosis;
  - one lock gives "ticks of one board never overlap", serial admission, and a hand-started run that cannot pass the limit;
  - the engine queues the waiting party in arrival order;
  - the body stays unit-testable with the fake engine of #187.
- **Cons**:
  - a slow board delays the next board of the same tick;
  - the task run's claim waits while a tick of its board holds the lock;
  - the engine's "never call `within` for a pool from inside that pool" rule must hold in code.
- **Why not chosen**: chosen.

### Alternative C: A lease record in the workflow store per board

- **Approach**: a code step takes `project-conductor/lease/<board>` with the store's atomic `update`, holding the run id and an expiry; the tick and the claim honour it.
- **Pros**: works without `within`; a lease can be inspected with `t3 workflow store list`.
- **Cons**: expiry, takeover of a dead holder and release in `onEnd` are code the engine already provides as `within`. A lease that outlives a cancelled run blocks the board until it expires.
- **Why not chosen**: it rebuilds the engine's pool by hand, with a stale-lease failure mode the pool does not have.

## Agreed Approach

Alternative B. The RFC and the layout ADR fix the direction: tested TypeScript, one installation, small modules and templates, and the board as the only registration. B is the simplest way to meet the overlap and admission criteria with the engine's own primitive, and it keeps every decision in unit-tested generators, as #187 does.

## Key Decisions

Where the proposal or design, as amended by the reviews listed below, differs from these decisions, the proposal and design supersede them.

1. **Layout** (ADR as direction). New files:
   - `src/conductor/tick.mts` (the tick's order as a generator) and a second definition in `conductor.mts`;
   - in `lib/`: `boards.mts` (discovery), `preflight.mts`, `ready.mts`, `repair.mts`, `settle.mts`, `reconcile.mts`, `stuck.mts`, `restart.mts`, `owner.mts`, `status.mts`, `stop.mts`, `webhook.mts`, `triggers.mts`.

   Existing modules (`board`, `claim`, `settings`, `engine`, `install`, `cli`, `messages`) are extended, not replaced. The installed entry file registers both workflows. The engine adapter gains the operations this task needs: `within`, `start`, `runs`, `cancel`, store entries, and `skip`. `refresh`, `care` and `item-run` stay with #189.
2. **Triggers.** `every("10 minutes")` (the RFC's fixed interval; `reconcileMinutes` no longer sets it) and `webhook("github", { key })`.
   - **Signature:** the first code step of a webhook tick verifies `x-hub-signature-256` (`sha256=`, hex, HMAC of the raw body, compared in constant time with `node:crypto`). The secret is read from `<T3 home>/userdata/secrets/project-conductor-webhook`, which must be a regular file owned by the server's user with no group or other permission bits.
   - **Failing closed:** a missing, unreadable, too-open or wrong secret, or a bad signature, ends the run `skipped` before any GitHub read.
   - **Event filter:** only `issues` and `pull_request` with `action` `closed` go on, as today; everything else is `skipped`.
   - **Delivery age:** the payload's own close time (`issue.closed_at` or `pull_request.closed_at`) older than the interval (10 minutes) is `skipped`, since the timer covers it. This keeps today's `maxDeliveryAgeMinutes` with the interval in place of `reconcileMinutes`.
   - **Coalescing:** the trigger's `key` is `github/<x-github-hook-id>/<120-second window>`, so the deliveries of one burst start one tick, and a redelivery in that window is the same run.
   - **Payload as a hint:** an accepted delivery starts a full tick and nothing is read from its payload beyond the filter and the age.
3. **Board discovery.** The tick reads the agent's boards from GitHub on every tick (no list on the server) and keeps each open board whose settings block has `conductor: server:<this environment id>`. The settings block is read again on every tick. Reachable boards are the boards the agent's account owns, the boards of its organizations, and boards shared with it, such as the scratch board and a board owned by the repository owner. A plan step checks the GraphQL route that covers all three. A board whose readme cannot be read or parsed is reported and skipped; its board is not touched.
4. **Lock and admission.**
   - **The lock:** each board's work in a tick runs inside `within("project-conductor/board/<canonical board url>", { limit: 1 })`, so ticks of one board never overlap.
   - **Counting slots:** in use is every board item with an open issue assigned to the agent or a non-empty "Run thread", whatever its labels, unless that thread is settled or archived, plus every unfinished task run of the board (owner's decision of 2026-12-14: "Let's count any not settled or archived threads as active. Any stopped ones also counted."). A `blocked` task keeps its slot, which departs from today's "Parallel limit". The tick starts runs with `start(taskRun, payload, { key })` only while that count is below `maxParallel`, in today's order.
   - **A person starts only a tick:** `cli.mjs start --board <url> --issue <ref>` starts a tick for that board with the issue as a hint, so a hand start and a timer tick are serialized by the lock and pass one admission (the criterion's "a person can only start a tick").
   - **The run's own admission, as a safety net:** the task run's look and its five claim writes run inside the same pool. A run the tick started carries the tick's admission in its payload and is not counted twice. A run started outside the tick (a raw `t3 workflow start`) counts the slot on a fresh read, leaving itself out, and with none free ends `skipped` with no write. The next tick with a free slot starts the task again under `<run key> try <k>`, an additive extension of the Run key.
   - **The delayed-claim test:** with `maxParallel: 1`, a second Ready task is not admitted while the first claim is outstanding (the running, unclaimed run is counted), nor after it is written (the board shows it).
5. **Project of a repository.** The tick must find the T3 project of each repository itself: #187's run took it as input (its Key decision 5). The old conductor used the MCP tool `t3_project_list`, which code cannot call, and T3 0.1.15 has no command or documented workflow call that lists projects. Probed on 2026-12-14: none of these exists. The route is a helper turn on `model.switch` that calls `t3_project_list`, with the folder checked in code and kept in the store; the same helper archives and settles threads, which code cannot do either. A repository with no project or several stays a per-repository gap with today's wording.
6. **Repair, Settle, reconcile, stuck and restart in code.** Each requirement on the proposal's named list becomes code with one unit test.
   - **Repair** runs first in every tick that passes preflight's identity check, also with a settings gap, and in the run's cleanup as in #187.
   - **Settle** runs over every board item, also after its run has ended.
   - **Reconcile** applies the RFC's owner table to every open run of the board, found with `runs({ workflow, tag: board })`:
     - an owner's `blocked` holds the run in the same attempt;
     - a removed `blocked` on an ended run applies today's automatic restart gate;
     - a task moved out of "In progress", or unassigned, is cancelled with `cancel(runId)`, and the run's `onEnd` then applies today's release decision;
     - a closed issue is settled.
   - **Stuck:** a thread whose run waits on purpose (checks, a signal, the owner, or `blocked` that could not be added) is not stuck.
   - **Restart:** a restart is a new task run for attempt + 1 with the payload field `resume` and the key `<repo>#<issue> attempt <n> restart <restart comment id> try <k>`. The tick makes today's restart writes inside the lock: it cancels the old run with purpose `restart`, waits for it to end, then resets the claim, then starts the run. In `implement` or `care` the run enters at the apply turn on the implement model, with today's preconditions and once-per-attempt rule.
   - **Notices from the tick:** for a run the engine paused, a stop, and attempts used up, each sent once; the sent keys are kept in the store entry `project-conductor/notice/<run id>`, a record of what this server said about one run, not a board registration.
   - **The idle limit** is a fixed 60 minutes in code: twice today's default `reconcileMinutes`, which the RFC leaves unused. No new settings key is added.
7. **Owner questions.**
   - **Recording before the label:** a returned question is recorded as the run's own in its ledger before the run adds `blocked`, so reconcile does not take that label for an owner's stop.
   - **The issue copy:** the question comment is posted in today's format from `skills/task-run/references/ask-owner-github.md`, with the `Parked:` line for a parked question. The run asks with the engine's `ask` (choices "answer", which requires a reason, and "take over") and sends the board thread a notice.
   - **The answer:** on the answer the run posts the answer comment, decides on the label with today's safeguards (label already set, a later stop, a failed post), records the answer, and continues the thread with `answer.md`.
   - **Takeover:** a takeover, by the choice or by a cancel, is recorded durably first (an issue comment the tick reads, plus the ledger). A later answer turn only records, and no tick restarts the task automatically.
   - **The owner's message:** an owner's message in a task thread starts no task work (the `task-run` workflow-run rule of #187, kept).
   - **Who may resume:** any answer resumes a parked task (owner's decision, 2026-12-14, after the measurement in design D10).
   - **Cancel purposes:** before the tick or a control cancels a run, it records the purpose (`released`, `settled`, `restart`, `takeover` or `stopped`) in the store entry `project-conductor/cancel/<run id>`. `onEnd` applies #187's release decision for `released`, keeps the claim for the others, and for a cancel with no recorded purpose (the owner's own) releases empty work and otherwise writes the durable takeover record, whether or not a question is open.
8. **Board thread.**
   - **The notice:** `boardThread` names it. A code step sends one notice with `t3 thread send`, run asynchronously with a time limit (RFC spike: a synchronous child process froze the server). The text comes from `board-notice.md`, and the task text is marked as data.
   - **No board thread:** a board without one, or with a thread that no longer exists, gets no notice; the run still asks, and the tick's status reports the gap.
   - **Status and controls:** `cli.mjs` gains `status --board` (status text with the parked tasks, preflight gaps and the trigger diagnosis, or a report that the server is unreachable or Workflows are off), `tick --board` (start a tick), and `restart <repo>#<n> attempt <n>`. `answer`, `cancel` and `resume` are tested wrappers over `t3 workflow signal`, `cancel` and `resume`, and `secret` creates the webhook secret file. The full list: `secret`, `status`, `tick`, `restart`, `answer`, `cancel`, `resume`.
   - **The skill text:** a new reference in `skills/project-conductor/` tells the board thread to act only on the owner's own message. The thread holds no state.
9. **Triggers check per board.** `lib/triggers.mts` checks each repository of a board:
   - **The hook:** it must point at this server's `project-conductor-tick` hook URL, be active, and have the events `issues` and `pull_request`.
   - **Missed events:** an issue closed or a pull request merged more than 10 minutes ago, after the repository's last accepted webhook delivery and outside 120 seconds of it (store entry `project-conductor/webhook/repo/<repo>`), after the board's last trigger check and after the board was first conducted by this server, and not in a repository whose hook is an owner step, is diagnosed as a missed delivery. The last check and the first-conducted time are kept in the store entry `project-conductor/triggers/<repo>`, since the conductor thread's reports no longer exist; the owner-step repositories are read fresh from the agent's admin permission.
   - **End of the board:** today's end-of-board rule is computed on every tick. An ended board is paused: Start, the stuck restarts and the trigger check are skipped for it, not for the server, while Repair and Settle still run.
   - **Resume:** a board resumes when it no longer counts as ended. There is no thread-bound schedule left to disable.
10. **Items this task cannot run.** A Ready planning item and a Ready plan item are neither claimed nor restarted. The tick reports them as skipped until #189 removes the guard.
11. **Every write guarded.** Every write this task adds follows a fresh check that the board names this server.
    - **Writes of a task run** (question and answer comments, the label, a notice) also need the run's claim to hold, read fresh, as #187's guard does.
    - **Recovery writes of the tick** (repair, release after an unassignment, settle, restart) need instead the preconditions that today's Repair, Settle and restart rules name, read fresh before the write.
    - **After a refusal:** a refused check writes nothing more.
12. **Pilot proof.** Recorded in the pull request:
    - Install on this server.
    - Register the scratch repository's hook (agent as admin, the owner otherwise) and write the secret file.
    - Then show, with run ids and claims, a Ready task started by the timer and one by a webhook delivery.
    - Show a wrong token and a bad signature reaching no board processing, an idle tick starting no model, one question answered on the Workflows page and one through the board thread (who the engine records), and whether a notice reaches the phone.

## Review mode

Mode: per-artifact
Source: criteria
- Scope (2 or fewer capabilities): fails — conductor-workflow, conductor-triggers and conductor-wake, plus task-run-thread for the owner question
- No breaking spec change: holds — the old conductor's requirements stay for live boards; the workflow path is added beside them
- No migration: holds — nothing changes until a board names this server; only the pilot board does
- Small work (8 or fewer checkboxes): fails — about 15 new modules, the run's owner and restart paths, a skill reference, and the pilot proof
- No sensitive area: fails — webhook signature and secret file, claim writes and releases on GitHub, cancelling runs

## Decided without you

- Review mode: per-artifact, by the criteria.
- Reviewer: openai/gpt-6.3-astra for all reviews (owner instruction: "Use Astra for review")
- Reviewer: opus (Claude Code) for all reviews (owner instruction: "Use Opus for review")
- Reviewer: openai/gpt-6.3-astra for all reviews (owner instruction: "Use Asta for review"; read as Astra, the model the same thread named before and `opencode models` lists)
- Reviewer: opus (Claude Code) for all reviews (owner instruction: "Use Opus for review")
- Review of the planning artifacts after the probes, round 1 (Opus, `claude -p --model opus --permission-mode plan`): 1 critical, 6 high, 6 low. All taken up, by me (design.md, the three spec files, tasks.md, plan.md, proposal.md):
  - critical: the project-listing helper turn had no project to run in, since listing the projects is what finds one; fixed with this server's keeper folder, the store entry `keeper` written by `install --project <folder>` (default: the folder `install` runs in) and verified like a project folder, the listing turn running there, and the gap `no keeper project` when it is missing;
  - high: the tick spec still said the tick has no agent step, contradicting the helper turns (now an exception, with the idle-tick promise kept); three places still had the `t3` command line settle or archive a thread (now the helper turn, read back with `t3 thread show --json`); D6 said Repair and Settle need no settings value although the settle needs the keeper folder and a switch model (Settle now reports `thread not settled` and keeps the slot); the tick's primitives (`start`, `runs`, `cancel`, `signal`, store) still mapped to bare promises and could pause inside the lock (each now has a catch-all failure variant and a test with a failing `runs` inside `within`); nothing ended an old-conductor thread that was still in a turn before a restart archived it (the keeper now calls `t3_thread_interrupt`); the pause limit was measured from a time that moves with each retry (now: retries used up when `resumesAt` is null and `pauses` is 3, then 60 minutes after `updatedAt`);
  - lows: the `keeper` and `project/` entries in every store list and in `remove`; Task 10's missing files, the new `Op` kind `keeper` and its result schema; `threadShow` not decoding `settled`, `status`, `worktreePath` and `projectId`; the pilot proof still asking whether a relayed answer counts as consent, which the owner decided, and its four route lists differing; leftover design text (a missing D5 heading, the settled D7 stop, "Round 4/5 additions", the proposal's project dependency); the webhook key for a request with no `x-github-delivery` header.
- Review of the planning artifacts after the probes, round 2 (Opus): 0 critical, 2 high, 7 low. All taken up, by me:
  - high: the interrupt that a restart needs for an old-conductor thread was missing from the spec and the files disagreed on it (the helper brief now names one call per turn, and step 3 has the no-run path: interrupt, wait up to 10 minutes for `status` to leave `running`, archive, read back, in the spec, design D9a, proposal and plan); a failed archive at step 3 contradicted "once per attempt" and a restart could begin without what the helper needs (no restart, automatic or by command, begins without a verified keeper folder and a resolved `model.switch`, a whole-board gap; "the next tick tries again" is Settle's alone; a restart reports the restart command);
  - lows: the migration plan's `remove` lists; `install --project` missing from the install requirement (now there, with its `keeper` entry, a scenario, and the one replacement allowed while a run is unfinished); "`pauses` at 3", a count a run may never reach (now at least 3), and the two 166-minute scenarios restated against `updatedAt`; the webhook key needing a clock (now the fixed `github/none`); "these three calls" (now four); Settle's outcome under a gap missing from the spec; the plan's helper types lacking their failure variants, `signalRun` now resolving to `null`.
- Review of the planning artifacts after the probes, round 3 (Opus): 0 critical, 2 high, 5 low. All taken up, by me:
  - high: round 2's keeper precondition read as a whole-board gap in one place and as a per-repository gap in another, so with every project entry verified the rules disagreed about Start; it is now a restart gap that skips every restart and appears in the status while Start, Repair and Settle run, with the unfinished restart still reported and its lost-label stop still written (spec "Restart" and "Preflight fails closed", design D6, plan Tasks 15 and 17); the interrupt path covered only a claim with no run, so a `turn-failed` claim whose run had ended left a running thread archived under a new launch; every old thread still `running` when no unfinished run owns it is now interrupted, waited for and then archived, with the scenario "Ended run, thread still running" (spec, design D8 and D9a, plan Task 15);
  - lows: the wait for a cancelled run's thread had no limit (now 10 minutes, then the restart command); D9a had the brief make two calls, so the self-settle is now named in the spec as the one extra call and no cleanup is claimed; D3 lacked the `github/none` key; the proposal said "four calls" while naming three (it now names the interrupt); `install --project` left its default, its failed check and its carve-out undecided (a plain install keeps an existing verified keeper, a failed check refuses with the remedy, and the keeper-only replacement is exempt from both refusals).
- Review of the planning artifacts after the probes, round 4 (Opus): 0 critical, 1 high, 8 low. All taken up, by me:
  - high: the restart gap had no place among the gate's eight steps, and the two possible placements write different things to GitHub; it is now gate step 7, beside a resume-phase model that does not resolve: the item is reported with the owner step and nothing more is written for it, while steps 3 to 6 keep the stops they write, with a test where the attempts are used up during the gap;
  - lows: the interrupt rule overlapped the cancelled-run rule (the interrupt now covers only a thread whose run ended before step 3 or never existed, and the cancelled run's thread keeps its own wait), and "not begun" became "stops after step 2 with `blocked` kept"; preflight and the proposal now name the restart gap; a repository whose listing turn cannot run on an unresolved `model.switch` gets the gap `no switch model`; the self-settle is mandatory in the spec and D9a alike; tasks 5.3a and 7.2, the proposal and the plan's tests name the ended-run interrupt and its scenario; Task 17 counts six install scenarios; a plain install in a folder that is not a T3 project writes no `keeper` and prints the remedy; a `turn-failed` stop is dead even when its thread still reports `running`.
- Review of the planning artifacts after the probes, round 5 (Opus, the cap): 0 critical, 0 high, 6 low, outcome clean. The six lows are fixed after the round: the "step 3 cancelled none" condition reached every copy of the interrupt rule (spec, design D8 and D9a, the proposal, tasks 7.2, plan Task 15); "not begun" became "stops after step 2 with `blocked` kept" in design D8 and Task 15; a repository whose gap is `no keeper project` or `no switch model` is a gap of that repository at gate step 1, not the restart gap, in the spec, proposal and D6; the step-7 placement and "steps 4 to 6 keep their stops, step 3 is explained" reached D6 and Task 15; the `no switch model` gap has its scenario and test in tasks 5.3b, the spec and Task 10; and the install requirement gained its two scenarios, counted eight in Task 17.
- Review of specs, round 5 (GPT-6.3 Astra, the cap): 1 critical, 12 high, 8 low. All taken up, by me (the spec files, mirrored in design.md and proposal.md):
  - critical: one authoritative run record per item; a run's first claim intent supersedes older records, which never authorize a write again;
  - high: an unfinished restart that lost its label gets the inherited stop; a failed read means no restart row applies, and a fresh restart's step 11 search can finish with a found replacement; the remote-head check is for implement and care only; the owner's restart command is not refused by an earlier takeover; an ended run's item is judged by Repair and Stuck as written, from the thread "Run thread" names or the launch-key search finds; a queued restart cancelled by the owner gets the takeover record after a light check; the accepted take-over choice is kept in the run record; a restart run checks the label events before its first turn; the tick's leftover release keeps its progress in the run record; a restart resolves only its resume phase's model; a hand tick runs no discovery; the owner's trigger check can repair by installing again;
  - lows: the row numbers; the proposal's stopped-run and takeover summaries and capability list; the board in the command examples; a `workflow-triggers.md` reference; the rollback risk; the restart report waits for step 14.

  A check round follows (Review rule step 7).
- Review of specs, round 4 (GPT-6.3 Astra): 2 critical, 15 high, 7 low. All taken up, by me (the spec files, mirrored in design.md and proposal.md):
  - critical: an owner's cancel between the claim writes stays protected (the takeover record with `Attempt: 1.` while the agent is assigned, and the run record), before any leftover release; the label of a restart or a question is removed only when the issue's label events show no other account's change since;
  - high: an automatic restart only begins a fresh one, and an interrupted restart is resumed only by the owner's command ("once per attempt"); the restart-state table completes interrupted claim resets, puts the completion comment first and writes "Run thread" as "replacement thread" says; the restart run repeats the launch-only checks; a leftover claim is released by #187's release decision, run by the tick from the run record, with Status renewed; an unfinished restart run counts as a slot from its start; stopped runs other than takeover and the owner's stop are judged as idle threads, so removing `blocked` applies today's gate; care restarts are back (the round 2 decision is withdrawn: the RFC and "resume phase" cover care), with the board keeping `care`; `register-hook` and `restart` take the board and check it; a hand tick conducts only its board; the canonical board URL is built from the parsed board; the takeover turn is exempt from the hold;
  - lows: the restart recount and the takeover rule in the supporting files; duplicate paragraphs in D8; the thread-side impact; the warning after an answer goes to the journal and the status; `advance` in the impact list.
- Review of specs, round 3 (GPT-6.3 Astra): 3 critical, 14 high, 7 low. All taken up, by me (the spec files, mirrored in design.md and proposal.md):
  - critical: a restart run recounts its slot too; an owner's cancel never releases: it keeps the claim with the takeover record, and a run cancelled before its claim is not started again until a new Ready stamp (this replaces #187's release on a hand cancel, because the task's criterion is that no tick starts a cancelled task again); a replayed label add is the run's own only by the issue's label events;
  - high: a restart-state table of seven rows; a replacement thread that lost its run is recorded and its restart finished by the tick, as today's "resume" says (the round 2 archive rule is withdrawn); a restart with no worktree; an apply instruction as the first message of a restarted thread, with the mark of an earlier attempt replaced (task-run-thread); established transitions for a restart run's guard; a leftover claim of an ended run is released field by field when its work is empty; Stuck also judges live threads without a run; no automatic restart under the owner's label; a guard stop outside the owner table is explained; a question returned under the owner's label is held, and a started question handshake is not; failures of the label steps never stop the ask; more pilot evidence;
  - lows: the design's path-only sentence, slot count and preflight wording; the proposal's takeover, replacement and owner-table summaries; a conflicting hook blocks creation; no notice for a missed delivery.
- Review of specs, round 2 (GPT-6.3 Astra): 3 critical, 15 high, 5 low. All taken up, by me (the spec files, mirrored in design.md and proposal.md):
  - critical: a finish-only restart is one guarded label removal by the tick, with no run; a replacement thread that lost its run is archived, not adopted (changed from "Restart a task: replacement thread": a workflow thread accepts messages only from the run its mark names); every task run keeps a run record `project-conductor/run/<run id>` that outlives its ledger (attempt, claim state, outcome, stop code, cancel purpose);
  - high: the question's label has the states foreign, adding, own and released, and the hold does not apply to the question route's own steps; the restart proof also checks the phase, the project, the worktree, a takeover record and `maxAttempts`, and an ordinary start is attempt 1 only; a restart of an item that holds no slot needs a free one; the start hint no longer changes the order (the round 1 rejection is withdrawn); the tick decides from state, not from a seen label removal; a paused run with a partial claim is cancelled for release; Stuck keeps its exemptions and Repair all its outcomes; a restart run finishes the restart before it routes its first result; Settle makes no Status write and reports `done` or `cancelled`; an owner-confirmed hook; the trigger check compares the full URL from a recorded origin; the pilot proof is a gate before the merge;
  - decided: an item in Run phase `care` is not restarted by this change, automatically or by command, because care turns are #189's; `resume` is `plan` or `implement`;
  - lows: the restart label and the merge exception in the proposal; one list of the tick's writes; more stop exits mapped; the no-model sentence.
- Review of specs, round 1 (GPT-6.3 Astra): 4 critical, 16 high, 4 low. All taken up but one, by me (the three spec files, mirrored in design.md and proposal.md):
  - critical: the restart's label is owned through the ledger until step 14 is recorded; protections (takeover record, a run of the current attempt) are classified before Repair, Stuck and restarts; a restart payload is a variant of its own and the run proves the restart before any turn or write; a cancel's purpose counts only when the reason `onEnd` receives matches the entry's nonce;
  - high: "Stop label exists" stays lazy; the owner table judges only established claims of the current attempt; the hold never waits inside the board's pool; restarts in implement and care (no switch, the board's phase kept); four restart routes with an adopting run; the restart command waits for the run's finish; a closed issue cancels a run that is not in its merge or checks wait, and "Settle a closed item run" is on the list; the label decision follows ask-owner-github.md; one meaning of "not empty" for the takeover record; every stopped exit has a reason code; coalescing after verification with the delivery id as the key; a hook is this server's by its full URL; remedies in the trigger check and all three end-of-board conditions; starts, hold signals, controls and label creation are guarded; discovery is proven on a shared board or the change stops;
  - rejected in part (high, start order): the hint does not reorder a tick; a hand start with a hint considers only that issue. Reason: it is the owner's explicit command, which #187's hand start already was, and every guard and the slot count still apply;
  - lows: notice entries kept while the claim is judged; seven board-thread commands; one permission rule for the secret file; the proposal's slot rule and state list.
- Reviewer: a separate Claude Opus child (`claude -p --model claude-opus-5-5 --permission-mode plan`), the session's own model; no owner instruction and no run mark.
- Review of design, round 5 (Claude Opus, the cap): 0 critical, 6 high, 7 low. All taken up (by me, design.md, mirrored in proposal.md):
  - a takeover by the choice writes no stop (the `stopped` run writes nothing since proposal round 5);
  - `onEnd` for `takeover` writes the record when it is missing;
  - the pause rule follows the engine's retries, with Workflows-off pauses excluded and the paused fields probed;
  - the hook's public origin is given to `register-hook --origin`;
  - the key lookup includes `skipped` runs, probed;
  - one numbered owner table;
  - lows: `t3 thread send <thread> -`; the parked skill-text files and four outcomes; `remove` in the design; the Settle branch; webhook store sub-prefixes; hook token stability probed and an existing hook updated; `try` numbering.

  A check round follows (Review rule step 7).
- Review of proposal, round 5 (Claude Opus, the cap): 0 critical, 3 high, 8 low. All taken up (by me):
  - a `stopped` run writes nothing more; the tick decides from its end reason, and only plain stops follow today's idle-thread restart;
  - Settle's branch for an ended run comes from "Run thread";
  - install and remove refuse on any `claim/` or `cancel/` entry, and the takeover comment alone is the record;
  - lows: no `failed` outcome, the paused state with used-up retries probed; restart steps 1 to 10 for the tick; whole-board gaps stop restarts too; the missed-event bound listed as changed; the trusted-merge exception; the start hint and the printed reports; `onEnd` outside the lock; "Task run workflow" modified.

  A check round follows (Review rule step 7).
- Review of design, round 4 (Claude Opus): 0 critical, 6 high, 9 low. All taken up (by me):
  - the owner-table rows ordered, closed issue first, with the merge-wait exception;
  - a stopped run writes Repair's stop only with a claim;
  - one takeover rule, "explained", also in the proposal;
  - a restart's own `blocked` holds the slot only while its restart run is open;
  - unclaimed paused runs are cancelled after 60 minutes;
  - restart notices;
  - lows: restart runs do not recount; the hand-start payload union; `cli.mjs register-hook`; reconcile on an ended board; who uses `takeover`; a stopped claim is explained; no unwatch needed; the take-over answer test; the proposal's admission wording.
- Review of proposal, round 4 (Claude Opus): 0 critical, 3 high, 9 low. All taken up (by me):
  - the store entries are keyed per run and per repository, never per board;
  - "Board registration" is listed as modified (`boardThread` used; only the server's own records per run and repository). This is an additive extension of the Board registration contract that keeps its intent (the board is the only place that says who conducts it, and nothing on the server decides that), listed here by the decision policy's "contract needs an additive extension" row;
  - "Stuck threads" changed for a failed newest turn, with the restart's own `blocked` not exempting it from Stuck;
  - a takeover record follows gate step 3;
  - lows: the tag wording; the four uses of `reconcileMinutes`; Settle and restart step 3 mapped to runs; End of the board mapped; the fourth parked outcome; the named list of writes; `remove` and the store; the skill's link and description.
- Review of design, round 3 (Claude Opus): 0 critical, 6 high, 12 low. All taken up (by me):
  - ended runs by outcome: a `stopped` run gets Repair's stop and is never restarted by itself (D7a);
  - a restart run's facts and ledger, with the tick doing steps 3 and 10;
  - notices for a wait timeout and a care pause;
  - every run recounts its slot, and paused unclaimed runs are counted;
  - the webhook key's clock probed, with a store fallback;
  - brainstorm Key decisions 6 to 9 updated;
  - lows: the hook-check sentence; the owner table rows; claimed item-run items still counted; one command list; store entries within Board registration; the owner-only rule limited to parked resumes; `try <k>` for any run ended before its claim; changed modules in D1; raw start wording; Settle skipping open runs; one payload schema probed; a stop cancels an open run with `stopped`.
- Review of proposal, round 3 (Claude Opus): 0 critical, 3 high, 6 low. All taken up (by me):
  - a restart's own `blocked` keeps its slot;
  - the cancel entry is read back before `cancel`, and the tick checks for a takeover record after the cancelled run ends;
  - a paused run is restarted only after 60 minutes;
  - lows: brainstorm decisions superseded by the amended artifacts; the full command list; restart through a tick; the replacements for `reconcileMinutes`; Repair changed until #189; the webhook store entries and the kept event filter; no `settled` cancel in the merge wait; `run-key` and `ops` in Impact.
- Review of design, round 2 (Claude Opus): 1 critical, 5 high, 10 low. All taken up (by me):
  - an owner's cancel without a purpose is a takeover unless the work is empty (already fixed with proposal round 2);
  - the restart key aligned in all three files;
  - one rule for a refused key (`try <k>`);
  - notices sent once, with a store entry;
  - the engine operations `signal` and `awaitEnd`, both probed;
  - the missed-event bound per repository;
  - lows: the tick's order with Parked and the automatic check; identity against other gaps; the hand start in Risks; the owner-ended-care effects; `boardThread` read fresh; a guard class for the tick's notices; the payload fields and version; the coalescing clock and refusals; the trigger cache; the `answeredBy` probe with a raw signal.
- Review of proposal, round 2 (Claude Opus): 0 critical, 7 high, 7 low. All taken up (by me, proposal.md, mirrored in design.md):
  - Repair leaves out issues of unfinished runs;
  - an owner's cancel without a purpose writes the takeover record unless the work is empty;
  - the restart key carries the comment id and a try;
  - the run's hold on an owner's `blocked`;
  - the owner table over open and ended runs, with the purpose `settled`;
  - the trigger and end-of-board requirements moved to changed;
  - the secret file command and the redacted hook URL;
  - lows: Install command modified; the ledger after a restart or takeover cancel; the unclaimed-run slot rule; the store entries justified and owner steps read fresh; preflight gaps stop only Start; planning and plan items never restarted; the status cases.
- Review of design, round 1 (Claude Opus): 1 critical, 7 high, 10 low. All taken up (by me, design.md):
  - the restarted run finishes the restart (Run thread, completion comment, label) and its own `blocked` does not hold it;
  - a refused key gets a `try <k>` suffix;
  - non-matching webhook deliveries get a key per delivery;
  - the hook check runs only on a missed event or the owner's command, bounded by the last accepted delivery;
  - a takeover by cancel is written by `onEnd`;
  - the restart key carries the restart comment id and a try;
  - the owner's identity is a person answering through T3, with `answeredBy` measured before the owner code is written;
  - tests for the skill text and for each control, through `cli.mjs` wrappers;
  - lows: a paused run is notified first and restarted after 60 minutes; no label without the posted question; canonical run tags; queued runs counted and probed; a discovery fallback; the D9 fallback question and stop; the takeover comment replaces the care marker; the restart report printed by the command; secret handling; `projects.mts` in the proposal.
- Review of proposal, round 1 (Claude Opus): 1 critical, 6 high, 7 low. All taken up (by me): only a tick is started by hand, and the run's own admission refuses as a safety net (C1); the restart run's key, payload and entry (H1); cancel purposes for `onEnd` (H2); an action for each run state (H3); notices from the tick, sent once (H4); store sources for the missed-event bounds (H5); "the owner" of a workflow run, fail-closed until measured (H6); lows: wake order, wake report and earlier-attempt reports named; restart parts mapped to runs; the Impact list; Message templates modified; skill-text tests for parking; install and remove for two workflows; the coalescing windows.
- Start reconcile: #187 is merged; the pilot board and repository were named by the owner on 2026-12-14 ("Reuse scratch"); the agent registers the webhook ("Agent may do. If not, let's fix it.").
- One tick workflow with a per-board `within` lock, and the task run's admission inside that lock (Key decisions 1 and 4, Alternative B).
- How the webhook reaches the workflow: T3's `webhook` trigger, signature checked in code, secret file under `userdata/secrets/`, coalescing by the trigger's key per hook and 120-second window (Key decision 2).
- The idle limit for stuck threads is a fixed 60 minutes (Key decision 6).
- A board's end-of-board pause is recomputed on every tick and lifts by itself (Key decision 9).
- The wording of the notices and comments follows today's texts where they exist; new texts are this change's.
- Stop list, proposal review (owner's call: go on; see the entry after this list):
  - Round 5 highs, all fixed by me in proposal.md (mirrored in design.md, brainstorm.md): the `stopped` run writes nothing more; Settle's branch from "Run thread" for an ended run; install and remove refuse on any `claim/` or `cancel/` entry, and the takeover comment alone is the record.
  - Low findings of round 5 fixed after the cap, as context: listed under "Review of proposal, round 5" above.
  - Reviewer in use: Claude Opus (`claude-opus-5-5`), the session's own model.
  - Check round high, stopped runs restarted: the rule "any other stop → after 60 minutes dead → gate" would restart a pull request closed unmerged (Run phase `care`) and a withdrawn question (own `blocked`), which today's Stuck exemptions leave alone. Proposed fix: apply the Stuck exemptions (`blocked`, care, owner ended care) first; those stops are explained.
  - Check round high, owner steps of the webhook: with a generated secret that is never printed and a redacted URL, an owner who registers a hook without the agent being an admin gets neither value; the RFC says the owner writes the secret file. Proposed fix: `cli.mjs secret` reads the secret from standard input (the owner supplies it), the owner steps name where the full URL is shown, and "Register the webhook: owner steps" is listed as changed.
  - Check round lows (not awaiting the owner): a `cancel/` entry left behind when the run ends before `cancel` or `cancel` fails; the end reason from `runs` is unprobed; the stop write is filed under run writes; a leftover Settle clause; the run-state row for stops before the claim; the attempt number in the takeover record.
- Stop resolved, proposal.md, open after check (stopped runs restarted; owner steps of the webhook). Owner's call on 2026-12-14: after the stop was reported with its proposed fixes and the offer "or just tell me to apply the fixes above", the owner answered "Use Astra for review". I read that as: go on, apply the proposed fixes, and review with Astra from here; the owner did not append `, cleared` themselves. Changes made by me after the stop, not seen by a check round (the specs review reads both files): the Stuck exemptions apply to stopped runs and an unreadable reason gets a notice only; `cli.mjs secret --stdin` and `--replace`, owner steps printed by `register-hook` with the full URL, and "Register the webhook: owner steps" listed as changed; lows: a leftover `cancel/` entry is deleted by the tick, and the takeover record carries `Attempt: <n>.`
- Stop list, design review (owner's call: go on; see the entry after this list):
  - Round 5 highs, all fixed by me in design.md (mirrored in proposal.md, brainstorm.md): a takeover writes no stop; `onEnd` for `takeover` writes a missing record; the pause rule follows the engine's retries; `register-hook --origin`; the key lookup includes `skipped`; one numbered owner table.
  - Low findings of round 5 fixed after the cap, as context: listed under "Review of design, round 5" above.
  - Reviewer in use: Claude Opus (`claude-opus-5-5`), the session's own model.
  - Check round high, `answer --take-over`: the control and the `takeover` cancel purpose are undefined against the run's own take-over route. Proposed fix: remove the `takeover` purpose; `answer --take-over` only signals the choice.
  - Check round high, proposal's pause rule: proposal.md's "Stuck threads, Changed" still says 60 minutes. Proposed fix: rewrite it to the design's rule (about 105 minutes after the failure plus 60).
  - Check round high, stopped run's end reason: no source for the reason the tick sorts stopped runs by. Proposed fix: probe it; fallback `onEnd` writes `{outcome, reason}` to `project-conductor/end/<run id>`; an unknown reason means a notice only, no restart.
  - Check round lows (not awaiting the owner): retry wording and missing fields; ended-run column of rows 3 and 4; `try <k>` when a run under the key made a claim write; the dangling spike reference for the origin setting.
- Stop resolved, design.md, open after check (answer --take-over; proposal's pause rule; stopped run's end reason). Owner's call: the same message as for proposal.md, read the same way. Changes made by me after the stop, not seen by a check round: the `takeover` cancel purpose is removed and `answer --take-over` only signals the choice; the proposal's pause rule reads as the design's (about 105 minutes plus 60); stop reason codes, with the probe as their source and the `onEnd` store entry `project-conductor/end/<run id>` as the fallback; low: the spike reference for the origin setting is removed.
- Stop list, specs review (awaiting the owner):
  - Round 5 critical and highs, all fixed by me in specs/conductor-tick/spec.md and specs/conductor-workflow/spec.md (mirrored in design.md, proposal.md, brainstorm.md): a previous run's record authorizing writes against a new claim; an interrupted restart without `blocked` losing its stop; restart row 1 bypassing failed reads and replacement handling; the remote-head check in plan; an owner restart refused by the takeover classifier; a stopped run with no recorded thread; cancellation before the restart proof; a failed takeover write on the answer path; label changes during a restart before the first turn; no replay protocol for the tick's leftover release; plan restarts requiring extra models; discovery against the manual tick; the trigger check's repair.
  - Low findings of round 5 fixed after the cap, as context: listed under "Review of specs, round 5" above.
  - Reviewer in use: openai/gpt-6.3-astra (owner instruction).
  - Check round high, authoritative record against recovery: the generation check ("acquired fields hold the values the run wrote") refuses the unassignment the leftover release must handle, and a release that is part-way; the record can be deleted during recovery. Proposed fix: keep supersession for authority; validate a first recovery against the before or target states and a running one against its recorded snapshot and progress; keep the record until the recovery ends.
  - Check round high, interrupted restart released by Repair: an unfinished restart with an empty branch whose `blocked` was removed is released by ordinary Repair. Proposed fix: classify an unfinished restart comment (Attempt `n-1` or `n`) before Repair; keep it, report the resume command, and apply the inherited lost-label stop.
  - Check round high, recorded replacement missed by the search: row 6 can launch although "Run thread" names a live replacement the search missed. Proposed fix: take the replacement candidate from "Run thread" first, then the search; row 6 only when both find none; add the inherited scenario.
  - Check round high, foreign restart label stored as held: the proof records a foreign label and the next sentence stores `restartLabel: held`; a foreign-held restart also keeps a slot. Proposed fix: distinct states (`held`, `foreign`, `decided`), never overwrite `foreign`, recheck before the launch and after a hold, no slot while foreign-held, fresh admission before going on.
  - Check round high, stale launch facts after a hold: a restart run that held before its first turn launches on the proof made before the hold. Proposed fix: repeat the whole restart proof directly before the first agent step after any hold or interruption.
  - Check round high, resuming blocked work past `maxParallel`: an answered question or a removed owner label lets a run that held no slot go on while another task took the slot. Proposed fix: a run that held no slot passes admission inside the lock before its next turn and waits for a slot with its answer or last result kept. This adds a wait the old conductor does not have ("Restarted item keeps its slot" has no such case), so it is the owner's decision.
  - Check round high, closed issue with no recorded thread: Settle needs "Run thread"; a run stopped or cancelled in its first turn leaves it empty, so the thread is never settled. Proposed fix: Settle finds the thread of a known workflow claim by the run record's thread id or the exact launch-key search, with the ambiguity and read-error rules.
  - Check round high, queued run not visible to admission: the merged run tags itself only when it starts executing, so a second tick may not count a run the first tick just started. Proposed fix: the tick writes the reservation into the run record store (or passes the tag to `start`) before it leaves the lock, proven by the engine probe.
  - Check round lows (not awaiting the owner): the design still limits a restart's takeover to a run past its proof; two command examples without `--board`; "never restarted" where "never restarted automatically" is meant.
- Stop resolved, specs, open after check (the eight findings above). Owner's call, in the owner's words: "Don't overcomplicate the solution. Let's count any not settled or archived threads as active. Any stopped ones also counted. Make the fixes and continue review. Max 5 rounds". The owner did not append `, cleared`; I read the message as the clearance. Changes made by me after the stop: the slot rule is the owner's (every claimed task whose thread is not settled or archived holds a slot, `blocked` and stopped ones included, which replaces today's "Parallel limit" exception and makes the proposed admission wait unnecessary); authority of a run record no longer depends on field values, and the record is kept during a leftover release; an unfinished restart is classified before Repair and never released by it; the replacement candidate comes from "Run thread" as well as the search; `restartLabel` is `held` or `foreign`, and `foreign` is never overwritten; a restart run proves again after any hold before its first turn; Settle finds a thread by the run record or the launch-key search; the tick creates the run record of a run it starts before it leaves the lock. Lows fixed: the design's takeover wording for a queued restart, `--board` in two examples, "never restarted automatically".
- Review of specs continued by the owner's instruction, at most 5 more rounds; findings and fixes are listed per round below.
- Review of specs, second series, round 1 (Astra: 0 critical, 7 high, 6 low), all taken up:
  - high: a foreign restart label holds the run only while `blocked` is on the issue; a leftover release recorded as begun is resumed whatever the eligibility says later; a queued run is counted by the run-key lookup of the Ready items, with no reservation write; at Attempt `n-1` the old thread is stopped (steps 3 to 10) before a replacement is looked for; an open run whose thread is missing or archived is dead; `remove` keeps the `run/` records; a taken-over task is never listed as parked;
  - lows (round 1): the once-per-attempt and unfinished-restart scenarios; the owner-cancel exception in "Run key"; numbered notice reasons; `--confirmed` verified when the hooks are readable; an earlier attempt's mark gets no `step-stopped`.
- Review of specs, second series, round 2 (Astra: 0 critical, 5 high, 3 low), all taken up:
  - high: a record of an earlier attempt is never for the current claim; Settle's fallback uses the current attempt only; the restart proof repeats the trust check of look; the tick starts no release when the cleanup's ledger holds a release snapshot; `answer --choice <name>` for the choices of timeout and care questions;
  - lows: offline status shows board facts only; `register-hook` sets the secret on every run; the owner-only restriction of rows 3 to 6 applies to a restart found unfinished.
- Review of specs, second series, round 3 (Astra: 0 critical, 4 high, 2 low), all taken up:
  - high: an attempt-1 record with an empty Attempt is for the current claim also when the agent was unassigned; the takeover comment names its run (`Run: <run id>.`) and an earlier claim's comment protects nothing; an owner's restart passes the takeover comments it found (`takeoversSeen`), so a restart run cancelled before its proof can be restarted; label ownership is checked by every guard up to step 14;
  - lows: the model resolver of conductor-workflow; the unattended trigger check updates its own store entries.
- Review of specs, second series, round 4 (Astra: 0 critical, 4 high, 2 low), all taken up:
  - high: a restart run cancelled before its proof has an authoritative record once its cleanup verified it; a competing takeover is read from the comments and the old run's owner marks before the claim reset; a claim found completely gone is started again under the next `try`; a restart interrupted between the completion comment and the label decision is reported with the restart command;
  - lows: a recorded `turn-failed` is a failed newest turn; a delivery without a valid `closed_at` is refused.
- Review of specs, second series, round 5 (Astra: 0 critical, 4 high, 2 low), the last round the owner allowed ("Max 5 rounds"). All taken up; these fixes were made after the last round and no reviewer has seen them, and by the owner's limit no check round was run:
  - high: owner-table rows 1 and 2 come before the stop code of an ended run; every resume at Attempt `n-1` passes admission before step 3; the tick records its own step-14 decision (`project-conductor/restart/<restart comment id>`); the trigger check's reinstall is guarded by a fresh board read;
  - lows: which worktree mark may be replaced; the idle and store-wiped scenarios.
- Review of tasks.md, round 1 (Astra: 0 critical, 4 high, 2 low), all taken up: `answeredBy` measured in the probes before the owner rule is coded; implement and care restarts told apart; the accepted-delivery time has a writer; test tasks for the run's guarded writes, admission, the owner table and run states, a mixed board and a replaced board thread; lows: the skill description and links, the secret in the pilot.
- Reviewer for tasks: openai/gpt-6.3-astra failed (exit 1: Error: ChatGPT usage limit reached. Check ChatGPT Settings → Usage for details.); used claude-fable-5-2
- Review of tasks.md, round 2 (claude-fable-5-2: 0 critical, 1 high, 8 low), all taken up: high: no task made the tick cancel an open run with the purpose `stopped` before a gate or Repair stop, and the spec did not state it, so it is added to "Owner table" and task 7.2; lows: tests per requirement of the Start, Stuck and restart and Triggers lists; which refusals are counted; two skill-text tests; the shared count function; `tick.mts`; outcomes of a failed probe; pilot details; "End of the board" as its own task.
- Review of tasks.md, round 3 (claude-fable-5-2, fallback: 0 critical, 0 high, 9 low), outcome clean; the lows are fixed: claimed planning and plan items; the Parked list's tests; the notice send in section 3; forward dependencies; the `stopped` cancel named in 6.2; `--check-triggers`; a changed implement model in a restart; checks after the pilot; the pull request report.
- Reviewer for plan: openai/gpt-6.3-astra failed (exit 1: Error: ChatGPT usage limit reached. Check ChatGPT Settings → Usage for details.); used claude-fable-5-2
- Review of plan.md, round 1 (claude-fable-5-2, fallback: 0 critical, 3 high, 12 low), all taken up: high: one contract for how code reaches the store and the run list (bound per step, for `onEnd`, and a command-line form); the webhook route wired into the tick with its tests; `sweepRecords` deletes cancel entries, run records and notice entries; lows: forward dependencies, `project` in the restart payload, the schema's file, scenario counts, unnamed scenarios and guard pairs, the hold as a guard outcome, type gaps, `TickInput`, the end of the board in `triggers.mts`, file lists, probe items, the closing step.
- Review of plan.md, round 2 (claude-fable-5-2, fallback: 0 critical, 3 high, 13 low), all taken up: high: every tick phase replaces its stub in `tick.mts` with a test through `tick()`, and a tick-order test; a task for the board-wide reads, the new GitHub calls and a multi-item fake; a fresh key for every hand-started tick; lows: run detail in `RunInfo`, operation names, how a stop code reaches the record, file lists, the webhook store writes, signatures with the store, the tick's own notices, two workflows in one entry file, `SKILL.md` limits, replaced tests in the report.
- Review of plan.md, round 3 (claude-fable-5-2, fallback: 0 critical, 0 high, 14 low), outcome clean; the lows are fixed: the `start` stub, the caller of the ended-run verdicts, `readItems`, order tests for an ended board and a board gap, the takeover target, the key in the commands, `nonce`, standard input, operation names, `TickCtx`, a board fake for T3, one test per control, the pool freed by a stop, the report's items.

- Owner's direction, 2026-12-14: "It's wrong direction. Run the prob first, clarify all unknowns, then return to the artifacts." The probes and both spikes ran on this server before the apply (T3 0.1.15); design D2 lists every result. What they changed in the artifacts, by me, not seen by a reviewer:
  - no stop condition fired: the lock, `start`, `runs`, `cancel`, `signal` and the cancel reason in `onEnd` work as assumed;
  - new: code cannot archive or settle a thread or list projects, so a helper turn on `model.switch` does it and code checks the result (design D9, D9a; two new requirements);
  - new: a paused run leaves its pool, so the tick's steps never pause inside the lock;
  - new: a GET on the hook starts a run, so the gate refuses every method but `POST`;
  - discovery: the agent's own board list does not hold another account's boards; they are found through reachable repositories (linked boards and the owner's boards), and an unlinked board of a third account only by a hand tick;
  - who answered (measured with the owner's answer on the Workflows page): the page records the client and `answeredBySession`, which no shell can forge; a shell answer records a thread title that any thread can fake. Asked who may resume a parked task and give #189's close yes, the owner chose "Any answer", so the run checks neither field;
  - the probe tasks left tasks.md and plan.md;
  - the agent's token got `admin:repo_hook` on 2026-12-14, so `register-hook` can write the pilot repository's hook.

- Whole-branch review (Opus, round 1 over the whole branch): 3 critical, 7 high, 6 low; all fixed in `c32ac2ab` by one fix subagent. Round 2 (scoped re-review on Opus): 0 critical, 2 high, 2 low; fixed in `2a8a99d2`. Round 3 (scoped re-review on Opus): 0 critical, 0 high, 1 low; fixed in `5f0a7ca0`. Round 4 (scoped re-review on Opus via T3 `delegate_task`): 0 critical, 0 high, 1 residual low. The whole-branch loop ended clean after round 4; the residual low is ledgered as a deferred minor: `endedWithoutRecord` counts Status "In progress" alone as claim evidence, so an unassigned "In progress" item whose `before-claim` record was swept can send one false "unreadable reason" notice (no restart or issue write, once per run).
- The reviewer's "fix before merge" deferred minors were fixed in the whole-branch wave (owner-text escaping, `workflow-run.md` Start list, `hookPath`, unknown `--replace-hook`, `recordTrigger`, ended-tick `restart` line, `acceptedTakeover` record write); `DBGEND` was already absent.
- Pilot answers of 2026-12-15, from the owner: the public origin is T3's generated URL (found in T3's server trace / T3 Connect tunnel record and the scheduled-task table: `https://prod-8e65538a31c6ba7b.t3coderelay.com`); the `boardThread` `mcp:2b5dd4dd-bb41-4cd1-af32-fce7416379cb` was created in the scratch project and written to the board README; the Workflows-page answer was given (`agoda-ff`, session `9402f111-9c2b-48ee-b9eb-55fbff27fdb0`); the phone notice is recorded "not supported: no notice reached the phone"; the owner reviewed the scratch board with #8 (timer-started) and #9 (webhook-started) In progress and assigned, confirmed against the spec/design/plan as the expected pilot state.
- Owner instruction (2026-12-15): follow-up delegations use the T3 `delegate_task` tool (used for the round 4 re-review, the low fix and the post-fix pilot rerun; the head review follows).

- Head review on PR #193 (Opus via T3 `delegate_task`): round 1 (head `fd018cfd`) 2 critical, 1 high, 4 low — fixed in `9be7c92d`; round 2 (head `9be7c92d`) 0 critical, 2 high, 2 low — fixed in `207acd52`; round 3 (head `207acd52`) 0 critical, 1 high, 2 low — fixed in `015a6b6b`; round 4 (head `015a6b6b`) 0 critical, 0 high, 2 low, outcome clean. Ledgered lows/follow-ups: attempts-used-up notice before stop; M2 `newer()` attempt/stamp order (restart records carry no timestamp); `showsClaim` counting "In progress" alone; a recordless released run can stay held as owner-cancelled if the step after its cancel fails once (needs two faults, no loss, moving the task fixes it); `recordStart` ignoring a failed `put`. `Head review: 4 rounds, reviewer claude-opus-5-5, clean, head 015a6b6b` (fix listing; the PR head after the listing commit is the pushed head).

## Open Questions

- **A notice on the phone:** measured on the pilot board.
