## Why

#187 proved one task run started by hand. A board still needs a person to start every run, and its owner questions are not mirrored on the issue. This change adds the RFC's tick: a T3 workflow on a 10 minute timer and a verified GitHub webhook that conducts every board naming this server. It covers Ready tasks, Repair, Settle, restarts, owner questions and board thread notices, all in code, with no model started when there is nothing to do. It is the first point where a pilot board runs by itself.

## What Changes

- A second workflow, `project-conductor-tick`, joins the installation:
  - It has a timer trigger (fixed 10 minutes per server) and a webhook trigger whose code verifies GitHub's signature with a secret file readable only by the server's user. Delivery age, burst coalescing and "payload as a hint" are kept.
  - It finds the boards whose settings block names this server, reading the settings block on every tick. For each it runs preflight, Repair, Settle and the reconcile table, then starts one task run per Ready task while slots are free.
  - Preflight fails closed. Only a board that does not name this server stops everything. A gap of the whole board stops Start and every restart (gate step 1), while Repair's release and stop, Settle and reconcile's cancels still run, as today; a gap of one repository stops only its Ready items and restarts; a repository without a verified project entry because the keeper folder is missing or `model.switch` does not resolve has a gap of its own, which stops its Ready items and restarts; the restart gap of "Restart" covers only repositories whose entry is verified.
  - Ticks of one board never overlap. Admission is serial. A slot is in use for every claimed task whose thread is not settled or archived, whatever its labels, and for every unfinished task run of the board, a queued one included, so two ticks or a tick and a hand start cannot fill one slot. By the owner's decision this replaces today's rule that a `blocked` task frees its slot: a task that is blocked, waits for the owner, was stopped or was taken over keeps its slot, so an answered question never brings a task back past `maxParallel`.
- The issue hint of `cli.mjs start` does not change the start order; it only selects what the tick's result reports first. `cli.mjs start` and `cli.mjs restart` wait for their tick's result and print it; `restart` also waits up to 10 minutes for the restart run to finish the restart.
- `onEnd` and its release writes never enter a board's lock pool, so the tick can wait for a cancelled run to end while it holds the lock.
- `cli.mjs restart` also starts a tick for the board, with the restart request as its hint, so the restart writes run inside the board's lock.
- `reconcileMinutes` set four things today; its replacements: the timer interval, the webhook delivery age and the missed-event age are the fixed 10 minutes; the idle limit is a fixed 60 minutes (below); the trigger check no longer compares against it.
- The webhook event filter is kept: only `issues` and `pull_request` deliveries with `action` `closed` start a real tick.
- A person starts only a tick, never a task run directly: `cli.mjs start --board <url> --issue <ref>` becomes a tick for that board with the issue as a hint, so a manual start and a timer tick are serialized by the board's lock and pass one admission. A task run started outside the tick, with a raw `t3 workflow start`, still counts its slot inside the lock, leaving itself out of the count, and ends `skipped` with no write when none is free. The next tick that finds a free slot starts the task again under the extended key `<run key> try <k>` (`k` being one more than the refused tries found with `runs`). This is an additive extension of the Run key contract that keeps its intent.
- The task run:
  - does its look and claim inside the board's lock and recounts its slot there, leaving itself out; a restart run recounts too, leaving out itself and its item;
  - asks the owner through the run and mirrors the question and the answer on the issue, deciding the label with today's safeguards;
  - records a takeover durably;
  - holds on an owner's `blocked`: its guard before every turn and write treats a `blocked` that its ledger does not record as its own question, and that is not its restart's own label, as a hold. It takes no turn and makes no write, waits on its channel `<run id>/hold`, and goes on in the same attempt when the tick signals that the label is gone;
  - can be started as a restart: payload fields `resume` (`plan`, `implement` or `care`) and `restart`, and the key `<repo>#<issue> attempt <n> restart <restart comment id> try <k>` replace the ready stamp, so a restart redone by the owner after a failed launch is a new try. The tick makes today's restart writes and claim reset inside the lock before it starts the run. A restart run skips look, claim, and for `implement` or `care` the plan turn and the switch; it proves the restart from fresh reads instead. A restart of an item that holds no slot needs a free one. A replacement thread that lost its run is recorded and its restart finished by the tick, as today's "resume" says; it is never continued by another run, and the item is then judged as a claim whose run has ended. The workflow's `version` goes up, and `install` keeps refusing while a run of either workflow is unfinished.
- Cancels have a purpose. Before the tick cancels a run, it writes the purpose and a nonce to the store entry `project-conductor/cancel/<run id>` and cancels with a reason that names both; the purpose counts for `onEnd` only when the reason it receives matches the entry:
  - `released`: moved off "In progress" or unassigned;
  - `settled`: the issue closed;
  - `restart`;
  - `stopped`: the tick stops an item whose run is open (keeps the claim).

  `onEnd` acts on the purpose:
  - `released`: #187's release decision, which releases only empty work;
  - `settled`: no release; the tick settles after the run has ended;
  - `restart` or `stopped`: keep the claim.

  An answer "take over" needs no cancel: `cli.mjs answer <run id> --take-over` only signals that choice to the run's question, and the run records the takeover and ends by its own route.

  A cancel with no recorded purpose is the owner's own (Workflows page or `cli.mjs cancel`): `onEnd` never releases then. It keeps the claim and, for a run that holds a claim, writes the durable takeover record, the agent comment `Taken over by the owner.` with the second line `Attempt: <n>.` (how "for the current attempt" is read), which the tick reads together with the run record's owner marks (the requirement "Protections come before Repair, Stuck and restarts"), so no later tick restarts the task.

  A restart cancels the old run and waits for it to end before the claim reset. The old run's ledger is deleted by its `onEnd` once the decision is made, as in #187, so `install` is not blocked by it. The cancel entry is deleted with it, and the tick deletes a cancel entry whose run it finds ended (the run ended before the cancel, or the cancel failed), so no entry is left to block `install`. A missing or unmatched entry reads as "no purpose", the owner's case. A run the owner cancelled before any claim is not started again until the task has a new Ready stamp. This replaces #187's release on a hand cancel, as the task's takeover criterion asks. After the cancelled run has ended, the tick reads the issue again; if a takeover record appeared, it stops a restart before the claim reset and reports it, and it settles a closed issue without adding to that comment.
- Repair leaves alone every issue whose launch key is the title of an unfinished task run tagged with this board (restart runs included): such a claim is half-made only in appearance, since the run writes "Run thread" when its first turn returns. The tick reads `runs` before Repair. Claimed planning and plan items are reported as skipped by Repair and Stuck, never restarted.
- **The owner table on open runs** (the tick, inside the board's lock):

The normative table, with its order (the first matching row wins, a closed issue first) and its limit to established claims of the current attempt, is the requirement "Owner table" of `conductor-tick`. In short:

| Board edit | Run open (waiting or in a turn) | Run ended |
|---|---|---|
| Ready on an unclaimed task | — | start attempt 1 |
| `blocked` added, not the run's own | the run holds (above) | — |
| no `blocked`, and the run waits on its hold | signal `<run id>/hold` | judged as an ended run |
| moved out of "In progress" or agent unassigned | cancel, purpose `released` | Repair's release rules |
| issue closed | cancel, purpose `settled`, then Settle; not when a trusted merge of the run's own pull request closed it and the run is in its merge or checks wait, which that merge ends | Settle |

- When a run needs the owner, code sends the board thread one notice. A board with no `boardThread`, or one whose thread no longer exists (replaced), gets no notice, and the status names the gap. The run sends it for its question. The tick sends it for a run the engine paused after a failed step, a stop, and attempts used up. Each notice is sent once: its key (run id and reason) is recorded in the store entry `project-conductor/notice/<run id>`. That entry is a server-side record of what this server already said about one run, not a registration or state of the board. The installer's command line gains `secret`, `register-hook`, `status`, `tick`, `restart`, `answer`, `cancel` and `resume`, of which the board thread uses `status`, `tick`, `start`, `answer`, `cancel`, `resume` and `restart` (`secret` and `register-hook` are for the owner's terminal only) to show the status and the parked tasks (also when the server cannot be reached or Workflows are switched off, which the status says) and to start a tick, answer, cancel, resume and restart runs.
- The trigger check, the missed-event diagnosis and the end-of-board pause are kept per board under the shared triggers. A paused board is skipped, not the server. The diagnosis takes its bounds from new sources, since the conductor thread's reports no longer exist:
  - the last accepted webhook delivery of each repository, and the 120 seconds around it, are kept in the store entry `project-conductor/webhook/repo/<repo>`, written after the signature and the filter pass, so one busy repository cannot hide a dead hook on another. Refused deliveries are counted in `project-conductor/webhook/refused/<time>` for the status. Both are caches of this server's own observations; a lost entry only delays a diagnosis;
  - the repository's last trigger check and the time this server first conducted a board holding that repository (in place of the onboarding report) are kept in the store entry `project-conductor/triggers/<repo>`, a cache of this server's own diagnosis: when it is lost, the bounds start again from the next tick, which can only delay a diagnosis, never cause a write;
  - a repository's hook is an outstanding owner step from the time `register-hook` printed the owner's steps until the owner confirms it or a check reads it and finds it right; this and the origin given to `register-hook` are kept in the store, as this server's records.
- The webhook secret is a file `<T3 home>/userdata/secrets/project-conductor-webhook`, created by `cli.mjs secret`: 32 random bytes, hex, mode 0600, never printed. `cli.mjs secret --stdin` stores a secret the owner supplies on standard input instead (at least 32 characters, never echoed), for an owner who registers the hook by hand and must type the same value into GitHub. An existing file is replaced only with `--replace`, since every registered hook holds the old value. `remove` keeps it. "Register the webhook" reads it from that file in place of `request_secret`. This server's hook path comes from `t3 workflow hooks --json`; the public origin is given by the owner to `cli.mjs register-hook --board <url> <repo> --origin <url>`. Since its path holds the hook's token, it is redacted everywhere except in the hook write and in the owner steps: in the journal, the status, notices and logs. When the agent is not an admin of the repository, `register-hook` prints the owner steps to the terminal of the person who ran it, and only there: the full hook URL, the content type, the events, and the instruction to give GitHub the secret that the owner stored with `cli.mjs secret --stdin`. The board thread never runs `register-hook`, so the URL never enters a thread.
- Coalescing happens after the signature, filter and age checks: an atomic update of the store entry `project-conductor/webhook/hook/<hook id>` skips a delivery accepted within 120 seconds after the last one that started a tick. The trigger key is the delivery id, so a redelivery never runs twice and a forged request cannot use up a genuine one's place.
- Ready planning items and plan items are left alone and reported as skipped until #189.
- Unchanged: the old conductor's procedure and triggers, and every requirement of `conductor-wake` and `conductor-triggers`, which keep governing live boards that name a conductor thread until Cut over (#190).

**Owner question in a workflow run**
- From: the thread returns `question`; nothing is posted on the issue and no label is set. The pull request records that this is left to task 2.
- To: the run posts the question comment, adds `blocked` after recording the question as its own, asks with the engine, notifies the board thread, then posts the answer and decides on the label before it continues the thread.
- Reason: the RFC's "Owner questions and controls"; #187's assumption "Question in this task" ends here.
- Impact: non-breaking for the question; the thread side of `task-run` also learns to take the apply instruction as the first message of a restarted thread and to replace the mark of an earlier attempt, each with a skill-text test.

### Named lists (task file, "Written before the code it builds on")

Every requirement on these lists is kept for the tick and the task run, each with one unit test, except where a line says changed or removed by the RFC's Parity table.

**Repair** (`openspec/specs/conductor-wake/spec.md`):
- "Repair half-made claims";
- "Repair half-made claims: how a claim is decided";
- "Repair half-made claims: results";
- "Repair half-made claims: release and reports";
- "Repair half-made claims: stops";
- "Release order".

The identity check is replaced by "the board names this server", and `t3_thread_read` and `t3_thread_search` by the `t3` command line. Changed until #189: claimed planning and plan items are reported as skipped, not repaired into a restart (task guard "Items this task cannot run"), and issues of unfinished runs are left out (above).

**Settle** (`openspec/specs/conductor-wake/spec.md`):
- "Settle merged work";
- "Settle merged work: merged pull request";
- "Settle merged work: issue read again";
- "Settle a closed item run" (a closed planning or plan item is settled, never claimed or restarted);
- "Board read again after Repair and Settle".

Settle runs also after a run has ended. Mapped to runs: the branch is the claimed branch from the ledger of an open run; for an ended run or a claim without a run (the ledger is deleted when a run ends), the branch of "Run thread" from `t3 thread show --json`, as today; "settle the thread" settles that thread by the helper turn of "Threads are archived and settled" and reads the flag back with `t3 thread show --json`; a closed issue with no trusted merge ends an open run with purpose `settled` and writes nothing more.

**Stuck and restart** (`openspec/specs/conductor-wake/spec.md`):
- Kept:
  - "Stuck threads" (the idle limit changes, see below; a run that waits on purpose is not stuck);
  - "Automatic restart: gate";
  - "Automatic restart: once per attempt";
  - "Restart a task", with its parts "preconditions", "branch", "resume preconditions", "finish", "write order", "claim reset", "lock kept for a question", "old thread already gone", "resume phase" and "resume change folder";
  - mapped to runs: "write order" step 3 (cancel the old run with purpose `restart` and wait for it to end, then archive its thread by the helper turn and find its worktree with git; nothing to unwatch; a thread still running that no run will end and that step 3 did not cancel, of the old conductor or of a run that had already ended, is interrupted by one helper turn, the tick waits up to 10 minutes, and a second turn archives it; when the wait runs out the restart stops after step 2 with `blocked` kept), "thread launch" (the restart run's agent step launches the thread; "Run thread" is written when it returns, as in #187), "stops" (the launch-key search is the run's look for a thread with the new launch key, which fails closed), "resume" (a second start with the same restart key returns the same run, and the restart writes skip what already holds), "resume by attempt" (decided by "Attempt", as today) and "replacement thread" (a live replacement whose run has ended is recorded and its restart finished by the tick on the owner's command, never continued by another run);
  - "Start instruction: attempt" and "Start instruction: restarted attempt";
  - "Attempt printed as a whole number".
- Changed:
  - "Stuck threads", for a failed code step: in a workflow run the engine pauses the run and can resume it (RFC Parity: "an engine retry repeats a step"), so a paused run is notified first and counts as dead with reason `error` only after the engine has stopped retrying it (retries used up when `resumesAt` is null and `pauses` reached 3), 60 minutes after its last failed attempt; a pause from Workflows switched off never counts. Its test asserts no write before that limit and the gate after. The restart's own `blocked` (held by the restart run's ledger) does not exempt the item from Stuck, the same exception the slot count has. `Taken over by the owner.` replaces the pull request marker `Care: attempt <n>; ended by the owner.` in Stuck and in the gate, where it makes the item explained (no stop, no restart);
  - "Stuck threads: reports come first": no phase reports exist in a workflow run, so the run's own state takes their place;
  - "Restart a task: report": it goes to the board thread and the command line's output, not to a conductor thread.
- Removed: "Restart decision fences", because the fences are the old procedure's, and the code replaces them.

**Start** (`openspec/specs/conductor-wake/spec.md`):
- "Settings and board preflight", with its parts "invalid settings block" and "gaps";
- "Stop label exists" (lazy, as today: created the first time a stop, a restart or a question needs it; a missing label is no gap);
- "Models are resolved, never substituted";
- "Board read in one query" and "Board read in one query: truncated lists";
- "Ready rule";
- "Items that are not tasks";
- "Waiting for Ready is reported";
- "Trusted issues only";
- "Taken items are left alone" and "Taken items are left alone: fork pull requests";
- "Parallel limit: start order"; "Parallel limit" is replaced, by the owner's decision, by the count of every claimed task whose thread is not settled or archived, whatever its labels;
- "Look before claiming";
- "Claim order" and "Claim order: thread launch and failures", as #187 built them.

Changed: "The wake checks its own identity" becomes "the board names this server".

**Wake as a whole** (`openspec/specs/conductor-wake/spec.md`):
- "Wake order" changes to the tick's order: preflight; Repair; Settle; the board read again; the end-of-board check; reconcile and Stuck with restarts; Start; Parked; the automatic trigger check (timer ticks only, and only on a missed event).
- "Wake report" and "Wake report: command character" are replaced by the run list at `/workflows`, the notices and the status text.
- "Drop reports from an earlier attempt", "Which reports are judged" and the rest of Advance's report handling are removed for workflow runs: there are no phase reports. Advance's checks of a result stay in the run, as #187 built them.

**Parked**:
- `openspec/specs/conductor-wake/spec.md`:
  - kept: "Parked items" and "Wake report: parked items", now the status text;
  - removed by the RFC: "Parked message", "Parked message: set reported last", "Parked message: delivery" and "Parked fences". The list moves to the run list and the board thread.
- `openspec/specs/task-run-thread/spec.md`: "Park a criterion that needs a device or account" (device first with `homepc`) and "Parked question".
- `skills/task-run/references/ask-owner-github.md`: the Park section, where only the owner resumes a parked task.

An answer to a parked question resumes the task whoever gave it (owner's decision, 2026-12-14). The engine records who answered only as a label (probed on T3 0.1.15): the client and a session id for an answer on the Workflows page, a thread title or `t3 workflow signal` for a command-line answer; the run keeps both in its journal and checks neither (RFC open question "Who answered"). Code cannot archive, settle or interrupt a thread, or list T3 projects (probed), so the tick uses a helper turn on `model.switch` for these four calls, as #187 does for the model switch, and checks each result in code. The skill text of the device-first rule gets one test per outcome: the access works, a real failure, home devices that fail (parked after trying), and `homepc` missing.

**Triggers** (`openspec/specs/conductor-triggers/spec.md`):
- Kept per board:
  - "Webhook payload is only a hint";
  - "Automatic trigger check on a missed event: events that do not count" and "unattended form" (webhook and manual ticks do not run it);
  - "End of the board", with all three conditions; the third reads "no open board issue is assigned to the agent, has an unfinished run, or has a 'Run thread' whose thread is not settled".
- Changed:
  - "Automatic trigger check on a missed event": its bound is the last accepted delivery of the event's own repository, not any webhook run of the server, because the hook is per repository and one busy repository must not hide a dead hook on another; the other bounds come from the store entries above;
  - "Trigger check" compares the installed tick's triggers (a 10 minute timer and the `github` hook, from `t3 workflow hooks`) and each repository's hook with this server's URL; a missing trigger means installing again, and the check never runs on every tick.
  - "End of the board: after the end": Start, the stuck restarts and the trigger check are skipped for the ended board, while Repair, Settle and reconcile still run. Nothing is disabled, and there is no conductor thread to settle (removed). The board resumes by itself when it no longer counts as ended.
- Changed by the RFC:
  - "Two triggers bound to the conductor" and its parts "webhook signature, age and timer", "webhook keys" and "prompts" become one timer and one webhook trigger per server, with no thread binding and no prompts; signature, age and coalescing are kept in code;
  - "Trigger check: missing webhook trigger";
  - the "Register the webhook for one repository" requirements keep their steps, with this server's hook URL;
  - "Register the webhook: owner steps" is changed: the steps are printed by `cli.mjs register-hook` with the full URL, and the secret is the one the owner supplied with `cli.mjs secret --stdin`, not a value shown to them.

**Writes this task adds**, each with a test of the write after its check and one of the refusal after a competing change. The one full list of the tick's writes is the requirement "Tick writes are guarded" of `conductor-tick`; in short:
- run writes, which need a fresh check that the board names this server and that the claim holds: the question comment, `blocked`, the answer comment, the label decision, notices, the takeover comment, and restart steps 12 to 14;
- tick recovery writes, which need a fresh check that the board names this server and the preconditions of their rule: Repair's release and stop, the release after an unassignment, Settle's writes, restart steps 1 to 10 (then the tick starts the restart run, whose agent step is step 11), the tick's notices, and the cancel entries with their cancels.

**Run states that every tick reconciles**, each with its action:

| Run state | Tick |
|---|---|
| Waiting on the owner's question (`ask`) | Nothing; not stuck; keeps its slot |
| Held by an owner's `blocked` | Nothing; when the label is gone, signals the run to go on in the same attempt |
| Waiting for checks or a signal | Nothing; not stuck |
| In an agent turn | Judged by "Stuck threads" with the 60 minute idle limit on the thread's newest activity; stuck → "Automatic restart: gate" |
| Paused by the engine after a failed step | Notice once; the owner may `resume`. Dead with reason `error` → gate only after the engine stopped retrying (retries used up), 60 minutes after the last failed attempt; a pause from Workflows switched off never counts |
| Queued in the board's pool, or started and not yet claimed | Counted as in use; not judged by the owner table |
| Ended `skipped` (no free slot, a coalesced or refused delivery) | Nothing; a task run's key is retried under `try <k>` |
| Ended `completed` | Settle |
| Ended `stopped` | The run writes nothing more, as the RFC and "Result routes" say; the tick reads the run's stop code from its run record, the store entry `project-conductor/run/<run id>`, which every task run keeps beyond its ledger (attempt, claim state, outcome, stop code, cancel purpose), and sends one notice. A takeover, or the owner's "stop" choice at a wait timeout or care pause, is explained: never restarted by itself. A refused guard is handled by the owner-table row of the board edit that caused it. Every other stop is judged as today, by Repair and then Stuck from the thread itself: a failed turn or invalid result is today's failed newest turn (dead at once → "Automatic restart: gate"); the thread's own `stopped` result, a withdrawn question, a pull request closed unmerged, a failed switch, a failed check and a guard stop outside the owner table are today's idle thread with its exemptions (dead 60 minutes after its newest activity → the gate, once per attempt; `blocked` exempts it). A stop whose reason cannot be read gets the notice only, never a restart. Before any of this, and before Repair, a takeover record or an unfinished run of the current attempt protects the item |
| Paused by the engine before its claim | Notice once; after the same limit as a failed-step pause, cancelled with purpose `released`, which writes nothing on the issue; the task is retried under `try <k>` |
| Ended `cancelled` | By its purpose; after `released`, Repair's release rules, never a restart; a takeover record for the current attempt → explained: no stop, no restart, no write, a line in the status |
| A claim with no run at all (released by nobody, or made by the old conductor before the board moved) | Repair's rules as written, all outcomes; then Stuck for a live thread Repair left alone |
| Ended with a partial claim, or released with fields kept | "Leftover claim of an ended run": release proven empty work field by field, never a restart |

**The idle limit's new source**: a fixed 60 minutes in code, which is 2 × today's default `reconcileMinutes`. `reconcileMinutes` stays parsed and unused.

## Capabilities

### New Capabilities
- `conductor-tick`: the tick workflow and its triggers. It covers webhook verification, board discovery, preflight, the per-board lock and admission, Repair, Settle, reconcile with the owner table, stuck threads and restarts, the trigger check and end-of-board pause per board, board thread notices, and the status and control commands.

### Modified Capabilities
- `conductor-workflow`: "Task run workflow" (the payload's optional `resume`, `restart`, `admittedBy`, `worktree` and `branch`, a run started by the tick, and a new `version`), "Board registration" (`boardThread` is now used for notices; the server keeps only its own records per run and per repository, such as notices sent, cancel purposes and webhook observations, and never a registration, a setting or any state of a board), "Install command" (two workflows, refusal while a run of either is unfinished, `start` as a tick, `secret`, `status`, `tick`, `restart`, `answer`, `cancel`, `resume`, and `remove` keeping the hook and the secret), "Guard before every write and turn" (the hold), "Message templates" (new comment, notice and restart texts), the Run key's restart form, "Release on cancel" (cancel purposes; an owner's cancel never releases), "Switch with a fresh session" (none in a restart at implement or care), "Checks of a done result" and "Wait for the merge" (a care restart keeps Run phase `care`), the new requirements "Run record", "Stop reason codes", "Takeover record" and "Restart run", the task run's admission inside the board's lock with the slot count, the owner question route with the issue copy and the label decision, the durable takeover, the restart entry at the resume phase, the skipped planning and plan items, and the write rule for the writes this task adds.
- `task-run-thread`: "Workflow run: questions" no longer leaves the issue copy and the label to a later task; the run makes them. "Workflow run: only the run's messages start work" accepts the apply instruction as the first message of a restarted thread and replaces the mark of an earlier attempt.

## Impact

- **Code:** `src/conductor/`:
  - new: `tick.mts`, and in `lib/`: `boards`, `preflight`, `keeper`, `projects`, `ready`, `repair`, `settle`, `reconcile`, `stuck`, `restart`, `owner`, `status`, `stop`, `webhook` and `triggers`;
  - changed: `conductor.mts`, `engine.mts`, `task-run.mts`, `cli.mts`, and in `lib/`: `advance`, `claim`, `board`, `settings`, `messages`, `ledger`, `result` (the payload's `resume` field), `run-key` (the restart and try forms), `ops` (the new operations), `server`, `install` (both workflows: install, check and the refusal while a run is unfinished; `remove` leaves the GitHub hook and the secret file, and says so) and `conductor.types`.
  - The build output under `skills/project-conductor/assets/conductor/` is regenerated.
- **Store entries:** `project-conductor/claim/`, `cancel/`, `keeper` (this server's keeper folder), `notice/`, `project/` (per repository), `run/` (per run), `restart/` (the tick's label decision per restart comment, kept by `remove`), `webhook/` and `triggers/` (per repository). `remove` deletes `keeper`, `notice/`, `project/`, `webhook/` and `triggers/` and keeps `run/`, which holds the owner's cancels, stops and takeovers. Like `install`, it refuses while any `claim/` or `cancel/` entry exists, as the merged code does for `claim/`. A `claim/` entry outlives its run only when `onEnd` failed or kept a claim with a recorded snapshot (#187's rule); a `cancel/` entry is deleted by `onEnd` with the ledger.
- **Templates and skills:** new or changed templates under `skills/project-conductor/templates/` (question and answer comments, the notice, restart). A new reference `workflow-triggers.md` for the shared timer and webhook (install, secret, registration, check, owner steps), as the layout ADR assigns to this task. A new board-thread reference in `skills/project-conductor/references/`, linked from `skills/project-conductor/SKILL.md`, whose description gains the board thread's triggers (status, tick, answer, cancel, resume, restart), and one sentence in `skills/task-run/references/workflow-run.md`.
- **Pilot:** the proof on the scratch board is a gate before the merge; a webhook that cannot reach the server stops the change.
- **Server:** the installation registers two workflows. The webhook secret file lives in `<T3 home>/userdata/secrets/`. The pilot repository gets a GitHub hook to this server's tick URL.
- **Dependencies:** none new. The repository's T3 project is found by the helper turn of D9; the keeper folder that turn runs in is given once to `install --project <folder>`.
- **Later tasks:** #189 removes the planning and plan item guard and adds care turns. #190 moves onboarding and the live boards.
