## ADDED Requirements

### Requirement: Task run workflow
The tool `conductor` SHALL define one T3 workflow, `project-conductor-task`, that runs one attempt of one task of a GitHub Project board: it claims the task, gives a task thread its plan turn, switches the thread to the implement model with a fresh session, gives the same thread the apply turn, waits for the pull request to merge or close, and ends. No conductor thread SHALL take part. Its payload SHALL be the board URL, the repository `owner/name`, the issue number, the attempt, the ready stamp and the T3 project folder of the repository.

#### Scenario: One task from claim to merge
- **WHEN** a run is started for a Ready task of a board whose settings block names this server, and every turn returns `done`
- **THEN** the run claims the task, gives the plan turn, switches, gives the apply turn in the same thread, waits for the merge and ends completed

### Requirement: Run order is testable without the engine
The run's order SHALL be a generator of operations (`name`, `step`, `agent`, `ask`, `wait`, `prWait`, `stop`) that depends only on its input and the results of earlier operations; one adapter SHALL map each operation to the engine's primitive. All I/O, clock reads and template reads SHALL happen inside `step` operations. Every step name SHALL be unique in the run.

#### Scenario: Replay walks the same path
- **WHEN** the generator is driven twice with the same input and the same results
- **THEN** it yields the same operations with the same names both times

#### Scenario: Unit tests start no outside program
- **WHEN** the run's tests drive the generator with a fake driver and a fake GitHub caller
- **THEN** no outside program is started

### Requirement: Run key
A run SHALL be started with the key `<owner>/<repo>#<issue> attempt <n> ready <stamp>`, `<stamp>` being the `updatedAt` of the item's Status value read Ready. The run's subject SHALL be the issue's URL, its tag the board's URL and its title the launch key `<owner>/<repo>#<issue> attempt <n>`. The task thread's title SHALL be the launch key.

#### Scenario: Started twice
- **WHEN** the run of `o/r#7 attempt 1` is started twice with the same Ready state
- **THEN** both starts give the same key and so one run

#### Scenario: New attempt or a claim taken again
- **WHEN** a later attempt starts, or the task is Ready again after a release, which gives its Status a new `updatedAt`
- **THEN** the key differs and the start is a run of its own

### Requirement: Board registration
The run SHALL read its settings from the board readme's settings block as today's parser does, with the added keys `boardThread` (optional) and `model.switch`. The board names this server when the `conductor` value equals `server:<id>`, `<id>` being the trimmed contents of `<T3 home>/userdata/environment-id`. Nothing about the board SHALL be stored on the server.

#### Scenario: Board names another server
- **WHEN** the settings block reads `conductor: server:other` or a thread id
- **THEN** the run writes nothing and ends stopped with the reason

#### Scenario: Unknown key
- **WHEN** the settings block holds a key that is not known
- **THEN** it is a settings gap and the run writes nothing

### Requirement: Model resolution
A model cell SHALL be split at the first `/` and the last `#` into instance, model id and effort, and matched exactly against the server's provider snapshot `<T3 home>/caches/<instance>.json`: the model whose `slug` equals the model id, and the one select option whose values include the effort. A missing, bare, unmatched or unsupported cell SHALL be a gap with today's wording, and no model SHALL be substituted.

#### Scenario: Effort resolved
- **WHEN** the cell is `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high` and the snapshot lists that slug with option `variant` holding `high`
- **THEN** the selection is instance `opencode`, model `ollama-cloud/deepseek-v4.1-flash:1017`, option `variant` = `high`

#### Scenario: Unsupported effort
- **WHEN** the effort is `xhigh` and no select option of the model includes it
- **THEN** the role is a gap and its step does not run

### Requirement: Look before claiming
Before its first write the run SHALL re-read the issue with its board item and the readme, and SHALL write nothing unless: the settings have no gap and name this server; the item is an open, keyed task, not Outline, with no open blocker and Status Ready with the key's ready stamp; no list overflows; it is not taken (assignee, Run thread, Attempt, Run phase, linked branch, closing pull request); the author and every body editor are the agent or the repository's owner with a complete, undeleted edit history; the project folder's `origin` is `github.com/<repo>`; the plan model resolves; and no thread of the project is titled with the launch key. A failed read or search SHALL count as not passing.

#### Scenario: Untrusted edit
- **WHEN** the issue body was edited by an account that is neither the agent nor the repository's owner
- **THEN** the run makes no write and ends stopped, naming the editor

#### Scenario: Thread with the launch key exists
- **WHEN** the project already has a thread titled `o/r#7 attempt 1`
- **THEN** the run makes no write and ends stopped as taken

### Requirement: Claim writes
The run SHALL write today's claim in today's order, each write read back before the next: assign the agent; Status "In progress"; Attempt `<n>`; Run phase `plan`; create and link the branch `<type>/<issue>-<slug>` from the default branch. The plan turn's agent step SHALL launch the thread, and "Run thread" SHALL be written with its id as soon as that step returns, before its result is routed, unless the result is `stopped`. Each write SHALL first record its intent in the run's claim log, a workflow store entry per run that the run's cleanup can read. A write whose field already holds its target SHALL be skipped when its intent was recorded before, so a run that stopped between two writes finishes its own half-made claim when it resumes; a field at its target with no intent recorded before SHALL end the run stopped as taken, with no further write.

#### Scenario: Stop between two writes
- **WHEN** the claim step stopped after Status was written and is run again
- **THEN** the assignee and Status writes are skipped and the claim goes on at Attempt

#### Scenario: Owner assigns the agent after look
- **WHEN** the agent is assigned by someone else after look before claiming and before the run's first write
- **THEN** the run records its intent, finds the agent assigned with no earlier intent, makes no write and ends stopped as taken

### Requirement: Guard before every write and turn
Before every write after look-before-claiming and before every turn, the run SHALL re-read the item and the readme and check the claim state reached so far (agent assigned, Status "In progress", Attempt, Run phase, linked branch, and Run thread once written) and that the board still names this server. Each write step SHALL run the guard inside itself. The guard before a turn SHALL be a new step of its own, so after a wait, an answer, a retry or a server restart a fresh guard precedes the next turn. When a guard fails, the run SHALL send no further turn, make no further write and end stopped.

#### Scenario: Claim gone after a wait
- **WHEN** the run returns from a wait and the agent is no longer assigned
- **THEN** no further turn is given and nothing more is written

#### Scenario: Board names another server after an answer
- **WHEN** the owner answers a question and the board's `conductor` now names another server
- **THEN** no answer turn is given and nothing more is written

#### Scenario: Guard after a switch retry
- **WHEN** a switch is repeated and the Run phase on the board is no longer `plan`
- **THEN** no further switch or turn is given and nothing more is written

#### Scenario: Guard after a server restart
- **WHEN** the run resumes after a server restart and the next operation is a new turn, while the board's Attempt has changed
- **THEN** that turn is not given and nothing more is written

### Requirement: Step result
Every agent step of a task SHALL return one of `{kind: "done", phase, head?, pullRequest?}`, `{kind: "question", text, parked?}`, `{kind: "waiting", for}`, `{kind: "stopped", reason}`. The engine SHALL validate the shape, and the run SHALL validate per turn: a `done` names the turn's phase, a plan `done` reports a 40-character head, an implement `done` reports a head and the pull request; a `question` has text; a `waiting` names what it waits for; a `stopped` has a reason. A failed agent step or an invalid result SHALL end the run stopped with the reason.

#### Scenario: Done without a head
- **WHEN** a plan turn returns `{kind: "done", phase: "plan"}`
- **THEN** the result is invalid and the run ends stopped

#### Scenario: Item done without a head
- **WHEN** the schema validates `{kind: "done", phase: "item"}`
- **THEN** it is a valid shape; this run starts no item run

### Requirement: Result routes
The run SHALL route each result: a `question` is asked with the engine's question, choices `answer` (with the answer as the required reason) and `take over`, and the thread is continued with the answer; a takeover gives one record-only answer turn and ends the run. A `waiting` gets a wait named for its turn, `wait-<turn>`, written into that turn's result rules, or for `checks` a pull request wait until checks; then the thread is continued. A `stopped` ends the run with the reason and nothing more is written; a `stopped` plan turn also leaves Run thread unwritten. A `done` is acted on only after its checks pass.

#### Scenario: Waiting for a command
- **WHEN** turn 3 returns `{kind: "waiting", for: "the test run"}`
- **THEN** the run waits on `wait-3`, and on its signal guards and continues the thread with the continue message

#### Scenario: Stopped plan turn
- **WHEN** the plan turn returns `{kind: "stopped", reason: "wrong branch"}`
- **THEN** Run thread is not written, the run ends stopped, and no GitHub write follows

#### Scenario: Stopped
- **WHEN** a turn returns `{kind: "stopped", reason: "wrong branch"}`
- **THEN** the run ends stopped with that reason and makes no further write

### Requirement: Checks of a done result
Before acting on a plan `done`, the run SHALL check that Attempt and Run phase `plan` are on the board, that Run thread is this thread, that the claimed branch's remote head equals the reported head (a 404 stops; another failed read is retried), and that the branch adds exactly one change folder under `openspec/changes/` at that head. Before acting on an implement `done`, it SHALL check Attempt and Run phase `implement`, and that the pull request is from the claimed branch and closes the issue; an open one's head and the branch's remote head SHALL equal the reported head, and a closed unmerged one SHALL stop the run. A merged one SHALL take a read-only terminal route: the run checks from the pull request's metadata alone that its base and head repositories are the issue's, its head branch the claimed branch, its head commit the reported head and that it closes the issue, reads the issue's state and ends, with no guard on the claim, no write and no wait.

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
After a checked plan `done`, the run SHALL resolve the implement model and the `model.switch` model from a fresh read of the settings block, and SHALL start a switcher agent thread on the `model.switch` model that sets the task thread's model, reads it back, queues the fresh-session message with a fresh context, and waits for the task thread's turn to end. The apply instruction SHALL be sent only after the run confirms that the thread reports the implement provider and model, no turn is active, the newest message is the reply `ready` to this run's fresh-session message, and the switcher's read-back holds the implement effort. A refused, half-done or unconfirmed switch, or an implement model changed before the apply turn, SHALL repeat the switch, up to 3 switches; then the run SHALL end stopped for the owner with the plan result kept in its journal. Run phase `implement` SHALL be written and read back before the apply turn.

#### Scenario: Half-done switch
- **WHEN** the first switcher set the model but did not send the fresh-session message
- **THEN** the switch is made again and the apply instruction is not sent before a confirmation

#### Scenario: Switch keeps failing
- **WHEN** three switches are not confirmed
- **THEN** the run ends stopped with the reason and sends no apply instruction

#### Scenario: Settings changed between plan and apply
- **WHEN** `model.implement` is edited on the board after the plan turn ended
- **THEN** the switch sets the edited model, and the apply instruction carries the review cell and rounds as written at that moment

### Requirement: Review cell and rounds travel unresolved
The start and the apply instruction SHALL carry the `model.review` cell and `reviewRounds` as written in the settings block at the time of the turn, or `none` for a missing cell, and the run SHALL never resolve the review model.

#### Scenario: Review cell copied
- **WHEN** the settings block has `model.review: opencode/openai/gpt-6.3-astra#high`
- **THEN** the apply instruction has `Review model: opencode/openai/gpt-6.3-astra#high` and its first line ends with ` Use opencode/openai/gpt-6.3-astra#high for review.`

### Requirement: Wait for the merge
After a checked implement `done` the run SHALL write Run phase `care` and wait for the pull request in rounds: a wait until checks with an upper bound of 2 hours, a read of the pull request, then a wait until merged with an upper bound. Merged SHALL end the run after reading the issue's state; closed unmerged SHALL end it stopped. A case that needs a care turn SHALL pause the run with the engine's question as a note for the owner, with the choices to go on waiting or stop, once per case and head: a failed required check, a conflict, a comment or review from an account with write access after the implement turn, a draft, a current head (the reported one included) that no `Head review:` line names, auto-merge on for a head no `Head review:` line names, or auto-merge off for a head other than the reported one that a `Head review:` line names. Auto-merge off for the reported head SHALL not be such a case. The run SHALL give no care turn.

#### Scenario: Failing check
- **WHEN** a required check of the pull request fails
- **THEN** the run asks the owner and gives no turn

#### Scenario: Merged
- **WHEN** the pull request merges
- **THEN** the run reads the issue's state and ends completed

### Requirement: Release on cancel
When a run is cancelled, its cleanup SHALL release only the claim writes the run's claim log records and only when the claim holds empty work: Status is "In progress" with its intent recorded, or still Ready with the run's ready stamp; every field with a recorded intent holds the run's value or its value before the claim; Run thread is empty; no thread of the project is titled with the launch key; and a branch with a recorded intent has no commit beyond the default branch and no pull request, all read without error. The release SHALL make today's six writes in order with read-backs, limited to fields with a recorded intent, except that Status SHALL always be set anew (cleared, then Ready), so the released task shows a new ready stamp and its next run gets a new key. Any other outcome, or a branch with work, SHALL write nothing. The cleanup SHALL delete the run's claim log at every outcome once it has decided.

#### Scenario: Cancel during planning with commits
- **WHEN** the run is cancelled and the branch has one commit beyond the default branch
- **THEN** nothing is written and the claim stays for the owner

#### Scenario: Cancel right after the assignee write
- **WHEN** the run is cancelled after assigning the agent (and, or not, after Status "In progress") and before Attempt is written, and no thread exists
- **THEN** Status is cleared and set to Ready again, the assignee is removed, and a new start gets a new key and claims the task

#### Scenario: Cancel after the thread started
- **WHEN** the run is cancelled after its plan turn launched the thread, with an empty branch
- **THEN** nothing is written and the claim stays for the owner

#### Scenario: Cancel before any commit
- **WHEN** the run is cancelled before its thread exists, and the branch is empty and has no pull request
- **THEN** the branch is deleted and Run phase, Attempt, Status, Run thread and the assignee are reset in that order

#### Scenario: Owner moved the task to Backlog, then cancelled
- **WHEN** the run is cancelled after its claim writes and before its thread exists, and Status is Backlog
- **THEN** nothing is written and the claim log is deleted

#### Scenario: Assignment not made by the run
- **WHEN** the run is cancelled with Status still Ready with its stamp, the agent assigned and no `assign` intent recorded
- **THEN** the assignee is kept, and only Status is set anew

### Requirement: Message templates
The fifteen message templates SHALL be files in `skills/project-conductor/templates/`. Rendering SHALL fill every `{{name}}` the template names, or fail when one has no value; it SHALL replace all placeholders in one pass, so text from GitHub or a person is put in once and never scanned for placeholders.

#### Scenario: Missing value
- **WHEN** a template names `{{head}}` and no value is given
- **THEN** rendering fails naming `head`

#### Scenario: Answer with braces
- **WHEN** the owner's answer is `use {{runId}} here`
- **THEN** the message holds that text unchanged

### Requirement: Install command
The tool's command line SHALL install the workflow on a folder (default `T3CODE_WORKFLOWS` or `<T3 home>/workflows`): the entry file `project-conductor.mjs`, the modules and the templates under `project-conductor/`, and a record of the installed files with their hashes. A second install SHALL remove the files a newer version dropped. The check SHALL report a missing, differing or extra file. The remove SHALL take away the entry, the folder and the record. It SHALL also start a run by hand from a board URL, an issue and a project folder, with the run key.

#### Scenario: Newer version drops a file
- **WHEN** a second install's set no longer holds `lib/old.mjs`
- **THEN** that file is removed

#### Scenario: Edited installed template
- **WHEN** an installed template differs from the skill's
- **THEN** the check reports it
