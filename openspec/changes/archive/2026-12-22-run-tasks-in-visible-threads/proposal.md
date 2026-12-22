## Why

A board task runs in a thread that T3 hides, driven turn by turn by one workflow run that lives as long as the task. The thread refuses the owner's messages, and questions are answered on the Workflows page. On 2026-12-22 the owner answered in the thread of #206 and was refused; the "take over" answer then paused the run for good (#212). The owner wants to work the other way round: a task runs in a normal, visible thread where they can talk to the agent, the agent carries the task to its merge, and the workflows do only deterministic steps. The long run is also where most of the conductor's code and failure modes sit: questions, takeovers, care rounds, cancel marks and paused runs that block an install. Removing it closes #212 and makes the conductor smaller.

## What Changes

**Where a task runs**
- From: a hidden workflow thread that acts only on the run's messages
- To: a visible T3 thread, opened by the conductor on the claimed branch, in which the owner's messages are work
- Reason: the owner can see, ask, answer and correct in one place
- Impact: **BREAKING** for the owner's habits: a task is no longer answered, taken over, cancelled or resumed on the Workflows page or through the board thread

**How long a run lives**
- From: one run per task, from claim to merge, with waits for turns, answers and checks
- To: short runs: a start run (claim, open the thread), a switch run (check the plan, change the model in the same thread, send the apply instruction), and the tick
- Reason: nothing pauses for days, nothing blocks an install
- Impact: unfinished runs of the old kind must end before the new workflows are installed

**Who carries the pull request**
- From: the run watches the pull request, gives care turns and arms auto-merge
- To: the agent watches it with T3's pull request watch, handles each wake by the same care rules and arms auto-merge for a covered head
- Reason: the thread is the agent's own; T3 already wakes it
- Impact: merge rules unchanged. The tick links every pull request of a task to its issue and still updates branches that are only behind

**Parallel tasks**
- From: claims, assignees, blocked tasks and threads are weighed; a task waiting for the owner frees its slot
- To: the number of open issues with Status "In progress" stays at or below `maxParallel`
- Reason: the owner's rule, visible on the board
- Impact: a task that waits for an answer keeps its slot

**When something goes wrong**
- From: dead and stuck threads are replaced automatically, up to `maxAttempts`
- To: one "continue" message, then one notice in the board thread; only the owner's `restart` replaces a thread
- Reason: code must not guess from silence that a thread is dead
- Impact: `maxAttempts` is accepted and ignored; `model.switch` becomes optional

**Removed**
- the conductor's question comments on issues and every use of the label `blocked` by it
- the fresh session at the model switch, and the message that brings a changed review model into planning
- the board thread's `answer`, `cancel` and `resume`

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `conductor-workflow`: the task run becomes a start run and a switch run; questions, takeovers, care rounds, cancel release, restart runs and item runs as long runs are removed.
- `conductor-tick`: the owner table over runs becomes a table over the thread and the pull request; new duties to switch, link pull requests, update branches and continue a thread; status and controls shrink.
- `conductor-rules`: the parallel limit, repair, settle, restart and instruction rules follow the new process; stop labels, automatic restarts and parked items go.
- `task-run-thread`: the thread asks the owner directly, requests the switch, watches and merges its pull request; step results go.
- `board-onboarding`: the settings block no longer writes `model.switch` and `maxAttempts`, and the pilot and smoke steps match the new process.
- `superspec-onboarding`: the decision policy's conductor rows no longer copy questions to the issue, label it or free a slot.

## Impact

- Code: `modules/execution/src/conductor/` and its tests; the installed workflow definitions change, so the server needs an install and a restart.
- Skills and rules: `project-conductor`, `task-run`, the "In a conductor run" sections of the planning skills, the decision policy template of `superspec-setup` and this repository's copy.
- Other parts of the repository: the hook that holds an open phase and the board's fields, webhook and discovery stay as they are.
- External: needs a T3 version whose command line has `thread start`, `configure`, `send` and `show`. No new dependency.
- Running boards: settings and fields need no edit. #206, the one paused run, is moved over by hand after the release.
