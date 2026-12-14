## Why

The board conductor is a model that re-runs a 184 KB written procedure on every wake, at a median of 1.76M to 4.31M cache-read tokens a wake, even when no task waits. The accepted RFC moves the conductor into T3 workflows, so that deterministic decisions run as tested code and a model runs only inside a task's agent steps. This change is its first task: one task, started by hand, goes from claim to merged pull request as a workflow run. It proves the whole path, which the spikes showed only one piece at a time, and it produces the three contracts the later tasks consume: Run key, Step result and Board registration.

## What Changes

- New shipped tool `conductor` (`src/conductor/`, built to `skills/project-conductor/assets/conductor/`): the **task run** workflow and a command line that installs, checks, removes and starts it on a server.
- The task run: look before claiming (Ready, untaken, trusted, the board names this server), today's claim writes in today's order with read-backs, recovery of its own half-made claim, a guard before every later write and turn, the plan turn on the plan model in a new worktree thread, the checks of today's Advance on a done result, the switch with a switcher thread and its confirmation, the apply turn in the same thread, the routes of `question`, `waiting` and `stopped`, the wait for the merge, and the release of empty work on cancel.
- The contracts Run key, Step result (four kinds) and Board registration (`conductor: server:<environment id>`, optional `boardThread`, and the switcher's `model.switch` line).
- All fifteen message templates move from the RFC's drafts into `skills/project-conductor/templates/`, with a renderer that fills every placeholder or fails and never scans outside text. The templates only later tasks send are rendered in tests and installed here.
- `task-run` gains a workflow path, told apart by the instruction's `Run:` line: one step result per agent step, run-mark hand-off values the stop hook accepts, no pull request watch, no report, no task work on a person's message, plain stops returned as `stopped`. A run with a `Conductor thread:` line works as before.
- The stop hook (`src/hooked-rules/`) accepts the new hand-off values.
- A real run on the scratch board, started by hand, takes one Ready task from claim to a merged pull request with the plan and implement models on two providers and at least one `waiting` turn. The pull request records the run id, the steps with their times, the thread, the switcher thread and its model, that the same thread went on into the apply turn, and the answers to the RFC's open questions Restart during an agent step (a server restart while an agent works, with a board edit made while it is down), Sender of a message in a task thread (both providers) and Cost of one whole task (against today's, and an idle run that reads the board, finds nothing to do and ends), confirmed by the owner (issue #187, the real-run criterion).

**Run mark hand-offs**
- From: `null`, `plan-reported`, `pr-armed`, `item-closed`, `waiting`.
- To: also `step-done`, `step-question`, `step-waiting`, `step-stopped` for a workflow run; the mark carries `run` in place of `conductorThread` there.
- Reason: a workflow run hands off with a step result, not a report.
- Impact: non-breaking; old marks and old threads are read as before.

## Capabilities

### New Capabilities

- `conductor-workflow`: the task run workflow, its run key, step result, board registration, claim and guard, switch, templates and renderer, and the tool's install command.

### Modified Capabilities

- `task-run-thread`: a workflow path for an instruction with a `Run:` line: step results, the run mark's `run` field and hand-off values, no watch, no report, no work on a person's message, plain stops as `stopped`, one pull request and follow-ups on that path.
- `conductor-phase-stop`: the run mark as the predicate reads it accepts the four `step-*` hand-off values as a recorded hand-off.

## Impact

- Code: new `src/conductor/` with tests (no `tool.json`: it is not a repository harness tool); `src/build.json`; built output in `skills/project-conductor/assets/conductor/`; `src/hooked-rules/lib/run-mark.mts` and its types, with a version bump of `hooked-rules` and the refreshed harness copy.
- Skills: `skills/project-conductor/templates/` (new); `skills/project-conductor/SKILL.md` is not changed (task 4); `skills/task-run/SKILL.md` and its references `run-mark.md`, `ask-owner-github.md`, `follow-up-github.md`.
- Specs: new `conductor-workflow`; deltas to `task-run-thread` and `conductor-phase-stop`.
- Unchanged: the old conductor's procedure (`run-github.md`, `triggers-github.md`, `SKILL.md`'s wake), its triggers and every `task-run` rule a `Conductor thread:` run uses. Live boards name the old conductor's thread, so nothing runs for them.
- Dependencies: none new. Runtime: T3 Workflows (Labs, T3 0.1.15), `gh`, `git`.
- Scratch resources: board https://github.com/users/raidenyn-shadow/projects/6 and repository `raidenyn-shadow/conductor-workflow-scratch`, prepared for the real run.
