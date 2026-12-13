# RFC: Run the board conductor as T3 workflows instead of a model-driven thread

| Field | Value |
|---|---|
| Status | Accepted |
| Author | Claude, drafted with the decider |
| Decider | Repository owner (raidenyn) |
| Review by | 2026-12-18 |
| Created / Updated | 2026-12-11 / 2026-12-12 |
| Links | Changes the conductor of [RFC: Run the tasks of a project board unattended](../2026-11-unattended-task-runs/rfc-run-board-tasks-unattended.md) and its decision record [one conductor thread per board](../2026-11-unattended-task-runs/adr-one-conductor-thread-per-board.md). Decision record in this folder: [layout](adr-lay-out-the-workflow-as-small-modules-and-message-templates.md). Keeps [run state on the board](../2026-11-unattended-task-runs/adr-keep-run-state-on-the-board.md). |

Reading order: [Summary](#summary) and [What changes](#what-changes) (2 min) · add [How it works today](#how-it-works-today), [Proposal](#proposal), [Contracts](#contracts), [Milestones](#milestones), [Drawbacks and risks](#drawbacks-and-risks) (10 min) · [Decisions to approve](#decisions-to-approve) last.

## Summary

The conductor of a GitHub Project board is today a model that re-executes a long written procedure on every wake, every 30 minutes and on every event. This RFC proposes to run it as T3 workflows: durable runs on the T3 server whose steps are code, with a model only inside a task's agent steps. The board stays the source of truth and the place where the owner acts. Spikes showed the building blocks working one at a time; the whole path from a manual start to a merged task is the first task's proof. The contracts are directions, not final shapes.

## Problem and context

A wake is one run of the conductor's procedure by a model. Its median cache read is 1.76M tokens on Opus and 4.31M on DeepSeek (measured, [Wake cost](#wake-cost)), and the timer alone starts 48 wakes a day per board, whether or not a task is waiting.

The procedure is the second problem. `skills/project-conductor/references/run-github.md` grew from 93 KB to 184 KB between 2026-11-29 and 2026-12-11 (measured). Its decisions are 82 bash and jq blocks that the model fills in and runs by hand; only some are tested, as fences extracted from the document.

Almost everything a wake does is deterministic. The decider's reason for this RFC: deterministic actions belong in deterministic code.

## How it works today

One T3 thread per board, the conductor, is woken by a webhook trigger, a timer and messages from task threads. Each wake is a fresh model session that loads `skills/project-conductor/SKILL.md` (62 KB) and parts of `run-github.md`, then runs seven steps: Repair, Settle, Advance, Stuck, Refresh, Start and Parked.

A task runs in its own thread under `skills/task-run/SKILL.md`. It plans, sends the conductor a `phase-done` line and ends its turn. The conductor judges the line, switches the thread to the implement model and sends the apply instruction. In the care phase the thread watches its own pull request. A question for the owner is an issue comment plus the label `blocked`, answered in the thread. Run state lives on the board ([decision record](../2026-11-unattended-task-runs/adr-keep-run-state-on-the-board.md)).

```mermaid
---
title: Today
---
flowchart LR
  GH[GitHub board and repositories] -->|webhook on close and merge| TR[Two T3 triggers]
  TR -->|wake message, fresh session| CON[Conductor thread: model runs the wake procedure]
  CON -->|reads and writes with gh| GH
  CON -->|launches, switches model, restarts| TASK[Task thread]
  TASK -->|phase-done line| CON
  TASK -->|branch, pull request, question comment| GH
```

Prior art: the conductor thread was chosen because a model switch needs an actor outside the task thread, and T3 then had only threads ([decision record](../2026-11-unattended-task-runs/adr-one-conductor-thread-per-board.md)). T3 workflows are that actor now. This repository already ships tested TypeScript tools from `src/<tool>/`; the conductor's logic never moved there.

## Goals and non-goals

- **Goals:**
  - A tick with no work runs code only, so no tokens are expected, against a median cache read of 1.76M to 4.31M per wake.
  - Conducting one task costs one switch: a switcher turn and a short fresh-session turn. A notice costs one board thread turn.
  - Every decision table is a function with unit tests; `run-github.md` is removed.
  - Counter-metric: a Ready task with a free slot still starts within one tick interval while the server runs.
- **Non-goals:** changing how a task is planned, implemented or reviewed; changing the board's fields; another tracker than GitHub; making `task-run` lighter.

## What changes

| Component | Today | Proposed | Change | Decision / task |
|---|---|---|---|---|
| Conductor thread, launch line | One model thread per board | None | REMOVED | Direction / Cut over |
| Triggers | Two scheduled tasks per board | A timer and a webhook hook per server | CHANGED | [Tick](#tick) / The board runs itself |
| Wake procedure | `run-github.md`, followed by a model | Tested TypeScript in `src/conductor/` | REMOVED, NEW | Direction / all |
| Task run | Steered by conductor messages | One durable run per attempt | NEW | [Task run](#task-run) / One task end to end |
| Phase report | `phase-done` line | The step's returned result | CHANGED | Phase reports / One task end to end |
| Model switch | The conductor configures the thread | A switcher thread sets the task thread's model and starts a fresh session in it | CHANGED | Switcher / One task end to end |
| Owner question | Issue comment, answered in the thread | Asked by the run, answered at `/workflows` or in the board thread, mirrored to the issue | CHANGED | Owner controls / The board runs itself |
| Care | The thread watches its pull request | The run waits and gives the thread turns | CHANGED | [Care](#care) / Care and item runs |
| Wake report | A message in the conductor thread | The run list at `/workflows`; a notice in the board thread when a run needs the owner | CHANGED | Owner controls / The board runs itself |
| Board fields, Ready rule, claim order, trust rule | As specified | The same | UNCHANGED | Source of truth |
| Settings block | Read on every wake | Read on every tick, and again by a task run each time it uses a setting; `conductor` names the conducting server, a new key names the board thread; `reconcileMinutes` unused | CHANGED | [Tick](#tick) |

```mermaid
---
title: Proposed (new parts in the highlighted box)
---
flowchart LR
  GH[GitHub board and repositories] -->|webhook, token and signature| TICK
  subgraph WF[T3 workflows: code]
    TICK[Tick: read board, decide] -->|starts one run per Ready task| RUN[Task run]
  end
  TICK -->|reads and writes with gh| GH
  RUN -->|claim, fields, comments| GH
  RUN -->|agent steps: plan, then implement and care| TASK[Task threads, one worktree]
  TASK -->|returned result| RUN
  TASK -->|branch, pull request| GH
  OWN[Owner] -->|edits tasks| GH
  OWN -->|answers, resumes, cancels at /workflows| WF
  classDef new fill:#e6f4ea,stroke:#34a853
  class TICK,RUN new
```

## Proposal

Two workflows replace the conductor, built from `src/conductor/` into one installation that onboarding copies to `~/.t3/workflows/`: an entry file and a folder of supporting files ([layout ADR](adr-lay-out-the-workflow-as-small-modules-and-message-templates.md)).

**Parity rule.** Every requirement in today's specs of the conductor and the task thread stays in force except for the replacements in [What changes](#what-changes) and the removals in [Parity with today](#parity-with-today). The code implements them; this RFC states only what changes.

### Tick

The tick has a timer trigger (a fixed 10 minutes per server) and a webhook trigger. A delivery only starts a tick; its payload is a hint, and it is accepted only when the hook URL's token matches and the code verifies GitHub's signature. The secret is in a file readable only by the server's user.

The tick keeps no list of boards: it finds them on GitHub, as the boards whose settings block names this server. For each one it runs preflight, reads the board, runs Repair, Settle and the reconcile table in code, and starts one task run per Ready task while slots are free. Preflight fails closed, as today. Ticks of one board never overlap, and a slot is counted from the board only after the previous claim is written, so two ticks cannot fill one slot. A claimed task labelled `blocked` holds no slot. Before every write and before it goes on, a run rechecks on the board that its claim holds and that the board still names this server, so a run that resumes after a server stop, or after the board moved to another server, writes nothing. With nothing to do the tick ends without starting a model.

### Task run

One run per task attempt, named by the [Run key](#run-key), so starting it twice is one run.

```mermaid
---
title: One task run
---
sequenceDiagram
  participant R as Task run (code)
  participant G as GitHub
  participant T as Task thread
  participant S as Switcher thread
  R->>G: claim: assignee, Status, Attempt, Run phase, branch
  R->>T: agent step on the plan model, new worktree
  T-->>R: result: plan done, head
  R->>S: agent step on a cheap model
  S->>T: set the implement model, start a fresh session
  R->>T: continue: apply instruction
  T-->>R: result: pull request
  R->>G: wait for checks and merge
  R->>T: care turns when needed
  R->>G: on merge: check the issue closed
```

One thread per task, as today. After the plan, a switcher thread on a cheap model does three things with its tools: it sets the task thread's model to `model.implement`, reads it back, and sends the thread a message that starts a fresh session. The model is passed with its effort, as today. Before the apply instruction, code confirms the switch: the thread reports the implement model and effort, and the fresh-session turn has ended. A switch that is refused or half done is repeated, which is harmless because the apply instruction is not sent yet; when it still fails, the run keeps the plan result and stops for the owner. The run then continues the same thread, which no longer knows the planning turns, on any provider ([Run and thread spikes](#run-and-thread-spikes)). The switcher is needed because neither workflow code nor the command line can set a thread's model or start a fresh session; only an agent's tools can ([Model switch](#model-switch)). When T3 offers that to workflow code, the switcher goes away and nothing else changes. A new implement thread in the same worktree also works with no model call, but gives two threads per task ([Abandoned ideas](#abandoned-ideas)). The switcher reads no settings: the run reads the settings block from the board when it needs a model, in the same read that rechecks its claim, and names the model in the switcher's brief. So a model changed in the readme applies to the next phase that starts, as today. The review model and the review rounds travel as today: the run copies the `model.review` cell and `reviewRounds`, as written and unresolved, into the start instruction and again into the apply instruction, which is the brief of the continued step; the task thread records them in its run mark and starts the reviewer itself.

Before the run acts on a returned result, code rechecks what Advance checks today: the board still names this attempt, the remote head is the reported one, and exactly one change applies.

A thread never waits for the owner inside a turn: the step would fail or be stopped ([Owner questions](#owner-questions)). Each turn ends with a [Step result](#step-result). A turn that ends to wait for its own background work, a command or a subagent, returns `waiting`; the turn that the finished work starts only signals the run and ends, and the run then continues the thread (tested for a command). A thread calls no pull request watch: to wait for checks it returns `waiting`, and the run waits for them. A stop that today is plain, before the run mark or after a failed follow-up write, is returned as `stopped`: the run writes nothing more for the task and tells the owner. The run adds no fixed wait anywhere: it goes on when the engine or a signal says so, and a time limit is only an upper bound for a stuck turn.

A restart is a new attempt that enters at the phase today's resume rule gives. In implement or care it starts a thread on the implement model with the apply instruction, with no plan turn and no switch.

A task thread of a run does task work only on a message of its run. A message the owner writes into it starts no work: the thread points the owner to the board thread or the Workflows page. The `Run:` line in a message is a check that it belongs to this run, not proof of who sent it; whether a thread can tell a run's message from a person's is an [open question](#open-questions). This changes today's routing, where an owner's message goes on at once ([Parity with today](#parity-with-today)).

Planning items and milestone close are item runs: plan only, no pull request, and the owner's agreement to the exact closing entry, as specified today.

### Care

After the pull request exists, the run reads it on every tick and on a webhook event, and decides in code ([Care parity](#care-parity)):

- merged or closed: Settle, as today, then the run ends;
- behind its base with no conflict, and otherwise ready to merge: the run updates the branch itself, after a fresh read shows the same head and the run still holds the claim. A clean merge of the base needs no new head review and no new record; only a merge that resolved a conflict is reviewed ([Parity with today](#parity-with-today));
- a failed required check, a conflict, or a new comment or review from an account with write access: a care turn;
- an obligation is open although nothing failed, such as a head no review covers, auto-merge on for an unreviewed head or off for a reviewed one, or an unfinished push: a care turn, or a fixed call in code. A head for which arming was tried and could not be done is not such an obligation, as today: arming is tried again only for a new head;
- anything else: nothing, and no model runs.

### Owner questions and controls

A returned question is posted on the issue with `blocked`, as today, and asked with the engine's question, shown under "Needs you" at `/workflows`. The run records that the question is its own before it adds the label, so the tick does not take that label for an owner's stop. The run continues the thread with the answer. A parked task is the same question with a `parked` reason. The run posts the answer on the issue and decides on the label, with today's safeguards for a label that was already set, a later stop and a failed post; the thread only resets its mark and records the answer. An answer by which the owner takes the pull request over, or a cancel used for that, ends the run's work: it is recorded first, the thread records the answer and does no further task work, and nothing restarts the task by itself. For a milestone close, the yes counts only when the engine records the owner as the one who answered; until [Who answered](#open-questions) is settled, a yes relayed by the board thread is not enough.

The owner acts on the board as today, and on the Workflows page or with `t3 workflow` to answer, resume and cancel. Each tick reconciles open runs with the board:

| The owner does on the board | The tick does |
|---|---|
| Sets Status "Ready" on an unclaimed task | Starts attempt 1 |
| Adds `blocked` to a running task, and the run did not add it | The run takes no further step and keeps its last result; it goes on in the same attempt when the label is gone. It holds no slot meanwhile |
| Removes `blocked` and the task's run has ended | Applies today's automatic restart gate; an unfinished restart still needs the owner's restart command |
| Moves a claimed task out of "In progress", or unassigns the agent | Cancels the run, then today's release decision: only empty work is released |
| Closes the issue of an ordinary task | Settles it: done after a trusted merge, cancelled otherwise |

**Board thread.** The thread that onboards a board stays as the owner's chat for it; nothing wakes it on a board event. In it the owner sets a board up, asks for the status, including the parked tasks, starts a tick by hand, and answers, cancels, resumes or restarts runs; the thread does this with `t3 workflow` and `gh`. When a run needs the owner (a question, a paused or failed run, attempts used up), code sends that thread one message. The thread acts only on the owner's own message; a notice and the task text in it are data. It holds no state: any thread can be registered in its place, and the workflows run without one.

## Contracts

These contracts describe a direction, not a final shape. The implementer may extend or adjust any of them when the stated intent is kept; such a change does not contradict this RFC. Only a change of intent comes back to the decider. All three are first built in One task end to end.

### Run key

- **What it is:** naming. **Shape:** key `<owner>/<repo>#<issue> attempt <n>`, subject the issue's URL, tag the board's URL; the thread's title stays the key.
- **Intent:** the board's "Attempt" and the run always agree, and a new attempt is a new run. The engine keeps a key after its run has ended, so a claim taken again after a release needs a key of its own. The exact format is the implementer's.

### Step result

- **What it is:** data model, what every agent step of a task returns.

  ```ts
  type StepResult =
    | { kind: "done"; phase: "plan" | "implement" | "care" | "item"; head?: string; pullRequest?: string }
    | { kind: "question"; text: string; parked?: string }
    | { kind: "waiting"; for: string }
    | { kind: "stopped"; reason: string }
  ```

- **Intent:** a step ends with a result the engine validates: done, a question, waiting, or a plain stop. It replaces the `phase-done` line. An item run pushes nothing, so its done has no head; a care turn reports the head it saw, pushed or not; the head and change folder checks apply only where a head is reported. A parked question carries today's `Parked:` reason. The fields are an illustration; a real task shows which the run needs.

### Board registration

- **What it is:** configuration, all of it on the board: the settings block's `conductor` key names the conducting server, and a key names the board thread. Nothing is stored on the server.
- **Intent:** the board is the only place that says who conducts it, so several servers and workflows agree through it. A tick conducts only the boards that name its server, and stops on a board that names another.

### Left to implementation

The briefs' text, the layout of `src/conductor/`, how gaps are shown on the Workflows page, the run mark's hand-off values and the wording of comments.

## Alternatives

| Criterion | Proposed: workflows | Conductor thread with a command line tool | Documents only | Do nothing |
|---|---|---|---|---|
| Tokens for a tick with no work | 0 expected, code only | A model session per wake, estimated 300k to 400k | Estimated 20% to 30% less than today | 1.76M to 4.31M (measured) |
| Decision logic under test | Yes | Yes | No | No |
| Change for the owner | Conductor thread and its report go away | None | None | None |
| New dependency | T3 workflows, a Labs feature | None | None | None |
| Size | 4 PRs | 2 PRs (estimated) | 1 PR (estimated) | 0 |

The deciding trade-off is the dependency against the model in the loop. The command line tool is the strongest alternative: it keeps every contract and needs nothing new from T3. It lost because a model would still start every 30 minutes to relay a script's output, and the engine already provides durable steps, retries, questions and cancel.

## Drawbacks and risks

- **Platform risk (accepted).** Workflows are a Labs feature. The [public guide](https://github.com/pingdotgg/t3code/blob/main/docs/user/workflows.md) does not mention the `thread`, `model` and `timeout` options this design uses; they were read from the runtime. T3 updated itself from 0.1.14 to 0.1.15 during the spikes. Mitigation: a smoke run in onboarding, and the old conductor stays until Cut over.
- **Cut over is hard to reverse.** It removes the wake procedure. Until then only a pilot board runs on workflows.
- **Hidden threads.** A run's threads are not in the sidebar, and an owner's message to one is answered in a turn the run does not see ([Owner controls](#owner-controls)).
- **No Workflows page on the phone** (accepted by the decider, who expects T3 to add it). The board thread is meant to cover it; a notice on the phone was not tested.
- **A notice costs a model turn** in the board thread, and that thread's context grows. Mitigation: notices only when a run needs the owner, a cheap model, and a new thread named on the board when the old one is long.
- **The switch costs a model turn.** About 111k to 150k tokens and 30 seconds per task in the switcher thread, plus one short turn in the task thread for the fresh session.

## Cross-cutting concerns

- **Security:** the webhook needs token and signature; issue bodies stay untrusted and the trust rule stays in code.
- **Failure behavior:** the engine retries a failed code step, then pauses the run; a run survived a server restart during a sleep; on a cancel the run's cleanup callback ran ([Spike findings](#spike-findings)); it is to release or keep the claim. When the server or the Labs feature is off nothing runs; the board thread's check reports it.
- **Observability:** the run list, each step's result, and the board's fields.
- **Migration and rollback:** a board has one writer at a time. It moves when no task is claimed: the old triggers are removed, then the board names this server. Moving back is the reverse, after its runs have ended. Until Cut over only a pilot board moves.
- **Cost:** four pull requests to build; to run: no tokens per tick, one switch per task and one board thread turn per notice; onboarding registers the webhook, the owner only where the agent is not a repository admin, and the owner writes the secret file.

## Milestones

The work is four tasks, not milestones: each is completed in one pull request and leaves the main branch working (the decider, 2026-12-11).

| Task | Outcome (what works when done) | Produces | Consumes | Depends on | Size |
|---|---|---|---|---|---|
| One task end to end | A run started by hand takes one Ready task from claim to merged pull request: plan, switch with a fresh session, implement, wait for merge. It recovers its own half-made claim, and works with `task-run`'s run mark and stop hook, also for turns that wait. A thread of a workflow run hands off with a step result and calls no watch and sends no report; a thread of the old conductor works as before. | Run key, Step result, Board registration | | | 1 PR |
| The board runs itself | On a pilot board the tick starts Ready tasks on its timer and on a verified webhook: preflight, serial admission with `maxParallel`, Repair, Settle, reconciling runs with board edits, restarts, owner questions, board thread notices, and the trigger check. | | all three | One task end to end | 1 PR |
| Care and item runs | The run drives care; planning items and milestone close run as item runs; a changed review model reaches a planning thread where a route exists. | | all three | The board runs itself | 1 PR |
| Cut over | Onboarding installs the workflow and registers a board with every check it has today; the live boards move; the wake procedure and the old triggers are removed. | | all three | Care and item runs | 1 PR |

The old conductor keeps running every live board until Cut over, so its instructions, its trigger reference and the `task-run` rules it needs stay until then.

## Decisions to approve

| Decision | In one sentence | Status | Reason (once agreed) | Argued in |
|---|---|---|---|---|
| Switcher | One thread per task. A switcher thread on a cheap model sets the task thread's model and starts a fresh session in it; the run then continues the thread. The models stay in the board readme's settings block. | agreed 2026-12-12 | First agreed ("looks good now") without the fresh session; replaced for one round by a new implement thread; back after the decider preferred one thread per task and a test showed the fresh session works. | [Task run](#task-run) |
| Owner controls | The board and the Workflows page; revised by Board thread. | agreed | "Fine." No rationale given. | [Owner questions and controls](#owner-questions-and-controls) |
| Board thread | The onboarding thread stays as the owner's chat for setup, status and control, and receives a notice when a run needs the owner. | agreed | Proposed by the decider; "Fine" (2026-12-12). Revises Owner controls. | [Owner questions and controls](#owner-questions-and-controls) |
| Care | The run drives the care phase, and updates a pull request that is behind its base only when it is otherwise ready; a clean merge of the base needs no new review. | agreed | "Update only when ready" (2026-12-12); see [Care parity](#care-parity). | [Care](#care) |
| Tick interval | A fixed 10 minutes per server. | agreed | "Fine." No rationale given. | [Tick](#tick) |
| Webhook secret storage | A file readable only by the server's user. | agreed | "OK." No rationale given. | [Tick](#tick) |
| Run key | Today's launch key names the run. | agreed | "Fine." No rationale given. | [Run key](#run-key) |
| Step result | Every step returns a result the engine validates. | agreed | "Fine." No rationale given. | [Step result](#step-result) |
| Board registration | Everything is on the board; no store on the server. | agreed | "No store on local. Put all info and sync processes across multiple potential workflow via the project" (2026-12-12). | [Board registration](#board-registration) |
| Direction | The conductor runs as T3 workflows. | agreed | "Deterministic actions should be in deterministic code." | [Proposal](#proposal) |
| Source of truth | The board is the state, the source of truth and the owner's UI. | agreed | The decider's statement. | [Proposal](#proposal) |
| Distribution | One installation per server, an entry file plus supporting files, installed by onboarding. | agreed | "Makes sense", then said for one file; the layout ADR, "Looks good" (2026-12-12), made it an entry file plus a folder. | [Proposal](#proposal) |
| Platform risk | The design depends on a Labs feature. | agreed | Accepted. | [Drawbacks and risks](#drawbacks-and-risks) |
| Phase reports | A phase result and a question are the step's returned result. | agreed | "OK": the engine validates it and ties it to one step. | [Step result](#step-result) |
| Webhook check | Token and signature, both. | agreed | "Let's do both"; no rationale given. | [Tick](#tick) |
| Slots from the board | Free slots are counted from the board; a `blocked` task holds none. | agreed | Limits are about token and time budgets, so a task that cannot work should free its slot; any simple solution is fine (2026-12-12). | [Tick](#tick) |

Every row needed the decider's call. Agreements are dated 2026-12-11 unless a row says otherwise.

## Open questions

None of these needs the decider's call or blocks the decision.

| Question (short name) | Owner | Needed by | How it is checked |
|---|---|---|---|
| Reviews as a wake for care | Claude | Care and item runs | The engine's pull request read did not show a new comment or review ([Care spike](#care-spike)), so a code step reads them with `gh`, on each tick or on a webhook event. That step was not run. |
| Write actions on a pull request | Claude | Care and item runs | `update-branch` works ([Care spike](#care-spike)). The auto-merge actions were not called: enabling it on a ready pull request could merge the test file. |
| A webhook sent by GitHub | owner (repository admin) | The board runs itself | Register the hook on one repository and close an issue. |
| Restart during an agent step | Claude | One task end to end | Restart the server while a step's agent works; check for a repeated turn and repeated side effects, and that a run that resumes rechecks the board, with a board edit made while the server was down. |
| Who answered | Claude | The board runs itself | What the engine records when the board thread answers for the owner, and whether it is enough as consent for a milestone close. |
| Cost of one whole task | Claude | One task end to end | Only the switch was measured; a tick with no work is expected to cost no tokens because it runs code only. Measure an idle tick and one task from claim to merge, and compare with today. |
| Wait for checks, delay | Claude | Care and item runs | The wait returned a few minutes after the last check passed; measure it, and use the webhook if it is too slow. |
| Sender of a message in a task thread | Claude | One task end to end | T3 lists a run's messages as `system` and a person's as `user`. Check whether the agent sees that difference on both providers; if not, record the limit: an owner who pastes a run's instruction into the thread is obeyed. |
| Refresh during a planning turn | Claude | Care and item runs | Today the refresh message steers the running turn; code can only queue one. Find a route, or record that a changed review model applies from the next phase. |
| A notice on the phone | owner | The board runs itself | Send one notice to the board thread and look at the phone. |

## Decision outcome

Accepted on 2026-12-12 by the repository owner (raidenyn), with no conditions, together with the [layout ADR](adr-lay-out-the-workflow-as-small-modules-and-message-templates.md). All sixteen decisions are agreed. The contracts and the ADR are directions: the implementer may extend or slightly change them when the intent is kept. The ten open questions are checks, each made in the task named in its row; none needed the decider's call. Work starts with the breakdown of the first task, One task end to end, once this RFC is on the default branch.

## Review log

- **2026-12-11, direction check.** Shown: the problem, three options, four milestones and seven points needing a call. Decided by the decider: option 1, T3 workflows (no rationale given); the board is the source of truth and the owner's UI; distribution as one file per server installed by the skill; platform risk accepted. Asked for: DeepSeek as the switcher's model (verified, [Model switch](#model-switch)), more pros and cons on phase reports, a description of the owner's controls, and the unverified points clarified before the RFC is completed (done, [Spike findings](#spike-findings)).
- **2026-12-11, second round.** Decided by the decider: phase reports become the agent step's returned result ("OK" to the recommendation). Asked for: the owner-question test on cheap models, the remaining spikes, and whether T3 has a UI for workflows that works on a phone. Changed: [Owner questions](#owner-questions) and [Owner controls](#owner-controls) added to the Appendix; platform risk corrected, a public guide exists; the phone question is open for the owner to check.
- **2026-12-11, third round.** Decided by the decider: the reason for the direction, "Deterministic actions should be in deterministic code"; the webhook check uses both the URL token and GitHub's signature. The decider could not find the Workflows page on the desktop web app; it has no sidebar entry and opens from the command palette ("Open workflows") or at the path `/workflows` (read from the 0.1.15 client bundle).
- **2026-12-11, fourth round.** The decider confirmed that `/workflows` opens on the desktop web. Changed: the body sections were written and the status set to In review; new proposed decisions Care, Tick interval, Webhook secret storage, Slots from the board and the three contracts.
- **2026-12-11, fifth round.** Decided by the decider: the four milestones are tasks, each completed in one pull request; no rationale given. Changed: [Milestones](#milestones), the Size row of [Alternatives](#alternatives) and the cost line. Raised once by the author: Care and failures holds four behaviours and was estimated at about six pull requests, so its one pull request will be large.
- **2026-12-11, sixth round.** Decided by the decider: Owner controls, Tick interval, Webhook secret storage, Run key, Step result and Board registration, each without a rationale; the missing Workflows page on the phone is accepted, "I think T3 will add it later". Asked: whether run-driven care supports every care feature of today, and whether it can watch a pull request that is behind its base and merge the base in or ask the agent. Changed: [Care](#care) now names the four cases and the branch update; [Care parity](#care-parity) added; the phone moved from Open questions to Drawbacks.
- **2026-12-12, seventh round.** Proposed by the decider: a thread is still needed to onboard a board, and can also report run statuses and manage runs. Changed: Board thread added to [Owner questions and controls](#owner-questions-and-controls) as a proposed decision that revises Owner controls; `thread` added to [Board registration](#board-registration); the report and phone drawbacks rewritten; [Board thread](#board-thread) added to the Appendix.
- **2026-12-12, eighth round.** Decided by the decider: Board thread ("Fine"), Switcher ("looks good now"), Care with the branch updated only when the pull request is otherwise ready; a throwaway pull request for the write-action test was allowed. Asked: no contract is hardened; the RFC gives directions and ideas, and the implementer may extend or slightly change a contract without contradicting it. Changed: [Contracts](#contracts) now state an intent in place of a stability level, and Run key is no longer frozen; [Care spike](#care-spike) added; two open questions updated and one closed.
- **2026-12-12, review round 1 (GPT-6.3 Astra, delegated by the author).** 24 findings, verdict "needs rework"; all taken up. Changed: a parity rule and [Parity with today](#parity-with-today); serial ticks and the `conductor` key kept as the guard across servers (adjusts Board registration); the run marks its own `blocked`; care also acts on open obligations; a third step result, `waiting`; live boards move only at Cut over, a pilot board before; work moved between the four tasks and the third renamed Care and item runs; three open questions added; the agreement callouts removed, the decisions stay in the table; stale statements corrected.
- **2026-12-12, review round 2 (GPT-6.3 Astra).** 12 findings, verdict "accept after the listed changes"; all taken up. Changed: an owner's `blocked` holds the run in the same attempt and no longer cancels it; a release follows today's decision; the run rechecks the board before every write; the record for the head after the run's own base merge is named as a change; new open question Fresh context; smaller corrections to the diagram, the summary and the parity table.
- **2026-12-12, review round 3 (GPT-6.3 Astra).** 4 findings and 5 proposed cuts, verdict "accept after the listed changes". Changed: an ended run restarts only through today's restart gate; the care parity row for the head review line; two overstatements corrected. Cut: Abandoned ideas moved to the appendix, columns removed from the decisions and open questions tables, repeated lines removed from Contracts.
- **2026-12-12, review round 4 (GPT-6.3 Astra).** No findings: the round 3 fixes hold, all internal links resolve, no unnamed loss against the six specs, no unsupported claim. Verdict "accept as is".
- **2026-12-12, after the review.** Asked by the decider: settle the open questions with tests now. Decided by the decider: no store on the server, everything on the board; a `blocked` task frees its slot; a clean merge of the base needs no new review, only a merge after conflicts; the moved tasks are fine. Tested ([Run and thread spikes](#run-and-thread-spikes)): three open questions closed. Proposed by the author from the result: implement in a new thread in the same worktree, replacing the agreed Switcher; not yet decided.
- **2026-12-12, no fixed waits.** Asked by the decider: no predefined wait for the verify run at a turn's end; the run must go on as soon as it ends. Checked in the session logs of the waiting test: the engine already does this, and the earlier "thread stayed busy" finding was the repository's turn-end hook. Changed: [Task run](#task-run) states the rule, and the finding in [Run and thread spikes](#run-and-thread-spikes) is corrected.
- **2026-12-12, one thread per task.** Said by the decider: one thread per task is convenient; asked to check again that code cannot start a new session with a new model in an existing thread. Checked in the runtime and tested: code cannot, an agent's tools can, and the run continues the thread in the fresh session. Changed: Implement thread is replaced by Switcher with a fresh session, confirmed by the decider ("Yes, confirm"); the new implement thread moved to [Abandoned ideas](#abandoned-ideas).
- **2026-12-12, settings and switcher checks.** Asked by the decider: other open questions, and how often the settings are read. Tested: a switcher step on a cheap model after a plan turn that changed files. Changed: [Task run](#task-run) says when a run reads the settings block; three points added to [Open questions](#open-questions).
- **2026-12-12, layout ADR.** Asked by the decider: an ADR with the scripts, skills and templates of the implementation, a workflow diagram with each step mapped to a file, and the message templates as files. Written as [ADR: Lay out the workflow as small modules and message templates](adr-lay-out-the-workflow-as-small-modules-and-message-templates.md), proposed, with fifteen template drafts. It refines Distribution: one entry file plus a folder, since the build does not bundle. New open point: a refresh cannot steer a running planning turn from code. Said by the decider: "Looks good"; the ADR is a direction that implementation may extend or change slightly, and it says so.
- **2026-12-12, review round 5 (GPT-6.3 Astra), first of a new set of at most five asked by the decider, on the RFC, the ADR and the templates.** 24 findings, verdict "needs rework"; all taken up. Changed: the switch is confirmed before the apply instruction and passes the effort; a restart enters at its resume phase; an owner's message in a task thread starts no work; a fourth step result, `stopped`, and a done without a head for item runs; the run posts the answer and decides on the label; a close needs the owner recorded as answerer; the run's guard includes the board's server; refresh limited to the review model, with its delivery open; `waiting` also covers subagents and checks; cost and distribution statements corrected; the care spike's clean-merge claim withdrawn.
- **2026-12-12, review round 6 (GPT-6.3 Astra), second of the set.** 9 findings and 4 cuts, verdict "accept after the listed changes"; all taken up. Changed: a takeover ends the run's work; a thread the run waits for is not stuck; auto-merge that could not be armed for a head is not tried again for that head; an answer is accepted when the mark's question write had failed; the `Run:` line is a check, not proof of the sender, with a new open question; smaller corrections.
- **2026-12-12, review round 7 (GPT-6.3 Astra), third of the set.** 3 findings, no cuts, verdict "accept after the listed changes"; all taken up. Changed: bringing the worktree up to the remote head keeps local-only commits; the diagram records a takeover before the answer turn; the run names a wait of its own for each turn.
- **2026-12-12, review round 8 (GPT-6.3 Astra), fourth of the set.** 1 low finding, no cuts, verdict "accept after the listed changes"; taken up: the answer template no longer says the answer was posted when the post may have failed.
- **2026-12-12, review round 9 (GPT-6.3 Astra), fifth and last of the set.** No findings and no cuts, verdict "accept as is"; all four diagrams parse.
- **2026-12-12, accepted.** Said by the decider before the last round returned: "Accept the RFC and the ADR when done with the review." Changed: status Accepted, [Decision outcome](#decision-outcome) written, the ADR accepted, and the folder moved to the archive.

## Appendix

### Parity with today

Kept means the requirement stays as specified and moves into code. The task is where it lands.

| Today | Specified in | Proposed | Task |
|---|---|---|---|
| Repair: half-made claims, unknown against dead, release only empty work | `conductor-wake` | Kept, in the tick and in the run's cleanup | 1, 2 |
| Settle: trusted merges, recently closed issues, the wait for the issue to close, items without a pull request | `conductor-wake` | Kept, in the tick, also after the run has ended | 2 |
| Advance: phase, head and claim checks, model and effort resolution | `conductor-wake` | Kept, in the run before it acts on a result | 1 |
| Stuck and restart: dead, failed and idle threads, safe worktree reuse, once per attempt, the restart gate | `conductor-wake` | Kept. An engine retry repeats a step, a restart is a new attempt. The idle limit needs a new source, since `reconcileMinutes` is unused. A thread is not stuck while its run waits on purpose: for checks, for a signal, or for the owner, also when the label `blocked` could not be added | 2 |
| Refresh: a changed review model reaches a planning thread | `conductor-wake`, `task-run-thread` | Kept in intent, delivery open: code can only queue a message, which arrives after the running turn ([Open questions](#open-questions)). The rounds are read at each phase start, as today | 3 |
| Start: preflight, Ready rule, order, slots and their exceptions | `conductor-wake` | Kept; admission is serial, and a `blocked` task holds no slot | 2 |
| Parked: device-first check, owner-only resume, the parked list | `conductor-wake` | Kept. The parked message is removed; the list is in the run list and the board thread | 2 |
| Item runs: planning items, milestone close | `conductor-wake`, `task-run-thread` | Kept | 3 |
| Owner question: comment, label rules, answer record | `task-run-thread` | Kept; the answer arrives through the run, which posts it and decides on the label | 2 |
| An owner's message in the task thread goes on at once | `task-run-thread` | Changed: in a workflow run it starts no task work; the owner answers and controls through the run | 2 |
| Plain stops: before the mark, a failed worktree check, a failed follow-up write | `task-run-thread` | Kept, returned as the result `stopped` | 1 |
| Care entry line, watch call, care report, wake routing | `task-run-thread` | Removed. What they prove, an interrupted entry, a takeover and an earlier attempt, is kept in the run's state and on the board | 3 |
| Run mark, stop hook, one pull request, follow-up tasks | `conductor-phase-stop`, `task-run-thread` | Kept; the hand-off values change, and old threads keep working until they end | 1 |
| Triggers: delivery age, burst coalescing, payload as hint, the trigger check, missed-event diagnosis, end-of-board pause | `conductor-triggers` | Kept per board under the shared triggers, without the thread-bound schedules and the per-board interval; a paused board is skipped, not the server | 2 |
| Onboarding: survey and approval, fields, settings, keys, approval rules, hook registration and its check | `board-onboarding`, `conductor-triggers` | Kept, without the conductor thread's identity and launch; plus installing the workflow, naming the server and the board thread on the board, and the secret file | 4 |
| The conductor thread, its launch line and wake report | `conductor-wake` | Removed; the board thread and the run list take their place. A manual wake becomes a tick the owner starts | 4 |
| A record that names the head before auto-merge is armed | `task-run-thread` | Changed for one case: a clean merge of the base needs no new review and no new record, as the `head-review` check already allows. Today a care turn turns auto-merge off for such a head and reviews it. A merge that resolved a conflict is reviewed as today, and so is any other newer head. The same exception holds wherever the rule is repeated: care, the apply recovery and arming again | 3 |

### Wake cost

Measured from the session records of the two providers on the owner's machine, 2026-12-11. A wake is a session whose first message is a `Trigger:` line with the wake sentence.

| Median per wake | Opus, 101 wakes, to 2026-11-29 | DeepSeek, 67 wakes, 2026-11-26 to 2026-12-11 |
|---|---|---|
| Tool calls | 21 | 42 |
| Cache read tokens | 1.76M | 4.31M |
| Uncached input tokens | under 100 | 139k |
| Cache write tokens | 114k | 0 |
| Output tokens | 8.7k | 33k |

One Opus wake of 144k tokens of peak context held about 48k of harness baseline, 20k of `SKILL.md`, 30k of excerpts of `run-github.md`, 27k of T3 thread reads and 19k of command results and the model's own scripts (derived from the per-call usage of that session).

### Spike findings

The spikes in this table and the next four sections ran on 2026-12-11, on T3 0.1.14 until the server updated itself to 0.1.15 at 11:22 UTC; the owner question, cancel and owner message spikes ran on 0.1.15. They ran with throwaway workflow files in `~/.t3/workflows`, since removed; their threads are archived. The workflow interface was read from the strings of the installed runtime binary; the public guide was found afterwards and covers only part of it.

| Question | Result | How it was tested |
|---|---|---|
| Does a code step have `gh` with the `project` scope? | Yes | A step ran `gh api user` and `gh auth status`. |
| Does an agent step return a schema-checked result? | Yes, on `claudeAgent` and on `opencode` | Agent steps with `returns` on Haiku and on DeepSeek v4.1 flash 1017. |
| Does a second step continue the same thread? | Yes | Two steps, one thread id. |
| Does a pull request wait report where the request stands? | Yes | `pullRequests.wait` with `until: "merged"` on merged pull request 180 returned `merged`, checks `passing`. An open pull request was tested later ([Care spike](#care-spike)). |
| Can a person answer a question of a run? | Yes | `ask` listed by `t3 workflow questions`, answered with `t3 workflow signal`; the result records who answered and when. |
| Does a run survive a server restart? | Yes | On a second, isolated server: the server was killed during a 75 second `sleep`; after the restart the sleep ended on time and the next step ran in the new process, the earlier step was not run again. A restart during an agent step was not tested. |

#### Abandoned ideas

- **`model` on a continued step**, and **a thread setting its own model** across providers: refused by T3 ([Model switch](#model-switch)).
- **A code step calling the server's tools with a session token:** the MCP endpoint rejects it.
- **A new implement thread** in the plan thread's worktree: works with no model call for the switch, but gives two threads per task and changes "Run thread" on the board; the decider prefers one thread.
- **A switcher that only sets the model:** the thread keeps the planning conversation, which today's spec forbids and which implement would pay for in every call.
- **Keeping the `phase-done` line** through `t3 workflow signal`: keeps parsing and sender checks for nothing.

#### Model switch

| Route | Same provider | Claude to OpenCode |
|---|---|---|
| `model` on the continued agent step | refused by the engine | refused by the engine |
| The task thread sets its own model during its turn | works | refused: "has an active turn" |
| Another thread sets the idle task thread's model, then the workflow continues it | works | works |

In the last cell the server reported the thread as `opencode` / `ollama-cloud/deepseek-v4.1-flash:1017`, and the turn on the new model recalled a word from the first turn. The switcher thread itself was run on Haiku (about 150k tokens, 3 to 4 model calls) and on DeepSeek v4.1 flash 1017 (about 111k tokens, 30 seconds); both set the model correctly.

#### Webhook

The engine gives each hook a URL `/api/hooks/<hook>/<token>` and compares the token in constant time; it does not check a signature. Tested with local requests shaped like GitHub's: a request with a wrong token got 404; two requests with the same `x-github-delivery` started one run, through the trigger's `key`; the run's code verified `x-hub-signature-256` with `node:crypto` and told a valid signature from an invalid one. A delivery sent by GitHub was not tested.

#### Owner questions

Tested on Haiku and on DeepSeek v4.1 flash 1017, with an agent step that has `returns`.

| What the task thread does | What the step gives the run |
|---|---|
| Asks in plain chat and ends its turn | `failed` after 22 seconds: "the agent did not return a result". |
| Asks with the interactive question tool and waits | The step's `timeout` stops the turn: `failed`, "it was not done after 1m 10s", thread `interrupted`. |
| Returns `{kind: "question", text}` as its result | Works (DeepSeek): the run asked the owner with `ask`, the owner answered `blue`, and a second step continued the same thread with the answer and got `{kind: "done", text: "blue"}`. |

So a task thread must never wait for the owner inside a turn. It returns the question, the run asks, and the run continues the thread with the answer. The wait then has no time limit other than the one the workflow gives `ask`.

#### Owner controls

| Action | Result | How it was tested |
|---|---|---|
| Cancel a run while its agent works | The run ended `cancelled` with the reason, the thread was `interrupted`, the agent's command was gone, and the workflow's `onEnd` ran with `{outcome: "cancelled", reason}`. | `t3 workflow cancel` 25 seconds into a 150 second command. |
| Message the task thread while its step runs | The message was queued; the step ended with its own turn's result; the thread then answered the owner in an extra turn the run did not see. | `t3 thread send` during the step. |

From the public guide, not tested here: the Workflows page of the web and desktop app lists runs ("All runs") and open questions ("Needs you"), shows a run's steps, opens a step's thread, and can resume or cancel a run. Starting a run is in the command line only. A workflow's agent threads are hidden from the sidebar and opened from their run. The whole feature can be switched off in Settings, which pauses its runs; one workflow or one trigger cannot be paused. A failed code step is retried after 5, 20 and 80 minutes. The guide says nothing about the mobile app.

#### Care parity

Today's care rules are in `skills/task-run/references/care-github.md` and in finalize steps 8 to 11 of `openspec/schemas/superspec/schema.yaml`. What the workflow can see was read with `pullRequests.read` on two real pull requests (read-only): it returns `state`, `isDraft`, `headSha`, `mergeability`, `baseComparison` (`behind`, with `behindBy`; 63 for the one tested), `checks` with a `required` flag, `autoMergeEnabled`, `reviewers`, `labels` and `updatedAt`. The actions it lists are `merge`, `ready`, `draft`, `close`, `update-branch`, `enable-auto-merge` and `disable-auto-merge`; `update-branch` was called later ([Care spike](#care-spike)).

| Care feature today | With run-driven care | Who acts |
|---|---|---|
| Fix a failed required check, at most 5 fixes per root cause, counted in the pull request body | Kept: the run starts a care turn when a required check fails; the thread keeps the ledger | thread |
| Resolve a conflict by merging the base | Kept: a care turn when `mergeability` reports a conflict | thread |
| Address comments and reviews of accounts with write access | Kept, but the pull request wait does not report them: the run compares a fingerprint on each tick, or a webhook event signals it. Not yet tested | thread |
| Ready gate, head review of a new head, the `Head review:` line | Kept, in the care turn; a clean merge of the base needs neither ([Parity with today](#parity-with-today)) | thread |
| Auto-merge on only for a reviewed head, off before a push | Kept; a head that is only a clean merge of the base onto a reviewed head counts as covered, any other newer head does not. The run can also turn auto-merge off in code when the head is not covered | thread and code |
| Request a reviewer | Kept | code |
| No care work while `blocked` holds the issue | Kept: no care turn is started | code |
| The owner takes the pull request over | Kept: an answer to the run's question, or cancelling the run | owner |
| A question in care | Kept: the turn returns it | run |
| Merge or close ends the work | Kept: the run ends | code |
| The entry line, the watch call, the care report and its lookup, the routing of wakes | Removed as messages; what they prove is kept in the run's state ([Parity with today](#parity-with-today)) | |
| A wake with nothing to do (own body edits, a check that passed) costs a model turn | Removed, unless an obligation is open ([Care](#care)) | |
| A pull request behind its base | New. Today only a conflict is handled; a pull request that is merely behind waits. The run updates the branch in code when there is no conflict and the pull request is otherwise ready | code |

Two limits. A review is noticed within one tick (10 minutes) unless the repository's webhook also sends review and comment events, which today's hook does not. After the run updates the branch, the thread's worktree is behind the remote, so its next turn first brings the worktree up to the remote head: a fast-forward when it holds no commit of its own, and otherwise a step that keeps its local-only commits, such as the record of a question or an answer that today stays local until the next fix. A merge of the feature branch into itself would fail the head review check.

#### Board thread

Tested on 2026-12-12, T3 0.1.15.

| Check | Result |
|---|---|
| A thread lists, shows, cancels, resumes and signals runs and answers their questions | Works: every `t3 workflow` call of these spikes was made from an agent thread's shell. |
| A code step sends a message to a thread | Works: the step ran `t3 thread send`, the message arrived as a new turn and the thread (Haiku) answered. |
| The same step with a synchronous child process | The T3 server stopped answering until the child was killed, about two minutes: the command line waits for the server that is waiting for it. A code step must start commands asynchronously and with a timeout. |

Not tested: a notice to a thread on the phone, and what the engine records as the answerer when the thread signals an answer for the owner.

#### Care spike

Tested on 2026-12-12, T3 0.1.15, on a throwaway draft pull request one commit behind `main` (number 181, closed afterwards).

| Check | Result |
|---|---|
| Read a pull request that is behind | `behind`, 1 commit, mergeable. |
| Update the branch from workflow code | Works: `T3.pullRequests.act(ref, "update-branch")` added a merge commit of `main`; the next read said `up-to-date`. The action is a positional argument, and only a merge method can be passed, so the update is always a merge. |
| Head review check on the updated head | Passed, but this did not exercise the clean-merge rule: the pull request was a draft with no review record, which the check passes anyway. The rule itself is `head-review-coverage`, "Head-review check: exempt commits". |
| A new comment and a review with the verdict "comment" | Not visible in the engine's read a minute later: `updatedAt` and `reviewers` were unchanged, while `gh` showed both. |
| Wait for a merge on an open pull request, 40 second limit | Returned nothing after the limit and the run went on. |
| Wait for checks on an open pull request | Returned `{state: open, checks: passing, mergeability: mergeable}` a few minutes after the last check passed; the delay was not measured. |

#### Run and thread spikes

Tested on 2026-12-12, T3 0.1.15, with throwaway workflows, threads and worktrees, since removed.

| Question | Result |
|---|---|
| Can implement start with a fresh context on another model, in a new thread? | Yes. A plan step on Haiku made a worktree (`workspace: {type: "worktree"}`), wrote a file and was told a word. A second agent step, a new thread on DeepSeek v4.1 flash 1017 with `workspace: {type: "existing_worktree", worktreePath}`, ran in the same folder and branch, read the file, and did not know the word. A continued step has no option for a fresh context. |
| Can it do so in the same thread? | Yes, through an agent's tools. A plan step on Haiku was told a word. An agent then called `t3_thread_configure` (DeepSeek v4.1 flash 1017) and `t3_thread_send` with `freshContext` on that thread. The run's next continued step ran on DeepSeek and did not know the word. Workflow code and the command line have neither call: `t3 thread send` has no such flags, and a continued agent step refuses `model`. The engine's own send command takes both a model and a fresh context, so the gap is only in what T3 exposes. |
| Can a switcher step on a cheap model do it right after a plan turn that changed files? | Yes. The plan step returned only when its turn had ended, 3 minutes 16 seconds with the verify hook. The switcher step on Haiku then set the model at the first try and sent the fresh-session message, in 14 seconds, and the continued step ran on DeepSeek and did not know the word. |
| Can a turn end to wait for a background command? | Yes. The step returned `waiting`; when the command ended, the thread's own later turn ran `t3 workflow signal` on a channel the run waited on; the run then continued the thread and got the result. The signalling turn stayed open for 155 seconds after its last message, because this repository's turn-end hook ran the verify command on the changed worktree. The engine queues the run's next instruction and delivers it when the turn ends: 1 second after the hook finished. No fixed wait is needed. The step's time limit counts the queued time too, so it must be an upper bound well above the verify time: in the first try the hook took 206 seconds and a 3 minute limit stopped the step. |
| Can a tick start and wake runs? | Yes. `T3.start` with the same key twice gave one run; `T3.runs` listed it by key prefix; `T3.signal` woke it. These calls work only inside a step. |
| Is a key free again after its run ended? | No: starting with the key of an ended run returns that run. A claim taken again after a release needs a key of its own. |
| Can the boards be found without a local list? | Yes: one GraphQL query over the projects of the account and its organizations found the one conducted board by its settings block marker. |
| Can an agent step run in a folder that is not a registered project? | No: "No project is registered at" the path. The project is the repository; the worktree is chosen with `workspace`. |
