## ADDED Requirements

### Requirement: Smoke run
The tool `conductor` SHALL define a third T3 workflow, `project-conductor-smoke`, with no trigger and no `onEnd`, that proves on this server the platform parts a task run needs, before a board is made active. Its payload SHALL be the board URL. It SHALL run for a board with any `conductor` value, `held` included, and SHALL write nothing to GitHub. It SHALL make these checks in this order and stop at the first that fails:
1. `settings`: the board's settings block is read, `model.plan`, `model.implement` and `model.switch` resolve, and the keeper folder is verified;
2. `store`: the store entry `project-conductor/smoke/<run id>` is written, read back with the same value and deleted;
3. `turn`: one agent turn in a new thread on `model.switch` in the keeper folder, with a limit of 5 minutes, is given a random word and returns it as its result;
4. `same thread`: a second agent turn in that same thread, with the same limit, is asked for the word of its first message, which its own brief does not hold, returns it, and settles the thread.

Code SHALL compare the words; the model's own statement of success SHALL NOT count. A failed turn, a timeout or an invalid result SHALL be a failed check, never a paused run. The result SHALL be `{ ok, checks: [{ name, ok, detail }] }`, with `ok` true only when all four checks passed, and SHALL hold the checks that ran. A thread that is not settled afterwards SHALL be named in the detail of `same thread` and SHALL NOT fail it.

#### Scenario: All checks pass
- **WHEN** a smoke run starts for a held board with resolving models and a verified keeper folder, and both turns return the word
- **THEN** the result is `ok` with four passed checks, the store holds no `project-conductor/smoke/` entry, and nothing was written on GitHub

#### Scenario: Switch model does not resolve
- **WHEN** the board's `model.switch` names a model the server does not offer
- **THEN** the check `settings` fails with that gap and no agent turn starts

#### Scenario: Second turn lost the session
- **WHEN** the second turn returns another word
- **THEN** the check `same thread` fails and the result is not `ok`

#### Scenario: Turn times out
- **WHEN** the first turn does not end within 5 minutes
- **THEN** the check `turn` fails, the second turn does not start, and the run ends with its result

#### Scenario: Thread left unsettled
- **WHEN** the second turn returns the word and its thread is not settled
- **THEN** the result is `ok` and the detail of `same thread` names the thread

### Requirement: Smoke command
`cli.mjs smoke --board <url>` SHALL start a smoke run under a key no earlier run had, wait for it up to 15 minutes, print one line per check with its name, its outcome and its detail, and exit 0 only when the result is `ok`. When the wait runs out it SHALL print the run id and that the smoke run has not finished, cancel nothing, and exit 1. When the workflow is not installed or Workflows are switched off, it SHALL start nothing, print the remedy and exit 1.

#### Scenario: Failed check
- **WHEN** the smoke run ends with the check `store` failed
- **THEN** the command prints a line for `settings` and one for `store` with its detail, and exits 1

#### Scenario: Run repeated
- **WHEN** the command is run twice for one board
- **THEN** two runs start, each with its own key

#### Scenario: Wait runs out
- **WHEN** the run has not ended after 15 minutes
- **THEN** the command prints the run id, leaves the run alone and exits 1

#### Scenario: Not installed
- **WHEN** `project-conductor-smoke` is not installed
- **THEN** nothing is started and the output names the install command

## MODIFIED Requirements

### Requirement: Task run workflow
The tool `conductor` SHALL define the T3 workflow `project-conductor-task`, which runs one attempt of one ordinary task, planning item or plan item of a GitHub Project board, beside the tick workflow of `conductor-tick`. For an ordinary task the run claims the task, gives a task thread its plan turn, and switches that thread to the implement model with a fresh session. It then gives the same thread the apply turn, drives the pull request by "Care rounds" until it merges or closes, and ends. A planning item or a plan item is run as "Item run" says. No other thread than the task thread SHALL do the task's work, and none conducts the run. The payload SHALL be the board URL, the repository `owner/name`, the issue number, the attempt, the T3 project folder of the repository, and the ready stamp, which is required unless `resume` is set. An ordinary payload SHALL hold attempt 1. A restart payload SHALL hold, in place of the ready stamp, `resume` (`plan`, `implement` or `care`), `restart` (the restart comment id), `branch`, optionally `worktree` and `takeoversSeen` (comment ids), and a whole-number attempt of at least 2. `admittedBy` (the tick's run id) SHALL be optional in both. A run is started by the tick; a person starts a tick, not a task run. The workflow's `version` SHALL go up with every change of its steps.

#### Scenario: One task from claim to merge
- **WHEN** a tick starts a run for a Ready task of a board whose settings block names this server, and every turn returns `done`
- **THEN** the run claims the task, gives the plan turn, switches, gives the apply turn in the same thread, drives care until the merge and ends completed

#### Scenario: Resume without a restart comment id
- **WHEN** a payload has `resume` and no `restart`
- **THEN** the engine refuses it

#### Scenario: Payload without a ready stamp
- **WHEN** a payload has neither `ready` nor `resume`
- **THEN** the engine refuses it

### Requirement: Board registration
The run and the tick SHALL read their settings from the board readme's settings block (`board-onboarding`, "Settings block in the board readme"; what makes it invalid: conductor-rules, "Settings and board preflight: invalid settings block"). Its keys are `conductor`, `boardThread` (optional), `maxParallel`, `maxAttempts`, `reconcileMinutes`, `reviewRounds`, `model.plan`, `model.implement`, `model.review` and `model.switch`. The board names this server when the `conductor` value equals `server:<id>`, `<id>` being the trimmed contents of `<T3 home>/userdata/environment-id`, where `<T3 home>` is `T3CODE_HOME` or `~/.t3`. `boardThread`, when present, SHALL be one token without spaces; it names the thread that gets the board's notices. A board is held when its `conductor` value is exactly `held`: no run and no tick conducts it, and for every check that asks whether the board names this server it is a board of another server. Only `register-hook` accepts it beside a board that names this server. `reconcileMinutes` SHALL still be parsed and SHALL have no effect on a board that names a server. Nothing that registers a board, sets it up or decides who conducts it SHALL be stored on the server; the server keeps only its own records per run and per repository (`conductor-tick`, "Server records only").

#### Scenario: Board names another server
- **WHEN** the settings block reads `conductor: server:other` or a thread id
- **THEN** the run writes nothing and ends stopped with the reason

#### Scenario: Held board
- **WHEN** the settings block reads `conductor: held`
- **THEN** a tick reads nothing more of the board and writes nothing, and a run started for it writes nothing and ends stopped

#### Scenario: Held in another spelling
- **WHEN** the settings block reads `conductor: Held`
- **THEN** the board is not held: `register-hook` refuses it, and no run or tick conducts it

#### Scenario: Unknown key
- **WHEN** the settings block holds a key that is not known
- **THEN** it is a settings gap and the run writes nothing

#### Scenario: Board thread replaced
- **WHEN** `boardThread` is edited to another thread id
- **THEN** the next notice goes to the new thread

### Requirement: Model resolution
A model cell SHALL be split at the first `/` and the last `#` into instance, model id and effort. It SHALL be matched exactly against the server's provider snapshot `<T3 home>/caches/<instance>.json`: the model whose `slug` equals the model id, and the one select option whose values include the effort. An instance name with characters other than letters, digits, `_` and `-` SHALL be a gap. The option value `t3:default` SHALL never match an effort. A missing, bare, unmatched or unsupported cell SHALL be a gap that names the settings line and asks for `<provider>/<model>#<effort>`, and no model SHALL be substituted. A model's command character, used by the templates, SHALL be `/` for `claudeAgent`, `$` for `opencode` and `/` otherwise.

#### Scenario: Effort resolved
- **WHEN** the cell is `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high` and the snapshot lists that slug with option `variant` holding `high`
- **THEN** the selection is instance `opencode`, model `ollama-cloud/deepseek-v4.1-flash:1017`, option `variant` = `high`

#### Scenario: Unsupported effort
- **WHEN** the effort is `xhigh` and no select option of the model includes it
- **THEN** the role is a gap and its step does not run

### Requirement: Look before claiming
Before its first write, the run SHALL re-read the issue, its board item with the Status value's `updatedAt`, and the readme. It SHALL write nothing unless every check of conductor-rules' "Look before claiming" passes, the issue's repository has exactly one T3 project, a default branch and the agent's push permission, and also:
- the item is not archived;
- the item is not Outline;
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
- every claim field's value before the claim;
- the kind of item run, `planning` for Phase Planning and `close` for a plan item; none for an ordinary task, and facts without a kind are an ordinary task's.

#### Scenario: Untrusted edit
- **WHEN** the issue body was edited by an account that is neither the agent nor the repository's owner
- **THEN** the run makes no write and ends stopped, naming the editor

#### Scenario: Thread with the launch key exists
- **WHEN** the project already has a thread titled `o/r#7 attempt 1`
- **THEN** the run makes no write and ends stopped as taken

#### Scenario: Planning item
- **WHEN** the Ready item has Phase Planning and every other check passes
- **THEN** the run claims it like a task, on a `chore/` branch, and its facts hold the kind `planning`

#### Scenario: Outline
- **WHEN** the Ready item has Phase Outline
- **THEN** the run makes no write and ends stopped

#### Scenario: Switch model missing
- **WHEN** the settings block has no `model.switch`
- **THEN** the run makes no write and ends stopped with the gap, before any plan turn

### Requirement: Claim writes
The run SHALL make the claim writes of conductor-rules' "Claim order", in that order, as owned writes:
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

### Requirement: Release on cancel
When a run is cancelled, its cleanup SHALL first decide the cancel's purpose. The tick writes `{ purpose, nonce }` to the store entry `project-conductor/cancel/<run id>` and cancels with the reason `project-conductor <purpose> <nonce>`. The purpose counts only when the reason the engine hands the cleanup names the same purpose and nonce as the entry; any other cancel, with or without a left-over entry, has no purpose and is the owner's. By the purpose:
- `settled`, `restart` or `stopped`: no release and no write; the claim is kept and the ledger deleted.
- `released`: the release decision below.
- no purpose (the owner's own cancel): no release. The claim is kept, the cleanup writes the takeover record ("Takeover record") when the run holds a claim, and the ledger is deleted. The owner who cancels takes the task, and frees it by a board edit.

A restart run records no claim write as acquired, so its cancel never releases. The cleanup SHALL delete the cancel entry with the ledger, SHALL never enter a board's lock pool, and SHALL write the run's end to its run record ("Run record") before it deletes the ledger.

In the release decision, the cleanup SHALL release only a claim the ledger proves the run acquired: at least one claim field at its target with its intent recorded. With no such field, it SHALL write nothing and delete the ledger. A claim kept before the starting snapshot is stored (work on the branch, a thread, a field the snapshot does not explain) SHALL be kept with no board write, and the ledger SHALL be deleted.

Otherwise it SHALL release only when all of these hold:
- the board names this server and the facts' item;
- every claim field holds its target with its intent recorded, or its value before the claim;
- Run thread is empty, and no thread of the project is titled exactly with the launch key;
- there is no pull request from the facts' branch, and no closing pull request of the issue that is not cross-repository;
- a branch with a recorded intent has no commit beyond the default branch.

Before the first release write, it SHALL store this starting snapshot in the ledger. The release SHALL make the writes of conductor-rules' "Release order" in that order, each read back and limited to acquired fields, except that Status SHALL always be renewed: cleared, then set to Ready. A release guard SHALL check the board again before each write.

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
The message templates SHALL be files in `skills/project-conductor/templates/`: the instructions, the messages of a run, the briefs of the helper, switch and smoke turns (`smoke.md`, `smoke-again.md`), the question comment, the answer comment, the takeover comment and the restart comments, with `board-notice.md` covering every notice reason. The run SHALL send `care.md` for a care turn, `planning.md` and `close.md` as the first message of an item run, with `restart-planning.md` or `restart-close.md` as its restart paragraph, and the tick SHALL send `refresh.md`. The answer message SHALL hold the line `Answered on the Workflows page: yes` when the engine recorded an `answeredBySession` with the answer, and `Answered on the Workflows page: no` otherwise. Rendering SHALL fill every `{{name}}` the template names, or fail when one has no value. It SHALL replace all placeholders in one pass, so text from GitHub or a person is put in once and never scanned for placeholders. The restart comments SHALL have the form of conductor-rules' "Restart a task: write order" and "Restart a task: thread launch", which its "once per attempt", "resume" and "finish" read.

#### Scenario: Missing value
- **WHEN** a template names `{{head}}` and no value is given
- **THEN** rendering fails naming `head`

#### Scenario: Answer with braces
- **WHEN** the owner's answer is `use {{runId}} here`
- **THEN** the message holds that text unchanged

#### Scenario: Question text with a placeholder
- **WHEN** a thread's question holds `{{boardThread}}`
- **THEN** the question comment and the notice hold that text unchanged

#### Scenario: Answer without a session
- **WHEN** an ordinary question is answered with `t3 workflow signal`
- **THEN** the answer message holds `Answered on the Workflows page: no`

### Requirement: Install command
The tool's command line SHALL install the three workflows on a folder: `T3CODE_WORKFLOWS` or `<T3 home>/workflows` by default. The install writes:
- the entry file `project-conductor.mjs`, which registers `project-conductor-task`, `project-conductor-tick` and `project-conductor-smoke`;
- the modules and the templates under `project-conductor/`;
- a record of the installed files with their hashes.

`install --project <folder>` SHALL also write the store entry `project-conductor/keeper` (`{ folder }`), and SHALL verify the folder as a T3 project folder (it exists and `t3 thread list --project <folder>` succeeds) before writing it; a folder that fails the check SHALL refuse the install and name the remedy. A plain install without `--project` SHALL keep an existing verified `keeper`; with none, it SHALL verify the folder it runs in and write that folder only when the check passes, and otherwise write no `keeper` and print the remedy `install --project <folder>`. A later install with another `--project` SHALL replace the entry even when no installed file differs, and that replacement alone MAY run while a run is unfinished or a `claim/` entry exists, since it changes no file and no board: the install then writes nothing but `keeper`.

A second install SHALL remove the files a newer version dropped. The check SHALL report a missing, differing or extra file. The remove SHALL take away the entry, the folder and the record, SHALL keep the GitHub hooks and the webhook secret file, and SHALL say so.

The install and the remove SHALL refuse while a run of any of the three workflows is unfinished, or while the store holds any `project-conductor/claim/` or `project-conductor/cancel/` entry, except for the `keeper`-only replacement above.

`cli.mjs start --board <url> --issue <ref>` SHALL start a tick for that board with the issue as a hint, wait for it and print its result; it SHALL NOT start a task run itself. `cli.mjs smoke` is "Smoke command". The other commands are those of `conductor-tick`.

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

#### Scenario: Smoke run going on
- **WHEN** a run of `project-conductor-smoke` is unfinished
- **THEN** the install refuses

#### Scenario: Remove
- **WHEN** `remove` runs with no unfinished run
- **THEN** the three workflows are gone, the secret file is still there, and the output says the hooks and the secret were kept

### Requirement: Owner question on the issue
For a `question` result the run SHALL first run the guard, which holds on a foreign `blocked` like every guard: a question returned while the owner's label is set is kept and routed only after the label is gone. Once step 1 below is recorded, the route is a started handshake, and the hold SHALL NOT apply to its steps: a label that appears later does not stop the comments, the notice or the ask. The hold applies again to the guard before the answer turn. In this order, each write a guarded code step:
1. record the question in the ledger with its text and parked reason;
2. read the labels: with `blocked` present, or when the read fails, record the label as `foreign`;
3. post the question comment in exactly this form (`Question from the task thread.`, `Resume in phase: <phase>.` with the board's Run phase, which is `plan` in an item run, a third line that is `Label blocked was already set.` when step 2 recorded `foreign` and empty otherwise, `Parked: <reason>.` as the fourth line when parked, then the question) and read it back;
4. unless the label is `foreign` or the post failed: record the label as `adding` with the time, read the labels again, and add `blocked`, creating the label when the repository lacks it. A label found present in that read is `foreign`, and the comment is left as posted. A failed creation or add records the label as `none` and is named in the notice of step 5. After the add is read back the label is `own`. On a replay that finds `adding`, the run SHALL read the issue's label events: the label is `own` only when the agent added `blocked` after the recorded time and no other account added it since; otherwise, and when the events cannot be read, it is `foreign`;
5. send the board thread a notice;
6. ask. In an item run the comment and the ask SHALL hold the question's text uncut; the notice MAY shorten it. A failure of step 2, 3, 4 or 5 SHALL NOT fail the run: the run still asks.

After an answer it SHALL post `Answer from the task thread.` with the answer and decide on the label by these safeguards: it removes `blocked` only when the label is `own`, the question comment was posted, the agent's newest `Run stopped by the conductor.` or `Question from the task thread.` comment is this question without the already-set line, and the issue's label events, read directly before the removal, show no account other than the agent adding or removing `blocked` since the run's add. A failed read of the comments, the labels or the events, a failed post, or any doubt SHALL leave the label; the run's journal and the status SHALL say that the label was not touched. The run SHALL then record the label as `released`, whatever it decided, so a label that stays counts as foreign from then on and the guard before the answer turn holds on it. A parked question SHALL be resumed by any answer, as conductor-tick's "Answers to a parked question" says.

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

#### Scenario: Long closing entry
- **WHEN** a close run returns a `Close question:` of 8,000 characters
- **THEN** the issue comment and the ask hold the whole text, and the comment names `Resume in phase: plan.`

### Requirement: Restart run
A run whose payload holds `resume` (`plan`, `implement` or `care`) and `restart` (the restart comment id) SHALL be a restart run of attempt `n`. The payload SHALL be one of two validated variants: an ordinary start, with `ready` and attempt exactly 1, or a restart, with both fields, no `ready` and a whole-number attempt of at least 2. Any other mix SHALL be refused by the schema.

Before any turn or write, inside the board's pool, the run SHALL prove the restart from fresh reads, and otherwise end stopped with `before-claim` and no write:
- the board names this server and the item is an ordinary task, a planning item or a plan item; for the last two `resume` is `plan`, and any other value refuses the proof with "an item run resumes only in plan, not <phase>";
- the issue passes conductor-rules' "Trusted issues only" at its current revision, checked as look checks it; an untrusted author or editor, or an incomplete edit history, refuses the proof;
- the issue holds the agent's restart comment with that id for attempt `n`, no completion comment for it and no takeover record for attempt `n` other than those the payload lists in `takeoversSeen`;
- Attempt on the board is `n` and at most `maxAttempts`, the agent is assigned and Status is "In progress";
- `resume` equals the board's Run phase;
- the run's key is the restart key of that comment, and no other unfinished run has this launch key;
- the payload's branch is the claimed branch;
- the project folder's `origin` names the repository, and the payload's worktree, when it names one, is a worktree of that project on that branch; with none, the thread is launched as an ordinary claim launch on the branch, as restart step 11 says;
- a slot is free, counted without this run and its item ("Admission inside the board's lock");
- the model of the resume phase resolves, as conductor-rules' model rule for a restart says: the plan model for `plan`, the implement model for `implement` or `care`; the switch and implement models of a plan restart are resolved when the switch needs them;
- the launch-only checks of conductor-rules' "Restart a task: preconditions", "resume preconditions", "branch" and "resume change folder", made again as written there on fresh reads directly before the launch: the worktree, when one is named, is outside the main checkout and clean; for `implement` or `care` it is at the branch's remote head and the pull request and change folder conditions hold; for `plan` it may hold local commits, and the plan rule for a missing remote ref applies;
- no account other than the agent added or removed `blocked` after the restart comment was posted, by the issue's label events; with such an event, or unreadable events, the run stores `restartLabel: foreign` in its ledger, which is never changed to `held`, and does not treat the label as the restart's. This is no refusal of the proof: the run then holds like every guard, outside the pool and only while `blocked` is on the issue, and goes on once it is gone.

The first agent step SHALL follow a proof with no hold, pause or server restart in between: after any of these the run SHALL make the whole proof again inside the pool, and launch only when it passes.

While `restartLabel` is `held`, every guard of the run up to step 14 SHALL read the label events as the proof does: a change by another account stores `foreign`, and the guard then holds while `blocked` is on the issue, before any of steps 12 to 14 is written.

It SHALL skip look and the claim writes, store the facts it read and, unless it stored `foreign`, `restartLabel: held` in its ledger, and record every claim transition the proof found on the board (the five claim fields, Run phase `implement` for `resume: implement`, and Run phase `care` for `resume: care`) as `established`: the guard's snapshot, its claimed-branch fallback and its merged route treat an established transition as done, while the release on cancel counts none of them as acquired. With `resume: plan` it SHALL give the start instruction with conductor-rules' "Start instruction: restarted attempt" paragraph and go on as an ordinary run; for a planning item or a plan item it SHALL give that kind's instruction with its restart paragraph and go on as an item run. With `resume: implement` or `care` it SHALL give the apply instruction for the change folder at the remote head on a new thread launched on the implement model, which the thread handles by task-run-thread's "Restarted attempt: apply instruction" and "Restarted attempt: clean worktree" as a workflow run. A live thread already titled with the launch key SHALL end the run stopped as taken.

When the first turn returns a thread whose title is the launch key and whose branch is the claimed branch, the run SHALL finish the restart before it routes the result, whatever the result is: write "Run thread" (step 12), post the completion comment (step 13), and decide on `blocked` by "lock kept for a question" and the label events (step 14, as conductor-tick's "Restart" says: a conductor stop comment newer than the restart comment, a label event of another account after it, or unreadable events keep the label), each guarded. A restart run with `resume: care` SHALL expect Run phase `care` in its guards and in the checks of its implement `done`, SHALL NOT write Run phase, and goes on to the care rounds. It SHALL record in the ledger that the label was removed or kept, and only then clear `restartLabel`. For a restart run this replaces "a `stopped` plan turn also leaves Run thread unwritten": a `stopped` or invalid first result still finishes the restart, and the run then ends stopped. A first-turn `question` is routed after step 14, so its label is the question's. When the first turn fails with no thread, or the thread check fails, nothing of steps 12 to 14 is written, `blocked` stays, and the run ends stopped.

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
- **THEN** its checks expect Run phase `care`, no switch and no Run phase write is made, and the run starts its care rounds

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

#### Scenario: Restarted planning item
- **WHEN** a restart run with `resume: plan` starts for a planning item as attempt 2
- **THEN** its first message is the planning instruction with the restart paragraph, on the plan model, and no switch follows

#### Scenario: Restarted item run closes its issue in its first turn
- **WHEN** the first turn of a restarted planning item closes the issue and returns `done`
- **THEN** "Run thread" and the completion comment are written, the restart's `blocked` is removed, and the run ends completed

#### Scenario: Item run in implement
- **WHEN** a restart run for a plan item is started while Run phase is `implement`
- **THEN** it gives no turn, writes nothing and names "an item run resumes only in plan, not implement"
