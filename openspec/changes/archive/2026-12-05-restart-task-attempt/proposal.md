## Why

The conductor has no procedure for running a task again as a new attempt. When `#108` was moved to attempt 2 by hand,
its claim time was not reset, so the next wake still collected attempt 1's old plan report. The report came from the
old thread, the Judge routed it `stop foreign-sender`, and the task was blocked for no fault of the new attempt
(issue #151). A documented restart and a Judge that ignores earlier attempts make a second attempt safe to run.

## What Changes

- **New owner command `restart <repo>#<issue> attempt <n>`** in the conductor thread. It locks the item with
  `blocked` (an earlier stop's label is taken over and removed at the end; the stop comment stays), writes the
  comment `Run restarted by the conductor.` / `Attempt: <n>` / `Previous thread: <id>`, stops the old thread with
  `t3_thread_interrupt` and archives it with `t3_thread_organize`, resets the claim (removes and re-adds the agent, so
  the claim time is new), sets "Attempt" to `<n>` and "Run phase" to plan, launches a new thread titled
  `<repo>#<issue> attempt <n>` on the kept branch (in the old thread's worktree when it still holds the branch) with
  the start instruction for that attempt, records it in "Run thread" and removes `blocked` last. It ends with its own
  `## Restart` report in the conductor thread.
- **Preconditions and resume.** `<n>` is 2 or more and at most `maxAttempts`. A fresh restart needs "Attempt" =
  `<n>` − 1 and the agent assigned; "Run thread" may be empty (Repair's "work without a thread" stop). A resume needs
  the agent's restart comment for `<n>`, no completion comment for `<n>`, and "Attempt" `<n>` − 1 or `<n>`;
  it skips the writes already done. A restart that stopped before its comment is run again as a fresh one; a
  finished restart writes a completion comment, so the same command later answers "already restarted" (or only
  removes `blocked` when that was the last write to fail). The branch is the claimed branch by the Judge's rule, so a
  branch unlinked by its closing pull request is still found.
- **The branch, its change folder and its pull request are kept.** Attempt `<n>` plans on the claimed branch. For
  attempt 2 or more the start instruction adds fixed sentences: when the branch already adds a folder under
  `openspec/changes/`, continue in it and never add a second (Switch stops a branch with several); when the branch
  already has an open pull request for the issue, that is the task's pull request: update it and open no other.
  `task-run`'s rules say the same.

**Judge: reports from an earlier attempt**
- From: a report whose attempt differs from "Attempt", or whose sender is not "Run thread", stops the task
  (`stop wrong-attempt`, `stop foreign-sender`).
- To: a report for a complete claim whose attempt is lower than "Attempt" is routed `earlier-attempt`, whatever its
  sender and even while the item is labelled `blocked`: one line in the wake report, nothing written or sent. A
  report with a higher attempt, or a foreign sender with the current attempt, still stops.
- Reason: the old thread of a restarted task may still report after the restart.
- Impact: non-breaking for boards; fewer stops. A stop that only an earlier-attempt report caused no longer happens.

**Start instruction carries the attempt**
- From: the start instruction, launch key and report line always say attempt 1; `task-run` documents the attempt as
  "1 in this version".
- To: they carry `<attempt>`: 1 for a claim, `<n>` for a restart; `task-run` copies the attempt from its
  instruction.
- Reason: a restarted thread must report with its own attempt, or the Judge stops it as `wrong-attempt`.
- Impact: non-breaking; Claim still sends 1.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `conductor-wake`: adds the restart procedure (command, preconditions, write order, resume) and the
  `earlier-attempt` route; modifies "Blocked items are not advanced" (the `earlier-attempt` exception), "Which reports are judged: collection", "Answer order", "Stop for a foreign
  sender or a wrong attempt" (now a later attempt only), "Start instruction" (the attempt and, for attempt 2 or
  more, the change-folder and pull-request sentences) and "Wake report" (the `earlier-attempt` answer). The restart's
  own report belongs to the new restart requirements.
- `task-run-thread`: modifies "Phase report after planning" with an attempt-2 scenario (the report carries the
  attempt of the start instruction) and adds the restarted-attempt rules: continue in the existing change folder,
  reuse the open pull request, and stop plainly on a worktree left dirty by an earlier attempt.

## Impact

- `skills/project-conductor/SKILL.md`: the description (rewritten to stay within 1024 characters) and the
  procedures line name the restart; new "Restart a
  task" section; the Advance summary (Judge step and answer 2) and the wake report's answers gain `earlier-attempt`.
- `skills/project-conductor/references/run-github.md`: new Restart section, `judge.jq` route, routes table, Switch
  table, Stop reason, start instruction placeholders, Claim launch.
- `skills/task-run/SKILL.md`: the `Attempt` field, the report example, the branch rule (an upstream exists from
  attempt 2), the one-pull-request rule and the Start hand-off.
- `tests/integrations/project-conductor/`: new test that runs the documented `judge.jq`.
- No shipped tool, dependency or board migration.
