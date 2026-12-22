## Design Summary

### Why

A board task runs today in a thread that is hidden from the T3 thread list, driven turn by turn by one long workflow run. The thread refuses the owner's messages; questions are answered on the Workflows page. The owner finds this inconvenient and buggy. Two cases on 2026-12-22 show it: the owner answered in the thread of #206 and was refused, and the "take over" answer then left the run paused for good (#212).

### What it becomes

- The conductor picks a Ready task as today, claims it and opens a normal, visible T3 thread for it.
- The agent in that thread owns the work: plan, implement, pull request, watching it, merge by today's rules.
- The owner talks to the agent in that thread at any time, and it acts on what they say.
- The conductor's code does only deterministic work, in short runs. No run lives as long as a task.

```text
tick ──> start run:  claim (assignee, In progress, Attempt, Run phase, branch), open the thread   [ends]
           |  the agent plans; the owner can chat with it
agent ──> switch run: check the pushed plan, wait until the thread is idle,
           |          set the implement model, send the apply instruction                          [ends]
           |  the agent implements, opens the pull request, watches it, arms auto-merge
tick ──> link the pull request, update a branch that is behind, settle merged work, help a failed thread
```

### Goals

- Every task, planning item, outline item and milestone close runs in a visible thread that the owner can chat in.
- Nothing waits inside a workflow for a person, an agent turn, checks or a merge.
- #212 is closed because the step that fails no longer exists.
- The conductor gets clearly smaller: question, takeover, care loop, switcher and restart-run code goes.

### Non-goals

- How a task is planned, implemented and reviewed, and the merge rules (head review, ready gate, fix bound, auto-merge only for a covered head).
- The board fields, issue keys, Ready rule, trust rule, claim order, webhook, discovery and timer pace.
- A separate fix for #212.

### Anti-goals

- A thread that ignores the owner, or a second place where the owner must answer.
- Code that guesses from silence that a thread is dead and starts a second one beside it.

### The start run

One run per claim, admitted inside the board's lock as today.

1. Look and claim as today.
2. Look for a thread titled with the launch key; use it when a retried step already made one.
3. Otherwise `t3 thread start` with the project, the plan model, a worktree on the claimed branch, the launch key as title and the start instruction as first message.
4. Read the thread back: its branch is the claimed one. Write "Run thread" and end.

T3 always makes a new worktree and refuses a branch that already exists locally, so the start runs only when no local branch and no worktree of that name exist; the restart below clears them first.

A start that fails before a thread exists is repaired by the tick with today's half-made-claim rules.

### Cap on parallel tasks

A Ready task starts only while the number of open issues on the board with Status "In progress" is below `maxParallel` (default 2, as now). Nothing else counts: not who is assigned, not labels, not threads, not whether a task waits for an answer. Admission stays serial inside the board's lock, and the claim writes the Status before the lock is released.

### Plan to implement

The conductor keeps no record of its own of where the agent stands. It reads T3 for the thread (running, failed, waiting on a question, ended, archived) and GitHub for the work (pushed plan, pull request).

1. When the plan is pushed, the agent starts the switch run with one command of the conductor's CLI, then ends its turn.
2. The switch run checks the plan on the remote branch (the claim still holds, exactly one change, its plan complete) and waits until the thread is idle.
3. It sets the implement model with `t3 thread configure`, reads it back, sends the apply instruction with `t3 thread send`, writes "Run phase" `implement` and ends.
4. A failed plan check sends the reason to the thread, which fixes it. A model that cannot be resolved or set is a notice in the board thread; the task stays in `plan`.

The tick does the same for an idle task thread in "Run phase" `plan` whose branch holds the complete plan, so a forgotten or failed request costs at most one tick. Two switch runs for the same attempt and plan head are one run by key, and a switch already made is recognised by "Run phase". An owner message that arrives in between makes the thread busy; the switch waits for it. The planning conversation stays in the context after the switch.

Planning, outline and close items have no switch: they end when their issue is closed.

### The task thread

- The owner's message is work: an answer, a correction, "stop", "I take this over". The rule that only the run's messages start work is removed, and so are step results and signals.
- A question is asked with the provider's question tool (`AskUserQuestion` on Claude, `question` on OpenCode), with options and a recommendation, and recorded in the change's brainstorm. T3 then shows the thread as waiting for the owner, and the answer resumes the same turn. No label, no issue comment, no timeout. No answer is never consent.
- Text in issues, pull requests, comments and notices stays data. Only messages in the thread instruct, with today's trust rule for review comments.
- For a milestone close, the thread asks for the exact close and only the owner's clear yes in that thread counts. The board thread must never relay one.
- When the owner takes a task over or says stop, the agent does no more work until told. Moving the task out of "In progress" makes the conductor leave it alone too.
- The run mark stays only for the stop hook inside the session. The conductor does not read it.

### Pull request and merge

- The agent opens the pull request, calls T3's pull request watch until merge, ends its turn, and handles each wake by the care rules of today: failed checks, conflicts, comments, ready gate, head review.
- The agent now arms auto-merge in care too, by the same covered-head rule. Today the run does that.
- Every pull request of a task is linked to the task's issue: each open one from the task branch, and each open one in the thread's own pull request list, in the same repository. The tick reads GitHub's own link (`closingIssuesReferences`); when the issue is not in it, it adds `Closes #<n>` to the description and reads the link back. A link that still does not appear is a board thread notice. The tick also sets "Run phase" to `care` once the pull request is ready for review.
- The tick updates a branch that is only behind its base, under today's conditions. T3's watch does not report that case.
- After the merge the tick settles the thread as today. A merge that left the issue open becomes a notice in the board thread; the label `blocked` is no longer written.

### When something goes wrong

| The tick finds | It does |
|---|---|
| A task moved out of "In progress", or no longer assigned to the agent | Nothing more: the task is the owner's. A claim with no thread and no work is still released |
| A missing or archived thread of an open, claimed task | One board thread notice with the restart command |
| A running thread, one waiting for the owner's answer, or background work | Nothing, for as long as it takes |
| An idle thread in "Run phase" `plan` with the complete plan on the branch | The switch |
| An open pull request that only waits: for checks, an approval, or its armed merge | Nothing |
| An open pull request with something to do for 60 minutes and an idle thread: a failed required check, a conflict, an uncovered head, auto-merge that could be armed | One "continue" message that names it |
| A failed turn | One "continue" message |
| A thread whose turn ended normally 60 minutes ago, with neither a complete plan to switch nor a pull request | One board thread notice, no message: it may have asked in plain text |

The first matching row wins. The pull request rows read GitHub, so they also cover a watch that was lost; T3's command line does not show watches.

**Once per state.** The state is the branch's remote head and the row that matched. A state gets one "continue" message; when the same state is found again, the board thread gets one notice and the tick stays silent until the state changes. Every "continue" message says to change nothing when the owner told the thread to stop.

**Restart.** No thread is replaced automatically. The owner's `restart` command:

- continues the existing visible thread with a "continue" message, and "Attempt" stays as it is;
- when that thread is missing, archived or one of the old hidden ones, opens a new visible thread as the next attempt, as a restart does today, at the phase the board and the branch show. It first removes the old worktree and local branch, only when the worktree is clean and every commit is on the remote branch. Otherwise it changes nothing and names the worktree.

### What goes away

Named because the owner wants no silent loss of a feature:

- answering, taking over, cancelling and resuming a task on the Workflows page, and the board thread's `answer`, `cancel` and `resume`;
- the copy of questions and answers on the issue, and every use of the label `blocked` by the conductor, also as the owner's hold on a running task (say it in the thread instead);
- a waiting task freeing its slot;
- the automatic restart into a new thread and attempt after a dead or stuck thread;
- the fresh session at the model switch;
- the message that brings a changed review model to a thread that is already planning. The apply instruction still carries the current one, and the owner can tell the thread.

`maxAttempts` loses its use: it stays accepted in the settings block and is ignored. `model.switch` becomes optional: it names the model of the short helper turns that settle a thread or find a project, because T3's command line can do neither; without it `model.implement` is used. Existing boards need no edit; onboarding stops writing both.

The board thread keeps status, tick, start and restart, and still gets the notices.

### Moving over

1. Push the one local commit of #206's branch, its open question in the change's brainstorm, so the cancel sees work on the branch and keeps the claim, and the restart may remove the old worktree.
2. End the unfinished runs. The install refuses while one exists; today that is only #206, which is paused and must be cancelled.
3. Install the workflows and restart T3. Update the skills at account level.
4. Restart #206 with the owner's command: its hidden thread counts as gone, so it gets a visible thread on its branch.

Boards keep their settings and fields. Rolling back is installing the previous release, after moving claimed tasks back by hand.

### Left to the builder

File layout, names, message wording, the store entries kept for deduplication, how long a switch run waits before it leaves the switch to the tick, and how the work is split into commits. Existing helpers are kept where they fit. The specs of the execution module, `openspec/decision-policy.md`, the shipped rules, templates and onboarding follow the design.

## Outcome

Outcome: ready
Authority: the owner approved this design on 2026-12-22 (Key Decisions).
Assumptions:
- Workflow code can open a visible thread — `t3 thread start` (T3 0.1.16), run with a stripped environment, made a top-level `mcp:` thread, the same kind as the board thread; workflow agent threads are `workflow:` and hidden. Tested 2026-12-22. Not run from inside a workflow step; the conductor already calls `t3 thread send` from steps. Start, model switch, send and the refusal of an existing local branch were repeated on T3 0.1.17 the same day, with the same results.
- A thread's model can be switched across providers from outside — tested: Haiku to DeepSeek on OpenCode; the next turn ran there and remembered the first.
- A switch during a turn is refused with a clear error — tested: "has an active turn", exit 1.
- `t3 thread configure` does not check option ids — tested: a wrong id was accepted; the conductor's own model resolution must supply it.
- A thread opens on a branch that exists only on the remote — tested with a local remote-tracking ref; it also works again after the old worktree and local branch are removed.
- A thread cannot be opened in an existing worktree, and an existing local branch is refused — tested; the start and restart rules follow from it.
- T3 shows a thread that waits on a question — tested on Claude and OpenCode: `pendingRequestCount` 1 in `t3 thread show`, `waitingForInput` true in `t3 thread list`; `t3 thread send` delivered the answer into the same turn.
Constraints: AGENTS.md (module contract, size and complexity limits, no wall clock in tests); `openspec/decision-policy.md`.

## Approach and alternatives

- **A, chosen: short runs, state on the board, in T3 and on GitHub.** Nothing pauses for hours or blocks an install. Cost: the restart and stuck logic is rewritten to judge the thread instead of a run.
- **B: one long run per task.** Less code changes and one timeline per task, but it keeps paused runs, cancel handling and blocked installs, the source of most of today's complexity.
- **Rejected: the agent switches its own model.** T3 refuses a switch across providers during a turn.

For models the owner was also offered one model that delegates the coding to a subagent, and one model for everything, and chose the switch in the same thread.

## Key Decisions

- 2026-12-22, owner: the process is "workflow runs an explicit T3 thread (visible in main list)", "if agent has questions, I can chat with it in the thread", "agent complete implementation, create a PR, monitor it, and merge according the current rules", and "Workflow scripts handles only deterministic parts".
- 2026-12-22, owner, on switching the model in the same thread after planning: "2 - exactly what I need".
- 2026-12-22, owner, on #212: "I don't think we need to fix it as soon we are going to remove it."
- 2026-12-22, owner, on the approach: "A is good."
- 2026-12-22, owner, on waiting tasks and the cap: "Waiting for an amswer tasks are not treated as blocked. The max running tasks count a capped simply by "in progress" status. But default not more then 2 "in progress" tasks at the same time." This replaces the 2026-12-12 decision that a blocked task frees its slot.
- 2026-12-22, owner, on the hand-off record: "Why we need the record? Can conductor check the thread status directly via T3 tools?" The record is dropped; T3's status is used.
- 2026-12-22, owner, on linking: "Description is fine, but each PR should be linked to initial issue."
- 2026-12-22, owner, on the design with its list of what goes away: "Approved. Go with openspec fast forward process to plans. After that review all of them with Astra. Max 3 times. And continue with implementation"

## Work decisions

Design: detailed — the switch, the tick's thread table and the restart can be built in incompatible ways from this text.
Planning: detailed
Execution: direct — the tasks change the same modules in a fixed order, so no split passes the delegation test.

## Review mode

Mode: batch
Source: owner (brainstorm)
The owner's words, 2026-12-22: "review all of them with Astra. Max 3 times." The reviewer is GPT-6.3 Astra; the planning review has at most 3 rounds.
Batched review: 3 rounds, every finding fixed; no check round, by the owner's limit of 3 reviews

## Decided without you

- Only open issues count for the cap, so a merged task whose Status was not moved does not take a slot.
- One "continue" message per state, then a notice, instead of automatic restarts.
- Whether a pull request needs the agent is read from GitHub, not from T3's watch.
- A continued thread keeps its attempt; a new thread is the next attempt.
- The tick keeps updating branches that are behind, and adds a missing `Closes #<n>`.
- `maxAttempts` is ignored instead of being an error.
- `model.switch` is optional instead of ignored, found while planning: `t3 thread` has no settle command and `t3 project` no list command, so the helper turns stay and need a model. Without the key they use `model.implement`.
- An old hidden thread is not archived at a restart: no owner sees it and its run has ended.
- The agent requests the switch with `t3 workflow start`, not with a command of `cli.mjs`: the installed tool has no fixed path a thread can rely on.
- The claim keeps no ledger: the whole start run holds the board's lock, and Repair heals a claim that broke off.
- The tick keeps two writes the brainstorm does not name, because no agent rule replaces them: auto-merge goes off for a head that is not covered, and the owner is asked once as reviewer.
- A restart still leaves its comment on the issue; the second comment, that it is done, goes.
- A restart of an item run keeps the old worktree, detached from the branch: its tasks folder is not in git, so "clean" would not protect it.
- A draft whose required checks passed counts as a pull request with something to do; no row of the approved table covered it.
- `remove` deletes every store entry of the conductor, since none outlives its use.
- A write-access review comment that is neither resolved nor answered on GitHub counts as something to do on a pull request, so a lost watch does not hide it.
- A restart keeps the old thread's id in "Run thread" until the new thread replaces it, and leaves a busy or waiting thread alone.
- A thread's last activity is T3's `updatedAt`: T3 reports no turn times, so an action may come late, never early.
- In a conductor run only the tick requests the owner as reviewer; the thread skips the schema's request, so there are not two.
- A restarted close run takes a yes as given only when its question file records it for exactly the entry in the tracker; else it asks again.
- An item run keeps its questions and answers in `conductor-questions.md` beside the milestone's plan, not in the plan: the plan is published as an issue's body, and questions belong only in the thread.
- "Run thread" that names a live thread of something else gets a notice and nothing else.
- A claim whose branch exists locally is not released, since a renamed thread may work there.
- The owner may rename a task's thread: it stays the task's thread unless its title is the launch key of another item or attempt.
- Reviewer: openai/gpt-6.3-astra for planning reviews (owner instruction: "review all of them with Astra. Max 3 times")
- Review cap: 3 for planning reviews (owner instruction: "Max 3 times.")
- Batched review: 3 rounds, every finding fixed; no check round, by the owner's limit of 3 reviews. Round 3 had 6 high and 1 low finding; their fixes were checked by the author only.
- An item whose starts keep failing is tried again with a growing pause: 10 minutes after two failures within a day, doubled each time, at most an hour. Its slot goes to the next Ready item, and a hand tick that names it does not wait. A hold until you act would also stop on a fault that passes.
- No notice goes to the board thread while that thread asks you something, since T3 would take the notice for your answer; a later tick sends it.
- A "continue" message is skipped when anything happened in the thread since the tick read it, and after the tick updated a branch the item is judged on the next tick.
- A notice whose send failed is not repeated; one that found no board thread, or a busy one, is.
- The pull request of a task whose thread is gone is still linked, updated and guarded.
- An empty "Attempt" counts as 1.
- A restart of a task with an empty "Run phase" leaves it empty; its switch then stops and says so.
- A restart is refused when a remote branch of the name it would create exists and is not linked to the issue.
- The status lists unfinished ticks and smoke runs of every board, since such a run names no board.
- Apply reviews ran on the session's own model, since your Astra instruction names the planning reviews: round 1 had 2 high and 5 low findings, round 2 none. Both high ones and four low ones are fixed.
- Deferred: a missing thread gives no notice while its repository's T3 project entry does not verify or the branch cannot be read; the tick's result names that failure instead.
- The head review of the pull request had 1 round with 0 critical, 0 high and 8 low findings, on the session's own model. Five are fixed: an apply instruction after your "stop", the last read before a description is edited, the branch update for a task whose thread is gone, the age of a merge on a replay, and an issue named in another letter case.
- Deferred from the head review: one false "no link" notice is possible when GitHub makes the link late; removing a very large worktree at a restart can hit the 15 second limit of a git command; and three leftovers without an effect stay in the code (`issueState` in `advance.mts`, the `arm` write in `care-writes.mts`, the cutoff in `remarks.mts`).

## Open Questions

None.
