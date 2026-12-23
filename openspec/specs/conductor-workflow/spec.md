# conductor-workflow Specification

## Purpose

The short T3 workflows that do the deterministic steps of a board task as tested code: the start run claims a Ready item and opens its visible thread, and the switch run checks the pushed plan and moves that same thread to the implement model. The task's own agent does the work in its thread, and no run waits for it. The spec also covers the run keys, the message templates, the settings that name the server, the install and the smoke run.

## Requirements

### Requirement: Run key
A start run SHALL be started with the key `<owner>/<repo>#<issue> attempt 1 ready <stamp>`. `<owner>/<repo>` SHALL be the repository's `nameWithOwner` as GitHub returns it, and `<stamp>` the `updatedAt` of the item's Status value read Ready. When every run under that key has ended and none of them was cancelled, the next start SHALL use `<key> try <k>`, the plain key counting as try 1. The run's subject SHALL be the issue's URL, its tag the board's canonical URL (built from the parsed owner kind, the lowercased login and the plain project number), and its title the launch key `<owner>/<repo>#<issue> attempt <n>`. The task thread's title SHALL be the launch key. A switch run SHALL carry the same tag and subject.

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
- **WHEN** the owner gives the same restart command twice
- **THEN** each is a hand tick; no start run is started for a restart

### Requirement: Board registration
The start run, the switch run and the tick SHALL read their settings from the board readme's settings block (`board-onboarding`, "Settings block in the board readme"; what makes it invalid: conductor-rules, "Settings and board preflight: invalid settings block"). Its keys are `conductor`, `boardThread` (optional), `maxParallel`, `maxAttempts`, `reconcileMinutes`, `nudgeMinutes` (optional), `reviewRounds`, `model.plan`, `model.implement`, `model.review`, `model.switch`, `skill.Planning`, `skill.Outline` and `skill.Close`. The three `skill.` keys are optional (conductor-rules, "The skill of an item run"). `maxAttempts` is accepted and ignored, and `model.switch` is optional ("Helper model"). The board names this server when the `conductor` value equals `server:<id>`, `<id>` being the trimmed contents of `<T3 home>/userdata/environment-id`, where `<T3 home>` is `T3CODE_HOME` or `~/.t3`. `boardThread`, when present, SHALL be one token without spaces; it names the thread that gets the board's notices. A board is held when its `conductor` value is exactly `held`: no run and no tick conducts it, and for every check that asks whether the board names this server it is a board of another server. Only `register-hook` accepts it beside a board that names this server. `reconcileMinutes` SHALL set the gap between a board's full passes on timer ticks (`conductor-tick`, "Timer pace by reconcileMinutes"); webhook and hand ticks ignore it. `nudgeMinutes` SHALL set how long a thread that has something to do is left idle before it gets a message (`conductor-tick`, "Thread table: once per state"). Nothing that registers a board, sets it up or decides who conducts it SHALL be stored on the server; the server keeps only its own records (`conductor-tick`, "Server records only").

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
- Status is Ready with the key's ready stamp;
- the project folder's `origin` names `github.com/<repo>`;
- the plan and implement models resolve;
- the claimed branch exists neither locally nor in a worktree of the project ("Open a task thread");
- no thread of the project is titled exactly with the launch key;
- the item is not held by conductor-rules' "The skill of an item run".

The `origin` comparison SHALL ignore case. A failed read or search SHALL count as not passing.

On success, the run SHALL use these claim facts for its writes:
- the item and issue ids;
- the canonical repository name;
- the agent and the default branch;
- the branch name;
- the issue revision;
- every claim field's value before the claim;
- the kind of item run by conductor-rules' "Run kind table", `planning` for Phase Planning, `outline` for Phase Outline and `close` for Phase Close; none for an ordinary task, and facts without a kind are an ordinary task's;
- for an item run, the skill the settings read in this look name for its Phase, which the first instruction starts.

#### Scenario: Untrusted edit
- **WHEN** the issue body was edited by an account that is neither the agent nor the repository's owner
- **THEN** the run makes no write and ends stopped, naming the editor

#### Scenario: Thread with the launch key exists
- **WHEN** the project already has a thread titled `o/r#7 attempt 1`
- **THEN** the run makes no write and ends stopped as taken

#### Scenario: Planning item
- **WHEN** the Ready item has Phase Planning, the settings name its skill, and every other check passes
- **THEN** the run claims it like a task, on a `chore/` branch, and its facts hold the kind `planning` and that skill

#### Scenario: Outline
- **WHEN** the Ready item has Phase Outline, the settings name its skill, and every other check passes
- **THEN** the run claims it like a task, on a `chore/` branch, and its facts hold the kind `outline` and that skill

#### Scenario: Switch model missing
- **WHEN** the settings block has no `model.switch` and every other check passes
- **THEN** the run claims the item

#### Scenario: Implement model missing
- **WHEN** the settings block has no `model.implement`
- **THEN** the run makes no write and ends stopped with the gap, before any thread is opened

#### Scenario: Item without a run line
- **WHEN** the Ready item has Phase Planning, its body has no run line, the settings hold `skill.Planning`, and every other check passes
- **THEN** the run claims the item

#### Scenario: Item run without a skill
- **WHEN** the Ready item has Phase Planning and the settings have no `skill.Planning`
- **THEN** the run makes no write and ends stopped, naming the missing settings line

#### Scenario: Plan marker without the Phase
- **WHEN** the Ready item's first line is a plan marker and its Phase is Feature
- **THEN** the run makes no write and ends stopped, naming the Phase to set

### Requirement: Claim writes
The run SHALL make the claim writes of conductor-rules' "Claim order", in that order, in the same step as its look:
1. assign the agent;
2. set Attempt `1`;
3. set Status "In progress";
4. set Run phase `plan`;
5. create the facts' branch from the default branch and link it.

Before each write a fresh read SHALL show the issue open and at the facts' revision, the board naming this server, and every claim field at the value the earlier writes left. After each write it SHALL be read back. A mismatch or a failure SHALL stop the run with no further write. The run SHALL keep no record of its claim: a claim that broke off is healed by conductor-rules' "Half-made claims".

The run SHALL then open the thread ("Open a task thread") and write Run thread, from empty to the thread's id, after the same fresh read, and read it back.

#### Scenario: Body edited after look
- **WHEN** the issue body changes between look and the first claim write
- **THEN** no write is made and the run ends stopped

#### Scenario: Owner changes the Status during the claim
- **WHEN** the owner moves the item to Backlog after the run set "In progress"
- **THEN** the run writes nothing more and ends stopped

#### Scenario: Run dies during its claim
- **WHEN** the server stops after the run assigned the agent, set Attempt and set "In progress", and no thread exists
- **THEN** the run ends stopped when it goes on, and the next tick's Repair releases the claim

#### Scenario: Plan thread on another branch
- **WHEN** the opened thread reports a branch other than the facts' branch
- **THEN** Run thread is not written, the run ends stopped and a notice names the thread

#### Scenario: Run thread set by someone else during planning
- **WHEN** Run thread holds another value when the run is about to write it
- **THEN** it is not overwritten and the run ends stopped

### Requirement: Journal holds no secret
Step results, store entries and a run's result SHALL hold only the values the run needs: ids, names, numbers, states, briefs and short reasons. A thrown error SHALL carry at most 300 characters of a command's error output, with URLs that carry credentials, token-shaped strings and `Authorization` lines redacted. No step SHALL read, pass or store a token. The `origin` URL SHALL never leave its step.

#### Scenario: Remote with credentials
- **WHEN** the project's `origin` is `https://user:secret@github.com/o/r.git`
- **THEN** the check compares host and path, and the URL appears in no journaled value

### Requirement: Install command
The tool's command line SHALL install the four workflows on a folder: `T3CODE_WORKFLOWS` or `<T3 home>/workflows` by default. The install writes:
- the entry file `project-conductor.mjs`, which registers `project-conductor-task`, `project-conductor-switch`, `project-conductor-tick` and `project-conductor-smoke`;
- the modules and the templates under `project-conductor/`;
- a record of the installed files with their hashes.

`install --project <folder>` SHALL also write the store entry `project-conductor/keeper` (`{ folder }`), and SHALL verify the folder as a T3 project folder (it exists and `t3 thread list --project <folder>` succeeds) before writing it; a folder that fails the check SHALL refuse the install and name the remedy. A plain install without `--project` SHALL keep an existing verified `keeper`; with none, it SHALL verify the folder it runs in and write that folder only when the check passes, and otherwise write no `keeper` and print the remedy `install --project <folder>`. A later install with another `--project` SHALL replace the entry even when no installed file differs, and that replacement alone MAY run while a run is unfinished, since it changes no file and no board: the install then writes nothing but `keeper`.

A second install SHALL remove the files a newer version dropped. The check SHALL report a missing, differing or extra file. The remove SHALL take away the entry, the folder and the record, SHALL delete the conductor's store entries (`conductor-tick`, "Server records only"), SHALL keep the GitHub hooks and the webhook secret file, and SHALL say so.

The install and the remove SHALL refuse while a run of any of the four workflows is unfinished, paused ones and those of an earlier version included, and name it, except for the `keeper`-only replacement above.

`cli.mjs start --board <url> --issue <ref>` SHALL start a tick for that board with the issue as a hint, wait for it and print its result; it SHALL NOT start a start run itself. `cli.mjs smoke` is "Smoke command". The other commands are those of `conductor-tick`.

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

#### Scenario: Paused run of the earlier version
- **WHEN** a paused run of the earlier `project-conductor-task` exists
- **THEN** the install refuses and names the run

#### Scenario: Cleanup still pending
- **WHEN** the store holds `claim/`, `run/`, `restart/` or `cancel/` entries of the earlier version and no run is unfinished
- **THEN** the install goes on, and nothing reads those entries

#### Scenario: Tick running
- **WHEN** a run of `project-conductor-tick` is unfinished
- **THEN** the install refuses

#### Scenario: Smoke run going on
- **WHEN** a run of `project-conductor-smoke` is unfinished
- **THEN** the install refuses

#### Scenario: Remove
- **WHEN** `remove` runs with no unfinished run
- **THEN** the four workflows and the store entries are gone, the secret file is still there, and the output says the hooks and the secret were kept

### Requirement: Admission inside the board's lock
A start run SHALL run inside the pool `project-conductor/board/<canonical board URL>` with limit 1, the tick's lock, from its look to the write of "Run thread". Its look SHALL count the slots in use as conductor-tick's "Parallel limit and Start" says, from fresh reads. With no free slot the run SHALL end `skipped` with "no free slot" and no write. The switch run SHALL take the lock only for "Switch run: the switch", never while it waits for the thread.

#### Scenario: Raw start with no free slot
- **WHEN** a run is started with `t3 workflow start` while `maxParallel` items are "In progress"
- **THEN** it ends `skipped` and writes nothing

#### Scenario: Run started by a tick claims after the tick
- **WHEN** a tick starts two runs with `maxParallel` 2 and still holds the lock
- **THEN** each run claims only after the tick has left the lock, and both are admitted

#### Scenario: Paused run resumed past the limit
- **WHEN** a start run goes on after a server restart, before its claim, and another task took the last slot
- **THEN** it ends `skipped` with "no free slot"

#### Scenario: Switch run waits
- **WHEN** a switch run waits for its thread and a tick of the board runs
- **THEN** the tick is not held up

### Requirement: Covered head
A head SHALL be covered when a `Head review:` line of the pull request body names it, or when it is reached from such a head only by clean merges of the base. A clean merge SHALL be a commit with two parents whose second parent is an ancestor of the base tip and whose tree equals the tree `git merge-tree --write-tree` gives for the two parents without a conflict. The walk SHALL follow first parents and end after 50 commits as not covered. A merge that resolved a conflict and any other commit SHALL end it as not covered. A body with a `Head review stopped` line without `, cleared` SHALL never be covered. The commits SHALL be fetched into private refs of the run that the same step deletes; a failed git command other than a conflict answer SHALL fail the step.

#### Scenario: Branch update
- **WHEN** the body names head A and the current head is GitHub's merge of the base into A
- **THEN** the head is covered and no review is asked for

#### Scenario: Conflict resolved by hand
- **WHEN** the current head merges the base into A with a conflict resolved in the merge commit
- **THEN** the head is not covered

#### Scenario: Merge with an extra change
- **WHEN** the current head merges the base into A without a conflict and its tree differs from the merge-tree result
- **THEN** the head is not covered

#### Scenario: Merge of another branch
- **WHEN** the second parent is not an ancestor of the base tip
- **THEN** the head is not covered

#### Scenario: Uncleared stop
- **WHEN** the body names the head and holds a `Head review stopped` line without `, cleared`
- **THEN** the head is not covered

### Requirement: Smoke run
The tool `conductor` SHALL define the T3 workflow `project-conductor-smoke`, with no trigger, that proves on this server the platform parts the conductor needs, before a board is made active. Its payload SHALL be the board URL. It SHALL run for a board with any `conductor` value, `held` included, and SHALL write nothing to GitHub. It SHALL make these checks in this order and stop at the first that fails:
1. `settings`: the board's settings block is read, the board's fields have no gap of the whole board by the preflight's field check (`conductor-rules`, "Settings and board preflight": Status with "Ready" and "In progress", "Run phase" with plan, implement and care, "Attempt" and "Run thread"), `model.plan` and `model.implement` resolve, and the keeper folder is verified;
2. `store`: the store entry `project-conductor/smoke/<run id>` is written, read back with the same value and deleted;
3. `turn`: one agent turn in a new thread on the helper model ("Helper model") in the keeper folder, with a limit of 5 minutes, is given a random word and returns it as its result;
4. `same thread`: a second agent turn in that same thread, with the same limit, is asked for the word of its first message, which its own brief does not hold, returns it, and settles the thread.

Code SHALL compare the words; the model's own statement of success SHALL NOT count. A failed turn, a timeout or an invalid result SHALL be a failed check, never a paused run. The result SHALL be `{ ok, checks: [{ name, ok, detail }] }`, with `ok` true only when all four checks passed, and SHALL hold the checks that ran. A thread that is not settled afterwards SHALL be named in the detail of `same thread` and SHALL NOT fail it.

#### Scenario: All checks pass
- **WHEN** a smoke run starts for a held board with resolving models and a verified keeper folder, and both turns return the word
- **THEN** the result is `ok` with four passed checks, the store holds no `project-conductor/smoke/` entry, and nothing was written on GitHub

#### Scenario: Switch model does not resolve
- **WHEN** the board's `model.switch` names a model the server does not offer and `model.implement` resolves
- **THEN** the check `settings` passes with a note, and the turns run on `model.implement`

#### Scenario: Implement model does not resolve
- **WHEN** the board's `model.implement` names a model the server does not offer
- **THEN** the check `settings` fails with that gap and no agent turn starts

#### Scenario: Board without a run field
- **WHEN** the board's Status field has no option "Ready" and the board has no field "Attempt"
- **THEN** the check `settings` fails, its detail holds the preflight's gap message for each, and no agent turn starts

#### Scenario: Board without a Phase field
- **WHEN** the board has every run field and option and no field "Phase"
- **THEN** the check `settings` passes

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

### Requirement: Start run workflow
The tool `conductor` SHALL define the T3 workflow `project-conductor-task`, the start run, beside the switch run of "Switch run" and the tick of `conductor-tick`. One start run claims one Ready item of a GitHub Project board, opens a visible T3 thread for it as "Open a task thread" says, writes "Run thread" and ends. The thread does the task's work; the run SHALL NOT wait for it, for a person, for checks or for a merge. The whole run SHALL hold the board's lock ("Admission inside the board's lock").

The payload SHALL be the board URL, the repository `owner/name`, the issue number, the T3 project folder of the repository and the ready stamp. A run is started by the tick; a person starts a tick, not a start run. Every step SHALL return a failure as a value: the run then ends stopped with the reason and is never left paused. The workflow's `version` SHALL go up with every change of its steps.

#### Scenario: One task from Ready to a working thread
- **WHEN** a tick starts a run for a Ready task of a board whose settings block names this server
- **THEN** the run claims the task, opens a thread on the plan model with the start instruction, writes "Run thread" and ends completed while the thread works

#### Scenario: Step fails
- **WHEN** a GitHub write of the claim fails
- **THEN** the run ends stopped with the reason and no run stays paused

#### Scenario: Payload without a ready stamp
- **WHEN** a payload has no `ready`
- **THEN** the engine refuses it

### Requirement: Open a task thread
A task's thread SHALL be a normal T3 thread, visible in the thread list, opened by one function that the start run and the restart share:
1. The active threads of the repository's T3 project are searched for one titled exactly with the launch key `<owner>/<repo>#<n> attempt <n>`. One match that is live and on the claimed branch is used and nothing is opened. A match on another branch, several matches, or a failed search refuse.
2. It refuses when the claimed branch exists locally or a worktree has it checked out, naming the worktree. The start run SHALL make this check in its look too, before the first claim write.
3. The thread is started with `t3 thread start`: the provider, model and options of the role's resolved cell, a new worktree on the claimed branch, the launch key as title, and the rendered instruction as first message.
4. The thread is read back. A title or a branch that differs refuses, naming the thread.

A refusal SHALL open no second thread. It SHALL be one board thread notice per item and reason.

#### Scenario: Step repeated after a crash
- **WHEN** the step that opened the thread runs again because the server stopped before its result was kept
- **THEN** the search finds the thread by its title and no second one is opened

#### Scenario: Branch left on this machine
- **WHEN** a Ready task's branch exists locally or in a worktree
- **THEN** the start run writes no claim, and one notice names the branch and the worktree

#### Scenario: Thread is visible
- **WHEN** a thread was opened for a task
- **THEN** `t3 thread list` of its project shows it under the launch key, and the owner's messages in it reach the agent

### Requirement: Switch run
The tool SHALL define the T3 workflow `project-conductor-switch`, which moves an ordinary task from planning to implementing in its own thread. Its payload SHALL be the board URL, the repository, the issue number, the attempt and the head commit of the pushed plan. The thread's agent starts it with the command of its start instruction, or the tick does (`conductor-tick`, "Thread table"). The agent's key SHALL be `<launch key> switch <head>`, so a request made twice is one run; the tick SHALL use the same key, with ` try <k>` from the second try on, and SHALL start no try while a switch run of that launch key is unfinished. An ended try, whatever its outcome, SHALL NOT keep the tick from the next one: a head whose plan fails the check is no `switch` row, and the message and the notice of a failed switch are sent once per head.

The run SHALL wait until the thread is idle: no active turn, no pending request and no background work. It SHALL look at most every 30 seconds for at most 20 minutes and then end, leaving the switch to the tick. An agent's request is made during its turn, so this wait is normal.

#### Scenario: Agent requests the switch
- **WHEN** the agent pushed its plan, ran the command and ended its turn
- **THEN** the switch is made within a minute of the thread becoming idle

#### Scenario: Owner writes in between
- **WHEN** the owner's message starts a new turn before the switch
- **THEN** the run waits for that turn to end

#### Scenario: Thread stays busy
- **WHEN** the thread is not idle for 20 minutes
- **THEN** the run ends with nothing written, and a later tick starts the switch once the thread is idle

#### Scenario: Requested twice
- **WHEN** the agent runs the command twice for one head
- **THEN** one run exists

### Requirement: Switch run: the switch
Once the thread is idle, the run SHALL do the following in one step inside the board's lock:
1. Read again that the board names this server, the issue is open, "In progress" and assigned to the agent, "Attempt" is the payload's attempt, and "Run thread" names the task's own thread. Else end with the reason. An item's own thread is a live, visible thread in the T3 project of the repository, on the item's claimed branch when it has one, whose title is not the launch key of another item or attempt; the owner may have renamed it.
2. End as already switched when "Run phase" is `implement` or `care`.
3. When the thread already holds an apply instruction of this launch key, write "Run phase" `implement` and end. An apply instruction is a user message whose first line starts with the apply command and names a change "within task-run", and which has the lines `Phase: implement` and `Launch key: <this key>`; the newest 100 messages are read.
4. Check the plan: the remote head of the branch is the payload's head; the branch adds exactly one folder under `openspec/changes/`; the folder holds `tasks.md`, and `plan.md` when its `.openspec.yaml` names the schema `superspec`.
5. End when the thread is no longer idle.
6. Resolve `model.implement`, set it with `t3 thread configure` and read the provider and the model back.
7. Read the thread once more, and end when it is no longer idle or no longer the task's thread by step 1: T3 delivers a message to a thread with a pending question as its answer.
8. Send the apply instruction with `t3 thread send`, then write "Run phase" `implement` and read it back.

A run that dies between the two effects of step 8 may cause a second apply instruction when the first is no longer among the messages read; a thread that already implements ignores it (`task-run-thread`).

A failed plan check SHALL send its reason to the thread, once per head, and change nothing else. A model that does not resolve or does not read back SHALL be one board thread notice per head and reason; "Run phase" stays `plan` and no apply instruction is sent. A planning, outline or plan item SHALL never be switched.

#### Scenario: Plan complete
- **WHEN** the plan check passes and the implement model reads back
- **THEN** the same thread gets the apply instruction on the implement model, and "Run phase" is `implement`

#### Scenario: Two change folders
- **WHEN** the branch adds two folders under `openspec/changes/`
- **THEN** the thread gets one message that names both, its model stays the plan model and "Run phase" stays `plan`

#### Scenario: Plan file missing
- **WHEN** the change folder uses the schema `superspec` and has no `plan.md`
- **THEN** the thread is told so once for this head, and no apply instruction is sent

#### Scenario: Implement model does not resolve
- **WHEN** `model.implement` names a model the server does not offer
- **THEN** the board thread gets one notice, and the thread stays on the plan model

#### Scenario: Thread of an earlier attempt
- **WHEN** "Attempt" is 2 and "Run thread" still names the thread of attempt 1
- **THEN** no model is set and no instruction is sent

#### Scenario: Thread renamed by the owner
- **WHEN** the owner gave the task's thread another title, and it is on the claimed branch
- **THEN** the switch is made

#### Scenario: Owner quotes the instruction
- **WHEN** an owner's message quotes the lines of an apply instruction below a sentence of their own
- **THEN** it does not count as the instruction, and the switch is made

#### Scenario: Question asked while the model is set
- **WHEN** the thread has a pending request after `t3 thread configure`
- **THEN** no apply instruction is sent, "Run phase" stays `plan`, and a later tick tries again

#### Scenario: Run died after the apply instruction
- **WHEN** a try sent the apply instruction and ended before it wrote "Run phase", and the next try runs
- **THEN** "Run phase" is written and no second apply instruction is sent

### Requirement: Run order is a replayable generator
The order of the start run, the switch run and the tick SHALL be a generator of operations that depends only on its input and the results of earlier operations. One adapter SHALL map each operation to the engine's primitive. All I/O, clock reads, workflow store access and template reads SHALL happen inside code steps. Every primitive's name SHALL be unique in the run, and each repeat of a wait or a read SHALL carry its own number.

#### Scenario: Replay walks the same path
- **WHEN** the generator is driven twice with the same input and the same results
- **THEN** it yields the same operations with the same names both times

#### Scenario: Unit tests start no outside program
- **WHEN** the tests drive the generators with a fake driver, a fake GitHub caller and a fake `t3` caller
- **THEN** no outside program is started

### Requirement: Helper model
The short helper turns of the tick (`conductor-tick`, "Project of a repository" and "Threads are settled by a helper turn") and the turns of the smoke run SHALL run on `model.switch` when the board sets it and it resolves, and on `model.implement` otherwise. A `model.switch` that is set and does not resolve SHALL be reported as a note and SHALL prevent nothing.

#### Scenario: No switch model
- **WHEN** the settings block has no `model.switch`
- **THEN** the board has no gap for it, and a helper turn runs on `model.implement`

#### Scenario: Switch model does not resolve
- **WHEN** `model.switch` names a model the server does not offer and `model.implement` resolves
- **THEN** the status holds a note, tasks are started and helper turns run on `model.implement`

### Requirement: Review cell travels unresolved
The start, the planning, the close and the apply instruction SHALL carry the `model.review` cell and `reviewRounds` as the settings block holds them when the message is rendered, or `none` for a missing cell. The conductor SHALL never resolve the review model. A cell that changes while a thread plans SHALL reach it with the apply instruction.

#### Scenario: Review cell copied
- **WHEN** the settings block has `model.review: opencode/openai/gpt-6.3-astra#high`
- **THEN** the apply instruction has `Review model: opencode/openai/gpt-6.3-astra#high` and its first line ends with ` Use opencode/openai/gpt-6.3-astra#high for review.`

#### Scenario: Cell changed during planning
- **WHEN** the owner edits `model.review` while a thread plans
- **THEN** no message is sent for it, and the apply instruction holds the new cell

### Requirement: Message templates render in one pass
The message templates SHALL be files in the `project-conductor` skill's `templates/`: the three instructions (start, item, apply) with their restart paragraphs, as conductor-rules' "Run kind table" pairs them; the "continue" message; the message of a failed plan check; the briefs of the helper and smoke turns; the restart comment; and `board-notice.md`, which covers every notice reason. Rendering SHALL fill every `{{name}}` the template names, or fail when one has no value. It SHALL replace all placeholders in one pass, so text from GitHub or a person is put in once and never scanned for placeholders.

The "continue" and plan-check messages SHALL say in their first line that they come from the conductor, and the apply instruction, whose first line is its command, directly below that line; each SHALL say there that it answers no question. The "continue" message SHALL name the launch key and what the thread should look at, and SHALL say to change nothing when the owner told the thread to stop or took the task over.

#### Scenario: Missing value
- **WHEN** a template names `{{head}}` and no value is given
- **THEN** rendering fails naming `head`

#### Scenario: Text with a placeholder
- **WHEN** a check's name or an issue title holds `{{boardThread}}`
- **THEN** the message holds that text unchanged

#### Scenario: Continue message
- **WHEN** the tick continues a thread for a failed required check
- **THEN** the message names the check and says to change nothing when the owner told the thread to stop
