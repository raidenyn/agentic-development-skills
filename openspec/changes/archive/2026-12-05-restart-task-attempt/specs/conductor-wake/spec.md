## ADDED Requirements

### Requirement: Restart a task
The conductor SHALL restart a claimed task as attempt `<n>` when the owner writes `restart <repo>#<issue> attempt <n>` in the conductor thread. It MUST first run the wake's identity, board, settings block, repositories and plan-model checks; an identity failure or a wake-wide gap MUST stop the restart before any write, with the gap's owner step.

#### Scenario: Procedure is documented
- **WHEN** `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` run
- **THEN** all pass, `skills/project-conductor/SKILL.md` has a section "Restart a task" and names the command in its description, and `skills/project-conductor/references/run-github.md` has a section `## Restart` with its commands

#### Scenario: Owner restarts a stopped task
- **WHEN** `o/r#108` is labelled `blocked`, assigned to the agent, with "Attempt" 1 and a "Run thread", and the owner writes `restart o/r#108 attempt 2`
- **THEN** the item ends with "Attempt" 2, "Run phase" plan, Status "In progress", the agent assigned by a new `assigned` event, a new thread titled `o/r#108 attempt 2` in "Run thread", no `blocked` label, and the `## Restart` report names both threads

#### Scenario: Settings block gap
- **WHEN** the board readme block has an unknown key and the owner writes a restart command
- **THEN** nothing is written and the report names the gap with its owner step

### Requirement: Restart a task: report
The restart SHALL end with a `## Restart` report in the conductor thread naming the item, the attempt, the old and new thread ids, the branch, the writes made, and any stop with the command that resumes it.

#### Scenario: Stop reported with its resume command
- **WHEN** a restart to attempt 2 of `o/r#108` stops at a failed write
- **THEN** the report names the completed writes, the failed write with its error, and `restart o/r#108 attempt 2`

### Requirement: Restart a task: preconditions
`<n>` MUST be an integer of 2 or more and at most `maxAttempts`. The item MUST be an open issue on the board that the Ready filter counts as a task, in a repository with exactly one T3 project, a default branch and the agent's push permission, and the plan model MUST resolve. A fresh restart SHALL require "Attempt" `<n>` − 1 and the agent assigned; "Run thread" MAY be empty. Any other state MUST stop the restart before any write, with the facts.

#### Scenario: Above maxAttempts
- **WHEN** `maxAttempts` is 2 and the owner writes `restart o/r#108 attempt 3`
- **THEN** nothing is written and the report gives the owner step: raise `maxAttempts` in the board readme block

#### Scenario: Skipped attempt
- **WHEN** "Attempt" is 1, there is no restart comment, and the owner writes `restart o/r#108 attempt 3` with `maxAttempts` 3
- **THEN** nothing is written and the report says the item is not restartable, with "Attempt" 1

#### Scenario: Work without a thread
- **WHEN** Repair stopped `o/r#108` as "work without a thread", so "Run thread" is empty, "Attempt" is 1 and the agent is assigned, and the owner writes `restart o/r#108 attempt 2`
- **THEN** the restart runs as a fresh one with no old thread

### Requirement: Restart a task: branch
The restart SHALL use the claimed branch by the Judge's rule: the one linked branch, else the single head of the same-repository closing pull requests. Several linked branches, two such heads or an overflowing list MUST stop the restart before any write.

#### Scenario: Several linked branches
- **WHEN** the item has two linked branches and the owner writes a restart command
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
- **WHEN** a restart to attempt 2 completed, a later stop labelled the item `blocked`, and the owner writes `restart o/r#108 attempt 2`
- **THEN** nothing is written and the report says attempt 2 was already restarted and names `restart o/r#108 attempt 3`

### Requirement: Restart a task: finish
With a completion comment for `<n>`, `blocked` set, "Attempt" `<n>`, "Run thread" equal to the comment's `Thread:`, no agent stop comment newer than it and no unanswered question newer than the claim time, the restart SHALL only remove `blocked`.

#### Scenario: Wrong attempt does not finish another restart
- **WHEN** a restart to attempt 2 completed, a restart to attempt 3 stopped part-way with `blocked`, and the owner writes `restart o/r#108 attempt 2`
- **THEN** nothing is written and the report says the item is not restartable, with "Attempt" and "Run thread"

#### Scenario: Label removal failed
- **WHEN** a restart to attempt 2 wrote its completion comment but failed to remove `blocked`, and the owner runs the same command
- **THEN** only `blocked` is removed, and the new thread is not touched

### Requirement: Restart a task: write order
The restart SHALL write in this order, reading each write back; a failure MUST stop it with `blocked` kept:
1. add the label `blocked`;
2. once per `<n>`, the agent comment `Run restarted by the conductor.`, `Attempt: <n>`, `Previous thread: <id or none>`;
3. find the branch's worktree (`t3_worktree_list`, else `git worktree list`), stop the old thread (`t3_thread_interrupt`) and archive it, then check the worktree is clean;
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

### Requirement: Restart a task: claim reset
After the old thread is stopped, the restart SHALL, reading each write back, and a failure MUST stop it with `blocked` kept:
5. clear "Run thread";
6. set "Attempt" to `<n>`;
7. set "Run phase" to plan;
8. set Status "In progress";
9. assign the agent.

#### Scenario: Claim time is reset
- **WHEN** a restart completes
- **THEN** the issue's latest `assigned` event by the agent for the agent is later than every phase report of the old attempt

### Requirement: Restart a task: thread launch
After the claim writes, the restart SHALL, reading each write back, and a failure MUST stop it with `blocked` kept:
10. keep the branch, or link one as the claim does when there is none;
11. launch the thread titled `<repo>#<issue> attempt <n>` with the start instruction for attempt `<n>`, in the worktree step 3 found, else as the claim does;
12. write the thread id to "Run thread";
13. the agent comment `Run restart complete.`, `Attempt: <n>`, `Thread: <id>`;
14. remove the label `blocked`.

#### Scenario: Old worktree reused
- **WHEN** the old thread's worktree still has the claimed branch checked out
- **THEN** the new thread is launched with `workspaceStrategy` `existing_worktree` on that worktree's path

#### Scenario: Launch fails
- **WHEN** the thread launch of step 11 fails
- **THEN** the item keeps `blocked`, "Attempt" `<n>` and the restart comment, and the report names the error and the same restart command to resume

### Requirement: Restart a task: lock kept for a question
Step 14 MUST keep `blocked` when the agent's newest comment starting with `Question from the task thread.` is newer than the claim time and has no newer `Answer from the task thread.` comment, and the report SHALL say that the new thread waits for the owner, with the owner step to run the same command or remove `blocked` after answering.

#### Scenario: New thread asks before the restart ends
- **WHEN** a resumed restart reaches step 14 and the new thread has posted a question on the issue after the restart comment
- **THEN** `blocked` stays and the report says the new thread waits for the owner

### Requirement: Restart a task: stops
A launch-key search that fails, returns a full page or finds several threads MUST stop the restart with `blocked` kept. So MUST a worktree that is the project's main checkout, and a kept branch with no remote ref when no worktree holds it, each with its owner step.

#### Scenario: Several threads with the new launch key
- **WHEN** a resume's search finds two live threads titled `o/r#108 attempt 2`
- **THEN** the restart stops with `blocked` kept and launches nothing

### Requirement: Restart a task: resume
A resume SHALL skip each write whose state already holds, MUST NOT write a second restart comment, and SHALL reuse a live thread titled exactly with the new launch key. It MUST take the old thread only from the comment's `Previous thread:` line and MUST NOT stop or archive a thread titled with the new launch key.

#### Scenario: Resume after the thread was recorded
- **WHEN** a restart to attempt 2 stopped after writing the new thread to "Run thread", and the owner runs the same command
- **THEN** the new thread is neither interrupted nor archived, and `blocked` is removed

#### Scenario: Resume after the launch, before Run thread
- **WHEN** a restart to attempt 2 stopped after launching the new thread but before writing "Run thread", and the new thread has sent its plan report
- **THEN** the resume does not unassign or assign the agent, writes the new thread to "Run thread", and the report stays newer than the claim time

#### Scenario: Resume while the new thread has uncommitted files
- **WHEN** a restart to attempt 2 stopped after the launch, the new thread has uncommitted files in the reused worktree, and the owner runs the same command
- **THEN** no clean check runs, the new thread is not interrupted, and `blocked` is removed

#### Scenario: Resume after a failed launch
- **WHEN** a restart to attempt 2 stopped at the launch, and the owner writes `restart o/r#108 attempt 2` again
- **THEN** no second comment is written, "Attempt" stays 2, one thread titled `o/r#108 attempt 2` is launched, and `blocked` is removed last

### Requirement: Restart a task: resume by attempt
A resume SHALL decide by "Attempt", never by the thread search: at `<n>` − 1 it runs steps 3, 4, 5 and 9 as a fresh restart; at `<n>` it skips the worktree check and step 4, skips step 5 when "Run thread" names the new thread, and runs step 9 only when the agent is not assigned.

#### Scenario: Search misses the recorded new thread
- **WHEN** "Attempt" is 2, "Run thread" names the attempt-2 thread, the launch-key search does not return it, and the owner runs the same command
- **THEN** "Run thread" is not cleared, the agent is not unassigned, and no second thread is launched

### Requirement: Restart a task: old thread already gone
An old thread that is already archived or gone SHALL count as stopped at step 3, and the branch's worktree MUST still be looked up, through git when T3 does not give it. A "Run thread" whose title is not a launch key of this issue MUST NOT be stopped or archived.

#### Scenario: Old thread already archived
- **WHEN** a resume's old thread was archived by the earlier run
- **THEN** step 3 counts as done, and the worktree of the branch is still found and reused

#### Scenario: Old thread missing
- **WHEN** "Run thread" names a thread that T3 answers `thread_not_found` for, and its worktree still has the branch checked out
- **THEN** the worktree is found with `git worktree list` and reused

### Requirement: Drop reports from an earlier attempt
A collected, well-formed report for a task with a complete claim whose attempt is lower than the item's "Attempt" SHALL be answered `earlier-attempt`, whatever its sender and whether or not the item is labelled `blocked`. The answer MUST write nothing and send nothing, and it MUST NOT stop the task; the wake report lists it.

#### Scenario: Old thread reports after a restart
- **WHEN** R1 has "Attempt" 2 and a new "Run thread", and R1's attempt-1 thread sends `phase-done o/r#1 attempt=1 phase=plan seq=1 head=<sha>` after the restart
- **THEN** the report is answered `earlier-attempt`, R1 gets no `blocked` label and no comment, and nothing is sent

#### Scenario: Documented judge script
- **WHEN** the `judge.jq` of `run-github.md` runs on fixtures with "Attempt" 2
- **THEN** it prints `earlier-attempt` for an attempt-1 report from any sender and `stop wrong-attempt` for an attempt-3 report

#### Scenario: Earlier attempt while blocked
- **WHEN** R1 is labelled `blocked`, has "Attempt" 2, and an attempt-1 report is collected
- **THEN** the report is answered `earlier-attempt`, not kept for a later wake

### Requirement: Start instruction: attempt
The `<attempt>` of the start instruction's launch key, `Attempt:` line and report line SHALL be 1 for a claim and `<n>` for a restart to attempt `<n>`.

#### Scenario: Claim sends attempt 1
- **WHEN** a claim launches a thread for `o/r#15`
- **THEN** its start instruction holds `Launch key: o/r#15 attempt 1`, `Attempt: 1` and `attempt=1` in the report line

### Requirement: Start instruction: restarted attempt
For attempt 2 or more, the start instruction SHALL hold, before the paragraph that loads the task-run skill, the paragraph: "This is attempt <attempt>; the branch keeps the earlier attempts' work. When it already adds a folder under openspec/changes/, continue in that folder and never add a second one. When it already has an open pull request for this issue, that is the task's pull request: update it and open no other." For attempt 1 it MUST NOT hold it.

#### Scenario: Attempt paragraph only on restart
- **WHEN** one thread is launched by a claim and another by `restart o/r#108 attempt 2`
- **THEN** only the second start instruction holds the attempt paragraph

## MODIFIED Requirements

### Requirement: Blocked items are not advanced
Advance SHALL NOT act on a report for an item labelled `blocked`. It MUST report the item as waiting for the owner, and act on a kept matching report at the first wake after the label is gone. A report from an earlier attempt is the exception: it is answered `earlier-attempt` and not kept.

#### Scenario: Owner removes the label
- **WHEN** a stopped item's `blocked` label is removed and its newest report matches the record
- **THEN** the next wake acts on that report

### Requirement: Which reports are judged: collection
It SHALL collect the triggering message and the reports since the claim of every open item with a "Run thread", drop those whose stop an agent comment already records (message id, line, sender), answer `earlier-attempt` to those whose attempt is lower than the item's "Attempt", keep per item only the newest from the recorded thread for the current attempt, and judge the rest one at a time.

#### Scenario: Superseded report
- **WHEN** the recorded thread sent two plan reports for attempt 1, with different heads
- **THEN** only the newer one is judged, and the older one is reported as superseded and does not stop the task

#### Scenario: Report older than a restart
- **WHEN** a task was restarted to attempt 2, and attempt 1's plan report was sent before the restart's `assigned` event
- **THEN** the report is not collected

### Requirement: Answer order
Advance SHALL answer each judged report with the first that applies, in this order: finish a half-done switch; stop for a foreign sender or a later attempt; already handled; act; not idle yet; stop for another mismatch; report only. A report from an earlier attempt is answered `earlier-attempt` before this order applies.

#### Scenario: Half-done switch
- **WHEN** the recorded thread's report for the current attempt is judged, the thread holds the apply message for this launch key and head, and "Run phase" is plan
- **THEN** "Run phase" is set to implement, and nothing is sent or switched

### Requirement: Stop for a foreign sender or a wrong attempt
A report for a complete claim whose attempt is not lower than "Attempt" SHALL stop the task, whatever its phase, when its sender is not "Run thread" or its attempt is higher than "Attempt": the label `blocked` and an agent comment quoting the message id, the line and the sender, with the reason and the phase to resume in.

#### Scenario: Report from another thread
- **WHEN** R2's "Run phase" is implement and a `phase=plan` report for R2's current attempt comes from a thread other than its "Run thread"
- **THEN** R2 gets `blocked` and the agent comment, and a later wake does not stop it again for the same message

#### Scenario: Wrong attempt
- **WHEN** R1's "Run phase" is implement and "Attempt" is 1, and R1's recorded thread sends a `phase=plan attempt=2` report
- **THEN** R1 is stopped and reported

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
- **WHEN** a thread is launched by `restart o/r#108 attempt 2`
- **THEN** its launch key is `o/r#108 attempt 2`, it holds `Attempt: 2`, the attempt paragraph, and the report line `phase-done o/r#108 attempt=2 phase=plan seq=1 head=<sha of your pushed commit>`

### Requirement: Wake report
Every wake SHALL end with a report that lists:
- the trigger;
- the items repaired, with each action;
- the threads settled, and every issue labelled for a merge that left it open;
- the items started, with their thread ids;
- the items not started, each with its reason;
- the answer given to each report, `earlier-attempt` included;
- half-made claims;
- the state of the triggers when this wake changed them or checked them;
- gaps with their owner steps.

#### Scenario: Wake with nothing to do
- **WHEN** nothing needs repair or settling, no item is startable, and no report is pending
- **THEN** the report says so and lists every skipped item with its reason

#### Scenario: Earlier-attempt answer listed
- **WHEN** a wake answers a report `earlier-attempt`
- **THEN** the Report answers list holds the issue, the message id, the sender and `earlier-attempt`
