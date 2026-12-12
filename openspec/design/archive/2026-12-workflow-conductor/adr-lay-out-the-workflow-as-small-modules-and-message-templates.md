# ADR: Lay out the workflow as small modules and message templates

| Field | Value |
|---|---|
| Status | Accepted |
| Date | 2026-12-12 |
| Decider | Repository owner (raidenyn) |
| Refines | [Left to implementation](rfc-run-the-conductor-as-t3-workflows.md#left-to-implementation) and the Distribution decision of the RFC |

## Context

The RFC replaces the conductor thread with workflow code, and leaves the layout of `src/conductor/` and the text of the briefs to the implementer. Four tasks will build it, each in one pull request, so they need one map of the files before the first starts.

Three facts shape the layout:

- **Function limits.** This repository fails a function over 80 lines or a cognitive complexity of 15, so each wake step of today becomes several small functions.
- **The build does not bundle.** `scripts/build.mts` turns every `.mts` file into one `.mjs` file, so the installation is an entry file plus a folder.
- **Verbatim texts.** The instructions sent to a task thread are fixed texts today, inside `run-github.md`. The `task-run` skill reads their lines by name.

Tested on T3 0.1.15 on 2026-12-12: an entry file `~/.t3/workflows/<name>.mjs` imported a module from a subfolder, and that module read a `.md` template next to it at run time. A workflow defined in the subfolder was not registered. An edited template was used by the next run with no reload.

## Decision

We will build the conductor as one entry file, small step modules and one template file per message.

This ADR gives a direction, not a fixed design. The file names, the split into modules, the placeholders and the wording of the templates may be extended or changed slightly during implementation, as long as the intent stays: small modules with one clear home per step, and message texts kept in template files.

**The parts:**

| Part | Source | Installed on the server |
|---|---|---|
| Entry file | `src/conductor/conductor.mts` | `~/.t3/workflows/project-conductor.mjs` |
| Step modules | `src/conductor/*.mts`, `src/conductor/lib/*.mts` | `~/.t3/workflows/project-conductor/` |
| Message templates | `skills/project-conductor/templates/*.md` | `~/.t3/workflows/project-conductor/templates/` |
| Installer | `src/conductor/cli.mts` | run from `skills/project-conductor/assets/conductor/cli.mjs` |

The build output is `skills/project-conductor/assets/conductor/`. The templates are hand-written files of the skill, not build output, so they can be edited without a build. Drafts of all fifteen are in [templates/](templates/); the first task moves them into the skill.

### Workflow diagram

```mermaid
---
title: Tick and task run, by step
---
flowchart TD
  subgraph Tick
    A[Timer or verified webhook] --> B[Find the boards that name this server]
    B --> C[Preflight and read the board]
    C --> D[Repair and Settle]
    D --> E[Reconcile runs with board edits, stuck threads, restarts, refresh]
    E --> F[Start a run per Ready task while slots are free]
  end
  F --> G
  E -->|restart in implement or care| N
  subgraph Task run
    G[Claim the task] --> H[Plan turn]
    H --> I{Result}
    I -->|question| J[Ask the owner]
    J -->|answer| JA[Answer turn]
    J -->|the owner takes over| T[Record the takeover, then a record-only answer turn, and end]
    I -->|waiting| K[Wait for the signal or the checks, then continue turn]
    I -->|stopped| X[Record the stop, tell the owner]
    JA --> I
    K --> I
    I -->|done| L[Check the result against the board]
    L -->|plan done| M[Switch the model, confirm the fresh session]
    M --> N[Apply turn]
    N --> I
    L -->|implement or care done| Q[Wait for checks and the merge]
    Q -->|needs a turn| R[Care turn]
    R --> I
    Q -->|merged or closed| S[Settle and end]
    L -->|item done| S
  end
```

Every turn, plan, apply, care, answer or continue, ends in the same result loop and the same check. An item run (a planning item or a milestone close) is the same run without the switch, the apply turn and the pull request. A restart in implement or care enters at the apply turn, on a thread started on the implement model.

### Steps and their files

| Step | File | What the file does |
|---|---|---|
| Register the workflows | `conductor.mts` | Calls `T3.workflow` for the tick and the task run, with the timer and webhook triggers. Holds no logic. |
| Webhook | `lib/webhook.mts` | Verifies GitHub's signature; applies the delivery age and the coalescing of bursts; treats the payload as a hint. |
| Trigger check | `lib/triggers.mts` | Checks the hooks of a board's repositories, diagnoses missed events, and applies the end-of-board pause and its resume. |
| Tick body | `tick.mts` | The order of the tick's steps for one board; ticks of one board never overlap. |
| Task run body | `task-run.mts` | The order of a task run's steps, and the loop over step results. |
| Item run body | `item-run.mts` | The shorter order for planning items and milestone close. |
| Find the boards | `lib/boards.mts` | Lists the boards whose settings block names this server; reads one board with its items, fields and readme. |
| Settings | `lib/settings.mts` | Parses and checks the settings block; gives models, limits and the board thread. |
| Preflight | `lib/preflight.mts` | Identity, board gaps, repositories and models; fails closed. |
| Ready filter and slots | `lib/ready.mts` | Picks the Ready tasks in order and counts free slots; a `blocked` task holds none. |
| Claim | `lib/claim.mts` | Looks before claiming, writes the claim, releases it. Rechecks before every later write that the claim holds and that the board still names this server. |
| Repair | `lib/repair.mts` | Finishes or undoes a half-made claim. |
| Settle | `lib/settle.mts` | Closes out merged and closed work on the board. |
| Reconcile | `lib/reconcile.mts` | Compares runs with board edits by the owner: hold, cancel, release, restart gate. |
| Stuck | `lib/stuck.mts` | Finds dead, failed and idle threads of running tasks; a thread whose run waits on purpose is not stuck. |
| Restart | `lib/restart.mts` | Runs a restart as a new attempt: the resume phase, safe reuse of the worktree and of a replacement thread, recovery of a half-made restart. |
| Refresh | `lib/refresh.mts` | Sends a planning thread the changed review model. |
| Status | `lib/status.mts` | Gives the board thread and the installer the parked list, the gaps of preflight and the trigger diagnosis, in place of the wake report. |
| Run key | `lib/run-key.mts` | Builds the run key and the launch key from the task and the attempt. |
| Agent turn | `lib/turn.mts` | Starts or continues the task thread with a rendered message and returns the step result. |
| Check a result | `lib/advance.mts` | Today's Advance checks in code: attempt on the board, remote head, exactly one change folder. |
| Switch | `lib/switch.mts` | Runs the switcher step with the model and its effort, and confirms before the apply turn that the thread has them and that the fresh-session turn ended. Repeats a half-done switch; stops for the owner when it keeps failing. |
| Owner | `lib/owner.mts` | Asks the owner, sends the board thread a notice, posts question and answer on the issue and decides on the label `blocked`; a takeover is recorded and ends the run's work. |
| Care | `lib/care.mts` | Reads the pull request with its reviews and comments, picks the care case, remembers a head whose arming failed, updates a branch that is only behind, and waits for checks when a thread asks. |
| Stop | `lib/stop.mts` | Records a stop: the comment and the `blocked` label; for a `stopped` result, tells the owner and writes nothing else. |
| Messages | `lib/messages.mts` | Reads a template and fills its placeholders in one pass; fails when the template names a placeholder that has no value. |
| GitHub calls | `lib/github.mts` | Runs `gh` and GraphQL asynchronously with a time limit. Every other file calls GitHub through it. |
| Types | `lib/conductor.types.mts` | The step result, the board item, the settings and the T3 globals. |
| Installer | `cli.mts` | Installs, updates, checks and removes the files on a server; onboarding calls it. |

Each module is plain functions that take the GitHub caller as an argument, so its unit test (`*.test.mts` next to it) starts no outside program.

### Message templates

A template is the exact text of one message. A placeholder is `{{name}}`. A part that is sometimes empty, such as the review sentence, is one placeholder whose value the code builds, so the renderer needs no conditions.

The renderer fills trusted fragments first, such as the result rules, and then puts every outside value in once, as opaque text that is not scanned again. A missing value is found by comparing the template's placeholders with the values given, not by searching the finished message, so a question that contains `{{name}}` is sent as written. Text that comes from GitHub or from a person (a question, an answer, a reason, task text) goes between marker lines that the template calls data. The run gives each turn that may return `waiting` a wait name of its own, in the result rules, and waits on it for that turn's background work.

| Template | Sent to | When |
|---|---|---|
| [start.md](templates/start.md) | task thread, first message | Plan turn of an ordinary task |
| [planning.md](templates/planning.md) | task thread, first message | Planning item |
| [close.md](templates/close.md) | task thread, first message | Milestone close |
| [apply.md](templates/apply.md) | task thread | Apply turn, after the switch |
| [restart-start.md](templates/restart-start.md), [restart-planning.md](templates/restart-planning.md), [restart-close.md](templates/restart-close.md) | inside the first message | Attempt 2 or more |
| [result.md](templates/result.md) | inside the start, planning, close, apply, care, answer and continue messages | The results a turn may end with, and the rule to act only on the run's messages |
| [answer.md](templates/answer.md) | task thread | The owner answered a question; its last sentence, built by the code, says to go on, or after a takeover to do no further task work |
| [continue.md](templates/continue.md) | task thread | What it waited for ended: a command, a subagent or the checks |
| [care.md](templates/care.md) | task thread | A care turn |
| [refresh.md](templates/refresh.md) | task thread | The review model changed during planning |
| [switcher.md](templates/switcher.md) | switcher thread | Before the apply turn |
| [fresh-session.md](templates/fresh-session.md) | task thread, by the switcher | Starts the fresh session |
| [board-notice.md](templates/board-notice.md) | board thread | A run needs the owner |

The start, planning, close, apply and refresh texts start from today's. The `Conductor thread:` line becomes `Run:`, the paragraph about the `phase-done` report becomes the result rules, the close text moves the owner's yes out of the thread, and the refresh text gains a `Run:` line. The `Run:` line is also how the `task-run` skill tells a workflow run from a run of the old conductor, which keeps its own texts until Cut over. The refresh, fresh-session, switcher and board-notice messages ask for no step result.

### Skills and specs that change

| Item | Change | Task |
|---|---|---|
| `skills/project-conductor/SKILL.md` | Shrinks to onboarding, installing the workflow and the board thread's duties. | 4 |
| `references/run-github.md` | Kept for the old conductor until Cut over, then removed; its steps are the modules above. | 4 |
| `references/triggers-github.md` | Kept for the old conductor until Cut over. The shared timer and webhook get their own reference in task 2, which replaces it at Cut over. | 2, 4 |
| `references/onboarding-github.md` | Adds the install, the new meaning of the `conductor` key and the new board thread key. | 4 |
| `skills/task-run/SKILL.md` | A run with a `Run:` line hands off with a step result, calls no watch, sends no report and does no work on an owner's direct message; a run of the old conductor works as before. Plain stops are returned as `stopped`. | 1 |
| `skills/task-run/SKILL.md`, Hand-offs, Apply | The clean base merge counts as covered in the apply recovery and when arming again. | 3 |
| `references/ask-owner-github.md` | A question is returned, never waited for in a turn; the run posts the answer and decides on the label, the thread resets its mark and records the answer. | 1, 2 |
| `references/care-github.md` | No watch; the run gives care turns; routing no longer goes on at an owner's message; a clean base merge needs no review. | 3 |
| `references/follow-up-github.md` | A failed follow-up write is returned as `stopped`. | 1 |
| `references/run-mark.md`, `item-run.md`, `close-run.md` | Hand-off values follow the step result; an item run's done has no head. | 1, 3 |
| `skills/milestone-breakdown`, `skills/task-publishing`, "In a conductor run", Milestone close | The owner's yes is the run's recorded answer by the owner, not a message in the close run's thread. | 3 |
| Specs `conductor-wake`, `conductor-triggers`, `board-onboarding`, `task-run-thread`, `conductor-phase-stop` | Changed through OpenSpec changes in the task that changes the behaviour. | 1 to 4 |

## Options considered

- **One large definition file.** Not taken: it needs a bundler the repository does not have, and it puts all logic in one file that the function limits would still force apart.
- **Texts as strings in the code.** One place fewer to install. Not taken: the texts are long, are reviewed as prose, and are read by the `task-run` skill; a template file shows a text change as a text diff.
- **Templates under `src/`, copied by the build.** Keeps source in one tree. Not taken for now: it needs a build change, and the templates are not code.

## Consequences

- Install is a folder copy, not one file; the installer must remove files that a new version dropped.
- A template edited on the server takes effect at once, with no review. The installer's check compares the installed files with the skill's.

## Open points

- **Refresh during a planning turn.** Today the refresh message steers the running turn. Workflow code can only queue a message, which arrives after the turn. Not tested; the third task must find a route or record the limit.
- **Confirming the fresh session from code.** `t3 thread show` gives a thread's model and latest messages; whether it shows the effort and enough to prove that the fresh-session turn ended was not tested.
- **Until Cut over, two protocols.** `task-run` serves the old conductor and workflow runs side by side, told apart by the `Run:` line; the first task must keep the old path unchanged.
- **Types for the T3 globals.** `T3`, `Effect` and `Schema` are globals with no published types; the strict build needs declarations for the parts used.
