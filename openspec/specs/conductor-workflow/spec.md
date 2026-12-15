# conductor-workflow Specification

## Purpose

The `project-conductor-task` T3 workflow runs one board task from claim to merged pull request as tested code: it looks before claiming, makes owned writes with a ledger and a guard, gives the task thread its plan and apply turns, switches the model with a fresh session, routes each step result and waits for the merge. A model runs only inside the agent steps. Its Run key, Step result and Board registration are the contracts later conductor tasks consume.

## Requirements

### Requirement: Task run workflow
The tool `conductor` SHALL define the T3 workflow `project-conductor-task`, which runs one attempt of one ordinary task of a GitHub Project board, beside the tick workflow of `conductor-tick`. The run claims the task, gives a task thread its plan turn, and switches that thread to the implement model with a fresh session. It then gives the same thread the apply turn, waits for the pull request to merge or close, and ends. No conductor thread SHALL take part. The payload SHALL be the board URL, the repository `owner/name`, the issue number, the attempt, the T3 project folder of the repository, and the ready stamp, which is required unless `resume` is set. An ordinary payload SHALL hold attempt 1. A restart payload SHALL hold, in place of the ready stamp, `resume` (`plan`, `implement` or `care`), `restart` (the restart comment id), `branch`, optionally `worktree` and `takeoversSeen` (comment ids), and a whole-number attempt of at least 2. `admittedBy` (the tick's run id) SHALL be optional in both. A run is started by the tick; a person starts a tick, not a task run. The workflow's `version` SHALL go up with this change.

#### Scenario: One task from claim to merge
- **WHEN** a tick starts a run for a Ready task of a board whose settings block names this server, and every turn returns `done`
- **THEN** the run claims the task, gives the plan turn, switches, gives the apply turn in the same thread, waits for the merge and ends completed

#### Scenario: Resume without a restart comment id
- **WHEN** a payload has `resume` and no `restart`
- **THEN** the engine refuses it

#### Scenario: Payload without a ready stamp
- **WHEN** a payload has neither `ready` nor `resume`
- **THEN** the engine refuses it

### Requirement: Run order is testable without the engine
The run's order SHALL be a generator of operations that depends only on its input and the results of earlier operations. One adapter SHALL map each operation to the engine's primitive. All I/O, clock reads, workflow store access and template reads SHALL happen inside code steps. Every primitive's name SHALL be unique in the run. Each repeat of a guard, wait, renewal, switch or question SHALL carry its own number, and every question SHALL use one counter for the whole run.

#### Scenario: Replay walks the same path
- **WHEN** the generator is driven twice with the same input and the same results
- **THEN** it yields the same operations with the same names both times

#### Scenario: Question after a timeout question
- **WHEN** a checks wait times out and the owner is asked whether to go on waiting, and later the pull request needs a care pause
- **THEN** the two questions have different names

#### Scenario: Unit tests start no outside program
- **WHEN** the run's tests drive the generator with a fake driver, a fake GitHub caller and a fake ledger
- **THEN** no outside program is started

### Requirement: Run key
A run SHALL be started with the key `<owner>/<repo>#<issue> attempt <n> ready <stamp>`. `<owner>/<repo>` SHALL be the repository's `nameWithOwner` as GitHub returns it, and `<stamp>` the `updatedAt` of the item's Status value read Ready. When every run under that key ended before its first claim write, and none of them was cancelled or stopped by the owner, or when conductor-tick's "Slots and Start" finds a claim of such a run completely gone, the next start SHALL use `<key> try <k>`, the plain key counting as try 1. A restart run SHALL use the key `<owner>/<repo>#<issue> attempt <n> restart <restart comment id> try <k>`, starting at `try 1`. The run's subject SHALL be the issue's URL, its tag the board's canonical URL (built from the parsed owner kind, the lowercased login and the plain project number), and its title the launch key `<owner>/<repo>#<issue> attempt <n>`. The task thread's title SHALL be the launch key.

#### Scenario: Started twice
- **WHEN** the run of `o/r#7 attempt 1` is started twice with the same Ready state
- **THEN** both starts give the same key and so one run

#### Scenario: Name typed in another case
- **WHEN** a person starts a tick with the hint `O/R#7` and GitHub names the repository `o/r`
- **THEN** the key, the payload and the title use `o/r`

#### Scenario: Ready again after a release
- **WHEN** the task is Ready again after a release, which gives its Status a new `updatedAt`
- **THEN** the key differs and the start is a run of its own

#### Scenario: Board URL with a view
- **WHEN** a tick is started by hand with the board URL ending in `/views/2`
- **THEN** the run's tag is the same as for the plain URL

#### Scenario: Restart started again by the owner
- **WHEN** a restart run under `… restart 123 try 1` ended before its thread launched and the owner runs the restart command again
- **THEN** the new run has the key `… restart 123 try 2`

### Requirement: Board registration
The run and the tick SHALL read their settings from the board readme's settings block as today's parser does, with the keys `boardThread` (optional) and `model.switch`, and one value format of `conductor`. The board names this server when the `conductor` value equals `server:<id>`, `<id>` being the trimmed contents of `<T3 home>/userdata/environment-id`, where `<T3 home>` is `T3CODE_HOME` or `~/.t3`. `boardThread`, when present, SHALL be one token without spaces; it names the thread that gets the board's notices. `reconcileMinutes` SHALL still be parsed and SHALL have no effect on a board that names a server. Nothing that registers a board, sets it up or decides who conducts it SHALL be stored on the server; the server keeps only its own records per run and per repository (`conductor-tick`, "Server records only").

#### Scenario: Board names another server
- **WHEN** the settings block reads `conductor: server:other` or a thread id
- **THEN** the run writes nothing and ends stopped with the reason

#### Scenario: Unknown key
- **WHEN** the settings block holds a key that is not known
- **THEN** it is a settings gap and the run writes nothing

#### Scenario: Board thread replaced
- **WHEN** `boardThread` is edited to another thread id
- **THEN** the next notice goes to the new thread

### Requirement: Model resolution
A model cell SHALL be split at the first `/` and the last `#` into instance, model id and effort. It SHALL be matched exactly against the server's provider snapshot `<T3 home>/caches/<instance>.json`: the model whose `slug` equals the model id, and the one select option whose values include the effort. An instance name with characters other than letters, digits, `_` and `-` SHALL be a gap. The option value `t3:default` SHALL never match an effort. A missing, bare, unmatched or unsupported cell SHALL be a gap with today's wording, and no model SHALL be substituted. A model's command character, used by the templates, SHALL be `/` for `claudeAgent`, `$` for `opencode` and `/` otherwise.

#### Scenario: Effort resolved
- **WHEN** the cell is `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high` and the snapshot lists that slug with option `variant` holding `high`
- **THEN** the selection is instance `opencode`, model `ollama-cloud/deepseek-v4.1-flash:1017`, option `variant` = `high`

#### Scenario: Unsupported effort
- **WHEN** the effort is `xhigh` and no select option of the model includes it
- **THEN** the role is a gap and its step does not run

### Requirement: Look before claiming
Before its first write, the run SHALL re-read the issue, its board item with the Status value's `updatedAt`, and the readme. It SHALL write nothing unless every check of today's Look before claiming and Preflight, Repositories passes, and also:
- the item is not archived;
- the item is not Outline, not Phase Planning and not a plan item;
- Status is Ready with the key's ready stamp;
- the project folder's `origin` names `github.com/<repo>`;
- the plan, implement and switch models resolve;
- no thread of the project is titled exactly with the launch key.

The `origin` comparison SHALL ignore case. A failed read or search SHALL count as not passing.

On success, the run SHALL keep the claim facts:
- the item and issue ids;
- the canonical repository name;
- the agent and the default branch;
- the branch name;
- the issue revision;
- every claim field's value before the claim.

#### Scenario: Untrusted edit
- **WHEN** the issue body was edited by an account that is neither the agent nor the repository's owner
- **THEN** the run makes no write and ends stopped, naming the editor

#### Scenario: Thread with the launch key exists
- **WHEN** the project already has a thread titled `o/r#7 attempt 1`
- **THEN** the run makes no write and ends stopped as taken

#### Scenario: Planning item
- **WHEN** the Ready item has Phase Planning
- **THEN** the run makes no write and ends stopped

#### Scenario: Switch model missing
- **WHEN** the settings block has no `model.switch`
- **THEN** the run makes no write and ends stopped with the gap, before any plan turn

### Requirement: Ledger
Before its first board write, the run SHALL store the claim facts in its ledger. The ledger is the workflow store entry `project-conductor/claim/<run id>`; only this run writes it, and the run's cleanup reads it. Every later decision about the claim SHALL compare the board with these facts and SHALL never recompute a value from mutable issue data. The ledger SHALL be deleted when the run completes or stops. On cancel, the release rules say when it is deleted.

#### Scenario: Title edited after the claim
- **WHEN** the issue title changes after the branch was created
- **THEN** guards and the release use the branch name from the facts

### Requirement: Owned writes
Every board write of the run SHALL be one code step. Inside it, in this order, the step SHALL:
1. guard on a fresh read;
2. check the field against its before-state and its target;
3. record the write's intent in the ledger;
4. make the write;
5. read the write back.

The check decides what the step does with the field:
- At its before-state, the field is written, also when an intent with no write behind it is already recorded.
- At its target, with its intent recorded, the write is skipped.
- At its target with no intent recorded, or in any other state, the run ends stopped as taken, with no further write.

A read error SHALL fail the step before anything is recorded.

#### Scenario: Stop between two writes
- **WHEN** the server stopped, or the step failed, after Status was written and read back, and the run goes on
- **THEN** the assignee and Status writes are skipped and the claim goes on at Attempt

#### Scenario: Intent recorded, write lost
- **WHEN** the server stopped after the `assign` intent was recorded and before GitHub received the assignment
- **THEN** the retried step finds the assignee set unchanged and assigns the agent

#### Scenario: Someone else assigns the agent after look
- **WHEN** the agent is assigned by someone else after look before claiming and before the run's first write
- **THEN** no intent is recorded, nothing is written, and the run ends stopped as taken

### Requirement: Claim writes
The run SHALL make today's claim writes, in today's order, as owned writes:
1. assign the agent;
2. set Status "In progress";
3. set Attempt `<n>`;
4. set Run phase `plan`;
5. create the facts' branch from the default branch and link it.

Before it records the assignment's intent, the run SHALL run look's checks again on the same fresh read, apart from the thread search and the models. The issue revision and the assignee set SHALL equal the facts. An assignee set that is exactly the target, with the intent recorded, SHALL count as its before-state there.

The plan turn's agent step SHALL launch the thread. When that step returns, the run SHALL check that the thread's title is the launch key, its branch is the facts' branch, and it is not archived. A mismatch SHALL end the run stopped with no Run thread write. It SHALL then write Run thread as an owned write, from empty to the thread's id, before the result is routed, unless the result is `stopped`.

#### Scenario: Body edited after look
- **WHEN** the issue body changes between look and the first claim write
- **THEN** no write is made and the run ends stopped

#### Scenario: Plan thread on another branch
- **WHEN** the plan turn's thread reports a branch other than the facts' branch
- **THEN** Run thread is not written and the run ends stopped

#### Scenario: Run thread set by someone else during planning
- **WHEN** Run thread holds another value when the plan turn returns
- **THEN** it is not overwritten and the run ends stopped

### Requirement: Guard before every write and turn
Every guard SHALL re-read the item, the issue and the readme. It SHALL check that:
- the settings have no gap and name this server;
- the facts' item and issue are open, on the board and at the facts' revision;
- every claim field equals the expected snapshot, each field compared once. The snapshot is the facts' values with the target of each done transition applied in order; the latest transition of a field wins. In an owned write, only that write's field MAY hold its before-state, or its target with its intent recorded.

The guard before a turn SHALL be a code step of its own, directly before the agent step, and SHALL render that turn's brief from the values it has read. Each guard SHALL have its own name, so a fresh guard precedes the next turn after a wait, an answer, a retry, a switch or a server restart. When a guard fails, the run SHALL send no further turn, make no further write and end stopped.

The branch field SHALL be compared as the claimed branch: the item's linked branches when it has any; when it has none and the branch claim is done, the head branch of the issue's closing pull requests that are not cross-repository and whose head repository is the facts' repository, when all of them name the same branch (GitHub unlinks the branch once such a pull request exists). Neither a linked branch nor such a pull request means the branch is gone; such pull requests on different branches, or an overflowing closing list, SHALL fail the guard.

Every guard SHALL also check the label `blocked`. When the issue carries `blocked`, the ledger records no question of this run that added it, and the label is not the restart's own, the run SHALL hold: it takes no turn, makes no write and does not stop. The restart's own label is the one a restart run's ledger records as `restartLabel: held`, from the run's start until its guarded removal or its decision to keep it is recorded; a completion comment does not end it. A question's label is the run's own only while the ledger holds it as `adding` or `own` ("Owner question on the issue"); once that question's label decision is recorded, a label that stays is foreign. The hold check SHALL NOT run inside the board's pool: the guards of look and of the claim writes skip it, and the first guard after the pool applies it, so a held run never keeps the lock. It waits on its channel `<run id>/hold` and runs the guard again when signalled or when the wait's upper bound of 24 hours passes; it goes on in the same attempt once the label is gone.

After Run phase `implement` is written, a guard that finds the issue closed or the branch gone SHALL first look for the merged pull request of the facts' branch, before comparing fields. A merged one takes the merged route.

#### Scenario: Claim gone after a wait
- **WHEN** the run returns from a wait and the agent is no longer assigned
- **THEN** no further turn is given and nothing more is written

#### Scenario: Board names another server after an answer
- **WHEN** the owner answers a question and the board's `conductor` now names another server
- **THEN** no answer turn is given and nothing more is written

#### Scenario: Phase after the implement write
- **WHEN** the apply turn's guard runs after Run phase `implement` was written
- **THEN** it expects Run phase `implement`, not `plan`

#### Scenario: Branch unlinked by the open pull request
- **WHEN** the apply turn opened a pull request from the facts' branch that closes the issue, and GitHub unlinked the branch from the issue
- **THEN** the guard of the Run phase `care` write passes

#### Scenario: Closing pull request from another branch
- **WHEN** no branch is linked and the issue's only same-repository closing pull request is on another branch
- **THEN** the guard fails and nothing more is written

#### Scenario: Merged while a question was open
- **WHEN** the pull request merged by auto-merge and the board set Status Done while the owner answered an implement-phase question
- **THEN** the answer turn's guard takes the merged route and the run ends completed

#### Scenario: Owner adds blocked during planning
- **WHEN** the owner adds `blocked` while the run waits for its plan turn's result, and the turn returns `done`
- **THEN** the run writes nothing, gives no further turn and waits on `<run id>/hold`

#### Scenario: Hold released
- **WHEN** the tick signals `<run id>/hold` after the owner removed `blocked`
- **THEN** the guard passes and the run goes on in the same attempt

#### Scenario: The run's own question label
- **WHEN** the run added `blocked` for its own question and the owner answers
- **THEN** the answer turn's guard does not hold

### Requirement: Step result
Every task turn SHALL return one of `{kind: "done", phase, head?, pullRequest?}`, `{kind: "question", text, parked?}`, `{kind: "waiting", for}` or `{kind: "stopped", reason}`. The engine SHALL validate the shape. The run SHALL validate the result per turn:
- a `done` names the turn's phase;
- a plan `done` reports a 40-character head;
- an implement `done` reports a head and the pull request;
- a `question` has text;
- a `waiting` names what it waits for;
- a `stopped` has a reason.

A failed task turn or an invalid result SHALL end the run stopped with the reason. The switcher turn SHALL have its own result, `{configured, readBack, sent, ended, detail}`, with `readBack` the model selection or null.

#### Scenario: Done without a head
- **WHEN** a plan turn returns `{kind: "done", phase: "plan"}`
- **THEN** the result is invalid and the run ends stopped

#### Scenario: Item done without a head
- **WHEN** the schema validates `{kind: "done", phase: "item"}`
- **THEN** it is a valid shape; this run starts no item run

### Requirement: Result routes
The run SHALL route each result:
- `question`: ask the owner by "Owner question on the issue", with the choices `answer` (the answer being the required reason) and `take over`. An answer continues the thread with the answer. A takeover is first recorded by "Takeover record", then gives one record-only answer turn, and the run ends stopped with the reason code `takeover` whatever that turn returns.
- `waiting` for `checks`: a pull request wait until checks, with an upper bound of 2 hours, on the one pull request whose base and head repository are the facts' repository, that is not cross-repository, whose head branch is the facts' branch and that closes the issue. Anything but exactly one such pull request SHALL end the run stopped. When that pull request is already merged, the run SHALL take the merged route; when it is closed unmerged, the run SHALL end stopped.
- Any other `waiting`: a wait on the turn's channel `<run id>/turn-<t>`, with an upper bound of 24 hours, which the agent signals by workflow and channel.
- `stopped`: the run ends with the reason and its reason code ("Stop reason codes") and writes nothing more. A `stopped` plan turn also leaves Run thread unwritten.
- `done`: acted on only after its checks pass.

After a wait, the thread is continued. Questions to the owner SHALL have no timeout; a withdrawn question SHALL end the run stopped. A wait that times out SHALL ask the owner whether to go on waiting. Only that answer renews the wait, under a new name on the same channel; anything else SHALL end the run stopped. A pull request wait that returns merged SHALL take the merged route, and one that returns closed unmerged SHALL end the run stopped.

#### Scenario: Waiting for a command
- **WHEN** turn 3 returns `{kind: "waiting", for: "the test run"}`
- **THEN** the run waits on channel `<run id>/turn-3`, and on its signal guards and continues the thread with the continue message

#### Scenario: Wait renewed
- **WHEN** the wait of turn 3 times out and the owner chooses to go on waiting
- **THEN** a new wait with a new name listens on the same channel, so a signal sent meanwhile is not lost

#### Scenario: Merged during a checks wait
- **WHEN** a pull request waited on for checks merges
- **THEN** the run checks its identity (number, repositories, branch, closing issue), reads the issue's state and ends completed, without a head comparison

#### Scenario: Two matching pull requests
- **WHEN** a turn returns `waiting` for `checks` and two open pull requests from the facts' branch close the issue
- **THEN** the run ends stopped and waits on neither

#### Scenario: Stopped plan turn
- **WHEN** the plan turn returns `{kind: "stopped", reason: "wrong branch"}`
- **THEN** Run thread is not written, the run ends stopped, and no GitHub write follows

### Requirement: Checks of a done result
Before acting on a plan `done`, the run SHALL check that:
- Attempt and Run phase `plan` are on the board;
- Run thread is this thread;
- the facts' branch's remote head equals the reported head (a 404 stops; another failed read is retried);
- the branch adds exactly one change folder under `openspec/changes/` at that head.

Before acting on an implement `done`, it SHALL check Attempt and Run phase `implement` (`care` in a restart run with `resume: care`), and that the pull request is from the facts' branch of the facts' repository and closes the issue. Then, by the pull request's state:
- **Open:** its head and the branch's remote head SHALL equal the reported head.
- **Closed unmerged:** the run SHALL stop.
- **Merged:** the run SHALL take a read-only route. From the pull request's metadata alone it checks that the repository in its URL and its head repository are the facts' repository, its head branch is the facts' branch, its head commit is the reported head, and it closes the issue. It then reads the issue's state and ends, with no guard, write or wait.

#### Scenario: Head moved
- **WHEN** a plan `done` reports a head that is not the remote head of the claimed branch
- **THEN** the run ends stopped and does not switch

#### Scenario: Two change folders
- **WHEN** the branch adds two change folders at the reported head
- **THEN** the run ends stopped and does not switch

#### Scenario: Merged before the run read it
- **WHEN** an implement `done` names a pull request already merged with the reported head
- **THEN** the run makes no write, reads the issue's state and ends completed, also when the branch is deleted and the issue closed

#### Scenario: Implement done of a care restart
- **WHEN** a restart run with `resume: care` gets an implement `done` and the board's Run phase is `care`
- **THEN** the phase check passes

### Requirement: Switch with a fresh session
After a checked plan `done`, the run SHALL resolve the implement model and the `model.switch` model from a fresh read of the settings. A gap in either SHALL end the run stopped; it SHALL NOT count as a failed switch. The run SHALL then start a switcher agent thread on the `model.switch` model, with a time limit of 45 minutes. The switcher sets the task thread's model, reads it back, queues the fresh-session message with a fresh context, and waits for the task thread's turn to end. Every switch attempt SHALL carry its own id in the fresh-session message.

The apply instruction SHALL be sent only after the run confirms all of these:
- the switcher reports configured, sent and ended, or the run's own bounded idle check found the thread idle;
- the read-back holds the implement provider, model and effort;
- the thread reports the implement provider and model;
- the thread has no active turn, no pending background task and no pending request;
- the newest message is the reply `ready` to this attempt's fresh-session message.

The switch SHALL be repeated, up to 3 switches in all, when the switcher turn fails, the switch is refused, half-done or not confirmed, or the implement model changes before the apply turn. After that the run SHALL end stopped for the owner, with the plan result kept in its journal.

Run phase `implement` SHALL be written once, as an owned write, before the apply turn. A switch repeated after that write SHALL expect Run phase `implement`.

A restart run with `resume: implement` or `care` SHALL make no switch and no Run phase write: its thread is launched on the implement model, and the board already holds its phase, which its guards and the checks of its implement `done` expect. When `model.implement` changes before such a run's apply turn returns, the run SHALL end stopped with `switch-failed` instead of switching a thread that never planned.

#### Scenario: Half-done switch
- **WHEN** the first switcher set the model but did not send the fresh-session message
- **THEN** the switch is made again and the apply instruction is not sent before a confirmation

#### Scenario: Earlier attempt's reply
- **WHEN** a second switch attempt fails to send its message, and the thread's newest reply `ready` answers the first attempt's message
- **THEN** the second attempt is not confirmed

#### Scenario: Switch keeps failing
- **WHEN** three switches are not confirmed
- **THEN** the run ends stopped with the reason and sends no apply instruction

#### Scenario: Settings changed after the confirmation
- **WHEN** `model.implement` is edited on the board after the switch was confirmed and before the apply turn
- **THEN** the apply turn's guard starts another switch for the edited model, Run phase stays `implement`, and the apply turn gets a new guard

#### Scenario: Restart in implement
- **WHEN** a restart run with `resume: implement` reaches its apply turn
- **THEN** no switcher thread is started and Run phase is not written

### Requirement: Review cell and rounds travel unresolved
The start and the apply instruction SHALL carry the `model.review` cell and `reviewRounds` as the settings block holds them when the turn's guard reads it, or `none` for a missing cell. The run SHALL never resolve the review model.

#### Scenario: Review cell copied
- **WHEN** the settings block has `model.review: opencode/openai/gpt-6.3-astra#high`
- **THEN** the apply instruction has `Review model: opencode/openai/gpt-6.3-astra#high` and its first line ends with ` Use opencode/openai/gpt-6.3-astra#high for review.`

### Requirement: Wait for the merge
After a checked implement `done`, the run SHALL write Run phase `care`, unless it is a restart run with `resume: care`, whose board already holds it, and wait for the pull request in rounds:
1. a wait until checks, with an upper bound of 2 hours;
2. a read of the pull request that decides merged and closed first;
3. a wait until merged, with an upper bound of 24 hours.

A merged pull request SHALL end the run after reading the issue's state. A closed unmerged one SHALL end it stopped.

Required checks SHALL be classified from their JSON buckets, not from the command's exit code. "No checks reported" and "no required checks reported" SHALL mean none.

A case that needs a care turn SHALL pause the run with a question to the owner, with the choices to go on waiting or stop, once per case and head:
- a failed required check;
- a conflict;
- a comment, inline comment or review made after the apply turn's first guard by an account with write access other than the agent;
- a draft;
- a current head, the reported one included, that no `Head review:` line names;
- auto-merge on for a head that no `Head review:` line names;
- auto-merge off for a head other than the reported one that a `Head review:` line names.

Auto-merge off for the reported head SHALL NOT be such a case. The answer "go on waiting" SHALL acknowledge that case and head, and the run goes on with the wait until merged; `stop`, a timeout or a withdrawn question SHALL end the run stopped. A merged wait that times out SHALL start the next round. The run SHALL give no care turn.

#### Scenario: Failing check with exit 0
- **WHEN** `gh pr checks --required --json` exits 0 and one required check has bucket `fail`
- **THEN** the run asks the owner and gives no turn

#### Scenario: Merged
- **WHEN** the pull request merges
- **THEN** the run reads the issue's state and ends completed

#### Scenario: Care restart
- **WHEN** a restart run with `resume: care` has a checked implement `done`
- **THEN** it writes no Run phase and starts the wait rounds

### Requirement: Release on cancel
When a run is cancelled, its cleanup SHALL first decide the cancel's purpose. The tick writes `{ purpose, nonce }` to the store entry `project-conductor/cancel/<run id>` and cancels with the reason `project-conductor <purpose> <nonce>`. The purpose counts only when the reason the engine hands the cleanup names the same purpose and nonce as the entry; any other cancel, with or without a left-over entry, has no purpose and is the owner's. By the purpose:
- `settled`, `restart` or `stopped`: no release and no write; the claim is kept and the ledger deleted.
- `released`: the release decision below.
- no purpose (the owner's own cancel): no release. The claim is kept, the cleanup writes the takeover record ("Takeover record") when the run holds a claim, and the ledger is deleted. This replaces #187's release on a hand cancel: the owner who cancels takes the task, and frees it by a board edit.

A restart run records no claim write as acquired, so its cancel never releases. The cleanup SHALL delete the cancel entry with the ledger, SHALL never enter a board's lock pool, and SHALL write the run's end to its run record ("Run record") before it deletes the ledger.

In the release decision, the cleanup SHALL release only a claim the ledger proves the run acquired: at least one claim field at its target with its intent recorded. With no such field, it SHALL write nothing and delete the ledger. A claim kept before the starting snapshot is stored (work on the branch, a thread, a field the snapshot does not explain) SHALL be kept with no board write, and the ledger SHALL be deleted.

Otherwise it SHALL release only when all of these hold:
- the board names this server and the facts' item;
- every claim field holds its target with its intent recorded, or its value before the claim;
- Run thread is empty, and no thread of the project is titled exactly with the launch key;
- there is no pull request from the facts' branch, and no closing pull request of the issue that is not cross-repository;
- a branch with a recorded intent has no commit beyond the default branch.

Before the first release write, it SHALL store this starting snapshot in the ledger. The release SHALL make today's writes in today's order, each read back and limited to acquired fields, except that Status SHALL always be renewed: cleared, then set to Ready. A release guard SHALL check the board again before each write.

Each write SHALL be recorded as started and as done. A re-run SHALL resume from the stored snapshot:
- a started write at its target is done;
- a started write at its exact before-state is retried;
- any other state keeps the claim.

A read error SHALL fail the cleanup and keep the ledger. The ledger SHALL be deleted once the release has finished. Once the starting snapshot is stored, a kept claim SHALL keep the ledger for the owner, who clears it with `t3 workflow store` after settling the board. A renewed Ready stamp SHALL count as the run's when it differs from the facts' stamp and is no earlier, at whole seconds, than the write's start less 5 seconds.

#### Scenario: Cancel during planning with commits
- **WHEN** the run is cancelled and the branch has one commit beyond the default branch
- **THEN** no board field is written and the claim stays for the owner; for an owner's cancel the takeover record is posted

#### Scenario: Cancel right after the assignee write
- **WHEN** the tick cancels the run with `released` after it assigned the agent and before Status was written, and no thread exists
- **THEN** Status is cleared and set to Ready again, the assignee is removed, and a new start gets a new key

#### Scenario: Cancel before any claim write
- **WHEN** the run is cancelled after look and before any claim field reached its target
- **THEN** nothing is written, the task keeps its stamp, and the ledger is deleted

#### Scenario: Cancel after the thread started
- **WHEN** the run is cancelled after its plan turn launched the thread, with an empty branch
- **THEN** no board field is written and the claim stays for the owner; for an owner's cancel the takeover record is posted

#### Scenario: Cancel before any commit
- **WHEN** the tick cancels the run with `released` before its thread exists, and the branch is empty and has no pull request
- **THEN** the branch is deleted, Run phase, Attempt and Status are reset, and the assignee is removed, in that order

#### Scenario: Owner moved the task to Backlog, then cancelled
- **WHEN** the tick cancels the run with `released` after its claim writes and before its thread exists, and Status is Backlog
- **THEN** the cleanup writes nothing and deletes the ledger, and the tick goes on by conductor-tick's "Leftover claim of an ended run"

#### Scenario: Cleanup stopped between clearing and setting Status
- **WHEN** the cleanup cleared Status, recorded the Ready write as started, and stopped before GitHub received it
- **THEN** the re-run finds Status empty, its exact before-state, checks again and sets Ready

#### Scenario: Cancelled for a restart
- **WHEN** the tick records `restart` and cancels a run whose claim is complete and whose branch is empty
- **THEN** nothing is released

#### Scenario: Owner cancels a run with commits
- **WHEN** the owner cancels a run on the Workflows page and the branch has commits
- **THEN** the claim is kept, `Taken over by the owner.` is posted once, and no later tick restarts the task

#### Scenario: Owner cancels an empty claim
- **WHEN** the owner cancels a run whose claim is complete, with no thread and an empty branch
- **THEN** nothing is released, the takeover record is posted, and the task is not started again

#### Scenario: Cancel entry deleted by someone
- **WHEN** the tick's cancel entry is missing when the cleanup runs
- **THEN** it is read as no purpose, and work that is not empty is never released

#### Scenario: Owner cancels while a restart purpose is left over
- **WHEN** an entry with `restart` exists from a tick whose cancel never reached the run, and the owner cancels on the Workflows page
- **THEN** the cancel has no purpose, and the takeover record is posted for work that is not empty

### Requirement: Message templates
The message templates SHALL be files in `skills/project-conductor/templates/`: #187's fifteen, and the question comment, the answer comment, the takeover comment and the restart comments, with `board-notice.md` covering every notice reason. Rendering SHALL fill every `{{name}}` the template names, or fail when one has no value. It SHALL replace all placeholders in one pass, so text from GitHub or a person is put in once and never scanned for placeholders. The restart comments SHALL keep today's form, so conductor-wake's "once per attempt", "resume" and "finish" read them unchanged.

#### Scenario: Missing value
- **WHEN** a template names `{{head}}` and no value is given
- **THEN** rendering fails naming `head`

#### Scenario: Answer with braces
- **WHEN** the owner's answer is `use {{runId}} here`
- **THEN** the message holds that text unchanged

#### Scenario: Question text with a placeholder
- **WHEN** a thread's question holds `{{boardThread}}`
- **THEN** the question comment and the notice hold that text unchanged

### Requirement: Journal holds no secret
Step results, the ledger, question data and the run's result SHALL hold only the values the run needs: ids, names, numbers, states, step results, briefs and short reasons. A thrown error SHALL carry at most 300 characters of a command's error output, with URLs that carry credentials, token-shaped strings and `Authorization` lines redacted. No step SHALL read, pass or store a token. The `origin` URL SHALL never leave its step.

#### Scenario: Remote with credentials
- **WHEN** the project's `origin` is `https://user:secret@github.com/o/r.git`
- **THEN** the check compares host and path, and the URL appears in no journaled value

### Requirement: Install command
The tool's command line SHALL install both workflows on a folder: `T3CODE_WORKFLOWS` or `<T3 home>/workflows` by default. The install writes:
- the entry file `project-conductor.mjs`, which registers `project-conductor-task` and `project-conductor-tick`;
- the modules and the templates under `project-conductor/`;
- a record of the installed files with their hashes.

`install --project <folder>` SHALL also write the store entry `project-conductor/keeper` (`{ folder }`), and SHALL verify the folder as a T3 project folder (it exists and `t3 thread list --project <folder>` succeeds) before writing it; a folder that fails the check SHALL refuse the install and name the remedy. A plain install without `--project` SHALL keep an existing verified `keeper`; with none, it SHALL verify the folder it runs in and write that folder only when the check passes, and otherwise write no `keeper` and print the remedy `install --project <folder>`. A later install with another `--project` SHALL replace the entry even when no installed file differs, and that replacement alone MAY run while a run is unfinished or a `claim/` entry exists, since it changes no file and no board: the install then writes nothing but `keeper`.

A second install SHALL remove the files a newer version dropped. The check SHALL report a missing, differing or extra file. The remove SHALL take away the entry, the folder and the record, SHALL keep the GitHub hooks and the webhook secret file, and SHALL say so.

The install and the remove SHALL refuse while a run of either workflow is unfinished, or while the store holds any `project-conductor/claim/` or `project-conductor/cancel/` entry, except for the `keeper`-only replacement above.

`cli.mjs start --board <url> --issue <ref>` SHALL start a tick for that board with the issue as a hint, wait for it and print its result; it SHALL NOT start a task run itself. The other commands are those of `conductor-tick`.

#### Scenario: Plain install outside a T3 project
- **WHEN** a plain install runs in a folder that is not a T3 project and no `keeper` entry exists
- **THEN** no `keeper` is written, the install goes on, and it prints the remedy `install --project <folder>`

#### Scenario: `--project` folder fails the check
- **WHEN** `install --project <folder>` names a folder that is not a T3 project
- **THEN** the install refuses, writes nothing, and names the remedy

#### Scenario: Keeper folder set while a run is unfinished
- **WHEN** `install --project <folder>` runs while a run is unfinished and no installed file differs
- **THEN** only the `keeper` entry is replaced, and the run is left alone

#### Scenario: Newer version drops a file
- **WHEN** a second install's set no longer holds `lib/old.mjs`
- **THEN** that file is removed

#### Scenario: Edited installed template
- **WHEN** an installed template differs from the skill's
- **THEN** the check reports it

#### Scenario: Cleanup still pending
- **WHEN** a cancelled run's ledger is still in the store
- **THEN** the install refuses and names the entry

#### Scenario: Tick running
- **WHEN** a run of `project-conductor-tick` is unfinished
- **THEN** the install refuses

#### Scenario: Remove
- **WHEN** `remove` runs with no unfinished run
- **THEN** both workflows are gone, the secret file is still there, and the output says the hooks and the secret were kept

### Requirement: Admission inside the board's lock
A task run of attempt 1 SHALL make look before claiming and its claim writes inside the pool `project-conductor/board/<canonical board URL>` with limit 1, the tick's lock. Inside it, look SHALL count the slots in use as conductor-tick's "Slots and Start" says, from fresh reads, leaving out itself and its own item. With no free slot the run SHALL end `skipped` with "no free slot" and no write. A restart run SHALL recount too, inside the pool, leaving out itself and its own item: with no free slot it ends stopped with `before-claim` and no write. The payload field `admittedBy` SHALL be recorded for the journal only and SHALL never replace the recount.

#### Scenario: Raw start with no free slot
- **WHEN** a run is started with `t3 workflow start` while `maxParallel` tasks are in use
- **THEN** it ends `skipped` and writes nothing

#### Scenario: Run started by a tick claims after the tick
- **WHEN** a tick starts two runs with `maxParallel` 2 and still holds the lock
- **THEN** each run claims only after the tick has left the lock, and both are admitted

#### Scenario: Paused run resumed past the limit
- **WHEN** a run paused before its claim is resumed after another task took the last slot
- **THEN** it ends `skipped` with "no free slot"

### Requirement: Owner question on the issue
For a `question` result the run SHALL first run the guard, which holds on a foreign `blocked` like every guard: a question returned while the owner's label is set is kept and routed only after the label is gone. Once step 1 below is recorded, the route is a started handshake, and the hold SHALL NOT apply to its steps: a label that appears later does not stop the comments, the notice or the ask. The hold applies again to the guard before the answer turn. In this order, each write a guarded code step:
1. record the question in the ledger with its text and parked reason;
2. read the labels: with `blocked` present, or when the read fails, record the label as `foreign`;
3. post the question comment exactly in the form of `skills/task-run/references/ask-owner-github.md` (`Question from the task thread.`, `Resume in phase: <phase>.`, a third line that is `Label blocked was already set.` when step 2 recorded `foreign` and empty otherwise, `Parked: <reason>.` as the fourth line when parked, then the question) and read it back;
4. unless the label is `foreign` or the post failed: record the label as `adding` with the time, read the labels again, and add `blocked`, creating the label when the repository lacks it. A label found present in that read is `foreign`, and the comment is left as posted. A failed creation or add records the label as `none` and is named in the notice of step 5. After the add is read back the label is `own`. On a replay that finds `adding`, the run SHALL read the issue's label events: the label is `own` only when the agent added `blocked` after the recorded time and no other account added it since; otherwise, and when the events cannot be read, it is `foreign`;
5. send the board thread a notice;
6. ask. A failure of step 2, 3, 4 or 5 SHALL NOT fail the run: the run still asks.

After an answer it SHALL post `Answer from the task thread.` with the answer and decide on the label by that reference's safeguards: it removes `blocked` only when the label is `own`, the question comment was posted, the agent's newest `Run stopped by the conductor.` or `Question from the task thread.` comment is this question without the already-set line, and the issue's label events, read directly before the removal, show no account other than the agent adding or removing `blocked` since the run's add. A failed read of the comments, the labels or the events, a failed post, or any doubt SHALL leave the label; the run's journal and the status SHALL say that the label was not touched. The run SHALL then record the label as `released`, whatever it decided, so a label that stays counts as foreign from then on and the guard before the answer turn holds on it. A parked question SHALL be resumed by any answer, as conductor-tick's "Answers to a parked question" says.

#### Scenario: Question mirrored
- **WHEN** a plan turn returns a question
- **THEN** the issue gets the question comment and `blocked`, the board thread one notice, and the run waits for the owner

#### Scenario: Comment post fails
- **WHEN** the question comment cannot be posted
- **THEN** no label is added and the run still asks

#### Scenario: Label set before the comment
- **WHEN** `blocked` is on the issue when the question's labels are read
- **THEN** the comment holds `Label blocked was already set.`, the answer comment is posted after the answer, `blocked` stays, and the guard before the answer turn holds

#### Scenario: Label set between the comment and the add
- **WHEN** the owner adds `blocked` after the comment was posted and before the run's add
- **THEN** the run adds nothing, records the label as foreign, leaves the comment as it is, and after the answer `blocked` stays

#### Scenario: Server stops after the add
- **WHEN** GitHub added the label, the server stopped before the read-back was recorded, and the label events show the agent's add after the recorded time and no other
- **THEN** the label counts as the run's own and is removed after the answer

#### Scenario: Server stops before the add, owner adds the label
- **WHEN** the run recorded `adding`, the server stopped before the add, the owner added `blocked`, and the run goes on
- **THEN** the events show no add by the agent, the label is foreign, and the answer does not remove it

#### Scenario: Question returned under the owner's label
- **WHEN** the owner added `blocked` during the plan turn and the turn returns a question
- **THEN** nothing is posted and the run holds; after the label is removed, the question is recorded, posted and asked

#### Scenario: Label appears while the question is being posted
- **WHEN** the owner adds `blocked` after step 1 was recorded and before the comment is posted
- **THEN** the handshake goes on: the comment holds the already-set line, the notice is sent and the run asks

#### Scenario: Labels cannot be read
- **WHEN** the first label read fails
- **THEN** the comment holds the already-set line, no label is added, and the run asks

#### Scenario: Label cannot be added
- **WHEN** the add of `blocked` fails
- **THEN** the label is recorded as `none`, the notice says so, and the run asks

#### Scenario: Conductor stop after the question
- **WHEN** a conductor stop comment is posted after the question and the owner then answers
- **THEN** `blocked` stays, the label is recorded as released, and the guard before the answer turn holds

#### Scenario: Comments cannot be read after the answer
- **WHEN** the read of the issue's comments fails when the label is decided
- **THEN** `blocked` stays and the status says the label was not touched

#### Scenario: Owner removed and re-added the label while the question was open
- **WHEN** the run added `blocked`, the owner removed it and added it again, and then answered
- **THEN** the answer does not remove the label, and the guard before the answer turn holds

#### Scenario: Parked question
- **WHEN** a question is parked
- **THEN** `Parked: <reason>.` is the fourth line of the comment

#### Scenario: Board renamed before the answer comment
- **WHEN** the board names another server when the answer arrives
- **THEN** no answer comment is posted and no label is changed

### Requirement: Takeover record
A takeover SHALL be recorded durably as one agent comment on the issue: `Taken over by the owner.` followed by the lines `Attempt: <n>.` and `Run: <run id>.`, the run being the one taken over. The run SHALL post it, guarded, when the owner chooses "take over", before the record-only answer turn. The hold SHALL NOT apply to that turn's guard: a `blocked` on the issue does not keep a taken-over run open. When the guard's other checks fail, the run ends stopped with `takeover` and gives no turn. Before the run posts it, it SHALL record the accepted choice in its run record, so a failed comment still leaves the takeover protected. The cleanup SHALL post it, guarded, for every owner's cancel of a run that holds a claim: one with at least one claim write acquired, or a restart run. For a restart run cancelled before its proof, the cleanup SHALL first check from fresh reads that the issue holds the agent's restart comment with the payload's id for attempt `n`, that Attempt is `n` and that the agent is assigned; a fabricated restart start that fails this gets no record. This is decided before, and apart from, the release decision: an owner's cancel never releases. A run cancelled by the owner before any claim holds writes nothing on the issue; its run record says the owner cancelled it, and the tick does not start that key again. It SHALL be posted at most once per attempt. The tick reads that comment and the run record's owner marks, by conductor-tick's "Protections come before Repair, Stuck and restarts"; a task protected by either is never restarted automatically.

#### Scenario: Take over by the choice
- **WHEN** the owner answers a question with "take over"
- **THEN** the comment is posted, the thread gets its record-only turn, and the run ends stopped with `takeover`

#### Scenario: Take over under the owner's label
- **WHEN** the owner chooses "take over" while `blocked` is on the issue
- **THEN** the record is posted, the record-only turn is given, and the run ends

#### Scenario: Owner cancels right after the assignment
- **WHEN** the owner cancels a run that has assigned the agent and nothing else, with no thread
- **THEN** the claim is kept, the record is posted, and no tick starts or restarts the task

#### Scenario: Queued restart cancelled by the owner
- **WHEN** the owner cancels a genuine restart run while it waits for the lock
- **THEN** the takeover record for attempt `n` is posted

#### Scenario: Fabricated restart cancelled
- **WHEN** a raw restart start with an unknown restart comment id is cancelled before its proof
- **THEN** nothing is written on the issue

#### Scenario: Owner cancels before the claim
- **WHEN** the owner cancels a run during look
- **THEN** nothing is written on the issue and the run record says the owner cancelled it

#### Scenario: Record already there
- **WHEN** the cleanup of an owner's cancel finds the comment for the current attempt
- **THEN** it posts no second one

### Requirement: Restart run
A run whose payload holds `resume` (`plan`, `implement` or `care`) and `restart` (the restart comment id) SHALL be a restart run of attempt `n`. The payload SHALL be one of two validated variants: an ordinary start, with `ready` and attempt exactly 1, or a restart, with both fields, no `ready` and a whole-number attempt of at least 2. Any other mix SHALL be refused by the schema.

Before any turn or write, inside the board's pool, the run SHALL prove the restart from fresh reads, and otherwise end stopped with `before-claim` and no write:
- the board names this server and the item is an ordinary task;
- the issue passes conductor-wake's "Trusted issues only" at its current revision, checked as look checks it; an untrusted author or editor, or an incomplete edit history, refuses the proof;
- the issue holds the agent's restart comment with that id for attempt `n`, no completion comment for it and no takeover record for attempt `n` other than those the payload lists in `takeoversSeen`;
- Attempt on the board is `n` and at most `maxAttempts`, the agent is assigned and Status is "In progress";
- `resume` equals the board's Run phase;
- the run's key is the restart key of that comment, and no other unfinished run has this launch key;
- the payload's branch is the claimed branch;
- the project folder's `origin` names the repository, and the payload's worktree, when it names one, is a worktree of that project on that branch; with none, the thread is launched as an ordinary claim launch on the branch, as restart step 11 says;
- a slot is free, counted without this run and its item ("Admission inside the board's lock");
- the model of the resume phase resolves, as conductor-wake's model rule for a restart says: the plan model for `plan`, the implement model for `implement` or `care`; the switch and implement models of a plan restart are resolved when the switch needs them;
- the launch-only checks of conductor-wake's "Restart a task: preconditions", "resume preconditions", "branch" and "resume change folder", made again as written there on fresh reads directly before the launch: the worktree, when one is named, is outside the main checkout and clean; for `implement` or `care` it is at the branch's remote head and the pull request and change folder conditions hold; for `plan` it may hold local commits, and the plan rule for a missing remote ref applies;
- no account other than the agent added or removed `blocked` after the restart comment was posted, by the issue's label events; with such an event, or unreadable events, the run stores `restartLabel: foreign` in its ledger, which is never changed to `held`, and does not treat the label as the restart's. This is no refusal of the proof: the run then holds like every guard, outside the pool and only while `blocked` is on the issue, and goes on once it is gone.

The first agent step SHALL follow a proof with no hold, pause or server restart in between: after any of these the run SHALL make the whole proof again inside the pool, and launch only when it passes.

While `restartLabel` is `held`, every guard of the run up to step 14 SHALL read the label events as the proof does: a change by another account stores `foreign`, and the guard then holds while `blocked` is on the issue, before any of steps 12 to 14 is written.

It SHALL skip look and the claim writes, store the facts it read and, unless it stored `foreign`, `restartLabel: held` in its ledger, and record every claim transition the proof found on the board (the five claim fields, Run phase `implement` for `resume: implement`, and Run phase `care` for `resume: care`) as `established`: the guard's snapshot, its claimed-branch fallback and its merged route treat an established transition as done, while the release on cancel counts none of them as acquired. With `resume: plan` it SHALL give the start instruction with conductor-wake's "Start instruction: restarted attempt" paragraph and go on as an ordinary run. With `resume: implement` or `care` it SHALL give the apply instruction for the change folder at the remote head on a new thread launched on the implement model, which the thread handles by task-run-thread's "Restarted attempt: apply instruction" and "Restarted attempt: clean worktree" as a workflow run. A live thread already titled with the launch key SHALL end the run stopped as taken.

When the first turn returns a thread whose title is the launch key and whose branch is the claimed branch, the run SHALL finish the restart before it routes the result, whatever the result is: write "Run thread" (step 12), post the completion comment (step 13), and decide on `blocked` by "lock kept for a question" and the label events (step 14, as conductor-tick's "Restart" says: a conductor stop comment newer than the restart comment, a label event of another account after it, or unreadable events keep the label), each guarded. A restart run with `resume: care` SHALL expect Run phase `care` in its guards and in the checks of its implement `done`, SHALL NOT write Run phase, and goes on to the wait for the merge. It SHALL record in the ledger that the label was removed or kept, and only then clear `restartLabel`. For a restart run this replaces "a `stopped` plan turn also leaves Run thread unwritten": a `stopped` or invalid first result still finishes the restart, and the run then ends stopped. A first-turn `question` is routed after step 14, so its label is the question's. When the first turn fails with no thread, or the thread check fails, nothing of steps 12 to 14 is written, `blocked` stays, and the run ends stopped.

#### Scenario: Restart in implement
- **WHEN** a restart run starts with `resume: implement` for attempt 2
- **THEN** it gives no plan turn and makes no switch, starts a thread titled with the attempt 2 launch key, writes "Run thread", posts the completion comment and removes `blocked`

#### Scenario: Cancelled restart run
- **WHEN** a restart run is cancelled by the owner before its thread exists
- **THEN** nothing is released and the takeover record is posted

#### Scenario: Server stops between the completion comment and the label removal
- **WHEN** the run posted the completion comment, the server stopped, and the run goes on
- **THEN** its guard does not hold, and it removes `blocked`

#### Scenario: Owner stop during the restart
- **WHEN** a conductor stop comment was posted after the restart comment
- **THEN** step 14 keeps `blocked`, records that, and the next guard holds

#### Scenario: First turn asks
- **WHEN** the first turn of a restart run returns a question
- **THEN** the restart is finished and its label removed first, and the question then adds `blocked` as its own

#### Scenario: First turn stopped
- **WHEN** the first turn returns `stopped` with a valid thread
- **THEN** "Run thread" and the completion comment are written, and the run ends stopped with `thread-stopped`

#### Scenario: First turn fails with no thread
- **WHEN** the agent step fails before a thread exists
- **THEN** "Run thread" stays empty, `blocked` stays, and the run ends stopped with `turn-failed`

#### Scenario: Restart in care
- **WHEN** a restart run with `resume: care` gets an implement `done`
- **THEN** its checks expect Run phase `care`, no switch and no Run phase write is made, and the run waits for the merge

#### Scenario: Worktree moved off the remote head
- **WHEN** an implement restart's worktree holds a commit the remote branch lacks when the run is about to launch
- **THEN** the run launches nothing and ends stopped

#### Scenario: Plan restart with unpushed commits
- **WHEN** a plan restart's worktree is clean and holds commits the remote branch lacks
- **THEN** the proof passes

#### Scenario: Owner re-added the label while the restart run was queued
- **WHEN** the owner removed `blocked` and added it again before the restart run got the lock
- **THEN** the run gives no turn and holds; after the owner removes the label, the proof passes again and the thread is launched

#### Scenario: Worktree changed during the hold
- **WHEN** a restart run held on the owner's label after its proof, a commit was added to its worktree meanwhile, and the label is removed
- **THEN** the run proves again, launches nothing and ends stopped

#### Scenario: Foreign label is never the restart's own
- **WHEN** the proof found a label event of the owner after the restart comment
- **THEN** the ledger holds `restartLabel: foreign`, the run holds, and step 14 keeps the label

#### Scenario: Untrusted edit before the restart
- **WHEN** an account without trust edited the issue body after the first claim and a restart run starts
- **THEN** the run gives no turn and ends stopped with `before-claim`

#### Scenario: Owner re-added the label during the first turn
- **WHEN** the owner removed `blocked` and added it again while the restart run's first turn ran
- **THEN** the guard of step 12 stores `foreign` and holds, and nothing of steps 12 to 14 is written until the label is gone

#### Scenario: Fabricated restart payload
- **WHEN** a raw start gives `resume: implement` and a `restart` id that is no restart comment of the issue
- **THEN** the run gives no turn, writes nothing and ends stopped

#### Scenario: Real restart comment, wrong phase
- **WHEN** a raw start names a real unfinished restart comment with `resume: plan` while the board's Run phase is `implement`
- **THEN** the run gives no turn and writes nothing

#### Scenario: No worktree left
- **WHEN** step 3 found no worktree for the branch and the payload names none
- **THEN** the run launches its thread on the claimed branch as an ordinary claim launch

#### Scenario: Raw restart with the board full
- **WHEN** a raw start names a real unfinished restart comment after another task took the last slot
- **THEN** the run gives no turn and writes nothing

#### Scenario: Implement restart, branch unlinked by its pull request
- **WHEN** a restart run with `resume: implement` guards while the issue's one closing pull request is on the claimed branch and no branch is linked
- **THEN** the guard passes

#### Scenario: Merged while an implement restart waits
- **WHEN** the pull request merges while a restart run waits on an owner question
- **THEN** the next guard takes the merged route

#### Scenario: Real restart comment, another worktree
- **WHEN** the payload's worktree is not a worktree of the repository's project on the claimed branch
- **THEN** the run gives no turn and writes nothing

#### Scenario: Taken over after the restart comment
- **WHEN** the issue holds the takeover record for attempt `n` when the restart run starts
- **THEN** it gives no turn and writes nothing

#### Scenario: Second restart run for one launch key
- **WHEN** a restart run is started while another unfinished run has the same launch key
- **THEN** it ends stopped with no turn and no write

#### Scenario: Ordinary start with attempt 2
- **WHEN** a payload holds `ready` and attempt 2
- **THEN** the engine refuses it

### Requirement: Stop reason codes
Every stop of the task run SHALL carry one reason code beside its text: `takeover`, `owner-stop` (the owner's "stop" at a wait timeout or a care pause), `guard`, `before-claim`, `turn-failed`, `thread-stopped`, `question-withdrawn`, `pr-closed`, `switch-failed` or `check-failed`. Every exit of the run that ends it stopped SHALL have exactly one code, checked by a test over the run's exits:
- a stop before the first claim write, a refused look and a refused restart proof: `before-claim`;
- a failed guard after the claim, and a claim field found taken: `guard`;
- a failed task turn, a turn that returns no thread, and an invalid result: `turn-failed`;
- a `stopped` result of the thread: `thread-stopped`;
- three unconfirmed switches, and a switch or implement model gap: `switch-failed`;
- a failed check of a `done` result, a thread mismatch after the plan turn, a merged pull request whose identity check fails, and anything but exactly one matching pull request: `check-failed`;
- a withdrawn owner question, also one about going on waiting or a care pause: `question-withdrawn`; the owner's "stop" there: `owner-stop`; the choice "take over": `takeover`;
- a pull request closed unmerged: `pr-closed`.

#### Scenario: Pull request closed unmerged
- **WHEN** the merge wait finds the pull request closed unmerged
- **THEN** the run ends stopped with `pr-closed`

#### Scenario: Invalid result
- **WHEN** a plan turn returns `done` without a head
- **THEN** the run ends stopped with `turn-failed`

#### Scenario: Every exit has a code
- **WHEN** the test drives the run to each of its stopped exits
- **THEN** each carries one code of the list

#### Scenario: Refused look
- **WHEN** look fails on an untrusted edit
- **THEN** the run ends stopped with `before-claim`

### Requirement: Run record
Every task run SHALL keep a record of itself in the store entry `project-conductor/run/<run id>`, which outlives its ledger: the board, the repository, the issue, the attempt, the ready stamp or restart comment id, the launch key, the claim facts with every claim field's value before the claim, the claim fields it acquired, the id of its task thread once a turn returned it, whether it is a restart run, its claim state (`none`, `partial` once the first claim write's intent is recorded, `complete` after the last claim write or the restart proof), and at its end the outcome, the stop reason code, the cancel purpose that counted, whether a cancel or a stop was the owner's, an accepted "take over" choice, the recorded label decision of a restart's step 14, and the progress of a leftover release by the tick. The run SHALL create the record in its first step. A record of a run that never held a claim SHALL be kept while the item's Ready stamp is the run's. The run SHALL write the claim state in the same step as the ledger change it follows, and its cleanup SHALL write the end before it deletes the ledger. The record SHALL be a server record of one run, never read to decide who conducts a board. The tick SHALL delete it, with the run's notice entry, only when the run has ended, no leftover release of it is unfinished, and one of these holds: a newer run of the item superseded it; the issue is closed and its thread settled; or the agent is not assigned, "Run thread" is empty and the Ready stamp is not the run's. A record that says the owner cancelled the run SHALL be kept while the agent is assigned.

#### Scenario: Stopped run, ledger gone
- **WHEN** a run ended stopped with `pr-closed` and its ledger is deleted
- **THEN** its record holds attempt, claim state `complete`, outcome `stopped` and the code

#### Scenario: Cancelled for release
- **WHEN** a run is cancelled with the purpose `released`
- **THEN** its record holds outcome `cancelled` and purpose `released` after the cancel entry is deleted

#### Scenario: Owner's cancel
- **WHEN** the owner cancels a run
- **THEN** its record holds outcome `cancelled` and no purpose

#### Scenario: Record during a leftover release
- **WHEN** the owner unassigned the agent and the tick's leftover release of the run is part-way
- **THEN** the record is kept until that release has finished or kept the claim
