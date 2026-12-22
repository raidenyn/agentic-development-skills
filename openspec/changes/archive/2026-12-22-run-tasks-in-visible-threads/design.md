## Context

The approved behaviour is in `brainstorm.md`; this file adds the contracts an implementer cannot derive from it. Today `project-conductor-task` lives as long as a task and keeps its facts in three store records (ledger, run record, cancel entry). About half of `modules/execution/src/conductor/` serves waits, questions, takeovers, care rounds and the repair of ended or paused runs.

Constraints: the module contract and the size and complexity limits of `AGENTS.md`; no wall clock in tests; no new dependency; `openspec/decision-policy.md`. The T3 facts (0.1.16, repeated on 0.1.17) are in the brainstorm's assumptions. Two shape the design: `t3 thread` can start, configure, send, show and list, but not settle or archive; and a thread cannot be opened in an existing worktree or on a branch that exists locally.

## Goals / Non-Goals

**Goals:**

- No workflow waits for a person, an agent turn, checks or a merge. The longest wait is the switch run's bounded wait for an idle thread.
- State lives on the board, in T3 and on GitHub. The store keeps only caches and the "once per state" entries.
- A run that fails ends; it never stays paused and never blocks an install for long.

**Non-Goals:** those of the brainstorm. Also no change to `.agents/harness/`, `modules/hooked-rules/` code or the run mark's values.

## Decisions

### D1. Three short workflows and the smoke run

| Workflow | Started by | Lock | Ends with |
|---|---|---|---|
| `project-conductor-task` (name kept, new version): the start run | the tick | all of it inside the board's lock | the thread open and "Run thread" written, or a reason |
| `project-conductor-switch` (new) | the agent's command, or the tick | only the switch itself | the apply instruction sent, or a reason |
| `project-conductor-tick` | timer, webhook, hand | per board, as today | a result per board |
| `project-conductor-smoke` | `cli.mjs smoke` | none | its checks |

Every effect runs in a step that turns a throw into a failure value (`attempt` in `lib/ops.mts`), so a failure ends the run as `stopped` with its reason instead of pausing it. The engine adapter keeps the operations `name`, `step`, `within`, `start`, `runs`, `agent` (helper and smoke turns), `sleep`, `stop` and `skip`; the operations for owned writes, asks, waits, pull request waits, cancels and signals go, and so does `onEnd`.

Alternative: one long run per task (approach B). Rejected in the brainstorm.

### D2. The claim needs no ledger

The start run holds the board's lock from its look to "Run thread", so no other conductor write can interleave. The claim is one step: look, count, then the writes in today's order (assign, Status, Attempt, Run phase, branch). Before each write a fresh read must show every field at the value the earlier writes left; after each write it is read back. A mismatch stops the run and writes nothing more.

A run that dies between two writes leaves a half-made claim. When its step runs again the look fails, because Status or its stamp changed, and the run ends. Repair then finds the claim: a thread with the launch key is recorded in "Run thread"; no thread, no work and no local branch releases the claim; no thread and no work but a local branch is a notice, since a start always finds none and so a thread was opened there, perhaps renamed since (`t3 thread list` names no branch, so the worktree is the evidence); work without a thread is a notice with the restart command. This replaces the ledger, the ownership intents, the release driver of a cancel and the leftover release.

### D3. Opening a thread

`lib/launch.mts` holds the one function that opens a task's thread; the start run and the restart use it.

1. Search the project's active threads for the title, which is the launch key `<repo>#<n> attempt <n>`. One match: use it. Several: refuse. A failed search: refuse.
2. Refuse when the branch exists locally or a worktree has it checked out (`git -C <project> show-ref`, `git worktree list --porcelain`), naming the worktree.
3. `git fetch` the branch, then `t3 thread start --provider --model --option… --worktree origin/<branch> --branch <branch> --title <launch key> --json <project> -`, the instruction on standard input.
4. `t3 thread show` must give the title and the branch. Else refuse and name the thread. A match of step 1 is checked the same way, here and in Repair, so a thread on another branch is never adopted.

The tick makes check 2 before it gives a Ready item a slot, so a leftover branch neither blocks the items behind it nor claims and releases the same task on every tick; the start run makes it again in its look. A refused start is one board thread notice per item and reason.

### D4. The switch

The run's payload is `{board, repo, issue, attempt, head}`. The start instruction holds the whole command with one placeholder for the pushed commit:

```text
t3 workflow start project-conductor-switch --key '<launch key> switch <head>' --input '{"board":…,"repo":…,"issue":…,"attempt":…,"head":"<head>"}' --json
```

The agent runs `t3` directly because `cli.mjs` has no fixed path on the server; the old result rules had the agent run `t3 workflow signal` the same way.

The run looks at the thread every 30 seconds, for at most 20 minutes, until it is idle; then it gives the switch up to the tick. Idle means: no active run, no pending request, no pending background task. Then, in one step inside the board's lock:

1. Fresh reads: the board names this server; the issue is open, "In progress" and assigned to the agent; "Attempt" is the payload's; "Run thread" names a live, visible thread of the repository's project on the claimed branch whose title is not the launch key of another item or attempt (`ownThread` in `lib/items.mts`; the owner may rename a thread).
2. "Run phase" is `implement` or `care`: the switch is already made; end.
3. The thread's newest 100 messages hold an apply instruction for this launch key (a user message whose first line is the apply command, with the `Phase:` and `Launch key:` lines): it was sent by a try that died before it wrote "Run phase"; write that and end.
4. The plan check: the remote head is `head` (the tick passes the head it read); the branch adds exactly one folder under `openspec/changes/`; that folder holds `tasks.md`, and `plan.md` too when its `.openspec.yaml` names the schema `superspec`.
5. The thread is still idle. Else end; the tick tries again.
6. Resolve `model.implement`; `t3 thread configure` with provider, model and options; read back provider and model.
7. Read the thread again; not idle, or no longer the task's by step 1: end. T3 hands a message to an open question as its answer, so every message of the conductor has this read directly before it, and `task-run` takes no conductor message for an answer.
8. Send the apply instruction, then write "Run phase" `implement` and read it back. A second instruction after a crash is harmless: a thread in phase `implement` ignores it.

The added folder is found by comparing the folder lists of `openspec/changes/` and its `archive/` at the head and at the merge base, not from the compared files, which GitHub cuts at 300.

A plan check that fails sends its reason to the thread, once per head. A model that does not resolve or does not read back is a board thread notice, once per head and reason.

The tick starts the same workflow for row "switch" of D5, so there is one code path. Its key is the agent's key, with ` try <k>` from the second try on; an unfinished run under that key prefix means no new try. The outcome of an ended try is not asked: a wrong plan fails the tick's own plan check and gives no row, a missing implement model is a board gap that starts no switch, and messages and notices are once per head.

### D5. The tick's thread table

The phases of a board become: pace, preflight, read, items, **repair**, **settle**, read-again, identity-again, projects, end-of-board, **restart** (only a hand tick that asks for one), **threads**, **start**, missed-event, trigger, listed, sweep, pass. `reconcile`, `stuck`, `refresh` and `parked` go.

`threads` runs over open items with Status "In progress" that are assigned to the agent and have a "Run thread". `lib/thread-table.mts` is a pure function from one item's facts and the time to one row:

| Row | Facts | Action |
|---|---|---|
| `gone` | the thread is confirmed missing or archived, or its id starts with `workflow:` (an old hidden one) | notice with the restart command |
| `unknown` | the thread cannot be read | nothing, a line in the result |
| `foreign` | the thread is live and `ownThread` (D4 step 1) refuses it | notice; no link and no upkeep either |
| `busy` | active run, pending request or background work | nothing |
| `switch` | task, "Run phase" `plan`, and the apply instruction is in the thread, or no open pull request and the plan check of D4 step 4 passes | start the switch run |
| `needs` | task, open pull request with a need | "continue" naming the need, after 60 minutes |
| `failed` | the newest turn failed | "continue" |
| `waits` | task, open pull request without a need | nothing |
| `quiet` | none of the above, last activity 60 minutes ago | notice |

`failed` sits before `waits`, so a turn that failed while the pull request only waits is still continued. A need is one of: a failed or cancelled required check, a merge conflict, a draft whose required checks passed, a ready pull request whose head is not covered while every check but `head-review` passed, an unanswered review or comment of a write-access account, or a covered, ready, mergeable head with passed checks and auto-merge off. They come from today's care read (`lib/pr.mts`, `lib/coverage.mts`, `lib/care.mts`) without its rounds and its cutoff. "Unanswered" is GitHub's evidence, by the schema's monitoring rule: the review thread is neither resolved (`isResolved`, GraphQL) nor has a later comment of the agent; a plain comment or a review text has no later pull request comment of the agent. The thread's times say nothing about it, since a turn may pass a comment over.

One `t3 thread show --json` has every fact of a thread (0.1.16 and 0.1.17, checked 2026-12-22): the status of the newest turn, the active run, pending requests, `updatedAt`, and, left out when empty, `pendingBackgroundTasks` and `pullRequests`. It has no turns and no activity items, so the last activity is `updatedAt`. Since 0.1.17 the list holds merged and closed pull requests too; the reader keeps their `state`, linking and upkeep use the open ones, and Settle finds the merged one. T3 also moves `updatedAt` for other reasons, which only delays an action.

Before the row, for a task's pull requests and whatever the thread does:

- **Link.** The open pull requests of the branch and those in the thread's own list, same repository and not from a fork. One that does not have the issue in `closingIssuesReferences` gets `Closes #<n>` on a line of its own at the end of its description, unless a line already says so, and is read back. Not linked after that: one notice per pull request and head.
- **Run phase.** `care` once the branch's open pull request is not a draft; `implement` for a draft while "Run phase" is still `plan`.
- **Care writes that code made until now and that no agent rule replaces:** update a branch that is only behind (only while the thread is idle, so no push of the agent is refused), turn auto-merge off for a head that is not covered, and ask the owner as reviewer once. Each keeps today's conditions and its fresh read.

**Once per state.** The entry `project-conductor/state/<repo>#<n>` holds `{state, since, done, tried}`, `done` being the time of each action. `state` is `<attempt>/<remote head>/<row>`, with the need for `needs`. A tick that finds another state replaces the entry with `since` now and nothing done. `needs` and `quiet` act when both the thread's last activity and `since` are at least 60 minutes old; after a "continue" the 60 minutes count from the message or the thread's last activity, whichever is later. Actions per state: "continue" then notice for `needs` and `failed`, notice alone for `gone`, `foreign` and `quiet`, then nothing. `tried` survives a change of state and holds `update <head> <base tip>` and `reviewer <pull request>`, so neither write is repeated; it is written directly before the write it stands for, whatever the row. `busy` and `unknown` do not touch the entry; otherwise a thread that fails after every "continue" would be continued for ever. The entry is written before the message is sent: a crash loses one message rather than sending two, and the next step of the state still follows.

An item that Settle handled in this tick gets no row: its pull request merged or its issue closed.

Notices keep today's sender and its store entry, now keyed by item instead of run. The sweep removes `state/` entries of items that are not "In progress", and `notice/` entries of items that are neither "In progress" nor Ready: a start refused on every tick stays one notice.

### D6. Cap

`countInProgress(items)` counts open, unarchived items with Status "In progress". Start uses it on its fresh board read and adds what it starts; the start run counts again in its look. The read of assignments, threads and runs for the count goes. A start try is still named by the Ready stamp: an unfinished run or a cancelled one under the key means no start; every other ended run means the next try.

### D7. Restart

Only the hand tick of `cli.mjs restart` makes one, inside the lock. `<n>` in the command is the attempt to reach, as today. The item must be open, keyed, trusted, "In progress" and assigned to the agent, and its board Attempt `<n>-1`, or `<n>` when an earlier restart stopped half-way: then "Run thread" is empty or still names the old, gone thread.

- **"Run thread" is a visible thread that exists and is not archived:** send "continue" when it is idle, reset the `state`, `since` and `done` of its state entry (`tried` stays), report `continued`. Attempt stays. A busy or waiting thread gets nothing and the report says what it does.
- **It is missing, archived or an old hidden thread** (its id starts with `workflow:`), or "Run thread" is empty and the branch has work: replace it. An old thread that still runs refuses. Then: remove the old worktree of the branch and the local branch when the worktree is clean and the local head is an ancestor of the remote head of the branch (for an item run, of the default branch will do too); write Attempt; comment the restart on the issue; open the thread (D3); write "Run thread". A live thread that `ownThread` refuses refuses the restart. Any refusal names its reason and, for the worktree, its path. Running the command again continues at the first step that is not done, because each step reads its own effect first.

An item run's worktree holds a tasks folder git does not see, so it is not removed: `git checkout --detach` in it, then the local branch is deleted, and the restart paragraph names its path. "Run thread" keeps the old thread's id until the new one replaces it. So Repair never takes a half-way restart for an unfinished claim and releases it, the old thread and worktree stay known, and a new thread that was opened but not recorded is recorded by Repair, which looks for the launch key when "Run thread" names a gone thread. The worktree's path of an item run is also kept in `tried`.

The first message is the apply instruction on the implement model when "Run phase" is `implement` or `care`, with the change folder the branch adds, active or archived; else the instruction of the item's kind on the plan model, with its restart paragraph.

### D8. The task thread

`task-run` keeps the worktree check, the run mark, one pull request, follow-up tasks, the fix bound, covered heads and the item kinds. It loses step results, signals, "only the run's messages", the parked question and the review refresh. New or changed:

- Hand-off values of the mark, from the values the stop hook already accepts: `plan-reported` when the switch is requested, `waiting` for a question asked in plain text or background work, `pr-armed` when the pull request is watched, `item-closed` for item runs. So `hooked-rules` needs no change.
- Asking uses the provider's question tool; where there is none, a plain question, the hand-off `waiting` and the end of the turn.
- Care is a turn started by a wake of T3's pull request watch, an owner message or a "continue". The agent arms auto-merge itself for a covered head, as the implement phase does today, and calls the watch again while the pull request is open.
- The milestone close takes the owner's yes from an answer or message in this thread, after the exact entry was shown there. A restarted attempt asks again unless the plan item's body holds the entry and `conductor-questions.md` records the owner's yes to exactly that entry. That file lies beside `00-plan.md` in the tasks folder and holds an item run's questions and answers; `task-publishing` never publishes it, since `00-plan.md` becomes an issue's body and no question may reach an issue.

The instruction templates keep `start`, `apply`, `planning`, `close`, `outline`, their `restart-*` paragraphs, `board-notice`, `keeper`, `smoke`, `smoke-again` and `restart-comment`; `continue` is rewritten and `plan-check` is new. The others go.

### D9. Command line and status

`answer`, `cancel` and `resume` go. `status` lists for each "In progress" item its attempt, phase, thread id and what the thread does (works, waits for you, idle, failed, missing), then unfinished runs, gaps, triggers and refused deliveries. It reads and writes nothing else. `remove` deletes every `project-conductor/` store entry this server made, since no record outlives the conductor's use.

### D10. Models

`model.switch` and `maxAttempts` stay accepted. The helper and smoke turns use `model.switch` when it is set and resolves, else `model.implement`. A set `model.switch` that does not resolve is a note, not a gap.

## Risks / Trade-offs

- [`t3 thread start` was tested from a stripped environment, not from inside a workflow step] → the conductor already calls `t3` from steps; the first start after the install is watched, and a start that fails releases the claim. An item whose starts keep failing is tried again with a growing pause, up to an hour, and leaves its slot to the next item.
- [`t3 thread start` hangs longer than the caller's 30 seconds while it makes a worktree] → a longer limit for this one call; the title search of the next step or tick finds a thread that was made all the same.
- [Two writers of "Run phase" (switch run, tick)] → both write inside the board's lock after a fresh read.
- [An agent pushes a half-written plan and ends its turn with a question in plain text; the tick switches] → `task-run` pushes only the finished plan, and the plan check needs `plan.md` for the schema used here.
- [`Closes #<n>` added to a pull request that is not the task's] → only same-repository pull requests of the task's branch or the thread's own list.
- [The planning conversation stays in the context after the switch] → accepted by the owner; the apply instruction tells the agent to rely on the files.
- [A task that waits for an answer keeps its slot] → the owner's rule.
- [The owner no longer finds questions on the issue] → T3 shows the thread as waiting, and `status` names it.

## Migration Plan

As in the brainstorm's "Moving over": push #206's local commit, end its paused run, install, restart T3, update the account-level skills, restart #206. Boards need no edit. Old store records are ignored. Rollback: install the previous release after moving claimed tasks back by hand.

## Open Questions

None.
