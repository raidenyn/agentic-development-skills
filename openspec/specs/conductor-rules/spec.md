# conductor-rules Specification

## Purpose

The rules the workflow conductor applies to a board that names its server: the preflight reads before every step, when a half-made claim is repaired, a dead or stuck thread is restarted, merged work is settled and a Ready task is started, how the implement model is chosen, and what a restart by the owner does. `conductor-tick` states when these steps run.

## Requirements

### Requirement: Settings and board preflight
Before the steps, every tick SHALL read, for each board that names this server:
- the board's fields;
- the settings block from the board readme;
- for each repository of the board, its default branch and the agent's permission.

Field and option names MUST match exactly, case included: Status with "Ready" and "In progress", "Run phase" with plan, implement and care, "Attempt" and "Run thread". A board that lacks one of these has a gap of the whole board.

The single-select field "Phase" is not required. When the board has it, its value chooses how an item is handled ("Ready rule", "Items that are not tasks", "Claim order"); a board without it reads as an empty Phase for every item and has no gap for it.

In this capability "the report" is what the run that did the step returns, which `cli.mjs status` shows for the board, and for a restart the output of `cli.mjs restart`.

#### Scenario: Board without a Ready option
- **WHEN** the board's Status field has no option named exactly "Ready"
- **THEN** no issue is claimed, no thread is started, and the report names the missing option

#### Scenario: Board without a Phase field
- **WHEN** the board has every run field and option but no field "Phase"
- **THEN** the preflight reports no gap, and every item is judged as one with an empty Phase

### Requirement: Settings and board preflight: invalid settings block
The block is defined in `conductor-workflow`'s "Board registration" and `board-onboarding`'s "Settings block in the board readme". The block is invalid when any of these holds:
- a key is unknown;
- a key is repeated;
- a number is not a positive integer;
- `reconcileMinutes` is outside 1 to 1440;
- `boardThread` is present and is not one token without spaces;
- `conductor` is missing;
- the fenced block is missing;
- the marker appears twice.

The parser MUST still yield `conductor` when that key appears exactly once in a block with other gaps, so that the check that the board names this server, Repair and Settle can run.

#### Scenario: Conductor key in a block with gaps
- **WHEN** a block holds `conductor` exactly once and repeats another key
- **THEN** the parser still yields `conductor`

### Requirement: Settings and board preflight: gaps
When a field or the block is missing or invalid, Start and every restart MUST write nothing, and the status MUST name the gap with the owner's step. A missing number MUST take its default.

#### Scenario: Repeated key in the block
- **WHEN** the readme block holds `maxParallel` twice
- **THEN** Start and every restart write nothing, and the status names the block as invalid

### Requirement: Stop label exists
The conductor SHALL create the label `blocked` in a repository of the board the first time a stop in that repository needs it. When the label cannot be created, that stop MUST be reported instead of written.

#### Scenario: Label missing
- **WHEN** a Repair stop is needed in a repository that has no label `blocked`
- **THEN** the label is created before the stop is written

### Requirement: Models are resolved, never substituted
The conductor SHALL resolve only the roles a step uses: those "Models and branch types a start needs" of `conductor-tick` names for a start, and for a restart that may launch a thread the model of its resume phase.
- A model line MUST be `<providerInstanceId>/<model id>#<effort>`, split at the first `/` and at the last `#`. All three parts MUST be non-empty.
- It MUST match one model of that provider exactly in the server's provider snapshot, as `conductor-workflow`'s "Model resolution" says.

A bare name, no match, or an effort that no option of that model offers MUST stop that step and be reported; for a restart in a tick it MUST stop only that item. A model MUST NOT be substituted.

#### Scenario: Provider-qualified implement model
- **WHEN** `model.implement` is `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high`
- **THEN** the switch uses instance `opencode`, model `ollama-cloud/deepseek-v4.1-flash:1017`, and the option whose values include `high`

#### Scenario: Bare model name
- **WHEN** `model.plan` is `Opus-5.5`
- **THEN** no thread is started, and the report names the line and asks for `<provider>/<model>#<effort>`

### Requirement: Board read
Every tick SHALL read the board with a fixed set of GitHub calls:
- one query for the project's node id;
- every page of one paginated item query, which also returns the project's readme;
- one query for the project's fields and their options, the source of the preflight's field gaps;
- for each repository whose items hold a milestone, the REST list of its milestones, every page, for their titles.

The item query returns, per item:
- the repository;
- Status, Phase and the three run fields;
- assignees and labels;
- the milestone with its state;
- the issue state and its `closedAt`;
- blockers, with state and state reason;
- linked branches;
- closing pull requests, with head repository, author and `mergedAt`;
- the body and the body edit history.

#### Scenario: Board larger than one page
- **WHEN** the board holds more items than one page returns
- **THEN** every page is read before any claim, and items on later pages are judged like the first

### Requirement: Board read: truncated lists
When any nested list holds more entries than it returned, the item MUST NOT be started and MUST be reported.

#### Scenario: Nested list not complete
- **WHEN** a nested list of an item holds more entries than the item query returned
- **THEN** the item is not started and is reported

### Requirement: Ready rule
An item SHALL be Ready when, and only when, all three of these hold:
- it is a task in the monitored project: an open issue of any repository, on the conductor's board, whose whole first line is a task key `<!-- task: <rfc-slug>/<milestone-slug>/<number> -->` or a plan marker `<!-- plan: <rfc-slug>/<milestone-slug> -->`, whatever its Phase (a Phase Planning item counts, as a planning item; a Phase Outline item counts, as an outline item; an issue with a plan marker counts, as a plan item; any other Phase, an empty or unknown one included, counts as an ordinary task);
- it has no blockers: no issue it is blocked by is open;
- its Status is "Ready".

Readiness MUST NOT depend on any other fact. Every file and verdict of the tick MUST be keyed by `<repo>#<n>`.

#### Scenario: Closed blocker
- **WHEN** a keyed task with Status "Ready" is blocked only by issues that are closed, whatever their close reason
- **THEN** it is Ready

#### Scenario: Open blocker
- **WHEN** a keyed task with Status "Ready" is blocked by an open issue
- **THEN** it is not Ready, and the report names the blocker

#### Scenario: Same number in two repositories
- **WHEN** the board holds `A#5` Ready and `B#5` in Backlog
- **THEN** `A#5` is judged Ready and `B#5` is not, each by its own facts

#### Scenario: Plan item whose children are closed
- **WHEN** a plan item with Status "Ready" is blocked only by its children, all closed as completed
- **THEN** it is Ready

### Requirement: Run kind table
The conductor SHALL decide how an item is run in one table, read by Start and by every restart, from the item's first line and Phase:

| Item | Run kind | Run | First instruction | Restart paragraph | Branch type |
|---|---|---|---|---|---|
| first line is a plan marker, whatever its Phase | close | item run | `close.md` | `restart-close.md` | `chore` |
| Phase Planning | planning | item run | `planning.md` | `restart-planning.md` | `chore` |
| Phase Outline | outline | item run | `outline.md` | `restart-outline.md` | `chore` |
| any other Phase, empty or unknown | task | plan, switch, apply, care | `start.md` | `restart-start.md` | by "Claim order" |

No Phase value keeps an item from starting. An item run is one thread on the plan model: "Run phase" stays `plan`, there is no model switch, no pull request and no care, and it is done only when a fresh read shows its issue closed.

#### Scenario: Outline item
- **WHEN** a keyed issue with Phase Outline is Ready and passes the start guards
- **THEN** it is started as an outline run on a `chore/<n>-<slug>` branch, its thread on `model.plan` with the outline instruction

#### Scenario: Plan marker in Phase Outline
- **WHEN** an issue whose first line is a plan marker has Phase Outline
- **THEN** it is run as a close run

### Requirement: Items that are not tasks
These SHALL be reported as not handled and MUST be left alone:
- keyless issues (no task key and no plan marker);
- pull requests;
- draft items.

A Ready item whose repository has no T3 project SHALL be reported as `no-project:<repo>` and MUST NOT be started. A repository with several T3 projects SHALL be a gap for that repository, naming the project ids, and its items MUST NOT be started.

#### Scenario: Planning item
- **WHEN** a keyed issue with Status "Ready" has Phase "Planning", no open blocker, and passes the start guards
- **THEN** it is started as an item run

#### Scenario: Plan item
- **WHEN** an issue whose first line is `<!-- plan: scratch-rfc/m1-scratch -->` has Status "Ready", no open blocker, and passes the start guards
- **THEN** it is started as an item run with the close instruction

#### Scenario: Unknown or empty Phase
- **WHEN** a keyed issue with Status "Ready", no open blocker, and passing the start guards has the Phase "Research", which the conductor does not know, or no Phase
- **THEN** it is started as an ordinary task on a `feat/<n>-<slug>` branch

#### Scenario: Repository without a project
- **WHEN** a Ready task belongs to a repository that no T3 project has
- **THEN** it is not started, and the report names `no-project:<repo>`

### Requirement: Waiting for Ready is reported
An item in Backlog whose body has a "Ready to start when" condition SHALL be reported as waiting for a person to set Ready. The "Ready to start when" text MUST be used only for this report wording.

#### Scenario: Open start condition
- **WHEN** an issue's body names a "Ready to start when" condition and its Status is Backlog
- **THEN** it is not started, and the report says it is waiting for a person to set Ready

### Requirement: Trusted issues only
As a start guard, not part of Ready, the conductor SHALL start a Ready issue only when its author and every editor of its body are the agent account or the owner of that issue's repository. The issue MUST NOT be started, and MUST be reported as untrusted, when the edit history:
- cannot be read completely;
- has more pages;
- holds a deleted edit;
- holds an editor that cannot be identified.

#### Scenario: Body edited by a second account
- **WHEN** a Ready keyed issue's body was edited by an account that is neither the agent nor the repository owner
- **THEN** it is not started, and the report names it as untrusted

### Requirement: Taken items are left alone
As a start guard, not part of Ready, an item SHALL count as taken when it has any of these:
- an assignee;
- a non-empty "Run thread", "Attempt" or "Run phase";
- a linked branch;
- a closing pull request that is not cross-repository, or whose author association is `OWNER`, `MEMBER` or `COLLABORATOR`;
- a T3 thread in its repository's T3 project whose title is exactly its launch key `<owner>/<repo>#<n> attempt <n>`.

A taken item MUST NOT be started and MUST be reported.

#### Scenario: Linked branch present
- **WHEN** a Ready keyed issue already has a linked branch
- **THEN** it is not started, and the report names the branch

### Requirement: Taken items are left alone: fork pull requests
A pull request from a fork by an account without write access MUST NOT make an item taken.

#### Scenario: Pull request from a fork
- **WHEN** an item's only closing pull request is from a fork by an account without write access
- **THEN** that pull request does not make the item taken

### Requirement: Parallel limit: start order
It SHALL start Ready items that pass both start guards only while the slots in use (`conductor-tick`, "Slots and Start") are below `maxParallel`. Items are taken in ascending order of repository `nameWithOwner`, compared without case, then issue number. The items not started MUST stay Ready and be reported.

#### Scenario: Three Ready tasks, limit two
- **WHEN** three Ready issues pass both guards, none is in use, and `maxParallel` is 2
- **THEN** one tick starts exactly two threads, and the third issue stays Ready and is reported

#### Scenario: Two repositories
- **WHEN** `b/y#1` and `a/x#7` are Ready, and one slot is free
- **THEN** `a/x#7` is started and `b/y#1` stays Ready

### Requirement: Look before claiming
Just before the first claim write, the conductor SHALL read the item again (Status, assignees, run fields, blockers, linked branches and pull requests, task key, body edit history), run the Ready filter on it, and search for a thread titled exactly with its launch key. Labels are not re-read, because they do not decide readiness. It MUST skip and report the item when anything changed, the filter does not allow the start, or such a thread exists, so a new untrusted edit still blocks the claim.

#### Scenario: Status changed during the tick
- **WHEN** an item's Status moves from Ready to Backlog between the board read and the claim
- **THEN** it is not claimed, and the report names it

### Requirement: Claim order
The conductor SHALL write the claim in this order, reading each write back:
1. assign the agent account;
2. set Status "In progress";
3. set "Attempt" to 1;
4. set "Run phase" to plan;
5. create and link the branch `<type>/<n>-<slug>` with `gh issue develop`. `<type>` is `chore` for a plan item whatever its Phase, and for an outline item or a planning item ("Run kind table"), and otherwise `refactor` for Refactor, `fix` for Hardening, `chore` for Spike, and `feat` for every other Phase: Feature, Foundation, Migration, an empty Phase and a value the conductor does not know.

The thread launch, the instruction it gets and the write of "Run thread" come after these and before the agent's work, as `conductor-workflow`'s "Claim writes" says. A failed step MUST stop that item's claim and be reported; completed writes stay.

#### Scenario: Claimed issue on the board
- **WHEN** a Ready issue that passes both guards is claimed
- **THEN** it shows the agent as assignee, Status "In progress", "Run phase" plan, "Attempt" 1, the thread id and a linked branch. The thread's title is the launch key, and its project is the repository's T3 project

#### Scenario: Branch types
- **WHEN** the branch rule runs on items with Phase Planning, Spike and Feature, on a plan item with no Phase, on an item with an empty body and Phase Feature, on an item with the unknown Phase "Research", and on an item with Phase Outline
- **THEN** it gives `chore/<n>-<slug>`, `chore/<n>-<slug>`, `feat/<n>-<slug>`, `chore/<n>-<slug>`, `feat/<n>-<slug>`, `feat/<n>-<slug>` and `chore/<n>-<slug>`

### Requirement: Repair half-made claims
Repair SHALL run first in every tick that finds the board naming this server, even when the settings block has a gap. It covers each open board issue that:
- has a task key or a plan marker as its whole first line;
- is assigned to the agent, or has a non-empty "Run thread";
- is not labelled `blocked`.

Labelled issues MUST be skipped and listed. An issue with neither a task key nor a plan marker MUST NOT be touched.

#### Scenario: Labelled issue skipped
- **WHEN** an open board issue assigned to the agent is labelled `blocked`
- **THEN** Repair skips it and lists it

#### Scenario: Claimed plan item
- **WHEN** an open plan item is assigned to the agent with a "Run thread", and another plan item of the board is assigned and labelled `blocked`
- **THEN** Repair judges the first, skips and lists the second, and does not touch an assigned keyless issue

### Requirement: Repair half-made claims: how a claim is decided
The launch key is `<repo>#<n> attempt <Attempt, or 1 when empty>`.
- **When "Run thread" is set,** a read of that thread MUST decide.
- **When it is empty,** the issue MUST be decided by a search of the threads of the repository's T3 project for the launch key, with titles compared exactly.

#### Scenario: Planning thread that has not pushed
- **WHEN** "Run thread" holds the id of a live thread whose branch has no commits yet
- **THEN** Repair leaves the claim alone

### Requirement: Repair half-made claims: results
Results:
- A read error, a search error or an incomplete list MUST be treated as unknown: skip and report.
- Only an explicit "not found" counts as missing.
- **"Run thread" set:** a thread that exists, is not archived and has the launch key as its title needs nothing. A different title MUST stop the item, archived or not. A missing thread, or an archived one with the launch key as its title, is dead: it goes through "Automatic restart: gate" with the reason `dead`.
- **"Run thread" empty, one exact match:** MUST be recorded in "Run thread" and read back.

#### Scenario: Thread launched, Run thread empty
- **WHEN** a thread titled with the launch key exists and "Run thread" is empty
- **THEN** the tick writes that thread's id to "Run thread", and no second thread is started

#### Scenario: Run thread missing, attempts left
- **WHEN** "Run thread" names a thread T3 does not know, "Attempt" is 1 and `maxAttempts` is 2
- **THEN** the tick restarts the item as attempt 2, and the restart comment holds `Reason: dead`

#### Scenario: Run thread missing, attempts used up
- **WHEN** "Run thread" is missing, "Attempt" is 2 and `maxAttempts` is 2
- **THEN** the item gets the label `blocked` and a comment with `Step: Repair.` whose reason names the missing thread and "attempts used up: 2 of 2", and no thread is launched

#### Scenario: Run thread with another title
- **WHEN** "Run thread" names a thread whose title is not the launch key
- **THEN** the item is stopped as before and is not restarted

### Requirement: Repair half-made claims: release and reports
- **"Run thread" empty, no match:** the claim MUST be released only when there is no claimed branch, or the claimed branch has no commits beyond its base and no pull request. A branch with work, or with no linked branch a closing pull request that is not cross-repository, is dead, "work without a thread": it goes through "Automatic restart: gate" with the reason `dead`.
- **More than one match, or more than one linked branch,** MUST stop the item.
- **No T3 project, or several, for the issue's repository:** the item MUST be reported only. It MUST NOT be searched without a project, released or stopped.

#### Scenario: Issue assigned by hand with no thread
- **WHEN** a keyed issue is assigned to the agent with an empty "Run thread", no thread has its launch key, and it has no branch
- **THEN** the tick releases the claim and does not launch a second thread for it in Repair

#### Scenario: Repository without a T3 project
- **WHEN** a claimed issue's repository has no T3 project
- **THEN** Repair reports it and makes no write

#### Scenario: Branch with commits and no thread
- **WHEN** "Run thread" is empty, no thread has the launch key, the linked branch has commits, "Attempt" is 1 and `maxAttempts` is 2
- **THEN** the tick restarts the item as attempt 2 with `Previous thread: none` and `Reason: dead`

### Requirement: Repair half-made claims: stops
A stop MUST write the label `blocked` and the agent comment:

```
Run stopped by the conductor.
Step: Repair.
Reason: <reason>.
```

A failed write MUST stop that item, not the tick.

#### Scenario: Repair stops an item
- **WHEN** Repair stops an item
- **THEN** it writes the label `blocked` and the agent comment with `Step: Repair.`

### Requirement: Release order
A release SHALL write in this order, reading each write back:
1. delete the empty claimed branch;
2. clear "Run phase";
3. clear "Attempt";
4. set Status to "Ready" when it is "In progress";
5. clear "Run thread";
6. remove the agent from the assignees.

#### Scenario: Run dies during a release
- **WHEN** a tick stops after clearing "Attempt"
- **THEN** the issue is still assigned to the agent, and the next tick's Repair finishes the release

### Requirement: Settle merged work
Settle SHALL run after Repair, under the same check that the board names this server, even when the settings block has a gap. It covers each board item with a non-empty "Run thread" that is open, or that was closed in the last 7 days.
1. The branch MUST be the thread's `branch` as T3 reports it. A thread with no branch MUST be skipped and reported.

#### Scenario: Thread without a branch
- **WHEN** the thread of an item that Settle covers has no branch
- **THEN** Settle skips the item and reports it

### Requirement: Settle merged work: merged pull request
2. A merged pull request MUST be looked for with `gh api "repos/<repo>/pulls?state=closed&head=<owner>:<branch>"` and in the thread's `pullRequests`. It counts only when it merged, its head ref equals that branch and its head repository is `<repo>` itself, and its author is the agent or has the association `OWNER`, `MEMBER` or `COLLABORATOR`. A lookup error MUST be unknown: skip the item.

#### Scenario: Lookup error
- **WHEN** the lookup of a merged pull request fails
- **THEN** the item is unknown and Settle skips it

### Requirement: Settle merged work: issue read again
3. With such a pull request, the issue MUST be read again:
   - **Closed:** settle the thread.
   - **Open, merged less than 5 minutes ago:** leave the item to the next tick.
   - **Open, merged earlier:** unless the issue already has `blocked`, write the label and the agent comment with `Step: Settle.` and the reason "merged without closing its issue", and do this before settling the thread.
4. An already settled thread MUST NOT be settled again, but step 3 MUST still run.

#### Scenario: Normal merge
- **WHEN** a task's pull request merges with `Closes`, and its issue is closed
- **THEN** the next tick settles the task thread

#### Scenario: Merge that leaves the issue open
- **WHEN** a test pull request from the claimed branch merges without closing its issue, and 5 minutes have passed
- **THEN** the issue gets `blocked` with the agent comment, and the thread is settled

### Requirement: Board read again after Repair and Settle
When Repair or Settle wrote anything, the tick SHALL read the board again and run the Ready filter again before Start.

#### Scenario: Released item is Ready
- **WHEN** Repair releases a claim whose Status becomes "Ready"
- **THEN** Start judges it on the new read in the same tick

### Requirement: Settle a closed item run
When Settle finds no merged pull request for an item whose Phase is Planning, or for a plan item, it SHALL read the issue again: a closed issue, for any close reason, MUST settle the item's thread (or count as already settled), with the close reason in the detail; an open issue, or an item that is neither, SHALL stay `none`. A failed read MUST be unknown. Settle MUST NOT delete the item run's branch. The kind is decided from the board read with no extra call: a plan item counts as Phase Planning there.

#### Scenario: Item closed as completed
- **WHEN** a later tick finds the planning item closed as completed, its thread not settled, and no pull request for its branch
- **THEN** Settle settles the thread and reports "item run closed without a pull request (COMPLETED)"

#### Scenario: Item closed as not planned
- **WHEN** a later tick finds the planning item closed as not planned and no pull request for its branch
- **THEN** Settle settles the thread and reports "item run closed without a pull request (NOT_PLANNED)"

#### Scenario: Plan item closed
- **WHEN** a later tick finds a plan item with no Phase closed as completed, its thread not settled, and no pull request for its branch
- **THEN** Settle settles the thread and reports "item run closed without a pull request (COMPLETED)"

#### Scenario: Issue read fails
- **WHEN** Settle's re-read of a closed planning item fails
- **THEN** the item is unknown and nothing is settled

#### Scenario: Task closed without a pull request
- **WHEN** a Phase Feature item is closed and no merged pull request is found
- **THEN** Settle writes `none` and settles nothing

### Requirement: Stuck threads
Before Start, a tick SHALL judge each live thread of an item that Repair left `ok` or `recorded`, in "Run phase" plan or implement. A thread is stuck when it is not running, has no pending request and no background work, and its newest activity is older than 60 minutes. A thread whose newest turn ended `failed` is stuck at once, with the reason `error`, unless it runs again or has a pending request. Its newest activity is the newest of its last activity item and its newest run's times; the thread's own `updatedAt` MUST NOT be used. A stuck thread's item goes through "Automatic restart: gate".

An item labelled `blocked`, one in `care`, and one whose current attempt the owner took over (`conductor-workflow`, "Takeover record") MUST NOT be judged stuck.

#### Scenario: Running thread
- **WHEN** the thread has an active run that started 5 hours ago
- **THEN** it is not restarted

#### Scenario: Waiting on a pending request
- **WHEN** an idle thread unchanged for 5 hours has a pending request
- **THEN** it is not restarted

#### Scenario: In care
- **WHEN** an item is in "Run phase" care with an open pull request and its thread is unchanged for 5 hours
- **THEN** it is not restarted

#### Scenario: Idle for less than the stuck time
- **WHEN** an idle thread in implement last changed 59 minutes ago
- **THEN** it is not restarted

#### Scenario: Idle for longer than the stuck time
- **WHEN** an idle thread in implement with no pending request last changed 61 minutes ago
- **THEN** its item is restarted with the reason `stuck`

#### Scenario: Newest turn failed
- **WHEN** the newest turn of a thread in plan ended `failed` a minute ago
- **THEN** its item is restarted with the reason `error`

#### Scenario: Owner took the task over
- **WHEN** an item in implement holds the takeover record of its current attempt and its thread is idle for 5 hours
- **THEN** the item is not restarted

### Requirement: Automatic restart: gate
For a dead or stuck item, a tick SHALL decide in this order:
1. a whole-board gap, or a repository without exactly one T3 project, a default branch or push: report the item with the owner step, and write nothing;
2. a fact changed since the board read, or a read that failed: unknown, write nothing;
3. the owner took the current attempt over: leave the item alone;
4. "Automatic restart: once per attempt" forbids it: stop;
5. "Attempt" + 1 is above `maxAttempts`: stop, with "attempts used up: <Attempt> of <maxAttempts>";
6. "Attempt" empty, the agent not assigned, or another precondition of "Restart a task" that does not hold: stop with that reason;
7. the model of the resume phase does not resolve: report the item with the owner step, and write nothing;
8. otherwise restart it as a fresh restart to "Attempt" + 1.

For a stuck item the thread MUST be read and judged again right before the first write. A stop SHALL write the label `blocked` and the comment of Repair's stops, with `Step: Repair.` for a dead item and `Step: Restart.` for a stuck one, its reason starting with what was found. A failed restart MUST keep `blocked` and be reported with its completed writes and the owner's command that resumes it, and it stops that item, never the tick.

#### Scenario: Settings block gap
- **WHEN** a "Run thread" is missing and the settings block has an unknown key
- **THEN** the item is reported with the gap's owner step, and nothing is written for it

#### Scenario: Thread works again
- **WHEN** a thread judged stuck starts a turn before the restart's first write
- **THEN** nothing is written, and the thread is not interrupted

#### Scenario: Stuck with the attempts used up
- **WHEN** an item's thread is stuck, "Attempt" is 2 and `maxAttempts` is 2
- **THEN** the item gets `blocked` and a comment with `Step: Restart.` and "attempts used up: 2 of 2", and its thread is neither interrupted nor archived

#### Scenario: No change folder in implement
- **WHEN** a dead item in implement has a branch that adds no change folder
- **THEN** the item is stopped with that reason, and no thread is launched

### Requirement: Automatic restart: once per attempt
A tick SHALL NOT start an attempt `<n>` for which the agent's restart comment exists, and SHALL NOT resume an unfinished restart. When such an item is dead or stuck and not `blocked`, it MUST be stopped with a reason that names the command `cli.mjs restart --board <url> <repo>#<issue> attempt <n>`. The same holds when the restart to the current "Attempt" has no completion comment.

#### Scenario: Two ticks in a row
- **WHEN** a tick restarted an item as attempt 2 and the next tick runs
- **THEN** the second tick finds the new thread live and restarts nothing

#### Scenario: Restart comment present
- **WHEN** "Attempt" is 1, "Run thread" is archived, the agent's restart comment for attempt 2 exists and `blocked` was removed by hand
- **THEN** no thread is launched, and the item is stopped with a reason that names `restart o/r#7 attempt 2`

### Requirement: Restart a task
The conductor SHALL restart a claimed task as attempt `<n>` when the owner runs `cli.mjs restart --board <url> <repo>#<issue> attempt <n>`, and by itself in a tick as "Automatic restart: gate" says. Both SHALL use the same writes. It MUST first run the tick's preflight; a board that does not name this server, or a whole-board gap, MUST stop the restart before any write, with the gap's owner step.

#### Scenario: Owner restarts a stopped task
- **WHEN** `o/r#108` is labelled `blocked`, assigned to the agent, with "Attempt" 1, "Run phase" plan and a "Run thread", and the owner gives `restart o/r#108 attempt 2`
- **THEN** the item ends with "Attempt" 2, "Run phase" plan, Status "In progress", the agent assigned by a new `assigned` event, a new thread titled `o/r#108 attempt 2` in "Run thread", no `blocked` label, and the restart report names both threads

#### Scenario: Settings block gap
- **WHEN** the board readme block has an unknown key and the owner gives a restart command
- **THEN** nothing is written and the report names the gap with its owner step

### Requirement: Restart a task: preconditions
`<n>` MUST be an integer of 2 or more and at most `maxAttempts`. The item MUST be an open issue on the board that the Ready filter counts as a task, in a repository with exactly one T3 project, a default branch and the agent's push permission. A restart that may launch a thread MUST also pass the launch-only checks of "Restart a task: replacement thread". A fresh restart SHALL require "Attempt" `<n>` − 1 and the agent assigned; "Run thread" MAY be empty. Any other state MUST stop the restart before any write, with the facts.

#### Scenario: Above maxAttempts
- **WHEN** `maxAttempts` is 2 and the owner gives `restart o/r#108 attempt 3`
- **THEN** nothing is written and the report gives the owner step: raise `maxAttempts` in the board readme block

#### Scenario: Skipped attempt
- **WHEN** "Attempt" is 1, there is no restart comment, and the owner gives `restart o/r#108 attempt 3` with `maxAttempts` 3
- **THEN** nothing is written and the report says the item is not restartable, with "Attempt" 1

#### Scenario: Work without a thread
- **WHEN** Repair stopped `o/r#108` as "work without a thread", so "Run thread" is empty, "Attempt" is 1 and the agent is assigned, and the owner gives `restart o/r#108 attempt 2`
- **THEN** the restart runs as a fresh one with no old thread

### Requirement: Restart a task: branch
The restart SHALL use the claimed branch by one rule: the one linked branch, else the single head of the same-repository closing pull requests. Several linked branches, two such heads or an overflowing list MUST stop the restart before any write.

#### Scenario: Several linked branches
- **WHEN** the item has two linked branches and the owner gives a restart command
- **THEN** nothing is written and the report names both branches

#### Scenario: Open pull request, no linked branch
- **WHEN** the item has no linked branch because its open pull request from `fix/108-x` closes it, and a restart runs
- **THEN** `fix/108-x` is the branch, its worktree is reused, and no branch is created

### Requirement: Restart a task: resume preconditions
A resume SHALL require the agent's restart comment for `<n>`, no completion comment for `<n>`, and "Attempt" `<n>` − 1 or `<n>`. When the restart comment for `<n>` exists, the run SHALL be a resume, even if the fresh preconditions also hold. Except in the finish case, a completion comment for `<n>` MUST stop the restart before any write as already restarted.

#### Scenario: Comment written, claim untouched
- **WHEN** a restart to attempt 2 stopped right after its comment, so "Attempt" is 1, the agent is assigned and "Run thread" is set, and the owner runs the same command
- **THEN** the run is a resume and writes no second comment

#### Scenario: Restart already complete
- **WHEN** a restart to attempt 2 completed, a later stop labelled the item `blocked`, and the owner gives `restart o/r#108 attempt 2`
- **THEN** nothing is written and the report says attempt 2 was already restarted and names `restart o/r#108 attempt 3`

### Requirement: Restart a task: finish
With a completion comment for `<n>`, `blocked` set, "Attempt" `<n>`, "Run thread" equal to the comment's `Thread:`, no agent stop comment newer than it and no unanswered question newer than the claim time, the restart SHALL only remove `blocked`.

#### Scenario: Wrong attempt does not finish another restart
- **WHEN** a restart to attempt 2 completed, a restart to attempt 3 stopped part-way with `blocked`, and the owner gives `restart o/r#108 attempt 2`
- **THEN** nothing is written and the report says the item is not restartable, with "Attempt" and "Run thread"

#### Scenario: Label removal failed
- **WHEN** a restart to attempt 2 wrote its completion comment but failed to remove `blocked`, and the owner runs the same command
- **THEN** only `blocked` is removed, and the new thread is not touched

### Requirement: Restart a task: write order
The restart SHALL write in this order, reading each write back; a failure MUST stop it with `blocked` kept:
1. add the label `blocked`;
2. once per `<n>`, the agent comment `Run restarted by the conductor.`, `Attempt: <n>`, `Previous thread: <id or none>`, `Reason: <dead, stuck, error or owner>`;
3. find the branch's worktree, cancel the old claim's run when it has one, stop the old thread and archive it, as `conductor-tick`'s "Restart" and "Threads are archived and settled by a helper turn" say, then check the worktree is clean and, in `implement` and `care`, holds the branch's remote head;
4. remove the agent from the assignees.

#### Scenario: Earlier stop taken over
- **WHEN** the item carries `blocked` and a stop comment of the conductor, and a fresh restart completes
- **THEN** the stop comment stays on the issue and the label `blocked` is gone

#### Scenario: Old thread stopped first
- **WHEN** a fresh restart of `o/r#108` runs while its attempt-1 thread is running
- **THEN** that thread is interrupted and archived before its worktree is checked and before the agent is removed from the assignees

#### Scenario: Dirty old worktree
- **WHEN** the old thread's worktree has uncommitted changes
- **THEN** the old thread is already stopped and archived, the restart stops at step 3 with `blocked` kept, "Attempt" and the assignees unchanged, and the report names the worktree path and the same restart command

#### Scenario: Worktree behind the remote branch
- **WHEN** a restart in `implement` finds a clean worktree whose `HEAD` does not contain the branch's remote head
- **THEN** it stops at step 3 with `blocked` kept, and the report gives the `git pull --ff-only` command for that worktree and the same restart command

#### Scenario: Reason of the owner's command
- **WHEN** the owner gives `restart o/r#108 attempt 2`
- **THEN** the restart comment's fourth line is `Reason: owner`

### Requirement: Restart a task: claim reset
After the old thread is stopped, the restart SHALL, reading each write back, and a failure MUST stop it with `blocked` kept:
5. clear "Run thread";
6. set "Attempt" to `<n>`;
7. keep "Run phase", and set it to plan only when it is empty;
8. set Status "In progress";
9. assign the agent.

#### Scenario: Claim time is reset
- **WHEN** a restart completes
- **THEN** the issue's latest `assigned` event by the agent for the agent is later than every write of the old attempt

#### Scenario: Run phase kept
- **WHEN** a restart of an item in "Run phase" care completes
- **THEN** "Run phase" still reads care

### Requirement: Restart a task: thread launch
After the claim writes, the restart SHALL, reading each write back, and a failure MUST stop it with `blocked` kept:
10. keep the branch, or link one as the claim does when there is none;
11. launch the thread titled `<repo>#<issue> attempt <n>` on the model and with the instruction of the resume phase, in the worktree step 3 found, else as the claim does;
12. write the thread id to "Run thread";
13. the agent comment `Run restart complete.`, `Attempt: <n>`, `Thread: <id>`;
14. remove the label `blocked`.

A resume at `<n>` that reuses its replacement thread SHALL skip step 10 and launch nothing at step 11.

#### Scenario: Old worktree reused
- **WHEN** the old thread's worktree still has the claimed branch checked out
- **THEN** the new thread is launched in that worktree

#### Scenario: Launch fails
- **WHEN** the thread launch of step 11 fails
- **THEN** the item keeps `blocked`, "Attempt" `<n>` and the restart comment, and the report names the error and the same restart command to resume

#### Scenario: Launched in implement
- **WHEN** a restart to attempt 2 of `o/r#108` in "Run phase" implement launches its thread
- **THEN** the thread runs on the implement model, its first message is the apply instruction with `Launch key: o/r#108 attempt 2`, `Head:` the remote head and the branch's one change folder, and no second change folder or pull request is opened

### Requirement: Restart a task: lock kept for a question
Step 14 MUST keep `blocked` when the agent's newest comment starting with `Question from the task thread.` is newer than the claim time and has no newer `Answer from the task thread.` comment, and the report SHALL say that the new thread waits for the owner, with the owner step to run the same command or remove `blocked` after answering.

#### Scenario: New thread asks before the restart ends
- **WHEN** a resumed restart reaches step 14 and the new thread has posted a question on the issue after the restart comment
- **THEN** `blocked` stays and the report says the new thread waits for the owner

### Requirement: Restart a task: stops
A launch-key search that fails, returns a full page or finds several threads MUST stop the restart with `blocked` kept and launch nothing. So MUST a worktree that is the project's main checkout, and a kept branch with no remote ref, in `plan` only when no worktree holds it, each with its owner step.

#### Scenario: Several threads with the new launch key
- **WHEN** a resume's search finds two live threads titled `o/r#108 attempt 2`
- **THEN** the restart stops with `blocked` kept and launches nothing

### Requirement: Restart a task: resume
A resume SHALL skip each write whose state already holds, MUST NOT write a second restart comment, and SHALL reuse a live thread titled exactly with the new launch key. It MUST take the old thread only from the comment's `Previous thread:` line and MUST NOT stop or archive a thread titled with the new launch key.

#### Scenario: Resume after the thread was recorded
- **WHEN** a restart to attempt 2 stopped after writing the new thread to "Run thread", and the owner runs the same command
- **THEN** the new thread is neither interrupted nor archived, and `blocked` is removed

#### Scenario: Resume after the launch, before Run thread
- **WHEN** a restart to attempt 2 stopped after launching the new thread but before writing "Run thread", and the new thread has pushed its plan
- **THEN** the resume does not unassign or assign the agent and writes the new thread to "Run thread"

#### Scenario: Resume while the new thread has uncommitted files
- **WHEN** a restart to attempt 2 stopped after the launch, the new thread has uncommitted files in the reused worktree, and the owner runs the same command
- **THEN** no clean check runs, the new thread is not interrupted, and `blocked` is removed

#### Scenario: Resume after a failed launch
- **WHEN** a restart to attempt 2 stopped at the launch, and the owner gives `restart o/r#108 attempt 2` again
- **THEN** no second comment is written, "Attempt" stays 2, one thread titled `o/r#108 attempt 2` is launched, and `blocked` is removed last

### Requirement: Restart a task: resume by attempt
A resume SHALL decide by "Attempt", never by the thread search, whether the claim was already reset: at `<n>` − 1 it runs steps 3, 4, 5 and 9 as a fresh restart; at `<n>` it checks the worktree only right before a launch at step 11, skips step 4, skips step 5 when there is a replacement thread, and runs step 9 only when the agent is not assigned.

#### Scenario: Search misses the recorded new thread
- **WHEN** "Attempt" is 2, "Run thread" names the attempt-2 thread, the launch-key search does not return it, and the owner runs the same command
- **THEN** "Run thread" is not cleared, the agent is not unassigned, and no second thread is launched

#### Scenario: Search finds the replacement
- **WHEN** "Attempt" is 2, "Run thread" does not name the attempt-2 thread, and the launch-key search finds one live thread titled `o/r#108 attempt 2`
- **THEN** "Run thread" is not cleared, the agent is not unassigned, and is assigned only when it was not, and the search-found thread is written to "Run thread"

### Requirement: Restart a task: old thread already gone
An old thread that is already archived or gone SHALL count as stopped at step 3, and the branch's worktree MUST still be looked up, through git when T3 does not give it. A "Run thread" whose title is not a launch key of this issue MUST NOT be stopped or archived.

#### Scenario: Old thread already archived
- **WHEN** a resume's old thread was archived by the earlier run
- **THEN** step 3 counts as done, and the worktree of the branch is still found and reused

#### Scenario: Old thread missing
- **WHEN** "Run thread" names a thread that T3 does not know, and its worktree still has the branch checked out
- **THEN** the worktree is found with `git worktree list` and reused

### Requirement: Restart a task: replacement thread
The replacement thread is a live thread titled exactly with the new launch key. A resume at "Attempt" `<n>` SHALL look for it before any launch-only check: the thread "Run thread" names, else the launch-key search. When there is exactly one, the restart MUST reuse it, record it in "Run thread" and run no launch-only check. A search that fails, returns a full page or finds several threads MUST stop this resume with `blocked` on the issue and nothing else written.

The launch-only checks are: the model of the resume phase resolves, the conditions of "Restart a task: resume phase" hold, and in `implement` and `care` the remote head and the change folder are read. A fresh restart, a resume at `<n>` − 1 and a resume at `<n>` without a replacement thread may launch a thread and MUST run them before any write. A fresh restart and a resume at `<n>` − 1 search only at step 11, and reuse the one live thread found there. A finish launches nothing and MUST NOT run them.

#### Scenario: Replacement found by the search
- **WHEN** a resume at "Attempt" 2 has no live "Run thread", the launch-key search finds one live thread titled `o/r#108 attempt 2`, and the model of the resume phase does not resolve
- **THEN** the restart reuses that thread, writes it to "Run thread", resolves no model, reads no head or change folder, and removes `blocked` last

#### Scenario: No replacement
- **WHEN** a resume at "Attempt" 2 has no live "Run thread", the search finds no thread, and the model of the resume phase does not resolve
- **THEN** the restart stops with the model's owner step, writes nothing and launches nothing

#### Scenario: Search fails before the checks
- **WHEN** a resume at "Attempt" 2 has no live "Run thread" and the launch-key search fails
- **THEN** the issue has `blocked`, nothing else is written, and no thread is launched

### Requirement: Restart a task: resume phase
Every restart, the owner's command and the tick's alike, SHALL resume in the item's "Run phase". A thread it launches SHALL get:
- `plan` or empty: the plan model and the first instruction of the item's run kind for attempt `<n>` ("Run kind table"): the start instruction, the planning instruction for a Phase Planning item, the outline instruction for a Phase Outline item, or the close instruction for a plan item;
- `implement` or `care`: the implement model and the apply instruction, with `Launch key:` for attempt `<n>`, `Head:` the remote head of the claimed branch, and the branch's one change folder.

In `implement` and `care` the restart MUST stop before any write when the item has no claimed branch, the branch has no remote head, it has pull requests of the same repository and none is open, or "Run phase" is care and it has none. Any other "Run phase" MUST stop it too. A Phase Planning item, a Phase Outline item and a plan item SHALL resume only in `plan`, as "Restart an item run" says. These conditions SHALL NOT be checked on a finish, or when a resume at `<n>` reuses its replacement thread.

#### Scenario: Restart in plan
- **WHEN** a task in "Run phase" plan is restarted as attempt 2
- **THEN** its thread runs on the plan model with the start instruction for attempt 2

#### Scenario: Restart in care
- **WHEN** an item in "Run phase" care with an open pull request and a missing thread is restarted as attempt 2
- **THEN** its thread runs on the implement model with the apply instruction, "Run phase" stays care, and the run's care watches that pull request again

#### Scenario: Pull request closed
- **WHEN** an item in "Run phase" implement has one pull request from its branch and it is closed without a merge
- **THEN** the restart writes none of its writes; the owner's command reports the reason, and a tick stops the item with it

#### Scenario: Owner restarts in implement
- **WHEN** the owner gives `restart o/r#108 attempt 2` for an item in "Run phase" implement
- **THEN** the thread is launched as a tick would launch it, and "Run phase" stays implement

#### Scenario: Restart a close run
- **WHEN** a plan item in "Run phase" plan is restarted as attempt 2
- **THEN** its thread runs on the plan model with the close instruction for attempt 2

### Requirement: Restart a task: resume change folder
In `implement` and `care` the branch's change folder SHALL be the one folder directly under `openspec/changes/` or `openspec/changes/archive/` that the tree of the remote head holds and the tree of its merge base with the default branch does not. None or several MUST stop the restart, naming what was found. The apply instruction's `Change folder:` line SHALL name that folder, and its first line the change's name, without `archive/` and the date prefix. The folder MUST be read before any write, and again after the old thread stopped. Neither read is made on a finish, or when a resume at `<n>` reuses its replacement thread.

#### Scenario: Archived change
- **WHEN** the branch adds only `openspec/changes/archive/2026-12-06-add-widget/`
- **THEN** the first line names `add-widget`, and the instruction holds `Change folder: openspec/changes/archive/2026-12-06-add-widget/`

#### Scenario: Several change folders
- **WHEN** the branch adds `openspec/changes/add-widget/` and `openspec/changes/fix-judge/`
- **THEN** the restart stops and names both

### Requirement: Restart an item run
A restart of a planning item, an outline item or a plan item SHALL resume only in "Run phase" `plan` (an empty "Run phase" counts as `plan`), on the plan model with the planning instruction, the outline instruction for an outline item, or the close instruction for a plan item. Any other "Run phase" MUST stop the restart before any write with the reason "an item run resumes only in plan, not <phase>". The Ready filter's verdict for a claimed planning, outline or plan item MUST NOT stop the restart as not a task: the forbidden verdicts are `not-task` and `closed`. Automatic restart from Repair and Stuck SHALL follow the same rule.

#### Scenario: Stuck item run
- **WHEN** a planning item's run in "Run phase" plan is judged stuck and the gate starts its restart to attempt 2
- **THEN** the new thread is launched on the plan model with the planning instruction for attempt 2

#### Scenario: Item run in implement
- **WHEN** a planning item's "Run phase" reads implement and the owner gives `restart o/r#47 attempt 2`
- **THEN** nothing is written and the report says an item run resumes only in plan

#### Scenario: Close run in implement
- **WHEN** a plan item's "Run phase" reads implement and a restart is started
- **THEN** nothing is written and the report says an item run resumes only in plan, not implement

### Requirement: Attempt printed as a whole number
Every place that prints or compares the board's "Attempt" (the launch key, the claim's and the restart's read-backs, the status and the messages) SHALL print it as a whole number, even when GitHub returns it as `1.0`. An unset "Attempt" MUST count as 1 in the launch key and as empty everywhere else.

#### Scenario: Claim read-back
- **WHEN** the claim set "Attempt" to 1 and the read-back returns the field as `1.0`
- **THEN** the read-back passes

#### Scenario: Launch key
- **WHEN** an item's "Attempt" is returned as `1.0`
- **THEN** the launch key ends `attempt 1`, never `attempt 1.0`

#### Scenario: Restart read-back
- **WHEN** a restart set "Attempt" to 2 and the read-back returns the field as `2.0`
- **THEN** the read-back passes

#### Scenario: Unset Attempt
- **WHEN** an item has no "Attempt"
- **THEN** the launch key ends `attempt 1`

### Requirement: Parked items
Every tick that read the board whole SHALL find the parked items. An item is parked when its issue is open, not archived on the board and labelled `blocked`, and the agent account's newest comment on it that is a question, an answer, a conductor stop or a started restart is a question whose fourth line is `Parked: <reason>.`, with or without the final full stop. The listed reason SHALL be the same in both cases. A line with no reason after `Parked:` MUST NOT count. Comments by other accounts MUST NOT count. Labels that overflow the board read SHALL be read whole first.

#### Scenario: Plain question
- **WHEN** a `blocked` issue's newest question comment has no `Parked:` line, or has one only further down in its text
- **THEN** the item is not parked

#### Scenario: Answered, stopped or restarted since
- **WHEN** a `blocked` issue has a parked question followed by an answer, a conductor stop or a started restart
- **THEN** the item is not parked

#### Scenario: Comment by another account
- **WHEN** another account posts a comment with the text of a parked question
- **THEN** the item is not parked

#### Scenario: Labels overflow
- **WHEN** an open issue has more labels than the board read returned, and the agent account's newest question on it is parked and unanswered
- **THEN** its labels are read whole, and the item is parked only when `blocked` is among them

#### Scenario: No final full stop
- **WHEN** a `blocked` issue's newest question comment has `Parked: no iPhone is reachable` as its fourth line
- **THEN** the item is parked, and its reason is listed as for `Parked: no iPhone is reachable.`

#### Scenario: No reason
- **WHEN** the fourth line of the question is `Parked: .` or `Parked: `
- **THEN** the item is not parked

### Requirement: Planning items are started as item runs
A Ready planning item (an open keyed issue with Phase Planning) SHALL be started like a task: the same Ready conditions, the same start guards (overflow, taken, trust), the same slot count and claim order, on the plan model, with the launch key `<repo>#<issue> attempt <n>`. Its thread is an item run: "Run phase" MUST stay `plan` for the whole run, the conductor MUST NOT switch it to the implement model, and it MUST receive the planning instruction in place of the start instruction, from Claim and from Restart. An outline item is an item run too, started by "Outline items are started as outline runs", and a plan item by "Plan items are started as close runs".

#### Scenario: Ready filter on a mixed board
- **WHEN** the board holds a Ready, trusted, untaken keyed issue with Phase Planning, a Ready keyed issue with Phase Outline, a Ready, trusted, untaken plan item and a Ready planning item whose body was edited by an account that is neither the agent nor the owner
- **THEN** the Ready filter's verdicts are `start` for the first, `start` for the second, `start` for the plan item and `skip untrusted` for the last

#### Scenario: Claimed planning item
- **WHEN** a Ready planning item `o/r#47` titled "Run a Ready planning item" is claimed
- **THEN** its writes are those of a task, its linked branch is `chore/47-run-a-ready-planning-item`, and its thread runs on `model.plan` with the planning instruction

### Requirement: Plan items are started as close runs
A Ready plan item (an open issue whose whole first line is a plan marker `<!-- plan: <rfc-slug>/<milestone-slug> -->`) SHALL be started as an item run, like a planning item: the same Ready conditions, the same start guards (overflow, taken, trust), the same slot count and claim order, on the plan model, with the launch key `<repo>#<issue> attempt <n>` and a `chore/` branch. Its thread MUST receive the close instruction in place of the start instruction, from Claim and from Restart. "Run phase" MUST stay `plan` for the whole run, and the conductor MUST NOT switch it to the implement model. A plan item is recognised by its first line, whatever its Phase (a plan item has none); the first line is the body up to the first newline with one trailing carriage return removed, and an empty or missing body is not a plan marker, so a plan marker in Phase Outline is a close run.

#### Scenario: Ready filter on plan items
- **WHEN** the board holds a Ready, trusted, untaken plan item, a Ready plan item whose body was edited by an account that is neither the agent nor the owner, a plan item in Backlog, a Ready plan item with an open child that blocks it, and a keyless issue
- **THEN** the Ready filter's verdicts are `start`, `skip untrusted`, `skip not-ready`, `skip blocker-open` and `skip not-task`

#### Scenario: Claimed plan item
- **WHEN** a Ready plan item `o/r#30` titled "Plan: M3 PR care and recovery", with no Phase, is claimed
- **THEN** its writes are those of a task, its linked branch is `chore/30-plan-m3-pr-care-and-recovery`, and its thread runs on `model.plan` with the close instruction

### Requirement: Outline items are started as outline runs
A Ready outline item (an open keyed issue with Phase Outline) SHALL be started as an item run, like a planning item: the same Ready conditions, the same start guards (overflow, taken, trust), the same slot count and claim order, on the plan model, with the launch key `<repo>#<issue> attempt <n>` and a `chore/` branch. Its thread MUST receive the outline instruction in place of the start instruction, from Claim and from Restart. "Run phase" MUST stay `plan` for the whole run, and the conductor MUST NOT switch it to the implement model. An outline is a placeholder for a milestone that was not broken down yet and is never implemented: its run finishes the outline's part of `task-publishing` › Replace outlines from the milestone plan's replacement table, or asks the owner, and changes no code.

#### Scenario: Claimed outline item
- **WHEN** a Ready outline item `o/r#52` titled "Outline: M4 webhooks" is claimed
- **THEN** its writes are those of a task, its linked branch is `chore/52-outline-m4-webhooks`, and its thread runs on `model.plan` with the outline instruction

#### Scenario: Outline run done
- **WHEN** the outline run's thread returns `done` and a fresh read shows the outline closed as not planned
- **THEN** the run ends completed with no pull request

### Requirement: Instruction command character
The start, planning, close, outline and apply instructions SHALL begin with `<c>`, the command character of the host the receiving turn runs on, as `conductor-workflow`'s "Model resolution" gives it for that turn's model: the plan model for the start, planning, close and outline instructions, the implement model for the apply instruction.

#### Scenario: Plan on Claude Code, implement on OpenCode
- **WHEN** the settings block holds `model.plan: claudeAgent/claude-opus-5-5#medium` and `model.implement: opencode/ollama-cloud/deepseek-v4.1-flash:1017#high`
- **THEN** the start instruction's first line starts with `/openspec-ff-change` and the apply instruction's first line starts with `$openspec-apply-change`

### Requirement: Instructions load task-run first
The body of the start, planning, close, outline and apply instructions SHALL each hold the sentence "Load the task-run skill before the first write: it checks the worktree and writes the run mark." and SHALL end with the rules of the step result (`templates/result.md`).

#### Scenario: Body sentence
- **WHEN** a start, planning, close, outline or apply instruction is sent
- **THEN** its body holds that sentence and the result rules

### Requirement: Instruction reviewer sentence
The first line of the start, the planning and the apply instruction SHALL end with the reviewer sentence `Use <cell> for review.` when the board has a review cell. The review cell is the settings block's `model.review` value as written. A block with no `model.review` line, or with the value `none`, has no review cell, and the sentence MUST then be left out. The conductor MUST NOT resolve the cell. The close and outline instructions MUST carry no reviewer sentence.

#### Scenario: Start instruction names the reviewer
- **WHEN** the settings block holds `model.review: opencode/openai/gpt-6.2-sol#medium`
- **THEN** the start instruction's first line ends with `its task file is the design approval. Use opencode/openai/gpt-6.2-sol#medium for review.`, and its `Review model:` line holds the same cell

#### Scenario: No review cell
- **WHEN** the settings block has no `model.review` line, or holds `model.review: none`
- **THEN** the start instruction's first line ends with `its task file is the design approval.`, and it holds `Review model: none`

### Requirement: Start instruction
The start instruction's first line SHALL be `<c>openspec-ff-change within <c>task-run: plan the task of the issue below; follow its Start section; its task file is the design approval.`, followed by the reviewer sentence when there is one. Its field lines SHALL be, in this order: `Issue:`, `Launch key:`, `Attempt:`, `Branch:`, `Board:`, `Run:`, `Review model:`, `Review rounds:`. `Launch key:` is `<repo>#<issue> attempt <n>` and `Attempt:` the same number: 1 for a claim, `<n>` for a restart. `Review model:` is the review cell as written or `none`, and `Review rounds:` the settings' `reviewRounds`. Its body SHALL name the branch and say that the plan phase is done when the planning files are pushed.

#### Scenario: Claim of a task
- **WHEN** a run claims the task `o/r#15`
- **THEN** its thread's first message holds `Launch key: o/r#15 attempt 1`, `Attempt: 1` and the run's id in `Run:`, and holds no attempt paragraph

### Requirement: Start instruction: restarted attempt
For attempt 2 or more, the start instruction SHALL hold, before the paragraph that loads the task-run skill, the paragraph: "This is attempt <attempt>; the branch keeps the earlier attempts' work. When it already adds a folder under openspec/changes/, continue in that folder and never add a second one. When it already has an open pull request for this issue, that is the task's pull request: update it and open no other." For attempt 1 it MUST NOT hold it.

#### Scenario: Attempt paragraph only on restart
- **WHEN** one thread is launched by a claim and another by a restart of `o/r#108` to attempt 2 for an item in "Run phase" plan
- **THEN** only the second start instruction holds the attempt paragraph

### Requirement: Apply instruction
The apply instruction's first line SHALL be `<c>openspec-apply-change <change> within <c>task-run`, with `<change>` the name of the change folder, followed by `. Use <cell> for review.` when the board has a review cell. Its field lines SHALL be, in this order: `Issue:`, `Launch key:`, `Phase: implement`, `Branch:`, `Head:`, `Board:`, `Run:`, `Review model:`, `Review rounds:`, `Change folder:`. `Head:` is the accepted plan's head or, in a restart, the branch's remote head. It MUST be sent in a fresh session, and its body SHALL say that nothing from earlier turns is available and that the change folder is implemented with the skill of the first line through to its pull request.

#### Scenario: Fresh coding session
- **WHEN** the coding turn after the switch is asked for a codeword given only in the planning turns and written to no file
- **THEN** it cannot give the codeword, and it reads the named change folder

#### Scenario: First line without a review cell
- **WHEN** the change folder is `openspec/changes/add-widget/`, the implement model's instance is `opencode`, and the board has no review cell
- **THEN** the first line is `$openspec-apply-change add-widget within $task-run`

#### Scenario: First line with a review cell
- **WHEN** the same holds and the settings block has `model.review: a/b#high`
- **THEN** the first line is `$openspec-apply-change add-widget within $task-run. Use a/b#high for review.`

### Requirement: Planning instruction
The planning instruction SHALL begin with `<c>rfc-breakdown within <c>task-run: run the planning item of the issue below by its Steps, in a conductor run; the item's Ready status is the confirmation of its conditions.`, followed by the reviewer sentence when there is one. Its field lines MUST be exactly the start instruction's, in the same order. Its body MUST say that the run commits and pushes nothing and is done when it has closed its planning item as completed. For attempt 2 or more it SHALL hold, before the load sentence, the paragraph "This is attempt <attempt>; the worktree's tasks folder and the tracker hold the earlier attempts' work. Continue from the folder when it is there, restore it only when it is gone, and continue: task-publishing continues at the first step not yet true."

#### Scenario: Field lines match the start instruction
- **WHEN** the planning instruction and the start instruction are filled for the same item, attempt, board and settings
- **THEN** their field lines are identical, the planning instruction's first line starts with `/rfc-breakdown within /task-run` for a `claudeAgent` plan model, and for attempt 1 it holds no restart paragraph

#### Scenario: Review sentence
- **WHEN** the settings block holds `model.review: a/b#high`, and then another board has no `model.review` line
- **THEN** the first planning instruction's first line ends `confirmation of its conditions. Use a/b#high for review.`, and the second's ends `confirmation of its conditions.`

#### Scenario: Restarted item run
- **WHEN** an item run is restarted as attempt 2
- **THEN** its planning instruction holds `Attempt: 2` and the restart paragraph

### Requirement: Outline instruction
The outline instruction SHALL begin with `<c>task-publishing within <c>task-run: run the outline item of the issue below as an outline run, in a conductor run: finish its part of Replace outlines from its milestone's replacement table, or ask the owner; an outline is never implemented.` and MUST carry no reviewer sentence. Its field lines MUST be exactly the start instruction's, in the same order. Its body MUST say that the run changes no code and commits and pushes nothing, that it moves the outline's blocker links to the replacing tasks, detaches the outline from the plan item and closes it as not planned with a comment linking them when the plan's replacement table names them, that it asks the owner as a question result when the milestone is not broken down yet or the table leaves the outline out, and that it is done when it has closed the outline. For attempt 2 or more it SHALL hold, before the load sentence, the paragraph "This is attempt <attempt>; the tracker holds the earlier attempts' work. Read the outline's blocker links, its parent and its state again, and continue at the first step of the outline's part of Replace outlines that is not yet true."

#### Scenario: Field lines match the start instruction
- **WHEN** the outline instruction and the start instruction are filled for the same item, attempt, board and settings
- **THEN** their field lines are identical, the outline instruction's first line starts with `/task-publishing within /task-run` for a `claudeAgent` plan model, and for attempt 1 it holds no restart paragraph

#### Scenario: Restarted outline run
- **WHEN** an outline run is restarted as attempt 2
- **THEN** its outline instruction holds `Attempt: 2` and the restart paragraph

### Requirement: Close instruction
The close instruction SHALL begin with `<c>milestone-breakdown within <c>task-run: prepare the close of the milestone of the plan item below by its Close step, in a conductor run; close nothing before the owner's yes.` and MUST carry no reviewer sentence. Its field lines MUST be exactly the start instruction's, in the same order. Its body MUST say that the run commits and pushes nothing, that the owner's yes is asked for as a question result holding the exact closing entry, and that the run is done when it has closed its plan item as completed after that yes. For attempt 2 or more it SHALL hold, before the load sentence, the paragraph "This is attempt <attempt>; the worktree's tasks folder and the tracker hold the earlier attempts' work. Continue from the folder when it is there and restore it only when it is gone. A closing entry already in the plan item's body counts as the owner's yes only as task-run says."

#### Scenario: Field lines match the start instruction
- **WHEN** the close instruction and the start instruction are filled for the same item, attempt, board and settings
- **THEN** their field lines are identical, the close instruction's first line starts with `/milestone-breakdown within /task-run` for a `claudeAgent` plan model, and for attempt 1 it holds no restart paragraph

#### Scenario: No review sentence
- **WHEN** the settings block holds `model.review: a/b#high`
- **THEN** the close instruction's first line ends `close nothing before the owner's yes.`, and its `Review model:` line holds `a/b#high`

#### Scenario: Restarted close run
- **WHEN** a close run is restarted as attempt 2
- **THEN** its close instruction holds `Attempt: 2` and the restart paragraph
