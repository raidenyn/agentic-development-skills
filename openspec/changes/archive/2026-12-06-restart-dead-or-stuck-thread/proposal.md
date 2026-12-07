## Why

Today a conductor wake stops every task whose thread is gone and waits for the owner, and it never notices a live thread that stopped working. The owner's `restart` command always starts again in planning, even when the work was already on a pull request. With care for the pull request merged (#43), the board records the phase a run is in, so a wake can restart a dead or stuck task by itself, within `maxAttempts`, and resume where it was (issue #44).

## What Changes

**Dead thread**
- From: Repair stops an item whose "Run thread" is missing or archived, and one with work but no thread.
- To: Repair restarts it as the next attempt while "Attempt" + 1 is at most `maxAttempts`, and stops it with "attempts used up" otherwise. It also stops when a new attempt cannot resume safely (the owner took the pull request over, no pull request is open any more, no or several change folders), and only reports the item when the settings block has a gap or the model does not resolve.
- Reason: a lost thread needs no decision of the owner while attempts are left.
- Impact: changes what Repair does; a thread with another title, several threads or branches, and unknown reads are handled as before.

**Stuck thread**
- From: a live, idle thread is never looked at.
- To: a new wake step after Advance restarts a thread in `plan` or `implement` that is idle, has no pending request and has not changed for more than 2 × `reconcileMinutes`, or whose newest turn failed. A thread in `care` is never stuck.
- Impact: additive.

**Resume in the recorded phase**
- From: every restart sets "Run phase" to plan and sends the start instruction.
- To: every restart, the owner's command included, keeps "Run phase". In `implement` and `care` it launches on the implement model with the apply instruction, at the branch's remote head and its one change folder, archived or not.
- Impact: **BREAKING** for the owner's command, which no longer plans again by itself; setting "Run phase" to `plan` first gives that back while the change is not archived.

**Record**
- The restart comment says why the attempt was started, and the wake report lists each restart with its attempt, reason, phase and threads. An attempt is started once: its restart comment is the guard.

**Task thread**
- `task-run` accepts an apply instruction whose change folder is already archived, and resumes the ship flow at the first step that is not done.

Out of scope: parked tasks (#45), items labelled `blocked`, uncommitted files of a dead thread (they stop for the owner, as today), and any new Settings key, run field, label or dependency.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `conductor-wake`: Repair's results for a dead thread, the new Stuck step and its place in the wake order, the gate of an automatic restart, the resume phase of every restart, the slot count, the apply instruction's change folder and the wake report.
- `task-run-thread`: the apply instruction of a restarted attempt, with an archived change folder.

## Impact

- `skills/project-conductor/SKILL.md` and `references/run-github.md`; `skills/task-run/SKILL.md`; the `project-conductor` row of `README.md`.
- Tests: a new `tests/integrations/project-conductor/restart-recovery.test.mts` and a shared helper in `tests/support/`.
- Uses the T3 tools `t3_pending_request` and `unwatch_pull_request`, new for the conductor. No shipped tool code and no dependency changes.
