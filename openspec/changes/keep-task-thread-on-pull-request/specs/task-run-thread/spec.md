## MODIFIED Requirements

### Requirement: Implement from the saved files
On the apply instruction, the thread SHALL read the named change folder and implement it with `openspec-apply-change`, in the same worktree and branch, through the schema's ship flow until its pull request is ready and auto-merge is armed, or the flow reports that auto-merge cannot be armed. It MUST NOT rely on anything said in the planning turns that is not in the files. From that point the thread cares for the pull request as "Care entry after arming" and "Care on a pull request wake" say.

#### Scenario: Coding turn after the switch
- **WHEN** the apply instruction arrives after the switch
- **THEN** the turn runs on the implement model in the same worktree, loads `openspec-apply-change` for the change named on its first line, and reads the change folder it was pointed to

#### Scenario: End of the implement phase
- **WHEN** the ship flow has marked the pull request ready and armed auto-merge
- **THEN** the thread records `pr-armed`, makes the care entry and ends its turn

### Requirement: Hand-offs recorded in the mark
The thread SHALL set the mark's `handoff`:
- to `plan-reported` once the phase report is sent;
- to `pr-armed` once the ship flow has marked the pull request ready and armed auto-merge, or has reported that auto-merge cannot be armed;
- to `waiting` when it asks the owner by "Ask the owner in the task thread", and back to `null` when the answer arrives.

A thread in care ("Care report sent exactly once") SHALL end every turn with `handoff` `pr-armed`, except a turn that asks the owner, which ends with `waiting`; after the answer handshake, it SHALL record `pr-armed` again before it ends the turn. No other `handoff` value is used.

A plain stop (a failed worktree check, a failed follow-up write, a stop before the run mark is written for the phase) SHALL record no hand-off.

#### Scenario: Plan reported
- **WHEN** the phase report is sent
- **THEN** the mark's `handoff` reads `plan-reported`, and the turn ends

#### Scenario: Pull request armed
- **WHEN** the ship flow marks the pull request ready and arms auto-merge
- **THEN** the mark's `handoff` reads `pr-armed`, and the turn ends

#### Scenario: Waiting for the owner
- **WHEN** the thread asks the owner because the policy says ask, or because a reconcile or plan gate stops for the owner
- **THEN** the mark's `handoff` reads `waiting`, and the turn ends without being held

#### Scenario: Answer in care
- **WHEN** the thread asked the owner while in care, and the owner answers
- **THEN** the thread goes on by the schema's rules, and when it ends the turn the mark's `handoff` reads `pr-armed`

#### Scenario: Stopped, not asking
- **WHEN** a write fails while the thread creates the follow-up
- **THEN** the thread records no hand-off and ends its turn; a reminder blocks at most once in that phase

### Requirement: Skill holds only the protocol
`skills/task-run/SKILL.md` MUST hold only the conductor protocol and SHALL stay under about 80 lines; the Ask the owner commands SHALL live in `skills/task-run/references/ask-owner-github.md`, the run mark's fields and commands in `references/run-mark.md`, the follow-up steps in `references/follow-up-github.md`, and the care steps in `references/care-github.md`. For the phases it SHALL say only when to hand off: when the planning skill reaches the schema's plan step, and when the ship flow has armed auto-merge or reported that it cannot, after which the care steps apply.

#### Scenario: Skill length
- **WHEN** `wc -l skills/task-run/SKILL.md` runs
- **THEN** it prints at most 85 lines

### Requirement: Wait by ending the turn: pull request
To wait on the pull request's checks, the thread SHALL call T3's `watch_pull_request` once per wait with `until: "checks"` and end the turn where that tool exists, except in care, where the standing `until: "merged"` watch covers every wait and no `until: "checks"` watch is called; with no required check there is no check to wait for, and it SHALL NOT end the turn to wait on checks. `skills/task-run/SKILL.md` SHALL name it.

#### Scenario: Waiting on checks with T3
- **WHEN** the thread must wait for the pull request's checks before arming and T3's `watch_pull_request` tool exists
- **THEN** it calls `watch_pull_request` once for the pull request and ends its turn

#### Scenario: Waiting on checks in care
- **WHEN** the thread in care pushed a fix and must wait for its checks
- **THEN** it calls no watch and ends its turn; the `until: "merged"` watch wakes it

## ADDED Requirements

### Requirement: Care entry after arming
In a conductor run, in the turn that records `pr-armed`, the thread SHALL, in this order: write the entry line `Care: attempt <a>, entered at <sha> on <UTC time>.` in a `## Conductor run` section of the pull request body, keeping the rest of the body, `<sha>` being the head the ready gate held for; call T3's `watch_pull_request` once with `until: "merged"`, a refusal for a pull request that is already merged or closed counting as done; send the care report; complete the line with `; watched and reported.`. The watch SHALL come before the report, so the conductor writes `care` only for a thread that holds a watch.

#### Scenario: Entry after arming
- **WHEN** the ship flow arms auto-merge for an open pull request
- **THEN** the thread records `pr-armed`, writes the entry line, calls `watch_pull_request` with `until: "merged"`, sends the care report, completes the line and ends its turn

#### Scenario: Auto-merge cannot be armed
- **WHEN** the ship flow reports that auto-merge cannot be armed
- **THEN** the thread records `pr-armed` and makes the same entry

#### Scenario: Merged at once
- **WHEN** arming merges the pull request at once and GitHub deletes its branch
- **THEN** the thread calls the watch once (a refusal counts as done), sends the care report with the head the ready gate held for, without reading the branch again, and completes the line

### Requirement: Care report line
The care report SHALL be the line `phase-done <repo>#<issue> attempt=<a> phase=implement seq=2 head=<sha>`, with `<repo>#<issue>` and `<a>` from the `Launch key` (`<repo>#<issue> attempt <a>`) and `<sha>` the 40-character head of the entry line, followed by the wake sentence "Run one wake of the project-conductor skill for this board.", sent in queue mode with a fresh context while no command of the thread runs in the background. It and the plan report SHALL be the only messages the thread sends to the conductor.

#### Scenario: Care report sent
- **WHEN** the apply instruction's launch key is `o/r#43 attempt 1` and the pushed head is `<sha>`
- **THEN** the conductor receives `phase-done o/r#43 attempt=1 phase=implement seq=2 head=<sha>` followed by the wake sentence

### Requirement: Care report sent exactly once
A turn that finds the completed entry line for its attempt SHALL send no care report and call no watch; the thread is then in care. A turn whose mark reads `pr-armed`, or that goes on after the answer handshake, and that finds the entry line without its completion, or none, SHALL finish the entry: call the watch; read the conductor thread's activity with `runLimit` 50, paging back until the page's oldest item is older than the entry line's time, for a `user_message` from this thread holding the exact report line; send the report only when none is there; complete the line. A failed send SHALL NOT be retried without that check. A step that still fails after one retry SHALL ask the owner by "Ask the owner in the task thread".

#### Scenario: Send answer lost
- **WHEN** `t3_thread_send` returns an error but the conductor thread holds the report from this thread
- **THEN** the thread does not send it again, calls the watch and completes the line

#### Scenario: Watch call failed
- **WHEN** `watch_pull_request` fails twice for an open pull request
- **THEN** no report is sent, the line stays uncompleted, and the thread asks the owner; after the answer it calls the watch, sends the report and completes the line

#### Scenario: Report not visible yet
- **WHEN** a send that T3 accepted is not yet in the conductor thread's activity and the thread sends again
- **THEN** the conductor answers one of the two `superseded` or `handled`, and writes "Run phase" `care` once

#### Scenario: Wake after the entry
- **WHEN** the watch wakes the thread and the body holds the completed entry line for its attempt
- **THEN** it sends no care report and calls no watch

#### Scenario: Restarted attempt on a ready pull request
- **WHEN** attempt 2 starts on a branch whose pull request is ready and whose body holds only attempt 1's completed entry line
- **THEN** attempt 2 is not in care until its own entry completes `Care: attempt 2, entered at <sha>; reported and watched.`

#### Scenario: PR wake while waiting for the owner
- **WHEN** the mark's `handoff` is `waiting` and the watch wakes the thread for a new comment
- **THEN** the thread changes nothing and ends the turn, still waiting for the owner's answer

#### Scenario: Go on after an answer in care
- **WHEN** the owner answers a question the thread asked in care
- **THEN** the thread sends no care report and calls no watch, and ends the turn with `handoff` `pr-armed`

### Requirement: Care on a pull request wake
While the mark's `handoff` is `waiting`, a pull request wake SHALL change nothing. Otherwise a care turn SHALL run, in this order: the schema's step 9 guard for a `Head review stopped` line (uncleared: ask the owner before any write; cleared: resume by step 9's clear rules); finalize step 11 with its Monitoring, Push and Ready gate rules; step 9's review of the PR's current head when the ready gate holds and no `Head review: ` line names that head; the Review and Auto-merge rules, arming auto-merge for a head only after a `Head review: ` line names it. Every step 9 path that ends with a push (a review that ends, or a cleared stop's resume) SHALL write its `Head review:` line right after that push, naming the pushed head. The thread SHALL reread `finalize` in `openspec/schemas/superspec/schema.yaml`, since the change is archived. `skills/task-run/references/care-github.md` SHALL point to those rules and SHALL NOT restate them. A wake for the merge or the close SHALL end the run's work: the thread sends and calls nothing more.

#### Scenario: Conflict after arming
- **WHEN** the base branch moves, the pull request has a conflict, and the watch wakes the thread
- **THEN** the thread merges the base in, resolves the conflict in the merge commit, pushes, and goes on by the schema's step 11

#### Scenario: Review interrupted
- **WHEN** a checks wake arrives and no `Head review: ` line names the current head
- **THEN** the thread runs the head review for that head before it arms auto-merge

#### Scenario: Checks wake after the review's push
- **WHEN** the head review ended, its listings were pushed, and the checks wake for that push arrives
- **THEN** the `Head review:` line already names the pushed head, and no new review starts

#### Scenario: Cleared stop resumes with a push
- **WHEN** the owner cleared a `Head review stopped` line and its resume pushes
- **THEN** the `Head review:` line naming the pushed head is written right after that push, and the checks wake for it repeats no work

#### Scenario: Merged
- **WHEN** the watch wakes the thread because the pull request merged
- **THEN** the thread sends no message to the conductor and ends its turn

### Requirement: Pull request kept ready in care
In care the thread SHALL keep the pull request ready and SHALL NOT disarm auto-merge, also on a head review stop, and SHALL NOT call `watch_pull_request` with `until: "checks"`.

#### Scenario: Fix pushed after arming
- **WHEN** the thread pushes a fix for a failed required check while auto-merge is armed
- **THEN** the pull request stays ready, auto-merge is not disarmed, and no `until: "checks"` watch is called

### Requirement: Fix attempts counted in the pull request body
In a conductor run, from the draft pull request on (finalize steps 8 to 11), before it pushes a fix (a commit or a merge of the base) for a failed required check, the thread SHALL add the fix's full sha, unless already listed, to the line `- attempt <a>, <root cause>: <sha> …` in the `## Conductor run` section; a failed body write SHALL mean no push. The count SHALL be the number of distinct listed shas that are ancestors of the remote branch. A wake that pushes nothing SHALL count nothing.

#### Scenario: Fixes before arming count
- **WHEN** three fixes for the same root cause were pushed while the pull request was a draft, and after arming the check fails again for it
- **THEN** the count for that root cause is 3 before the next fix

#### Scenario: Retried commit
- **WHEN** a fix's sha is listed, its push is interrupted, and the same commit is pushed again
- **THEN** it counts once

#### Scenario: Rejected push
- **WHEN** a fix's sha is listed and its push is rejected because the remote moved
- **THEN** that sha does not count

#### Scenario: Count survives a new context
- **WHEN** the thread's context is compacted between two fixes of the same root cause
- **THEN** it reads the count from the pull request body and the remote branch

#### Scenario: Restarted attempt
- **WHEN** attempt 2 reuses the pull request whose body lists five attempt-1 shas for a root cause, and that check fails
- **THEN** the thread lists the new sha under `- attempt 2, <root cause>:` and pushes the fix

### Requirement: Bounded fixing in care
When a required check fails for a root cause whose count for the current attempt is already 5, the thread SHALL push no further fix for it and SHALL ask the owner by the decision policy's bounded-fixing row. A failure that looks unrelated to the change SHALL keep the policy's existing row.

#### Scenario: Sixth attempt
- **WHEN** five listed shas for `lint: unused import in src/x.mts` are on the remote branch and that check fails again
- **THEN** the thread asks the owner in its T3 thread, the issue gets `blocked`, and it pushes no sixth fix

### Requirement: Hand-started sessions do not report care
Without a run mark, the thread SHALL send no care report, write no `## Conductor run` section, and wait on the pull request as before this change.

#### Scenario: No run mark
- **WHEN** a hand-started session's ship flow arms auto-merge and no run mark exists
- **THEN** no `phase-done` line is sent and no `until: "merged"` watch is called by this rule

### Requirement: Care reached from a pull request wake
`skills/task-run/SKILL.md`'s description SHALL name, besides the start and apply instructions, a pull request wake or an owner's answer in a task thread whose worktree has the conductor run mark, and its Hand-offs SHALL point such a turn to `references/care-github.md`.

#### Scenario: Wake in a fresh context
- **WHEN** a compacted task thread with the run mark receives a pull request wake
- **THEN** the `task-run` skill loads and the thread follows `references/care-github.md`

### Requirement: Questions in care recorded in the archived brainstorm
A question asked, or an answer given, after the change is archived SHALL be written under `## Questions to the owner` in the archived `brainstorm.md`; `skills/task-run/references/ask-owner-github.md` SHALL say so.

#### Scenario: Bounded-fixing Ask after archive
- **WHEN** the thread asks the owner in care
- **THEN** the question and, later, the answer are in the archived change's `brainstorm.md`
