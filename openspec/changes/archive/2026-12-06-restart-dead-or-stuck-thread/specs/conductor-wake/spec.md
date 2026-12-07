## ADDED Requirements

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
Every restart, the owner's command and the wake's alike, SHALL resume in the item's "Run phase". A thread it launches SHALL get:
- `plan` or empty: the plan model and the start instruction for attempt `<n>`;
- `implement` or `care`: the implement model and the apply instruction, with `Launch key:` for attempt `<n>`, `Head:` the remote head of the claimed branch, and the branch's one change folder.

In `implement` and `care` the restart MUST stop before any write when the item has no claimed branch, the branch has no remote head, it has pull requests of the same repository and none is open, or "Run phase" is care and it has none. Any other "Run phase" MUST stop it too. These conditions SHALL NOT be checked on a finish, or when a resume at `<n>` reuses its replacement thread.

#### Scenario: Restart in plan
- **WHEN** an item in "Run phase" plan is restarted as attempt 2
- **THEN** its thread runs on the plan model with the start instruction for attempt 2

#### Scenario: Restart in care
- **WHEN** an item in "Run phase" care with an open pull request and a missing thread is restarted as attempt 2
- **THEN** its thread runs on the implement model with the apply instruction, "Run phase" stays care, and the thread arms or watches that pull request again

#### Scenario: Pull request closed
- **WHEN** an item in "Run phase" implement has one pull request from its branch and it is closed without a merge
- **THEN** the restart writes none of its writes; the owner's command reports the reason, and a wake stops the item with it

#### Scenario: Owner restarts in implement
- **WHEN** the owner writes `restart o/r#108 attempt 2` for an item in "Run phase" implement
- **THEN** the thread is launched as a wake would launch it, and "Run phase" stays implement


### Requirement: Restart a task: resume change folder
In `implement` and `care` the branch's change folder SHALL be the one folder directly under `openspec/changes/` or `openspec/changes/archive/` that the tree of the remote head holds and the tree of its merge base with the default branch does not. None or several MUST stop the restart with Switch's reasons. The apply instruction's `Change folder:` line SHALL name that folder, and its first line the change's name, without `archive/` and the date prefix. The folder MUST be read before any write, and again after the old thread stopped. Neither read is made on a finish, or when a resume at `<n>` reuses its replacement thread.

#### Scenario: Archived change
- **WHEN** the branch adds only `openspec/changes/archive/2026-12-06-add-widget/`
- **THEN** the first line names `add-widget`, and the instruction holds `Change folder: openspec/changes/archive/2026-12-06-add-widget/`

#### Scenario: Several change folders
- **WHEN** the branch adds `openspec/changes/add-widget/` and `openspec/changes/fix-judge/`
- **THEN** the restart stops and names both


### Requirement: Stuck threads
After Advance and before Start, a wake SHALL judge each live thread of an item that Repair left `ok` or `recorded`, in "Run phase" plan or implement. A thread is stuck when it is not running, has no pending request and no background work, and its newest activity is older than 2 × `reconcileMinutes`. A thread whose newest turn ended `failed` is stuck at once, with the reason `error`, unless it runs again or has a pending request. Its newest activity is the newest of its last activity item and its newest run's times; the thread's own `updatedAt` MUST NOT be used. A stuck thread's item goes through "Automatic restart: gate".

An item labelled `blocked`, one in `care`, and one whose pull request body says that the owner ended the current attempt's care MUST NOT be judged stuck.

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
- **WHEN** `reconcileMinutes` is 30 and an idle thread in implement last changed 59 minutes ago
- **THEN** it is not restarted

#### Scenario: Idle for longer than the stuck time
- **WHEN** `reconcileMinutes` is 30 and an idle thread in implement with no pending request last changed 61 minutes ago
- **THEN** its item is restarted with the reason `stuck`

#### Scenario: Newest turn failed
- **WHEN** the newest turn of a thread in plan ended `failed` a minute ago
- **THEN** its item is restarted with the reason `error`

#### Scenario: Owner took the pull request over
- **WHEN** an item in implement has an open pull request whose body holds `Care: attempt 1; ended by the owner.`, "Attempt" is 1 and its thread is idle for 5 hours
- **THEN** the item is not restarted


### Requirement: Stuck threads: reports come first
The Stuck step SHALL NOT run in a wake in which Advance did not run. It MUST skip an item whose reports could not be read in this wake, and one with a judged report whose route is not `recorded`, `superseded`, `earlier-attempt` or `handled`.

#### Scenario: Report not answered yet
- **WHEN** a planned thread is idle for 2 hours and its matching plan report was answered in this wake with a failed model switch
- **THEN** the item is skipped by the Stuck step, and the report is judged again at the next wake

#### Scenario: Implement model does not resolve
- **WHEN** the implement model does not resolve, so Advance does not run
- **THEN** no thread is judged stuck, and the report says why


### Requirement: Automatic restart: gate
For a dead or stuck item, a wake SHALL decide in this order:
1. a wake-wide gap, or a repository without exactly one T3 project, a default branch or push: report the item with the owner step, and write nothing;
2. a fact changed since the board read, or a read that failed: unknown, write nothing;
3. the owner ended care of the current attempt: leave a stuck item alone, and stop a dead one;
4. "Automatic restart: once per attempt" forbids it: stop;
5. "Attempt" + 1 is above `maxAttempts`: stop, with "attempts used up: <Attempt> of <maxAttempts>";
6. "Attempt" empty, the agent not assigned, or another precondition of "Restart a task" that does not hold: stop with that reason;
7. the model of the resume phase does not resolve: report the item with the owner step, and write nothing;
8. otherwise restart it as a fresh restart to "Attempt" + 1.

For a stuck item the thread MUST be read and judged again right before the first write. A stop SHALL write the label `blocked` and the comment of Repair's stops, with `Step: Repair.` for a dead item and `Step: Restart.` for a stuck one, its reason starting with what was found. A failed restart MUST keep `blocked` and be reported with its completed writes and the owner's command that resumes it, and it stops that item, never the wake.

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
A wake SHALL NOT start an attempt `<n>` for which the agent's restart comment exists, and SHALL NOT resume an unfinished restart. When such an item is dead or stuck and not `blocked`, it MUST be stopped with a reason that names the command `restart <repo>#<issue> attempt <n>`. The same holds when the restart to the current "Attempt" has no completion comment.

#### Scenario: Two wakes in a row
- **WHEN** a wake restarted an item as attempt 2 and the next wake runs
- **THEN** the second wake finds the new thread live and restarts nothing

#### Scenario: Restart comment present
- **WHEN** "Attempt" is 1, "Run thread" is archived, the agent's restart comment for attempt 2 exists and `blocked` was removed by hand
- **THEN** no thread is launched, and the item is stopped with a reason that names `restart o/r#7 attempt 2`


### Requirement: Restart decision fences
`skills/project-conductor/references/run-github.md` SHALL hold documented fences for the decision on a set "Run thread", the stuck decision, the skip of items with open reports, the resume phase, the change folder, the gate and the slot count. The integration tests SHALL run those fences on fixtures.

#### Scenario: Fences run by the tests
- **WHEN** `pnpm run test:integration` runs
- **THEN** it extracts each of these fences from `run-github.md` and runs it on fixtures of dead, stuck, waiting, running and exhausted items


## MODIFIED Requirements

### Requirement: Wake procedure exists
The skill `project-conductor` SHALL hold a procedure "Run one wake" with one section per step, in this order: Repair, Settle, Advance, Stuck, Start.
- The commands MUST be in `skills/project-conductor/references/run-github.md`.
- The skill's description MUST name the wake triggers: the webhook, the timer, a phase report and a manual wake.

#### Scenario: Validators accept the skill
- **WHEN** `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` run
- **THEN** all pass, and `SKILL.md` has the sections Repair, Settle, Advance, Stuck and Start in that order


### Requirement: Parallel limit
The conductor SHALL count as in use every open board issue that is assigned to the agent account or has a non-empty "Run thread", whatever its Status and repository, except an issue labelled `blocked` whoever added it; an issue whose labels overflow their page stays in use. An item whose restart reached its first write in this wake SHALL count as in use for the rest of the wake, whatever its labels, assignees and "Run thread".

#### Scenario: A waiting run frees its slot
- **WHEN** `maxParallel` is 2, two issues are assigned to the agent account with a "Run thread", one of them labelled `blocked`, and one Ready candidate passes both guards
- **THEN** in use is 1, one slot is free, and the candidate is claimed

#### Scenario: Labels overflow
- **WHEN** an issue assigned to the agent account has more labels than the board read returned
- **THEN** it counts as in use

#### Scenario: Restarted item keeps its slot
- **WHEN** `maxParallel` is 1, a wake's restart of `o/r#7` failed part-way and left it `blocked` and unassigned, and `o/r#9` is Ready
- **THEN** `o/r#7` counts as in use and `o/r#9` stays Ready in that wake


### Requirement: Answer order
Advance SHALL answer each judged report with the first that applies, in this order: finish a half-done switch; stop for a foreign sender or a later attempt; already handled; act; care; not idle yet; stop for another mismatch; report only. Before every other answer, a report of an item that Repair found dead in this wake is answered `report-only`, "its thread is gone", and nothing is written or sent for it. Otherwise, before this order applies, a report of an item whose `finish-switch` write of implement or `care` write failed earlier in the wake (Act's write excluded) is answered `phase-unknown`, and otherwise a report from an earlier attempt is answered `earlier-attempt`; `phase-unknown` wins when both apply.

#### Scenario: Half-done switch
- **WHEN** the recorded thread's report for the current attempt is judged, the thread holds the apply message for this launch key and head (for an implement report: this launch key and a `Phase: implement` line, with any head), and "Run phase" is plan
- **THEN** "Run phase" is set to implement, and nothing is sent or switched

#### Scenario: Care before report only
- **WHEN** the recorded thread's implement report for the current attempt matches on an item in "Run phase" implement
- **THEN** it is answered `care`, not `report-only`

#### Scenario: Report of a dead thread
- **WHEN** Repair found `o/r#7` dead, could only report it because the plan model does not resolve, and a matching plan report of its archived "Run thread" is kept
- **THEN** the report is answered `report-only`, and the archived thread gets no model switch and no message


### Requirement: Wake report
Every wake SHALL end with a report that lists:
- the trigger;
- the items repaired, with each action;
- the threads settled, and every issue labelled for a merge that left it open;
- the items restarted, each with its attempt, its reason (`dead`, `stuck` or `error`) with the detail, the phase it resumed in, and its old and new threads;
- the result of the Stuck step for each item it judged, or why the step did not run;
- the items started, with their thread ids;
- the items not started, each with its reason;
- the answer given to each report, `earlier-attempt`, `care` and `phase-unknown` included, both answers when a report gets `finish-switch` and then `care`;
- half-made claims;
- the state of the triggers when this wake changed them or checked them;
- gaps with their owner steps.

#### Scenario: Wake with nothing to do
- **WHEN** nothing needs repair or settling, no item is startable, and no report is pending
- **THEN** the report says so and lists every skipped item with its reason

#### Scenario: Earlier-attempt answer listed
- **WHEN** a wake answers a report `earlier-attempt`
- **THEN** the Report answers list holds the issue, the message id, the sender and `earlier-attempt`

#### Scenario: Care answer listed
- **WHEN** a wake answers a report `care`
- **THEN** the Report answers list holds the issue, the message id, the sender, `care` and the thread id

#### Scenario: Restart listed
- **WHEN** a wake restarted `o/r#7` as attempt 2 because its thread was missing
- **THEN** the Restarted list holds `o/r#7`, attempt 2, `dead`, "Run thread <id> is missing", the phase, the old thread and the new thread


### Requirement: Repair half-made claims: results
Results:
- A read error, a search error or 50 matches MUST be treated as unknown: skip and report.
- Only an explicit "not found" counts as missing.
- **"Run thread" set:** a thread that exists, is not archived and has the launch key as its title needs nothing. A different title MUST stop the item, archived or not. A missing thread, or an archived one with the launch key as its title, is dead: it goes through "Automatic restart: gate" with the reason `dead`.
- **"Run thread" empty, one exact match:** MUST be recorded in "Run thread" and read back.

#### Scenario: Thread launched, Run thread empty
- **WHEN** a thread titled with the launch key exists and "Run thread" is empty
- **THEN** the wake writes that thread's id to "Run thread", and no second thread is started

#### Scenario: Run thread missing, attempts left
- **WHEN** "Run thread" names a thread T3 answers `thread_not_found` for, "Attempt" is 1 and `maxAttempts` is 2
- **THEN** the wake restarts the item as attempt 2, and the restart comment holds `Reason: dead`

#### Scenario: Run thread missing, attempts used up
- **WHEN** "Run thread" is missing, "Attempt" is 2 and `maxAttempts` is 2
- **THEN** the item gets the label `blocked` and a comment with `Step: Repair.` whose reason names the missing thread and "attempts used up: 2 of 2", and no thread is launched

#### Scenario: Run thread with another title
- **WHEN** "Run thread" names a thread whose title is not the launch key
- **THEN** the item is stopped as before and is not restarted


### Requirement: Repair half-made claims: release and reports
- **"Run thread" empty, no match:** the claim MUST be released only when there is no claimed branch, or the claimed branch has no commits beyond its base and no pull request. A branch with work, or with no linked branch a closing pull request that is not cross-repository, is dead, "work without a thread": it goes through "Automatic restart: gate" with the reason `dead`.
- **More than one match, or more than one linked branch,** MUST stop the item.
- **No T3 project, or several, for the issue's repository:** the item MUST be reported only. It MUST NOT be searched without a `projectId`, released or stopped.

#### Scenario: Issue assigned by hand with no thread
- **WHEN** a keyed issue is assigned to the agent with an empty "Run thread", no thread has its launch key, and it has no branch
- **THEN** the wake releases the claim and does not launch a second thread for it in Repair

#### Scenario: Repository without a T3 project
- **WHEN** a claimed issue's repository has no T3 project
- **THEN** Repair reports it and makes no write

#### Scenario: Branch with commits and no thread
- **WHEN** "Run thread" is empty, no thread has the launch key, the linked branch has commits, "Attempt" is 1 and `maxAttempts` is 2
- **THEN** the wake restarts the item as attempt 2 with `Previous thread: none` and `Reason: dead`


### Requirement: Wake order
A wake SHALL run in this order:
1. preflight;
2. the identity check;
3. Repair, with the restarts of dead threads;
4. Settle;
5. the board read again;
6. the end-of-board check;
7. Advance;
8. Stuck, with the restarts of stuck threads, skipped when Advance did not run;
9. Start, skipped at the end of the board;
10. the automatic trigger check when its condition holds;
11. the wake report.

#### Scenario: End found in a wake
- **WHEN** the end-of-board check holds
- **THEN** Start does not run, Advance does, and the triggers are disabled after Advance

#### Scenario: Plan report kept through an outage
- **WHEN** the conductor was down for 3 hours and the next wake finds a planned thread idle since then, with its matching plan report kept
- **THEN** Advance answers the report `act` first, and the thread is not restarted


### Requirement: Restart a task
The conductor SHALL restart a claimed task as attempt `<n>` when the owner writes `restart <repo>#<issue> attempt <n>` in the conductor thread, and by itself in a wake as "Automatic restart: gate" says. Both SHALL use the same writes. It MUST first run the wake's identity, board, settings block and repositories checks; an identity failure or a wake-wide gap MUST stop the restart before any write, with the gap's owner step.

#### Scenario: Procedure is documented
- **WHEN** `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` run
- **THEN** all pass, `skills/project-conductor/SKILL.md` has a section "Restart a task" and names the command in its description, and `skills/project-conductor/references/run-github.md` has a section `## Restart` with its commands

#### Scenario: Owner restarts a stopped task
- **WHEN** `o/r#108` is labelled `blocked`, assigned to the agent, with "Attempt" 1, "Run phase" plan and a "Run thread", and the owner writes `restart o/r#108 attempt 2`
- **THEN** the item ends with "Attempt" 2, "Run phase" plan, Status "In progress", the agent assigned by a new `assigned` event, a new thread titled `o/r#108 attempt 2` in "Run thread", no `blocked` label, and the `## Restart` report names both threads

#### Scenario: Settings block gap
- **WHEN** the board readme block has an unknown key and the owner writes a restart command
- **THEN** nothing is written and the report names the gap with its owner step


### Requirement: Restart a task: preconditions
`<n>` MUST be an integer of 2 or more and at most `maxAttempts`. The item MUST be an open issue on the board that the Ready filter counts as a task, in a repository with exactly one T3 project, a default branch and the agent's push permission. A restart that may launch a thread MUST also pass the launch-only checks of "Restart a task: replacement thread". A fresh restart SHALL require "Attempt" `<n>` − 1 and the agent assigned; "Run thread" MAY be empty. Any other state MUST stop the restart before any write, with the facts.

#### Scenario: Above maxAttempts
- **WHEN** `maxAttempts` is 2 and the owner writes `restart o/r#108 attempt 3`
- **THEN** nothing is written and the report gives the owner step: raise `maxAttempts` in the board readme block

#### Scenario: Skipped attempt
- **WHEN** "Attempt" is 1, there is no restart comment, and the owner writes `restart o/r#108 attempt 3` with `maxAttempts` 3
- **THEN** nothing is written and the report says the item is not restartable, with "Attempt" 1

#### Scenario: Work without a thread
- **WHEN** Repair stopped `o/r#108` as "work without a thread", so "Run thread" is empty, "Attempt" is 1 and the agent is assigned, and the owner writes `restart o/r#108 attempt 2`
- **THEN** the restart runs as a fresh one with no old thread


### Requirement: Restart a task: write order
The restart SHALL write in this order, reading each write back; a failure MUST stop it with `blocked` kept:
1. add the label `blocked`;
2. once per `<n>`, the agent comment `Run restarted by the conductor.`, `Attempt: <n>`, `Previous thread: <id or none>`, `Reason: <dead, stuck, error or owner>`;
3. find the branch's worktree (`t3_worktree_list`, else `git worktree list`), stop the old thread (`t3_thread_interrupt`), release its watch on each open pull request of the branch (`unwatch_pull_request`, a failure being reported only) and archive it, then check the worktree is clean and, in `implement` and `care`, holds the branch's remote head;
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
- **WHEN** the owner writes `restart o/r#108 attempt 2`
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
- **THEN** the issue's latest `assigned` event by the agent for the agent is later than every phase report of the old attempt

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
- **THEN** the new thread is launched with `workspaceStrategy` `existing_worktree` on that worktree's path

#### Scenario: Launch fails
- **WHEN** the thread launch of step 11 fails
- **THEN** the item keeps `blocked`, "Attempt" `<n>` and the restart comment, and the report names the error and the same restart command to resume

#### Scenario: Launched in implement
- **WHEN** a restart to attempt 2 of `o/r#108` in "Run phase" implement launches its thread
- **THEN** the thread runs on the implement model, its first message is the apply instruction with `Launch key: o/r#108 attempt 2`, `Head:` the remote head and the branch's one change folder, and no second change folder or pull request is opened


### Requirement: Restart a task: stops
A launch-key search that fails, returns a full page or finds several threads MUST stop the restart with `blocked` kept and launch nothing. So MUST a worktree that is the project's main checkout, and a kept branch with no remote ref, in `plan` only when no worktree holds it, each with its owner step.

#### Scenario: Several threads with the new launch key
- **WHEN** a resume's search finds two live threads titled `o/r#108 attempt 2`
- **THEN** the restart stops with `blocked` kept and launches nothing


### Requirement: Restart a task: resume by attempt
A resume SHALL decide by "Attempt", never by the thread search, whether the claim was already reset: at `<n>` − 1 it runs steps 3, 4, 5 and 9 as a fresh restart; at `<n>` it checks the worktree only right before a launch at step 11, skips step 4, skips step 5 when there is a replacement thread, and runs step 9 only when the agent is not assigned.

#### Scenario: Search misses the recorded new thread
- **WHEN** "Attempt" is 2, "Run thread" names the attempt-2 thread, the launch-key search does not return it, and the owner runs the same command
- **THEN** "Run thread" is not cleared, the agent is not unassigned, and no second thread is launched

#### Scenario: Search finds the replacement
- **WHEN** "Attempt" is 2, "Run thread" does not name the attempt-2 thread, and the launch-key search finds one live thread titled `o/r#108 attempt 2`
- **THEN** "Run thread" is not cleared, the agent is not unassigned, and is assigned only when it was not, and the search-found thread is written to "Run thread"


### Requirement: Start instruction
The start instruction SHALL name:
- on its first line, `<c>openspec-ff-change within <c>task-run: plan the task of the issue below; follow its Start section; its task file is the design approval.`;
- the issue URL, the launch key `<repo>#<issue> attempt <attempt>`, the attempt and the branch;
- the board URL, on a line `Board:`;
- the conductor thread id;
- the exact phase report line to send, with `attempt=<attempt>` and `head` left for the thread to fill, followed by the new wake sentence.

#### Scenario: Thread receives the start instruction
- **WHEN** a thread is launched by a claim
- **THEN** its first message starts with `<c>openspec-ff-change within <c>task-run`, and names the issue, the launch key, the branch, the board, the conductor thread id, the review model, the review rounds and the report line, all with attempt 1, and holds no attempt paragraph

#### Scenario: Restarted thread receives the start instruction
- **WHEN** a thread is launched by `restart o/r#108 attempt 2` for an item in "Run phase" plan
- **THEN** its launch key is `o/r#108 attempt 2`, it holds `Attempt: 2`, the attempt paragraph, and the report line `phase-done o/r#108 attempt=2 phase=plan seq=1 head=<sha of your pushed commit>`


### Requirement: Start instruction: restarted attempt
For attempt 2 or more, the start instruction SHALL hold, before the paragraph that loads the task-run skill, the paragraph: "This is attempt <attempt>; the branch keeps the earlier attempts' work. When it already adds a folder under openspec/changes/, continue in that folder and never add a second one. When it already has an open pull request for this issue, that is the task's pull request: update it and open no other." For attempt 1 it MUST NOT hold it.

#### Scenario: Attempt paragraph only on restart
- **WHEN** one thread is launched by a claim and another by `restart o/r#108 attempt 2` for an item in "Run phase" plan
- **THEN** only the second start instruction holds the attempt paragraph


### Requirement: Restart a task: report
The owner's restart command SHALL end with a `## Restart` report in the conductor thread naming the item, the attempt, its reason, the phase it resumes in, the old and new thread ids, the branch, the writes made, and any stop with the command that resumes it. A restart in a wake SHALL be listed in the wake report instead.

#### Scenario: Stop reported with its resume command
- **WHEN** a restart to attempt 2 of `o/r#108` stops at a failed write
- **THEN** the report names the completed writes, the failed write with its error, and `restart o/r#108 attempt 2`


### Requirement: Models are resolved, never substituted
The conductor SHALL resolve only the roles a step uses: plan for Start, implement for Advance, and for a restart that may launch a thread the model of its resume phase.
- A model line MUST be `<providerInstanceId>/<model id>#<effort>`, split at the first `/` and at the last `#`. All three parts MUST be non-empty.
- It MUST match one model of that provider exactly in `orchestrator_capabilities`, searched by the model id.

A bare name, no match, or an effort that no option of that model offers MUST stop that step and be reported; for a restart in a wake it MUST stop only that item. A model MUST NOT be substituted.

#### Scenario: Provider-qualified implement model
- **WHEN** `model.implement` is `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high`
- **THEN** the switch uses instance `opencode`, model `ollama-cloud/deepseek-v4.1-flash:1017`, and the option whose values include `high`

#### Scenario: Bare model name
- **WHEN** `model.plan` is `Opus-5.5`
- **THEN** no thread is started, and the report names the line and asks for `<provider>/<model>#<effort>`
