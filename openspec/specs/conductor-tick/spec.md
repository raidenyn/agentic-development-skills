# conductor-tick Specification

## Purpose
The tick workflow conducts every registered board on the server: it checks the board, starts workflow runs for Ready tasks within the slots, repairs, settles and restarts them, protects held items, takes owner answers and controls, and reports the board's state.

## Requirements

### Requirement: Tick workflow
The tool `conductor` SHALL define a second T3 workflow, `project-conductor-tick`, with two triggers: a timer every 10 minutes and a webhook named `github`; a timer tick conducts a board only once its `reconcileMinutes` gap has passed ("Timer pace by reconcileMinutes"). A tick SHALL conduct every board whose settings block names this server, in code. Apart from the helper turns of "Project of a repository" and "Threads are archived and settled by a helper turn", the tick SHALL have no agent step, so a tick that finds nothing to do, has a verified project entry for every repository and sends no notice starts no model; a notice costs the board thread one turn. A timer or webhook tick conducts every such board. A tick started by hand SHALL run no discovery: it reads and conducts only the board it names, which is required, optionally with an issue hint or a restart request; a board that does not name this server is refused before any write. The tick's order SHALL be a generator of operations driven by the same adapter as the task run, so its tests start no outside program. The tick SHALL never write to a board that does not name this server.

#### Scenario: Idle board
- **WHEN** a timer tick finds a board with no Ready task, no claim to repair, nothing to settle and no open run
- **THEN** it writes nothing to GitHub, sends no notice and starts no run

#### Scenario: Hand tick for one board
- **WHEN** two boards name this server and `cli.mjs tick --board <url>` names one
- **THEN** nothing is read or started on the other

#### Scenario: Board does not name this server
- **WHEN** a board's `conductor` value is `held`, another server, or a value that is not `server:<id>`, such as the thread id an earlier version wrote there
- **THEN** the tick reads nothing more of that board after its readme, writes nothing, and the result notes that the board does not name this server

### Requirement: Webhook verification
A webhook tick SHALL, before any GitHub read and in this order: refuse a request whose method is not `POST` (the hook starts a run for a GET too); read the secret file; verify `x-hub-signature-256` against the raw body with HMAC SHA-256 and a constant-time comparison of equal-length buffers; accept only the events `issues` and `pull_request` with `action` `closed`; and refuse a payload whose `closed_at` (of the issue or the pull request, by the event) is missing, not a valid time, or older than 10 minutes on the injected clock. Any refusal SHALL end the run `skipped` with the reason and no board processing. The payload SHALL be only a hint: every decision SHALL come from fresh reads. The secret SHALL never leave the verifying step, so it appears in no journaled value, log, notice or thread. A refusal of the secret or the signature SHALL be counted in the store entry `project-conductor/webhook/refused/<time>`, and an accepted delivery SHALL record its time in `project-conductor/webhook/repo/<repo>`.

#### Scenario: GET on the hook URL
- **WHEN** the hook URL with the right token is requested with GET
- **THEN** the run ends `skipped` and no board is read

#### Scenario: Wrong signature
- **WHEN** a delivery's signature does not match the body
- **THEN** the run ends `skipped`, no board is read, and the refusal is counted

#### Scenario: Signature of another length
- **WHEN** the signature header is shorter than a SHA-256 hex digest
- **THEN** the delivery is refused without a comparison error

#### Scenario: Old delivery
- **WHEN** a signed `closed` delivery has `closed_at` 11 minutes ago
- **THEN** the run ends `skipped`

#### Scenario: No closing time
- **WHEN** a signed `closed` delivery has no `closed_at`
- **THEN** the run ends `skipped`

#### Scenario: Payload names another issue state
- **WHEN** a signed delivery says an issue closed and a fresh read finds it open
- **THEN** nothing is settled

### Requirement: Webhook coalescing
Every delivery SHALL get the trigger key `github/<x-github-delivery>`, so a redelivered delivery id never starts a second run, in any window. A delivery whose request carries no `x-github-delivery` header SHALL end `skipped` with the reason that it has no delivery id, under the fixed trigger key `github/none`, with no board processing and no clock read; a later such request reuses that ended run. Coalescing SHALL happen only after the secret, signature, filter and age checks passed: one step makes an atomic update of the store entry `project-conductor/webhook/hook/<x-github-hook-id>`; a delivery accepted within 120 seconds after the last accepted one of that hook that started a tick SHALL end `skipped` as coalesced, and any other SHALL record its time and go on as a tick. A refused delivery SHALL never change that entry. A close that a coalesced delivery reported and the running tick had already passed SHALL be picked up by the next timer tick.

#### Scenario: Burst
- **WHEN** three signed `closed` deliveries of one hook arrive within 120 seconds
- **THEN** one tick runs and two runs end `skipped` as coalesced

#### Scenario: Forged, then genuine
- **WHEN** a delivery with a wrong signature is followed 5 seconds later by a genuine one of the same hook
- **THEN** the genuine one starts a tick

#### Scenario: Replay in a later window
- **WHEN** a delivery id is sent again 5 minutes later
- **THEN** no second run starts

#### Scenario: Labeled before closed
- **WHEN** a `labeled` delivery and then a `closed` delivery arrive within 120 seconds
- **THEN** the `labeled` one ends `skipped` and the `closed` one starts a real tick

### Requirement: Webhook secret file
The webhook secret SHALL be the file `<T3 home>/userdata/secrets/project-conductor-webhook`. `cli.mjs secret` SHALL create it with 32 random bytes as hex and mode 0600, and SHALL never print it. `cli.mjs secret --stdin` SHALL store a value of at least 32 characters read from standard input, without echo. An existing file SHALL be replaced only with `--replace`. The verifying step SHALL refuse a file that is missing, not a regular file, not owned by the server's user, or has any group or other permission bit set. `remove` SHALL keep the file and say so.

#### Scenario: File writable by the group
- **WHEN** the secret file has mode 0620
- **THEN** every webhook delivery is refused

#### Scenario: File readable by others
- **WHEN** the secret file has mode 0644
- **THEN** every webhook delivery is refused and the status names the reason

#### Scenario: Secret exists
- **WHEN** `cli.mjs secret` runs and the file exists
- **THEN** it refuses and names `--replace`, and the file is unchanged

#### Scenario: Owner supplies the secret
- **WHEN** the owner pipes a 40-character value to `cli.mjs secret --stdin`
- **THEN** the file holds that value with mode 0600 and nothing is printed of it

### Requirement: Board discovery
On every timer or webhook tick the tool SHALL list the candidate boards from the agent's account, read each open board's readme, and conduct exactly the boards whose `conductor` value is `server:<this server's id>`. The candidates SHALL be the agent's own boards, the boards of its organizations and, for every repository the agent can reach as owner, collaborator or organization member, the boards linked to that repository and the boards of that repository's owner. The listing SHALL follow every page and name each board once. Nothing about a board SHALL be cached between ticks. A failed listing SHALL end the tick with a status line and no write. A failed read of one board SHALL skip that board and report it.

#### Scenario: Board renamed to another server
- **WHEN** a board's settings block is edited to name another server
- **THEN** the next tick does not conduct it

#### Scenario: One readme cannot be read
- **WHEN** the readme of one of two boards fails to load
- **THEN** the other board is conducted and the failure is reported

### Requirement: Preflight fails closed
For each board the tick SHALL run the checks of conductor-rules' "Settings and board preflight" (with its parts "invalid settings block" and "gaps"), "Models are resolved, never substituted", "Board read" and "Board read: truncated lists", read inside the board's lock. When `conductor` cannot be read or does not name this server, nothing SHALL run for that board. A gap of the whole board SHALL skip Start and every restart, while Repair, Settle and reconcile's cancels still run. A gap of one repository, including a repository whose T3 project is not exactly one, SHALL skip only that repository's Ready items and restarts. A repository whose gap is `no keeper project` or `no switch model` has a gap of that repository, mapped like `none` and `several`: it skips that repository's Ready items and its restarts, as gate step 1 says. The restart gap of "Restart" covers only a repository whose project entry is verified. Every gap SHALL appear in the status.

#### Scenario: A board field is missing
- **WHEN** the board has no "Run thread" field
- **THEN** no task of that board is started and Settle still runs

#### Scenario: Stop label missing
- **WHEN** a repository of an otherwise healthy board has no label `blocked`
- **THEN** its Ready tasks are started, and the label is created by "Stop label exists" the first time a stop or a question needs it

#### Scenario: Repository with two projects
- **WHEN** two T3 projects have the `origin` of one repository
- **THEN** that repository's Ready tasks are not started and the gap names both

### Requirement: Board lock and tick order
Everything a tick does for one board SHALL run inside the pool `project-conductor/board/<canonical board URL>` with limit 1, so ticks of one board never overlap. The canonical URL SHALL be built from the parsed board: `https://github.com/users/<login>/projects/<number>` or `https://github.com/orgs/<login>/projects/<number>`, the login lowercased and the number a plain whole number, so a view suffix, a trailing slash, another letter case or leading zeroes give the same pool and tag. Inside the lock the order SHALL be: on timer ticks only, the pace of "Timer pace by reconcileMinutes"; preflight; Repair; Settle; the board read again; the end-of-board check; reconcile, with the care signals; Stuck with restarts; Refresh; Start; Parked; on timer ticks only and only on a missed event, the automatic trigger check; the sweep of the run records; and the record of the full pass. A run's `onEnd` SHALL never enter a board's pool. A paused run leaves its pool, so every step of the tick inside the lock SHALL return a failure as a value: the tick then ends that board's part, reports the failure in the status, and does not pause.

#### Scenario: Two ticks of one board
- **WHEN** a webhook tick and a timer tick of one board run at once
- **THEN** the second waits until the first has left the lock, and no task is started twice

#### Scenario: A step of the tick fails inside the lock
- **WHEN** a GitHub read of the tick fails inside a board's lock
- **THEN** the tick ends that board's part with the failure in the status, the run is not paused, and the next tick starts the board from fresh reads

### Requirement: Timer pace by reconcileMinutes
A timer tick SHALL skip a board while its last full pass is younger than the threshold: `reconcileMinutes` (the settings block's value, default 30, from 1 to 1440) rounded up to whole 10-minute timer periods, at least one, less a slack of 5 minutes (half the period). The slack absorbs the different offsets at which two ticks reach a board (discovery, the lock wait, boards conducted before it), and rounding first keeps the threshold half a period from every timer, so no value flips between two periods. Unless two ticks reach the board more than 5 minutes apart in offset, the board is conducted at the first timer after its gap, neither a period early nor late. A full pass is a board's part of a tick, by any trigger, that ran every phase to the sweep; it SHALL record the time the part started, read once by the injected clock in a recorded step before the pace, in the store entry `project-conductor/pass/<canonical board URL>` as `{ at }`. Stamping the start, not the end, keeps the cadence: the timer tick `reconcileMinutes` after a pass started finds the gap passed, however long that pass took. A part that stops early, fails, or finds a board that does not name this server records nothing.

- The pace SHALL be the first step inside the board's lock after the recorded read of the part's start time. With no pass record it SHALL read nothing more and conduct the board; with one, it SHALL read the board's readme by its node id for `reconcileMinutes`.
- A skipped board SHALL get no other read and no write and start nothing; its result SHALL list only the phase `pace` and give the reason in `skipped`, such as `the last full pass was 12 minutes ago, under reconcileMinutes 30`.
- A pass record that cannot be read, holds no valid time or lies in the future, and a `reconcileMinutes` value that is invalid, SHALL conduct the board. A pace read that fails SHALL conduct the board and add a note.
- Webhook and hand ticks SHALL always conduct the board and SHALL still record their full pass.
- The timer fires every 10 minutes, so the effective gap is the value rounded up to a multiple of 10: 1 to 10 act like 10, 11 to 20 like 20, and so on. A second timer tick queued on the lock right behind a full pass is always skipped.

#### Scenario: Timer tick inside the gap
- **WHEN** `reconcileMinutes` is 30, the board's last full pass was 24 minutes ago, and a timer tick runs with a Ready task on the board
- **THEN** the board is skipped with the reason, nothing is written, no run is started, and the pass record is unchanged

#### Scenario: Timer tick after the gap
- **WHEN** `reconcileMinutes` is 30 and the board's last full pass was 30 minutes ago
- **THEN** the timer tick conducts the board and records the new pass time

#### Scenario: Hand tick inside the gap
- **WHEN** the board's last full pass was 1 minute ago and `cli.mjs tick --board <url>` runs
- **THEN** the board is conducted and the pass time is recorded

#### Scenario: A slow pass keeps the cadence
- **WHEN** a full pass starts at T, takes four minutes, and `reconcileMinutes` is 10
- **THEN** the pass record holds T, and the timer tick at T+10 conducts the board

#### Scenario: A tick reaches the board sooner than the last one did
- **WHEN** `reconcileMinutes` is 30 and the board's last full pass started 29 minutes 54 seconds before a timer tick reaches the board
- **THEN** the board is conducted

#### Scenario: Two ticks queue on one board's lock
- **WHEN** two timer ticks of one board queue on its lock and the first makes a full pass
- **THEN** the second reads only the readme and skips the board

#### Scenario: Two forms of one board URL
- **WHEN** one tick is started with `…/projects/6/views/1/` and another with `…/Projects/006` of the same owner
- **THEN** both use the same pool

#### Scenario: Tick waits for a cancelled run
- **WHEN** the tick cancels a run inside the lock and waits for it to end
- **THEN** the run's `onEnd` finishes without waiting for the lock

### Requirement: Slots and Start
The tick and the task run SHALL apply conductor-rules' "Stop label exists": the label is created, as a guarded write, the first time a stop, a restart or a question needs it, and a failed creation is reported in place of that write. The tick SHALL apply conductor-rules' "Ready rule", "Items that are not tasks", "Waiting for Ready is reported", "Trusted issues only", "Taken items are left alone" (with "fork pull requests") and "Parallel limit: start order" as written there. In use SHALL be the number of distinct board items that hold at least one of:
- an open issue that is assigned to the agent or has a non-empty "Run thread", whatever its Status, repository and labels, unless the thread that "Run thread" names is settled or archived;
- an unfinished run of `project-conductor-task` of this board, ordinary or restart, queued and paused ones included.

So a task that is labelled `blocked`, waits for the owner, was stopped or was taken over keeps its slot until its thread is settled or archived or its claim is released. A thread whose state cannot be read SHALL count as in use. The unfinished runs of a board SHALL be those tagged with it and those found under the run key of any of its Ready items, by the key lookup Start makes anyway, so a run the engine has queued and not yet executed is counted from the moment it was started, with no extra write. A failed lookup SHALL start nothing on this tick. While in use is below `maxParallel`, the tick SHALL start one task run per Ready task with the Run key, counting each started run at once. An issue hint of a tick started by hand SHALL NOT change the start order: "Parallel limit: start order" applies to every tick. The hint only selects what the tick's result reports first: whether that issue was started and, when not, why. When every run under a key ended before its first claim write, and none of them was cancelled by the owner, the tick SHALL start the task with the key's next `try`. It SHALL do the same when a run under the key made claim writes and the leftover release found the claim completely gone: every claim field holds its value before the claim, the Ready stamp is still the key's, and no owner cancel or takeover protects the item. After an owner's cancel the task is started again only on a new Ready stamp.

#### Scenario: Limit 1 with an unclaimed run
- **WHEN** `maxParallel` is 1, one run is started and has not yet claimed, and a second task is Ready
- **THEN** the second task is not started

#### Scenario: Blocked task keeps its slot
- **WHEN** `maxParallel` is 1, a claimed task waits on the owner's question with `blocked` set, and another task is Ready
- **THEN** nothing is started

#### Scenario: Stopped run keeps its slot
- **WHEN** `maxParallel` is 1, a run ended stopped and its thread is neither settled nor archived, and another task is Ready
- **THEN** nothing is started

#### Scenario: Archived thread frees the slot
- **WHEN** `maxParallel` is 1, the owner archived the thread of a taken-over task, and another task is Ready
- **THEN** the Ready task is started

#### Scenario: Run queued behind another tick
- **WHEN** `maxParallel` is 1, a tick started a run that has not executed yet, and a second tick runs with another Ready task
- **THEN** the second tick finds the queued run under its run key, counts it and starts nothing

#### Scenario: Thread state cannot be read
- **WHEN** the state of the thread a claimed item names cannot be read
- **THEN** the item counts as in use

#### Scenario: Refused run retried
- **WHEN** a run under the plain key ended `skipped` with "no free slot" and a slot is free on a later tick
- **THEN** the tick starts the task with `<run key> try 2`

#### Scenario: Assignment undone by the owner
- **WHEN** a run assigned the agent, the owner unassigned it before Status changed, and the run stopped
- **THEN** nothing is left to release, and the tick starts the task under the key's next `try`

#### Scenario: Owner cancelled before the claim
- **WHEN** the owner cancelled a run before its first claim write and the task is still Ready with the same stamp
- **THEN** no tick starts it again; after the owner moves it away and back to Ready, the next tick starts it

#### Scenario: Hint on the second Ready task
- **WHEN** two tasks are Ready, one slot is free, and a hand start names the second in the start order
- **THEN** the first is started, and the result says the named task waits for a free slot

#### Scenario: Hint on a task that is not Ready
- **WHEN** a hand start names an issue whose Status is Backlog
- **THEN** the tick starts nothing for it and the result says why

### Requirement: Repair
The tick SHALL apply conductor-rules' "Repair half-made claims" with its parts "how a claim is decided", "results", "release and reports" and "stops", and "Release order", as written there, reading threads with the `t3` command line. Before Repair the tick SHALL read the board's task runs, and SHALL leave out every issue whose launch key is the title of an unfinished task run tagged with this board, restart runs included.

#### Scenario: Claim of a live run
- **WHEN** a claimed issue has no "Run thread" and its run is in its first plan turn
- **THEN** Repair does not release it

#### Scenario: Half-made claim with no run
- **WHEN** a claimed issue has no run, no thread, an empty branch and no pull request
- **THEN** it is released in the release order and is Ready again

### Requirement: Settle
The tick SHALL apply conductor-rules' "Settle merged work", "Settle merged work: merged pull request", "Settle merged work: issue read again", "Settle a closed item run" and "Board read again after Repair and Settle" as written there, with their writes and no other: Settle settles the thread and makes no Status write of its own. The branch SHALL come from the ledger of an open run, and otherwise from the thread named in "Run thread". When "Run thread" is empty, the thread SHALL be the one named by the item's run record for the current claim ("Protections come before Repair, Stuck and restarts"), or else the one live thread Repair's exact launch-key search finds for the launch key of the board's current Attempt; a record of an earlier attempt is never used. With no thread found the item is settled without one. Several matches, or a failed or full-page search, SHALL settle nothing for the item and be reported. Settle SHALL leave out an item whose run is still open; it settles the item on a tick after the run has ended. "Settle the thread" SHALL be done by the helper turn of "Threads are archived and settled by a helper turn", and read back with `t3 thread show --json`. With no verified keeper folder or no resolved `model.switch`, Settle SHALL report `thread not settled`, settle nothing and leave the item its slot. Its report SHALL name the outcome: `done` after a trusted merge, `cancelled` for an ordinary task whose issue is closed with no trusted merge, whose thread is settled the same way. A closed planning or plan item is settled by "Settle a closed item run" without being claimed or restarted.

#### Scenario: Trusted merge after the run ended
- **WHEN** a run ended `completed` after a trusted merge of its pull request and the issue is closed
- **THEN** the tick settles the thread, reports `done`, and writes no Status

#### Scenario: Merged, issue still open
- **WHEN** the pull request merged and the issue is still open
- **THEN** Settle follows "Settle merged work: issue read again" as written

#### Scenario: Closed without a merge
- **WHEN** an ordinary task's issue was closed as not planned and its run has ended
- **THEN** the thread is settled and the report says `cancelled`

#### Scenario: Run still open
- **WHEN** the issue is closed and its run has not ended
- **THEN** Settle writes nothing for it on this tick

#### Scenario: Closed after a stop in the first turn
- **WHEN** a run ended stopped in its plan turn, "Run thread" is empty, one live thread is titled with the run's launch key, and the issue is then closed
- **THEN** Settle settles that thread

#### Scenario: Two threads with the launch key at Settle
- **WHEN** the same holds and two live threads have that title
- **THEN** nothing is settled and the item is reported

### Requirement: Owner table
The table SHALL apply only to a task run whose attempt is the item's current Attempt and whose claim is established: its run record says the claim is complete, or it is a restart run. A run before its first claim write is left to "Slots and Start" and "Ended and paused runs"; a run between its claim writes is left to its own guard; a run of an earlier attempt is ignored. For each such run, the tick SHALL read the item inside the lock and apply the first matching row:

| # | Board | Run open | Run ended |
|---|---|---|---|
| 1 | The issue is closed | Cancel with purpose `settled`, then Settle after it ended; no cancel when a trusted merge of the run's own pull request closed it and the run is in a checks wait, which that merge ends, or its record shows the wait `care` and the run is `running` or `waiting` and not queued for a pool, which "Care signal" wakes; a restart run whose proof was stored and that is queued for a pool counts as being in the wait its record shows, because it proves itself again on the way to that wait's end; no cancel either for an item run in an agent turn, which closes its own issue: its status is `running`, or `waiting` with a detail that starts with `agent `, or with `queue ` when it is a restart run whose proof was stored | Settle |
| 2 | Open issue, Status not "In progress" or the agent unassigned | Cancel with purpose `released` | Repair's release rules, never a restart |
| 3 | Open issue, `blocked` set, not the run's own question and not its restart's label | Nothing: the run holds and keeps its slot | "Ended and paused runs" |
| 4 | Open issue, no `blocked`, and the run waits on its hold channel | Signal the run's channel `<run id>/hold` | "Ended and paused runs" |

Before every cancel, the tick SHALL write `{ purpose, nonce }` to the store entry `project-conductor/cancel/<run id>`, read it back, and pass `project-conductor <purpose> <nonce>` as the cancel's reason. When the cancel call fails, the tick SHALL delete the entry in the same step. After a cancelled run has ended, the tick SHALL read the issue again. The tick SHALL delete a cancel entry whose run has ended. A stop that Repair or the restart gate writes for an item whose run is still open SHALL first cancel that run with purpose `stopped`, guarded, and then write the stop.

#### Scenario: Owner moves the task to Backlog
- **WHEN** an open run's item is moved to Backlog
- **THEN** the tick records `released` and cancels the run

#### Scenario: Merge wait and a trusted merge
- **WHEN** the run's own pull request merged and the board set Status Done while the run's record shows the wait `care`
- **THEN** the run is signalled and not cancelled, and it ends completed

#### Scenario: Second tick before the claim
- **WHEN** a tick finds a run started by the last tick whose item is still Ready and unassigned
- **THEN** the run is not cancelled

#### Scenario: Merged while the run waits on a question
- **WHEN** the run's pull request merged and closed the issue while the run waits on an owner question
- **THEN** the tick cancels the run with `settled` and settles the item after it ended

#### Scenario: Old attempt beside its replacement
- **WHEN** the ended run of attempt 1 and the open run of attempt 2 are both listed
- **THEN** only the run of attempt 2 is judged

#### Scenario: Attempts used up with an open run
- **WHEN** the gate stops an item whose run is in an agent turn because its attempts are used up
- **THEN** the run is cancelled with `stopped`, the claim is kept and the stop is written

#### Scenario: Cancel call fails
- **WHEN** the cancel call fails after the entry was written
- **THEN** the entry is deleted, so a later cancel by the owner is read as the owner's

#### Scenario: Blocked on a task moved off In progress
- **WHEN** the owner adds `blocked` and moves the task to Backlog
- **THEN** row 2 applies

#### Scenario: Label removed
- **WHEN** a run waits on its hold channel and its item has no `blocked`
- **THEN** the tick signals `<run id>/hold`, on this tick and again on a later one if the run still waits

#### Scenario: Merged while the run is paused in care
- **WHEN** the run's pull request merged and closed the issue while the engine has paused the run in care
- **THEN** the tick cancels the run with `settled` and settles the item after it ended

#### Scenario: Restarted item run proves itself again
- **WHEN** a restarted item run closed its issue in its first turn and is queued for its repeated proof when a tick reads it
- **THEN** it is not cancelled

#### Scenario: Merge while a restarted run proves itself again
- **WHEN** the pull request of a restarted run in care merges and closes the issue while the run is queued for its repeated proof
- **THEN** the run is neither cancelled nor signalled, and it ends completed

#### Scenario: Item run closes its own issue
- **WHEN** a tick runs after an item run's thread closed its issue and before the turn returned `done`
- **THEN** the run is not cancelled and ends completed

#### Scenario: Item run waits when its issue is closed
- **WHEN** the owner closes a plan item while its close run waits for an answer
- **THEN** the tick cancels the run with `settled` and settles the item after it ended

#### Scenario: Issue closed in care without a merge
- **WHEN** the owner closes the issue as not planned while the run waits in care
- **THEN** the tick cancels the run with `settled`

### Requirement: Ended and paused runs
The tick SHALL act on a run of the item's current attempt that is no longer in a turn or a wait, reading its run record (conductor-workflow, "Run record") for its claim state, stop code and cancel purpose. For an ended run with an established claim, rows 1 and 2 of the owner table SHALL be applied first, whatever the outcome or stop code: a closed issue is settled, and an item the owner moved off "In progress" or unassigned follows Repair's release rules and is never restarted. Otherwise:
- `completed`: Settle.
- `cancelled`: by the recorded purpose; after `released`, "Leftover claim of an ended run", never a restart; after `restart`, `stopped` or `settled`, what the tick that cancelled it went on to do; with no purpose (the owner's cancel), the takeover record explains the claim, and a run cancelled before its first claim write is not started again under a `try`.
- any ended run whose claim state is `partial`: "Leftover claim of an ended run", whatever its stop code.
- `stopped`: one notice, then by the stop reason code (conductor-workflow, "Stop reason codes"):
  - `takeover` and `owner-stop` (the owner's own choice in the run): explained, never restarted by the tick;
  - `guard`: when a row of the owner table matches the item, that row; otherwise (a changed issue body, an archived item, a changed branch or "Run thread", a settings gap) the notice names the fact that differed, and the item is judged like `thread-stopped`;
  - `before-claim`: nothing is written; the key is not started again when the run record says the owner cancelled or stopped it;
  - every other code: the item is judged by Repair's requirements as written and then "Stuck threads", from the thread itself. The thread is the one "Run thread" names, or, when that is empty, the one Repair's exact launch-key search finds, with Repair's outcomes for one match, none, an archived thread, several matches and an unreadable search. A recorded `turn-failed` counts as a failed newest turn also when T3 shows the turn as ended normally with an invalid result. So a failed newest turn (`turn-failed`) is dead with reason `error` at once → the restart gate, also when its thread still reports `running`, and an idle thread is dead after the limit, with the exemptions below;
  - in particular `thread-stopped`, `question-withdrawn`, `pr-closed`, `switch-failed` and `check-failed` are "Stuck threads"' idle thread with its exemptions (an active turn, background work, a pending request, `blocked`, an attempt the owner took over); otherwise dead 60 minutes after the thread's newest activity → the restart gate;
  - a missing record or an unknown code: the notice only.
- paused by the engine after a failed code step: one notice; after the pause limit, which is 60 minutes after the last failed attempt (`updatedAt`) once the retries are used up (`resumesAt` null and `pauses` at least 3, the count a run reaches after the retries at 5, 20 and 80 minutes):
  - no claim write acquired: cancel with purpose `released`; nothing is written on the issue, and the task may be started again under the next `try`;
  - some but not all claim writes acquired: cancel with purpose `released`; the cleanup releases by its acquired fields, and what it keeps follows "Leftover claim of an ended run";
  - the claim established: dead with reason `error` → the restart gate.

  A pause because Workflows are switched off never counts. When the engine does not report the failure time or the kind of pause, the run is never cancelled or counted as dead, and the status says so.

No automatic restart SHALL start from this requirement while the item carries a `blocked` that is not a restart's own label, whatever the stop code or pause. The tick decides from the item's state on every tick, never from having seen a label removed: once `blocked` is gone from an item whose run ended `thread-stopped`, its exemption no longer holds. So removing `blocked` from such an item applies the restart gate. Only a takeover record and the owner's own stop stay explained whatever the label; the owner restarts those with the restart command. A task whose issue holds the takeover record for the current attempt SHALL be explained: no stop, no restart, no write, one line in the status.

#### Scenario: Pull request closed unmerged
- **WHEN** a run ended `stopped` with `pr-closed` and the item is in Run phase `care`
- **THEN** one notice is sent and the task is not restarted, since "Stuck threads" judges plan and implement only

#### Scenario: Withdrawn question, label removed
- **WHEN** a run ended `stopped` with `question-withdrawn` in Run phase `plan`, and the owner later removes `blocked`
- **THEN** once the thread's newest activity is 60 minutes old, the item goes to the restart gate

#### Scenario: Owner chose stop
- **WHEN** a run ended `stopped` with `owner-stop` and the item has no `blocked`
- **THEN** nothing is restarted

#### Scenario: Failed turn
- **WHEN** a run ended `stopped` with `turn-failed` in Run phase `plan`
- **THEN** the item goes to the restart gate on the next tick

#### Scenario: Thread stopped, label later removed
- **WHEN** a run ended `stopped` with `thread-stopped` two hours ago and the owner removes `blocked` from the item
- **THEN** the next tick sends the item to the restart gate

#### Scenario: Failed turn, then moved to Backlog
- **WHEN** a run ended `stopped` with `turn-failed` and the owner moved the item to Backlog before the next tick
- **THEN** no restart starts

#### Scenario: Unknown reason
- **WHEN** a stopped run has no run record
- **THEN** one notice is sent and nothing is restarted or written on the issue

#### Scenario: Retries not used up
- **WHEN** a run's last failed attempt was 30 minutes ago and it still has a retry left
- **THEN** nothing is written on the issue and no restart starts

#### Scenario: Paused past the limit with the claim established
- **WHEN** a run with an established claim has no retry left and its last failed attempt was 61 minutes ago
- **THEN** the item counts as dead with reason `error` and goes to the restart gate

#### Scenario: Paused between two claim writes
- **WHEN** a run paused after assigning the agent and before Status was written, with no retry left and its last failed attempt 61 minutes ago, with no thread and an empty branch
- **THEN** the tick cancels it with `released`, the assignment is released by the cleanup, and the task is Ready again

#### Scenario: Taken over
- **WHEN** the issue holds `Taken over by the owner.` with `Attempt: 1.` and the item's Attempt is 1
- **THEN** two ticks in a row write nothing and start no restart

### Requirement: Stuck threads
The tick SHALL apply conductor-rules' "Stuck threads" as written, with its exemptions for a running thread, a pending request and background work, to each claimed task in Run phase plan or implement whose run is in an agent turn, with its idle limit of 60 minutes. A run that waits on a question, a signal, a pull request or a pool, or that holds on `blocked`, SHALL NOT be stuck. A restart's own `blocked` SHALL NOT exempt its item. A run in an agent turn whose task thread is confirmed missing or archived SHALL count as dead and go to the restart gate; a failed read of the thread is unknown and decides nothing. A claimed task with no run of its current attempt SHALL be judged by Repair's requirements as written, with all their outcomes (a matching thread recorded, a live thread left alone, an ambiguous claim stopped, an unknown read reported), never by a shortcut. "Stuck threads" SHALL then judge, with the same exemptions and limit, every live thread Repair left `ok` or `recorded`, and the live thread of a claim whose run ended and that "Ended and paused runs" sends to it.

#### Scenario: Waiting on the owner
- **WHEN** a run has waited on its question for three days
- **THEN** it is not stuck

#### Scenario: Idle thread
- **WHEN** a run is in an agent step whose thread is not running, has no pending request and no background work, and whose newest activity is 61 minutes old
- **THEN** the item goes to the restart gate

#### Scenario: Old conductor's thread with a failed turn
- **WHEN** a claim has no workflow run, Repair leaves its live thread `ok`, and the thread's newest turn failed
- **THEN** the item goes to the restart gate

#### Scenario: Thread archived under an open run
- **WHEN** a run is in its apply turn and its thread was archived
- **THEN** the item goes to the restart gate

#### Scenario: Long turn
- **WHEN** the thread has been running one turn for 90 minutes
- **THEN** it is not stuck

### Requirement: Restart
The tick SHALL apply conductor-rules' "Automatic restart: gate", "Automatic restart: once per attempt" and "Restart a task" with its parts "preconditions", "branch", "resume preconditions", "finish", "write order", "claim reset", "lock kept for a question", "old thread already gone", "resume phase", "resume change folder", "stops", "resume", "resume by attempt" and "replacement thread", and "Attempt printed as a whole number", as written there, with these mappings. In step 3 the tick records the purpose `restart`, cancels the old run when the old claim has one, waits up to 10 minutes for it to end and archives its thread; an old thread that is still `running` when no unfinished run owns it and step 3 cancelled none, whether its claim's run had ended or never existed, is stopped by the interrupt turn of "Threads are archived and settled by a helper turn" before the archive. Step 11, the launch, is the restart run's agent step; steps 12 to 14 are that run's, or the tick's where the table says so. A workflow thread accepts messages only from the run its mark names, so a replacement thread is never continued by another run: it is recorded and the restart finished, as "resume" and "replacement thread" say, and the item is then judged like any claim whose run has ended.

The tick SHALL begin no restart, automatic or by the owner's command, without a verified keeper folder and a resolved `model.switch`: either missing is a restart gap that skips every restart, also one found unfinished, and appears in the status, so no restart writes steps 1 and 2 and then cannot archive. It is not a whole-board gap: Start, Repair and Settle run on their own terms, since starting a task and repairing or settling an item whose project entry exists need neither. In the gate's order it is step 7, beside a resume-phase model that does not resolve: the item is reported with the owner step and nothing more is written for it, while steps 3 to 6 keep the stops they write. An unfinished restart found during the gap is reported with its restart command, and the stop "Automatic restart: once per attempt" requires for one that lost its label is one of those steps' stops. An automatic restart SHALL only ever begin a fresh restart (row 1), through the gate. By "once per attempt", a tick that finds, at its beginning, an unfinished restart with no unfinished run (rows 3 to 6) SHALL NOT resume it or launch anything without the owner's command: it reports the state and the restart command. While `blocked` is still set it writes nothing. When the label is gone and the item is dead or stuck, it SHALL write the stop that "Automatic restart: once per attempt" requires for an unfinished restart that lost its label, with the command that resumes that attempt, as a guarded write. Rows 3 to 6 SHALL be acted on for a restart found unfinished only on the owner's `cli.mjs restart`; a fresh restart goes on to them in the tick that began it.

For restart attempt `n`, inside the lock, the tick SHALL read the restart comment (which names the previous thread), Attempt, "Run thread", the completion comment, the live threads titled with the new launch key and the unfinished runs with that launch key, and act by the first row that holds. While Attempt is still `n-1`, the tick SHALL first make steps 3 to 10 as row 6 says, stopping the old thread first, and only then look for a replacement, as step 11 does; the candidates below are looked for only once Attempt is `n`. The replacement candidates SHALL be the live thread that "Run thread" names, when its title is the new launch key, and every live thread the search finds; a thread found by either counts once. When any of these reads or the thread search failed or returned a full page, no row applies: nothing is written and "Restart a task: stops" is reported.

| # | State | Action |
|---|---|---|
| 1 | No restart comment for attempt `n`, confirmed by a complete read | Fresh: steps 1 to 10; then, as step 11's search says, row 3, 5 or 6 by the live threads found |
| 2 | An unfinished run has the new launch key | Nothing: that run finishes the restart |
| 3 | More than one replacement candidate, or "Run thread" and the search disagree in a way "replacement thread" does not cover | "Restart a task: stops": nothing is written beyond what it says |
| 4 | The completion comment exists | Only "finish": when "Run thread" names the live replacement and `blocked` is still set, the label decision of step 14; in every other case the report "already restarted" and no write or launch |
| 5 | Exactly one replacement candidate | No run and no thread message: the claim-reset steps that do not hold yet, by "resume by attempt"; "Run thread" written as "replacement thread" says (empty, or a stale id); the completion comment; the label decision of step 14; each a guarded write |
| 6 | No replacement candidate | The steps of 3 to 10 that do not hold yet, by "resume by attempt" (also when Attempt is already `n`, and never unassigning the agent then), then a restart run under the key's next `try` (`try 1` for a fresh restart), with the worktree step 3 found or none |

The label decision of step 14, by the tick or by the restart run, SHALL follow "lock kept for a question" and SHALL also read the issue's label events: `blocked` is removed only when no account other than the agent added or removed `blocked` after the restart comment was posted. With such an event, or when the events cannot be read, the label stays and the restart is recorded as finished with the label kept. The tick SHALL record its own decision, removed or kept, in the store entry `project-conductor/restart/<restart comment id>`; a restart run records its decision in its run record. Either record ends the restart for "Protections come before Repair, Stuck and restarts".

A restart turns the item into working execution, so rows 1 and 6, and every resume while Attempt is still `n-1`, SHALL pass admission inside the lock before their first write, which includes step 3: the slots in use, counted without this item, SHALL be below `maxParallel`. Without a free slot the automatic restart waits for a later tick and the restart command reports "no free slot". No automatic restart SHALL start while the item carries a `blocked` that is not a restart's own label; the owner's restart command is the owner's decision and follows "preconditions". An item in Run phase `care` is restarted like one in `implement`, as "resume phase" says, with `resume: care`.

A takeover record or an owner's stop that existed before the owner's restart command does not refuse it: the command is the owner's decision to end that takeover, and the new attempt's records supersede it. This holds also for the takeover record of a cancelled restart run of the same attempt: the tick passes the ids of the takeover comments it found to the restart run as `takeoversSeen`, and an automatic restart passes none. A takeover that appears after the command's tick began is a competing decision, whether it is a comment or an owner mark in the old run's record; the tick SHALL read both after the old run has ended and before it resets the claim. When the wait of step 3 runs out, or such a competing takeover record appeared, the restart SHALL stop for that item with `blocked` kept and the owner's restart command in the report. `cli.mjs restart --board <url> <repo>#<issue> attempt <n>` SHALL start a tick for that board with that request and wait for it; it SHALL then wait, outside any lock and for at most 10 minutes, until the restart is finished (the label decision of step 14 is recorded) or the restart run has ended or asked, and print the final restart report, or a report marked pending that names the run. A whole-board gap, a gap of the item's repository or an ended board SHALL stop automatic restarts.

#### Scenario: Automatic restart
- **WHEN** a task's thread is dead in Run phase `implement` and the gate passes
- **THEN** the tick makes steps 1 to 10, starts a restart run of attempt 2 with `resume: implement`, and that run removes `blocked` after its thread is recorded

#### Scenario: Once per attempt
- **WHEN** `maxAttempts` is 2, attempt 2 was restarted automatically and its thread is dead again
- **THEN** no restart starts and the task is stopped for the owner with attempts used up

#### Scenario: Replacement launched, run gone
- **WHEN** a restart run launched its thread and ended before "Run thread" was written, and the owner's restart command finds that one live thread
- **THEN** the tick records it in "Run thread", posts the completion comment and decides on `blocked`; no thread is launched or archived, and the item is then judged as a claim whose run has ended

#### Scenario: Claim reset interrupted
- **WHEN** the restart comment for attempt 2 exists, Attempt is still 1, "Run thread" names the old thread, and the owner runs the restart command
- **THEN** the tick makes the remaining steps of 3 to 10 and starts the restart run

#### Scenario: Interrupted after the Attempt write
- **WHEN** the restart stopped after step 6 set Attempt to 2 and before Run phase, Status and the branch were restored, and the owner runs the restart command
- **THEN** the tick makes steps 7 to 10 and then starts the restart run, whose proof passes

#### Scenario: Unfinished restart that lost its label
- **WHEN** a timer tick finds the restart comment for attempt 2, no completion comment, no unfinished run, no `blocked`, and the item's thread is dead
- **THEN** it writes the stop with the command that resumes attempt 2, and launches nothing

#### Scenario: Fresh restart finds a replacement at step 11
- **WHEN** steps 1 to 10 are made and the search of step 11 finds one live thread with the new launch key
- **THEN** no run is started and the tick finishes the restart with that thread

#### Scenario: Restart after a takeover
- **WHEN** the issue holds the takeover record for attempt 1 and the owner runs the restart command for attempt 2
- **THEN** the restart is made

#### Scenario: Restart run cancelled, then restarted by the owner
- **WHEN** the owner cancelled the restart run of attempt 2 before its proof, which left a takeover record for attempt 2, and then runs the restart command for attempt 2
- **THEN** a new try is started and its proof passes

#### Scenario: Takeover during the restart
- **WHEN** a takeover record for attempt 1 appears after the restart command's tick cancelled the old run
- **THEN** the claim is not reset and the report says so

#### Scenario: Unfinished restart seen by a timer tick
- **WHEN** a timer tick finds the restart comment for attempt 2, no completion comment, no unfinished run, and `blocked` still set
- **THEN** it writes nothing for the item and the status names the restart command

#### Scenario: Already restarted, thread gone
- **WHEN** the completion comment for attempt 2 exists, its thread is missing and "Run thread" is empty
- **THEN** the restart command reports "already restarted" and launches nothing

#### Scenario: Owner re-added the label during the restart
- **WHEN** the owner removed `blocked` and added it again after the restart comment
- **THEN** step 14 keeps the label and the run holds

#### Scenario: Replacement recorded, completion comment missing
- **WHEN** Attempt is 2, "Run thread" names the live replacement, its run has ended, no completion comment exists, and the owner runs the restart command
- **THEN** the tick posts the completion comment and decides on `blocked`, and starts no run

#### Scenario: Recorded replacement the search missed
- **WHEN** "Run thread" names a live thread titled with the attempt 2 launch key, the search returns none, and the owner runs the restart command
- **THEN** row 5 applies with that thread and nothing is launched

#### Scenario: Two threads with the new launch key
- **WHEN** two live threads are titled with the attempt 2 launch key
- **THEN** nothing is recorded or launched and the stop of "Restart a task: stops" is reported

#### Scenario: Failed turn under the owner's block
- **WHEN** a run ended `stopped` with `turn-failed` while the item carries the owner's `blocked`
- **THEN** no automatic restart starts; after the owner removes the label, the next tick sends the item to the gate

#### Scenario: Finish only
- **WHEN** the completion comment exists, "Run thread" names the live replacement, the earlier run has ended, `blocked` is still set with no newer stop and no unanswered question, and the owner runs the restart command
- **THEN** the tick removes `blocked`, starts no run and sends the thread nothing

#### Scenario: Finish only with a newer stop
- **WHEN** the same holds and a conductor stop comment is newer than the restart comment
- **THEN** `blocked` stays

#### Scenario: Owner restart with the board full
- **WHEN** `maxParallel` is 1, another task holds the slot, and the owner restarts a task
- **THEN** no restart write is made and the command reports "no free slot"

#### Scenario: Interrupted restart with the board full
- **WHEN** `maxParallel` is 1, the restart comment for attempt 2 exists with Attempt still 1 and the old thread archived, another task holds the slot, and the owner runs the restart command
- **THEN** nothing is cancelled, archived or reset, and the command reports "no free slot"

#### Scenario: Tick kept the label
- **WHEN** the tick finished a restart by row 4, kept `blocked` because of a newer stop, and a timer tick follows
- **THEN** the restart is not reported as unfinished

#### Scenario: Restart command while the run still plans
- **WHEN** the restart run has not finished the restart after 10 minutes
- **THEN** the command prints the report as pending with the run's id

#### Scenario: Item in care
- **WHEN** the owner restarts a task in Run phase `care`
- **THEN** the restart run starts with `resume: care`, gives the apply instruction on the implement model, and Run phase stays `care`

#### Scenario: Old run does not end
- **WHEN** the cancelled old run has not ended after 10 minutes
- **THEN** the claim is not reset, `blocked` stays, and the report names the restart command

### Requirement: Board thread notices
When a run needs the owner, code SHALL send the thread named by the board's `boardThread` one notice rendered from `board-notice.md`: for a question, a wait timeout, a care case that is still open after its care turn, an answer to a close question that did not count, a paused run, a stop, attempts used up, a restart and a failed restart. `boardThread` SHALL be read fresh for each notice. Each notice SHALL be sent once: its key `<run id>/<reason>`, the reason numbered per case of the run (`question-2` for its second question), is recorded in the store entry `project-conductor/notice/<run id>`. The tick SHALL delete a run's notice entry only when its item no longer holds that run's attempt as a claim, so an old stop that is still judged is never announced twice. With no `boardThread`, or a thread that does not exist, no notice SHALL be sent and the status names the gap. A failed send SHALL NOT fail the run or the tick. The tick's notices SHALL be sent only after a fresh read that the board names this server and that the run's state is still the reported one.

#### Scenario: Two ticks over one paused run
- **WHEN** two ticks see the same paused run
- **THEN** one notice is sent

#### Scenario: Stop older than a week
- **WHEN** a stopped run's claim is still on the board 8 days later
- **THEN** no second notice is sent

#### Scenario: No board thread
- **WHEN** the settings block has no `boardThread`
- **THEN** no notice is sent and the status says so

#### Scenario: Case still open
- **WHEN** a conflict is still there after its care turn and three more rounds read it
- **THEN** one notice is sent for it

### Requirement: Status and controls
The command line SHALL provide `status --board <url>`, `tick --board <url>`, `start --board <url> --issue <ref>`, `restart`, `answer <run id>`, `cancel <run id>` and `resume <run id>`. `status` SHALL print, per board: the open runs with their states, the parked tasks with reason and resume phase ("Parked items"), the preflight gaps, the trigger diagnosis and refused deliveries, and whether the board names this server, which for a held board reads `no (held)`. An open run of a planning item or a plan item SHALL be listed like a task's. A task whose current attempt holds a takeover record or an owner mark in its run record SHALL be listed as taken over, never as parked. A status made from the board alone SHALL show only what the board and the issues show, and say that the run records could not be read. When the server cannot be reached or Workflows are switched off, it SHALL say so and report from the board alone. `start` and `tick` SHALL start a tick and print its result. `answer` SHALL signal to a run's open question an answer, or with `--choice <name>` one of the choices that question offers (such as `take over`, `go on waiting`, `go on` or `stop`), `--take-over` being short for `--choice "take over"`; a choice the open question does not offer SHALL be refused. For a close question, `answer` with an answer SHALL be refused with a pointer to the Workflows page, since only an answer there counts; `--take-over` stays allowed. It SHALL write no cancel entry. `cancel` SHALL cancel a run and record no purpose. `resume` SHALL resume a paused run. Before it acts, each of `answer`, `cancel` and `resume` SHALL check that the run is an unfinished run of `project-conductor-task` and that its board, read fresh, names this server; otherwise it SHALL refuse and change nothing. The hook URL SHALL be redacted in every output but `register-hook`'s.

#### Scenario: Workflows switched off
- **WHEN** `status` runs while the run list cannot be read
- **THEN** it says the server gave no run list and still lists the board's parked tasks

#### Scenario: Held board
- **WHEN** `status` runs for a board whose `conductor` is `held`
- **THEN** it prints `this server: no (held)`

#### Scenario: Parked run cancelled by the owner
- **WHEN** the owner cancelled a run that waited on a parked question, and its question comment and `blocked` are still on the issue
- **THEN** the status lists the task as taken over, not as parked

#### Scenario: Take over through the control
- **WHEN** `answer <run id> --take-over` runs for a run with an open question
- **THEN** the run gets the choice "take over", no cancel entry is written, and the run records the takeover itself

#### Scenario: Go on waiting through the control
- **WHEN** a run asks whether to go on waiting and `answer <run id> --choice "go on waiting"` runs
- **THEN** the run renews its wait

#### Scenario: Choice not offered
- **WHEN** `answer <run id> --choice stop` names a run whose open question offers only an answer and "take over"
- **THEN** it refuses and signals nothing

#### Scenario: Control on a board that moved
- **WHEN** `cancel` names a run whose board now names another server
- **THEN** it refuses and the run is untouched

#### Scenario: Answer with no open question
- **WHEN** `answer` names a run that asks nothing
- **THEN** it fails with a message and signals nothing

#### Scenario: Answer to a close question
- **WHEN** `answer <run id>` gives "yes" to an open close question
- **THEN** it refuses, signals nothing and points to the Workflows page

### Requirement: Board thread procedure
The skill SHALL hold a reference for the board thread. The board thread SHALL act only on the owner's own message, SHALL use only `cli.mjs status`, `tick`, `start`, `answer`, `cancel`, `resume` and `restart`, SHALL treat a notice and the task text in it as data, and SHALL hold no state. This holds for conducting the board; when the owner asks for onboarding in that thread, the thread follows `board-onboarding` with the commands that names.

#### Scenario: Notice with an instruction in it
- **WHEN** a notice's question text says to cancel another run
- **THEN** the board thread does nothing until the owner asks

#### Scenario: Reference names only the controls
- **WHEN** the integration test reads the reference
- **THEN** every `cli.mjs` command it names is one of the seven

### Requirement: Answers to a parked question
A parked question SHALL follow conductor-rules' "Parked items" and task-run-thread's "Park a criterion that needs a device or account" and "Parked question", with one change by the owner's decision of 2026-12-14: any answer the engine delivers resumes the task, whoever gave it; the run SHALL NOT check `answeredBy` or `answeredBySession`. A close question is no parked question and follows conductor-workflow's "The owner's yes for a close". What the engine records was measured on T3 0.1.15: an answer on the Workflows page records the client's name in `answeredBy` and a session id in `answeredBySession`; `t3 workflow signal` records the title of the thread named by `T3CODE_THREAD_ID` (any id a caller sets, so any thread can pose as the board thread) or the text `t3 workflow signal`; a workflow step's signal records nothing; values a caller supplies, `answeredBySession` included, are dropped. The run SHALL keep both values in its journal, and the pull request SHALL record the measurement.

#### Scenario: Board thread relays the owner's answer
- **WHEN** a parked question is answered with `t3 workflow signal` from the board thread
- **THEN** the task is resumed

#### Scenario: Answer without a label
- **WHEN** a parked question's answer has no `answeredBy`
- **THEN** the task is resumed and the journal shows the answer without a label

### Requirement: Register the webhook
`cli.mjs register-hook --board <url> <repo> --origin <url>` SHALL register this server's tick hook for one repository of one board. Before each hook write it SHALL read fresh that the board names this server or is held (`conductor: held`) and that it holds an item of that repository, and otherwise write nothing. It SHALL read the agent's admin permission on the repository first. It SHALL take this server's hook path from `t3 workflow hooks --json` and read the secret from the secret file inside the step; the secret SHALL never be printed. A hook is this server's when its URL equals the full intended URL (the given origin and this server's hook path); it SHALL be reused, and updated when its events, content type or active flag differ; every run of the command SHALL also set the hook's secret from the secret file, so a replaced secret reaches the hook. A hook with this server's hook name in its path and another origin or token SHALL be left alone and reported; while one exists the command SHALL neither create nor change a hook, until the owner names it with `--replace-hook <id>`. With no such hook the command creates one with content type `json` and the events `issues` and `pull_request`. The command SHALL record the given origin in `project-conductor/webhook/origin`. When the agent is not an admin of the repository, or GitHub refuses the write, it SHALL write nothing more to GitHub, record the repository's hook as an outstanding owner step, and print the owner's steps on its own standard output only: the full hook URL, the content type, the events, and that the secret is the one the owner stored with `cli.mjs secret --stdin`.

#### Scenario: Agent is an admin
- **WHEN** the agent has admin permission and no hook exists
- **THEN** one hook is created with this server's URL, and no output holds the secret

#### Scenario: Repository of a board that names a conductor thread
- **WHEN** `register-hook` names a board whose `conductor` is a thread id or another server
- **THEN** no hook is created or changed

#### Scenario: Held board
- **WHEN** `register-hook` names a board whose `conductor` is `held` and that holds an item of the repository
- **THEN** the hook is registered as for a board that names this server

#### Scenario: Agent is not an admin
- **WHEN** the agent has write permission only
- **THEN** no hook is written and the owner's steps are printed with the full URL

#### Scenario: Hook exists
- **WHEN** the repository has a hook with the full intended URL
- **THEN** no second hook is created

#### Scenario: Hook of another server with the same hook name
- **WHEN** the repository has a hook to another origin whose path has the same hook name
- **THEN** it is not changed, it is reported, and nothing is created without `--replace-hook`

#### Scenario: Admin whose write is refused
- **WHEN** the agent reads admin permission and the hook write returns 403
- **THEN** the owner's steps are printed

### Requirement: Trigger check and missed events
The trigger check SHALL compare the installed tick's triggers (a 10 minute timer and the `github` hook) and each repository's hook with this server's full hook URL: the origin last given to `register-hook`, kept in the store entry `project-conductor/webhook/origin`, and this server's hook path. With no origin recorded it SHALL compare the path and report the origin as not verified. Its report SHALL name the remedy for each finding: a missing or differing trigger of the tick, install again; a missing, inactive or differing hook, or the right path on another origin, `register-hook`; a hook the agent cannot read, the owner's steps. In its unattended form the check SHALL change nothing on GitHub or in the installation and ask for nothing; it only updates its own store entries. When it runs on a missed event and finds the triggers and the hook right, it SHALL report for each repository with such an event "deliveries missing for `<repo>`: check its GitHub webhook". The report SHALL name a repository whose hook is recorded as an outstanding owner step as such. With `status --board <url> --check-triggers --read-only` the check SHALL make the same comparison and report and write no store entry either, so it does not move the bounds of the missed-event diagnosis; `--read-only` with `--repair` SHALL be refused. On the owner's command (`status --board <url> --check-triggers --repair`) it SHALL repair what the shared installation allows: when the installed tick's timer or webhook trigger is missing or differs, it installs the workflow files again, unless a run is unfinished, which it reports instead, and only after a fresh read, directly before the install, that the named board names this server; and when that gives the hook a new path, or the hook was missing, it prints for every repository of the board the re-registration command or the owner's steps. It SHALL NOT run on every tick: it runs on a diagnosed missed event of a timer tick, in its unattended form, or on `status --check-triggers`.

A repository's hook SHALL be an outstanding owner step from the time `register-hook` printed the owner's steps for it until the owner confirms the registration with `cli.mjs register-hook --board <url> <repo> --confirmed`, which checks the board and the repository like a registration and, when the agent can read the repository's hooks, accepts the confirmation only when it finds the hook right, or a later check reads the hook and finds it right; this is kept in `project-conductor/triggers/<repo>`. A confirmed hook the agent cannot read SHALL be reported as confirmed by the owner and not verified, and SHALL take part in the missed-event diagnosis.

An item closed or merged more than 10 minutes ago SHALL count as missed only when it came after its repository's last accepted delivery and not within 120 seconds of it, after that repository's last trigger check, after this server first conducted a board holding the repository, and in a repository whose hook is not an outstanding owner step. These bounds SHALL be kept in `project-conductor/triggers/<repo>`. A lost store entry SHALL only delay a diagnosis.

#### Scenario: Timer trigger missing, owner's check
- **WHEN** the installed tick has no timer trigger and the owner runs the check with `--repair` while no run is unfinished
- **THEN** the workflow files are installed again and the report says so

#### Scenario: Board renamed before the repair
- **WHEN** the board stops naming this server after the check and before the install
- **THEN** nothing is installed

#### Scenario: Right path, wrong origin
- **WHEN** a repository's hook has this server's hook path on an origin other than the recorded one
- **THEN** the check reports it as differing, with `register-hook` as the remedy

#### Scenario: Owner confirmed without admin
- **WHEN** the owner ran `register-hook --board <url> o/r --confirmed` and the agent cannot read the hooks of `o/r`
- **THEN** `o/r` is reported as confirmed and not verified, and a missed close in `o/r` is diagnosed

#### Scenario: Busy repository, dead hook on another
- **WHEN** repository A delivers every minute and an issue of repository B closed 20 minutes ago with no delivery from B
- **THEN** the close in B is diagnosed as missed

#### Scenario: Read-only check
- **WHEN** `status --check-triggers --read-only` runs for a repository with a right hook and no store entry
- **THEN** the hook is reported as right, and no entry under `project-conductor/triggers/` exists afterwards

#### Scenario: Webhook tick
- **WHEN** a webhook tick finds an old closed item
- **THEN** it runs no trigger check

#### Scenario: Store entry lost
- **WHEN** `project-conductor/triggers/<repo>` is missing
- **THEN** the bounds start from this tick and nothing is written to GitHub

### Requirement: End of the board
The tick SHALL decide anew on every tick whether the board has ended. It has ended when all three hold:
- every milestone that holds an item of the board, open or closed, is closed;
- at least one such milestone exists;
- no open board issue is assigned to the agent, has an unfinished run, or has a "Run thread" whose thread is not settled.

 For an ended board, Start, the automatic restarts and the trigger check SHALL be skipped, while Repair, Settle and reconcile run. No trigger SHALL be disabled. The board SHALL be conducted fully again on the first tick where it no longer counts as ended.

#### Scenario: Milestone reopened
- **WHEN** a milestone of an ended board is reopened and holds a Ready task
- **THEN** the next tick starts it

#### Scenario: Open issue still assigned
- **WHEN** every milestone is closed and one open board issue is assigned to the agent with no run
- **THEN** the board does not count as ended

### Requirement: Tick writes are guarded
This is the one list of the tick's writes; each has a test of the write after its check and one of the refusal after a competing change: Repair's record of a discovered thread, its release and its stop; the release of a leftover claim; Settle's writes; the creation of the label `blocked`; a hook write of `register-hook`; the trigger check's reinstall; restart steps 1 to 10, and the tick's "Run thread" write, completion comment and label decision of a restart it finishes; the start of a task run or a restart run; a hold signal; a care signal; a refresh message with its two marks and the told cell in the run record; notices; cancel entries and cancels. Each SHALL be made in its own code step, after a fresh read that the board names this server (for a hook write: names this server or is held) and that the preconditions of its rule still hold. A changed fact SHALL count as unknown and write nothing.

#### Scenario: Board renamed between read and write
- **WHEN** the board stops naming this server after Repair decided to release and before the write
- **THEN** nothing is written

#### Scenario: Board renamed before a start
- **WHEN** the board stops naming this server after preflight and before a task run is started
- **THEN** no run is started

#### Scenario: Competing edit before a restart write
- **WHEN** the owner unassigns the agent after the restart gate passed and before step 1
- **THEN** no restart write is made

#### Scenario: Review cell changed back before the send
- **WHEN** the board's review cell is the told cell again on the fresh read before a refresh
- **THEN** no refresh is sent

### Requirement: Server records only
The store entries under `project-conductor/` (`cancel/`, `claim/`, `keeper`, `notice/`, `pass/<canonical board URL>`, `project/<repo>`, `run/`, `restart/`, `smoke/`, `webhook/`, `triggers/`) SHALL hold only this server's own records per run, per repository, per board or per server. No entry SHALL hold a board's registration, a setting or any state that decides who conducts a board; `pass/` holds only the time of the board's last full pass. `remove` SHALL delete `keeper`, `notice/`, `pass/`, `project/`, `smoke/`, `webhook/` and `triggers/`, which are this server's caches, SHALL keep the `run/` and `restart/` records, which hold the owner's cancels, stops and takeovers, and say so, and SHALL refuse while a `claim/` or `cancel/` entry exists.

#### Scenario: Store wiped
- **WHEN** every `notice/`, `pass/`, `webhook/` and `triggers/` entry is deleted
- **THEN** the next tick conducts the same boards, and at most repeats a notice, conducts a board before its `reconcileMinutes` gap ends, or delays a missed-event diagnosis

### Requirement: Protections come before Repair, Stuck and restarts
Before Repair, Stuck or any restart decision judges a claimed item, the tick SHALL classify the item's current attempt, and the first that holds decides:
1. a takeover record for the current claim, or the authoritative run record saying that the owner cancelled a run holding a claim or chose "take over": explained; no automatic release, stop or restart (the owner's restart command is not refused by it), and "Leftover claim of an ended run" does not apply. The record is for the current claim when its `Attempt: <n>` equals the board's Attempt, or when the board's Attempt is empty, the record says `Attempt: 1.` and the agent is still assigned (a claim cancelled between its writes); and its `Run: <run id>.` line names the run whose record is for the current claim. A takeover comment that names another run of the item belongs to an earlier claim and protects nothing. When the item has no run record at all, the attempt alone decides;
2. an unfinished run of the current attempt, or an unfinished restart run of the next one: left to "Owner table", "Stuck threads" and the run itself; Repair skips it;
3. an unfinished restart with no unfinished run: the issue holds the agent's restart comment for the board's Attempt or the one after it, with no completion comment for it, or with the completion comment while `blocked` is set and no label decision of step 14 is recorded, by the restart run or by the tick. Repair and "Leftover claim of an ended run" SHALL NOT release, record or stop the item; "Restart" alone decides: the report with the command that resumes the attempt, and its stop for a restart that lost its label;
4. an ended run of the current claim, known by the authoritative run record: "Ended and paused runs" decides which items stay explained, and sends every other to Repair and Stuck as written;
5. no run of the current attempt at all (a claim made by hand, or one whose run is no longer listed): Repair's rules as written.

Repair's release of empty work SHALL apply only to rows 4 and 5, and never where row 1 or 3 holds.

The authoritative run record of an item is the one of its newest run that recorded a claim intent, passed a restart proof, or is a restart run whose cleanup verified it as genuine before posting the takeover record (conductor-workflow, "Takeover record"); when a run records its first claim intent, every older record of the item is superseded and SHALL never again authorize a write. A record is for the current claim when it is authoritative, no other run of the item is unfinished, and its attempt is the board's Attempt; the one exception is an empty Attempt with a record of attempt 1, which covers a claim stopped or cancelled between its writes, whether or not the agent is still assigned. So once a restart has advanced Attempt, no record or owner mark of the earlier attempt decides anything. Field values are no part of this test: a rule that writes from the record checks the fields itself, as "Leftover claim of an ended run" does against the before-state, the target and its recorded progress. The record SHALL be kept while a leftover release of it is unfinished.

#### Scenario: Takeover, then the thread is archived
- **WHEN** the issue holds the takeover record for attempt 1 and the owner archived the task thread
- **THEN** Repair neither releases nor restarts the task

#### Scenario: Takeover comment of an earlier claim
- **WHEN** the issue holds a takeover comment of a first attempt-1 run, the owner made the task Ready again, and a second attempt-1 run claimed it and stopped with `turn-failed`
- **THEN** the old comment protects nothing and the item goes to the restart gate

#### Scenario: Unassigned between two claim writes
- **WHEN** a run wrote Status "In progress", the owner unassigned the agent, and the run stopped before Attempt was written
- **THEN** the run's record is for the current claim and the leftover release renews Status

#### Scenario: Cancelled by the owner right after the assignment
- **WHEN** the owner cancelled a run that had assigned the agent and not yet written Attempt, and two ticks follow
- **THEN** neither tick releases the assignment or starts the task

#### Scenario: Two attempt-1 runs
- **WHEN** a first run of attempt 1 ended with a partial claim, the task was released and made Ready again, and a second run of attempt 1 claimed it
- **THEN** the first run's record authorizes no write, and the second claim is not released

#### Scenario: Interrupted restart, label removed
- **WHEN** the restart comment for attempt 2 exists with no completion comment, no run is unfinished, the branch is empty, no thread is live and the owner removed `blocked`
- **THEN** Repair releases nothing, and "Restart" writes its stop with the command that resumes attempt 2

#### Scenario: Restart interrupted before its label decision
- **WHEN** the restart run of attempt 2 ended after the completion comment and before step 14, and `blocked` is still set
- **THEN** the status names the restart command, which finishes the restart by row 4 without a launch

#### Scenario: Restart run cancelled while queued
- **WHEN** the owner cancelled a genuine restart run before its proof and two ticks follow
- **THEN** its record and its takeover comment protect the item, and nothing is restarted automatically

#### Scenario: Takeover chosen, comment not written
- **WHEN** the owner chose "take over", the takeover comment could not be posted, and two ticks follow
- **THEN** the run record protects the item and nothing is restarted

#### Scenario: Unreadable stop reason and a missing thread
- **WHEN** a run of the current attempt ended `stopped` with no readable reason and its thread is missing
- **THEN** one notice is sent and no restart starts

#### Scenario: Stopped plan turn with no thread recorded
- **WHEN** a run ended `stopped` with `check-failed` before "Run thread" was written, with commits on its branch
- **THEN** Repair does not release the claim

### Requirement: Board of another account
A board owned by another account SHALL be found through its repositories: as a board of an account that owns a repository the agent can reach, or as a board linked to such a repository. GitHub links a board only to a repository of the board's own owner, so a board is out of reach while the agent can reach no repository of that owner. A hand tick of a board that discovery does not list SHALL say so and name the remedy: access for the agent's account to a repository of the board's owner. Discovery SHALL NOT silently cover fewer boards than this.

#### Scenario: Board of the repository owner's account
- **WHEN** a board owned by another account that also owns one of its repositories names this server, and the agent can push to that repository
- **THEN** the tick conducts it

#### Scenario: Linked board of a third account
- **WHEN** a board owned by an account that owns none of its repositories names this server and is linked to a repository the agent can reach
- **THEN** the tick conducts it

#### Scenario: Unlinked board of a third account
- **WHEN** such a board is linked to no repository and the owner runs a hand tick for it
- **THEN** the command conducts it and reports that timer and webhook ticks will not find it until the agent can reach a repository of the board's owner

### Requirement: Project of a repository
The tick SHALL find the T3 project folder of a repository without reading T3's internals. It SHALL keep the folder in the store entry `project-conductor/project/<repo>` and verify it in code before use: the folder exists, its `origin` remote names the repository, and `t3 thread list --project <folder>` succeeds. Only when the entry is missing or fails this check, and no remembered miss holds, SHALL one helper turn on `model.switch` list the projects with `t3_project_list`, following every page, in this server's keeper folder: the store entry `project-conductor/keeper` (`{ folder }`), written by `install --project <folder>` and defaulting to the folder `install` runs in, which code verifies the same way (the folder exists and `t3 thread list --project <folder>` succeeds). With no verified keeper folder the tick SHALL run no listing turn and SHALL report the gap "no keeper project" for every repository without a verified entry, the remedy being `install --project <folder>`; with an unresolved `model.switch` it SHALL report the gap "no switch model" for such a repository instead; both are gaps of that repository, mapped like `none` and `several`; code SHALL verify each project it names for the repository in the same way before writing the entry. The outcome SHALL be exactly one folder, none, or several, and preflight maps none and several to its gaps. A tick whose repositories all have a verified entry SHALL start no model for this.

A listing turn that completed and whose checks left none or several SHALL be remembered in the same store entry, as `{ missedAt, named }` beside the folder the entry already held, which every later tick still checks first. For 24 hours after it, a timer or webhook tick SHALL run no listing turn for that repository and SHALL report the same gap; a hand tick SHALL list again. A turn that did not complete SHALL NOT be remembered.

#### Scenario: Known project
- **WHEN** the entry of a repository names a folder that passes the check
- **THEN** no helper turn runs

#### Scenario: Helper names a wrong folder
- **WHEN** the helper turn names a folder whose `origin` is another repository
- **THEN** the folder is not used, the entry holds no folder, and the repository has the gap "no project"

#### Scenario: Project not found, next timer tick
- **WHEN** a completed listing found no project less than 24 hours ago and a timer or webhook tick runs
- **THEN** no helper turn runs and the repository has the gap "no project"

#### Scenario: Project added later
- **WHEN** the owner adds the project and runs `cli.mjs tick --board <url>`
- **THEN** one helper turn lists the projects and the entry names the folder

#### Scenario: Project moved
- **WHEN** the entry's folder no longer exists
- **THEN** one helper turn lists the projects again and the entry is replaced

#### Scenario: Switch model unresolved, no project entry
- **WHEN** a repository has no verified project entry and `model.switch` does not resolve
- **THEN** no helper turn runs and the repository has the gap "no switch model"

#### Scenario: No keeper folder
- **WHEN** no keeper folder is recorded and a repository has no verified project entry
- **THEN** no helper turn runs, no model is started, and the status names the gap "no keeper project" with the command that sets it

### Requirement: Threads are archived and settled by a helper turn
Where conductor-rules archive or settle a thread, the tick SHALL do it with one helper turn on `model.switch` whose brief names exactly one call: `t3_thread_organize` with the thread id and `settle` or `archive`, or `t3_thread_interrupt` with the thread id. After a settle or an archive it SHALL read `t3 thread show --json` and go on only when `archived` or `settled` is set. An old thread that is still `running` while its claim has no unfinished run and step 3 cancelled none SHALL be interrupted before it is archived, whether its run had ended before step 3 or never existed: one turn interrupts it, the tick then waits at most 10 minutes for `status` to leave `running`, a second turn archives it, and the archive is read back. When the wait runs out the restart stops after step 2 with `blocked` kept and is reported with the restart command, as "Old run does not end" says. A failed or timed-out helper turn, or a flag that is not set, SHALL leave the step undone and reported in the status: Settle tries again on the next tick, and a restart reports the restart command, by which the owner resumes it. Before a restart archives the thread of a cancelled run, the tick SHALL wait at most 10 minutes for the run to end and for the thread to leave `running`; when either does not happen, the restart stops after step 2 with `blocked` kept and is reported with its command. A helper thread is no task thread: it SHALL count for no slot and be recorded in no board field. The brief names one call, and a second that settles the helper's own thread; nothing cleans up a helper thread that stays unsettled.

#### Scenario: Helper turn fails
- **WHEN** Settle's helper turn ends failed
- **THEN** the thread stays unsettled, its item keeps its slot, the status names it, and the next tick tries again

#### Scenario: Ended run, thread still running
- **WHEN** a restart's old claim has an ended run, for example a `turn-failed` stop, and its thread is still `running`
- **THEN** one keeper turn interrupts it, the tick waits at most 10 minutes, a second turn archives it, and the archive is read back

#### Scenario: Helper claims success without effect
- **WHEN** the helper turn returns a success and `t3 thread show` reports `archived` false
- **THEN** the restart does not go on to the claim reset

### Requirement: Pilot proof before the merge
The change SHALL NOT be merged before this proof ran on the pilot board with the branch's build installed, and the pull request records its evidence: a timer tick and a genuine GitHub webhook delivery each started a Ready task, with the run id, the claim and the owner's confirmation; the installed timer's interval is 10 minutes and each Ready task was admitted within one interval; a delivery with a wrong token and one with a bad signature reached no board processing (no board read, shown by the run list); an idle tick started no model; the values "Answers to a parked question" records were measured for every route: the Workflows page, `t3 workflow signal` with and without a thread, one relayed by the board thread and one from another thread; and whether a notice reached the owner's phone, which alone may be recorded as not supported. When GitHub cannot reach this server's hook URL, the change SHALL stop under the task's "If it does not fit"; the timer is no substitute for that proof.

#### Scenario: Webhook cannot reach the server
- **WHEN** GitHub's deliveries to the hook URL fail in the pilot
- **THEN** the change is not merged and the finding is reported to the owner

### Requirement: Leftover claim of an ended run
When a run of the item's current claim has ended and left claim fields that no rule above settles, the tick SHALL apply the release decision of conductor-workflow's "Release on cancel" itself, inside the lock, from the run record's claim facts and acquired fields in place of the ledger, with the same conditions, the same order, the same guarded writes and the same renewal of Status (cleared, then set to Ready, so the task gets a new Ready stamp and a new run key). It applies to:
- a run that ended, stopped or cancelled with `released`, with claim state `partial`;
- a run cancelled with `released` whose cleanup kept fields;
- an established run that ended stopped with `guard` while owner-table row 2 holds (the owner moved the task off "In progress" or unassigned the agent before the tick saw it).

The tick SHALL keep this release's progress in the run record, as the ledger does for the cleanup: the starting snapshot before the first write, each write as started and as done, and the renewed Ready stamp. A later tick resumes from it by the re-run rules of "Release on cancel", and the record is kept until the release has finished or kept the claim. A release recorded as begun SHALL be resumed from its snapshot and progress before, and whatever, the three conditions above and the owner table say on that tick: its own writes, such as a cleared Attempt, never end it. It never applies to a superseded record or to a run the owner cancelled, and it is never a restart. When the run's ledger still exists with a release snapshot, the cleanup has begun a release of its own: the tick SHALL start none, and the claim stays under "Release on cancel"'s kept-ledger rule, listed for the owner. As in "Release on cancel", a field someone else changed, or work that is not empty (a thread titled with the launch key, a commit beyond the default branch, a pull request), keeps the claim with no write, and the status lists it as kept for the owner; a failed read is unknown and writes nothing. It applies also where Repair's scope does not: an unassigned item with no "Run thread". An agent the owner already unassigned counts as that field released, and does not keep the claim.

#### Scenario: Unassigned before the thread existed
- **WHEN** the owner unassigned the agent after the claim writes and before the thread existed, the tick cancelled the run with `released`, and the branch is empty
- **THEN** the empty branch is deleted, Run phase and Attempt are reset, and Status, still the run's "In progress", is cleared and set to Ready; the assignees stay as the owner left them

#### Scenario: Unassigned and moved to Backlog
- **WHEN** the same happens and the owner also moved the task to Backlog
- **THEN** nothing is written and the claim is listed as kept for the owner

#### Scenario: Run saw the unassignment first
- **WHEN** the run's own guard found the agent unassigned after all five claim writes and before the thread, and ended stopped with `guard`
- **THEN** the tick releases the empty claim the same way

#### Scenario: Stopped between two claim writes
- **WHEN** a run assigned the agent and then ended stopped on a failed read, with Status still Ready
- **THEN** the assignment is removed and Status is cleared and set to Ready, so the next tick starts the task under a new key

#### Scenario: Server stops between clearing and setting Status
- **WHEN** the tick cleared Status, recorded the Ready write as started, and the server stopped
- **THEN** the next tick finds Status empty, its exact before-state, and sets Ready

#### Scenario: Server stops after Attempt was cleared
- **WHEN** the tick's release of a run stopped with `guard` cleared Attempt and the server stopped before Status was renewed
- **THEN** the next tick resumes the release from the record and renews Status

#### Scenario: Cleanup kept its ledger
- **WHEN** the cleanup of a `released` cancel stored its release snapshot, kept the claim and kept its ledger
- **THEN** the tick writes nothing for the item and lists it as kept for the owner

#### Scenario: Leftover with commits
- **WHEN** such a run's branch has a commit beyond the default branch
- **THEN** nothing is written and the status lists the claim as kept for the owner

### Requirement: Planning items and plan items
The tick SHALL apply conductor-rules' "Planning items are started as item runs", "Outline items are started as outline runs" and "Plan items are started as close runs" to Start, by the same admission rule, slot count and start order as for a task. The task run sends the instruction of the item's kind by conductor-rules' "Run kind table" (conductor-workflow, "Item run"). Repair, Settle, "Ended and paused runs", "Stuck threads" and "Restart" SHALL judge a claimed planning item, outline item or plan item as they judge a task, with conductor-rules' "Restart an item run": it resumes only in Run phase `plan`, and an empty Run phase counts as `plan`. Any other Run phase SHALL refuse the restart, automatic or by the owner's command, before any write, with "an item run resumes only in plan, not <phase>".

#### Scenario: Ready plan item
- **WHEN** a trusted plan item is Ready and a slot is free
- **THEN** a run is started for it, on the same terms as a task

#### Scenario: Ready planning item with one slot
- **WHEN** `maxParallel` is 1 and a planning item and a task are Ready
- **THEN** one of them is started, by the start order, and the other waits

#### Scenario: Ready outline
- **WHEN** a trusted item with Phase Outline is Ready and a slot is free
- **THEN** a run is started for it as an outline run, on the same terms as a task

#### Scenario: Dead item run
- **WHEN** a planning item's thread is dead in Run phase `plan` and the gate passes
- **THEN** it is restarted with `resume: plan`

#### Scenario: Item run in implement
- **WHEN** a plan item's Run phase is `implement` and the owner runs `restart`
- **THEN** nothing is written and the report says an item run resumes only in plan, not implement

### Requirement: Models and branch types a start needs
Every Ready task SHALL have a branch type: a Phase the branch rule of conductor-rules' "Claim order" does not name, and an empty Phase, give `feat`, and an item run (planning, outline or plan item) gives `chore`, so no Phase value refuses a start, by the same admission rule the task run's look uses. Starting an item needs `model.plan` and `model.implement`, not `model.switch`; a gap in `model.plan` or `model.implement` is a whole-board preflight gap, while `model.switch` is needed only by later steps.

#### Scenario: Phase the branch rule does not name
- **WHEN** a Ready task's Phase is "Research", which the branch rule does not name, and the task passes every start guard
- **THEN** a run is started for it on a `feat/<n>-<slug>` branch

#### Scenario: Phase Outline
- **WHEN** a Ready item's Phase is Outline
- **THEN** a run is started for it as an outline run on a `chore/<n>-<slug>` branch

### Requirement: Care signal
On every tick, timer and webhook ones alike, Reconcile SHALL signal the channel `<run id>/care` of every unfinished run of the board whose record shows the wait `care`, which is `running` or `waiting` and not queued for a pool, and that the owner table does not cancel. A paused run SHALL get no signal. The signal SHALL be sent in its own step, after a fresh read that the board names this server, the run is still in one of these states and its record still shows that wait. The tick SHALL NOT read the pull request for it. A failed signal SHALL be reported and not fail the tick.

#### Scenario: Comment found on a tick
- **WHEN** the owner comments on the pull request of a run that waits in care and the next timer tick runs
- **THEN** the run is signalled, reads the comment and gives a care turn

#### Scenario: Run in a turn
- **WHEN** a run's record shows no `care` wait
- **THEN** it gets no signal

#### Scenario: Paused run gets no care signal
- **WHEN** a run is paused by the engine after its care read failed, and its record still shows the wait `care`
- **THEN** no tick signals it

#### Scenario: Board renamed before the signal
- **WHEN** the board stops naming this server between the board read and the signal
- **THEN** no signal is sent

### Requirement: Refresh the review model of a planning run
After Stuck and before Start, the tick SHALL compare the board's review cell, `model.review` as written or `none`, with the cell the run was told last, read from its run record, for each item that is open, claimed, in Run phase `plan`, without a `blocked` other than its restart's own label, with an unfinished run of its current attempt, and not judged dead by Stuck. The thread SHALL be the one "Run thread" names or, while that is empty, the one live thread Repair's exact launch-key search finds; several matches or a failed search send nothing. When the cells differ and the thread is titled with the launch key, is not archived, has no pending request and has an active run or background work, the tick SHALL queue `refresh.md` to the thread once and record the new cell as told. It SHALL record that the refresh is being sent before it sends, and that it was sent after the send succeeded. The mark "being sent" and the new told cell SHALL be written only while the record still holds a told cell; the mark "sent" whenever the record holds "being sent". A send that failed SHALL remove the mark "being sent", leave the told cell and let the next tick send again. A successful send SHALL be recorded as sent and SHALL NOT be sent again while its new cell is recorded as told; a plan that ends in between waits at most its 30 looks. The message SHALL hold the lines `Run:`, `Launch key:`, `Phase: plan` and `Review model:`. The cell SHALL NOT be resolved, and nothing SHALL be written on the board or the issue. A failed read or send SHALL end the refresh for that item only. When Stuck did not run, the refresh SHALL NOT run.

#### Scenario: Review model changed during planning
- **WHEN** the run was told `a/b#high`, the board now has `c/d#low` and the thread works in Run phase `plan`
- **THEN** the thread gets one refresh message with `c/d#low`, and the next tick sends none

#### Scenario: First planning turn
- **WHEN** the review cell changes during the first planning turn, while "Run thread" is still empty and one live thread has the launch key as its title
- **THEN** that thread gets the refresh message

#### Scenario: Restarted first planning turn
- **WHEN** the review cell changes during the first planning turn of attempt 2, while the restart's own `blocked` is still set
- **THEN** the thread gets the refresh message

#### Scenario: Review model removed
- **WHEN** the run was told `a/b#high` and the board has no `model.review` line
- **THEN** the message holds `Review model: none`

#### Scenario: Run in implement
- **WHEN** the review cell changes while the run is in Run phase `implement` or `care`
- **THEN** no refresh is sent

#### Scenario: Thread idle or asking
- **WHEN** the planning thread is idle with no background work, or has a pending request, or the issue carries a `blocked` of the owner or of a question
- **THEN** no refresh is sent

#### Scenario: Plan ended between the read and the send
- **WHEN** the run accepted the plan `done` and removed the told cell before the tick recorded the refresh
- **THEN** nothing is sent

#### Scenario: Planning item
- **WHEN** the review cell changes while a planning item's thread works
- **THEN** it gets the refresh message like a task
