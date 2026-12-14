# conductor-workflow Specification

## Purpose

The `project-conductor-task` T3 workflow runs one board task from claim to merged pull request as tested code: it looks before claiming, makes owned writes with a ledger and a guard, gives the task thread its plan and apply turns, switches the model with a fresh session, routes each step result and waits for the merge. A model runs only inside the agent steps. Its Run key, Step result and Board registration are the contracts later conductor tasks consume.

## Requirements

### Requirement: Task run workflow
The tool `conductor` SHALL define one T3 workflow, `project-conductor-task`, that runs one attempt of one ordinary task of a GitHub Project board. The run claims the task, gives a task thread its plan turn, and switches that thread to the implement model with a fresh session. It then gives the same thread the apply turn, waits for the pull request to merge or close, and ends. No conductor thread SHALL take part. The payload SHALL be the board URL, the repository `owner/name`, the issue number, the attempt, the ready stamp and the T3 project folder of the repository. A run started by hand SHALL use attempt 1; later attempts come with restarts (task 2).

#### Scenario: One task from claim to merge
- **WHEN** a run is started for a Ready task of a board whose settings block names this server, and every turn returns `done`
- **THEN** the run claims the task, gives the plan turn, switches, gives the apply turn in the same thread, waits for the merge and ends completed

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
A run SHALL be started with the key `<owner>/<repo>#<issue> attempt <n> ready <stamp>`. `<owner>/<repo>` SHALL be the repository's `nameWithOwner` as GitHub returns it, and `<stamp>` the `updatedAt` of the item's Status value read Ready. The run's subject SHALL be the issue's URL, its tag the board's URL, and its title the launch key `<owner>/<repo>#<issue> attempt <n>`. The task thread's title SHALL be the launch key.

#### Scenario: Started twice
- **WHEN** the run of `o/r#7 attempt 1` is started twice with the same Ready state
- **THEN** both starts give the same key and so one run

#### Scenario: Name typed in another case
- **WHEN** a person starts the run for `O/R#7` and GitHub names the repository `o/r`
- **THEN** the key, the payload and the title use `o/r`

#### Scenario: Ready again after a release
- **WHEN** the task is Ready again after a release, which gives its Status a new `updatedAt`
- **THEN** the key differs and the start is a run of its own

### Requirement: Board registration
The run SHALL read its settings from the board readme's settings block as today's parser does. It adds two keys, `boardThread` (optional) and `model.switch`, and one value format of `conductor`. The board names this server when the `conductor` value equals `server:<id>`, `<id>` being the trimmed contents of `<T3 home>/userdata/environment-id`, where `<T3 home>` is `T3CODE_HOME` or `~/.t3`. `boardThread`, when present, SHALL be one token without spaces; it is not used by this task. Nothing about the board SHALL be stored on the server.

#### Scenario: Board names another server
- **WHEN** the settings block reads `conductor: server:other` or a thread id
- **THEN** the run writes nothing and ends stopped with the reason

#### Scenario: Unknown key
- **WHEN** the settings block holds a key that is not known
- **THEN** it is a settings gap and the run writes nothing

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
- `question`: ask the owner with the choices `answer` (the answer being the required reason) and `take over`. An answer continues the thread with the answer. A takeover gives one record-only answer turn, and the run ends stopped with "taken over by the owner" whatever that turn returns.
- `waiting` for `checks`: a pull request wait until checks, with an upper bound of 2 hours, on the one pull request whose base and head repository are the facts' repository, that is not cross-repository, whose head branch is the facts' branch and that closes the issue. Anything but exactly one such pull request SHALL end the run stopped. When that pull request is already merged, the run SHALL take the merged route; when it is closed unmerged, the run SHALL end stopped.
- Any other `waiting`: a wait on the turn's channel `<run id>/turn-<t>`, with an upper bound of 24 hours, which the agent signals by workflow and channel.
- `stopped`: the run ends with the reason and writes nothing more. A `stopped` plan turn also leaves Run thread unwritten.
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

Before acting on an implement `done`, it SHALL check Attempt and Run phase `implement`, and that the pull request is from the facts' branch of the facts' repository and closes the issue. Then, by the pull request's state:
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

### Requirement: Review cell and rounds travel unresolved
The start and the apply instruction SHALL carry the `model.review` cell and `reviewRounds` as the settings block holds them when the turn's guard reads it, or `none` for a missing cell. The run SHALL never resolve the review model.

#### Scenario: Review cell copied
- **WHEN** the settings block has `model.review: opencode/openai/gpt-6.3-astra#high`
- **THEN** the apply instruction has `Review model: opencode/openai/gpt-6.3-astra#high` and its first line ends with ` Use opencode/openai/gpt-6.3-astra#high for review.`

### Requirement: Wait for the merge
After a checked implement `done`, the run SHALL write Run phase `care` and wait for the pull request in rounds:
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

### Requirement: Release on cancel
When a run is cancelled, its cleanup SHALL release only a claim the ledger proves the run acquired: at least one claim field at its target with its intent recorded. With no such field, it SHALL write nothing and delete the ledger. A claim kept before the starting snapshot is stored (work on the branch, a thread, a field the snapshot does not explain) SHALL be kept with no write, and the ledger SHALL be deleted.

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
- **THEN** nothing is written and the claim stays for the owner

#### Scenario: Cancel right after the assignee write
- **WHEN** the run is cancelled after assigning the agent and before Status was written, and no thread exists
- **THEN** Status is cleared and set to Ready again, the assignee is removed, and a new start gets a new key

#### Scenario: Cancel before any claim write
- **WHEN** the run is cancelled after look and before any claim field reached its target
- **THEN** nothing is written, the task keeps its stamp, and the ledger is deleted

#### Scenario: Cancel after the thread started
- **WHEN** the run is cancelled after its plan turn launched the thread, with an empty branch
- **THEN** nothing is written and the claim stays for the owner

#### Scenario: Cancel before any commit
- **WHEN** the run is cancelled before its thread exists, and the branch is empty and has no pull request
- **THEN** the branch is deleted, Run phase, Attempt and Status are reset, and the assignee is removed, in that order

#### Scenario: Owner moved the task to Backlog, then cancelled
- **WHEN** the run is cancelled after its claim writes and before its thread exists, and Status is Backlog
- **THEN** nothing is written, the claim stays for the owner, and the ledger is deleted

#### Scenario: Cleanup stopped between clearing and setting Status
- **WHEN** the cleanup cleared Status, recorded the Ready write as started, and stopped before GitHub received it
- **THEN** the re-run finds Status empty, its exact before-state, checks again and sets Ready

### Requirement: Message templates
The fifteen message templates SHALL be files in `skills/project-conductor/templates/`. Rendering SHALL fill every `{{name}}` the template names, or fail when one has no value. It SHALL replace all placeholders in one pass, so text from GitHub or a person is put in once and never scanned for placeholders.

#### Scenario: Missing value
- **WHEN** a template names `{{head}}` and no value is given
- **THEN** rendering fails naming `head`

#### Scenario: Answer with braces
- **WHEN** the owner's answer is `use {{runId}} here`
- **THEN** the message holds that text unchanged

### Requirement: Journal holds no secret
Step results, the ledger, question data and the run's result SHALL hold only the values the run needs: ids, names, numbers, states, step results, briefs and short reasons. A thrown error SHALL carry at most 300 characters of a command's error output, with URLs that carry credentials, token-shaped strings and `Authorization` lines redacted. No step SHALL read, pass or store a token. The `origin` URL SHALL never leave its step.

#### Scenario: Remote with credentials
- **WHEN** the project's `origin` is `https://user:secret@github.com/o/r.git`
- **THEN** the check compares host and path, and the URL appears in no journaled value

### Requirement: Install command
The tool's command line SHALL install the workflow on a folder: `T3CODE_WORKFLOWS` or `<T3 home>/workflows` by default. The install writes:
- the entry file `project-conductor.mjs`;
- the modules and the templates under `project-conductor/`;
- a record of the installed files with their hashes.

A second install SHALL remove the files a newer version dropped. The check SHALL report a missing, differing or extra file. The remove SHALL take away the entry, the folder and the record.

The install and the remove SHALL refuse while a run of `project-conductor-task` is unfinished, or while the store holds any `project-conductor/claim/` entry.

The command line SHALL also start a run by hand from a board URL, an issue and a project folder, building the run key and the payload from the item it reads.

#### Scenario: Newer version drops a file
- **WHEN** a second install's set no longer holds `lib/old.mjs`
- **THEN** that file is removed

#### Scenario: Edited installed template
- **WHEN** an installed template differs from the skill's
- **THEN** the check reports it

#### Scenario: Cleanup still pending
- **WHEN** a cancelled run's ledger is still in the store
- **THEN** the install refuses and names the entry
