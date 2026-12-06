## Design Summary

Issue #151: the restart of `raidenyn/agentic-development-skills#108` to attempt 2 was done by hand. Nothing reset the
claim time (the latest `assigned` event of the agent), so the wake's Collect step still kept attempt 1's old plan
report. Its sender was attempt 1's thread, not the new "Run thread", so the Judge routed it `stop foreign-sender`
and blocked the task.

Two parts, both in the `project-conductor` skill, plus one follow-on in `task-run`:

1. **Restart procedure.** A new owner command in the conductor thread, `restart <repo>#<issue> attempt <n>`. It
   locks the item with `blocked`, records the restart in an agent comment, interrupts and archives the old thread,
   resets the claim (unassign, then assign the agent again, so the claim time is new), raises "Attempt" to `<n>`,
   sets "Run phase" to plan, launches a new thread titled `<repo>#<issue> attempt <n>` on the plan model with the
   start instruction for that attempt, records it in "Run thread" and removes `blocked` last. `<n>` must be
   "Attempt" + 1 and at most `maxAttempts`; the same `<n>` again resumes a restart that died part-way.
2. **Judge drops earlier attempts.** A well-formed report for a task with a complete claim whose `attempt` is lower
   than the item's "Attempt" is routed `earlier-attempt`, whatever its sender: one line in the wake report,
   nothing written, never a stop. A report with a higher attempt still stops (`stop wrong-attempt`).
3. **Attempt is no longer always 1.** The start instruction takes `<attempt>` (Claim sends 1, Restart sends `<n>`),
   and `task-run` copies the attempt of its instruction into the run mark (already) and the phase report (today a
   literal `attempt=1`).

## Alternatives Considered

### Alternative A: Restart inside the wake (automatic, on a dead thread)
- **Approach**: Repair raises the attempt itself when the thread is missing and the branch has work, up to
  `maxAttempts`.
- **Pros**: no owner step; uses `maxAttempts` as the ADR imagined.
- **Cons**: Repair today stops "work without a thread" on purpose for the owner; automatic restarts after a
  stop the owner has not looked at could repeat the same failure; much larger change across Repair's table.
- **Why not chosen**: the issue asks for a documented restart, and every restart so far was the owner's call
  after a stop. An automatic restart can build on this procedure later.

### Alternative B: Only filter old reports by claim time (no route change)
- **Approach**: document the restart so the claim time is reset; leave the Judge alone, since reports older than
  the claim are already left out.
- **Pros**: smallest Judge change.
- **Cons**: the old thread may still be running and send a new attempt-1 report after the restart; that report is
  newer than the claim and is still stopped as `foreign-sender`.
- **Why not chosen**: the issue expects both, and the route is what makes a late report harmless.

### Alternative C: Owner command with explicit attempt (chosen)
- **Approach**: as in the Design Summary.
- **Pros**: one clear owner action; idempotent because the target attempt is named; uses the existing claim
  writes and start instruction; `blocked` as a lock keeps Repair, Advance and Start off the item while it runs.
- **Cons**: one more owner command to learn.

## Agreed Approach

Alternative C. It fixes both causes named in the issue: the restart resets the claim, so old reports are left out
by Collect, and the `earlier-attempt` route drops a late report from the old thread instead of stopping the task.

## Key Decisions

- The command is `restart <repo>#<issue> attempt <n>`, run by the owner in the conductor thread, like "check the
  triggers". It runs the wake's preflight (identity, board, settings block, repositories, plan model) first.
- Preconditions: the item is an open task on the board. `<n>` is 2 or more and at most `maxAttempts` (above it the
  owner step is "raise `maxAttempts` in the board readme block"). A fresh restart needs "Attempt" `<n>` − 1, the
  agent assigned and "Run thread" set. A resume needs `blocked`, the agent's restart comment for `<n>`, and
  "Attempt" `<n>` − 1 or `<n>`; its old thread is the comment's `Previous thread:`, never a thread titled with the
  new launch key. A restart that stopped before its comment runs again as a fresh one.
- `blocked` is the lock: added first when absent, removed last. Repair skips a blocked item whole, Advance does not
  act on it, and a blocked item is not in use, so a wake in between leaves it alone. A restart that dies part-way
  leaves `blocked`, and running the same command again finishes it.
- Write order, each read back: `blocked`; the restart comment; interrupt the old thread when it is running and
  archive it with `t3_thread_organize` (archive, not settle: it hides the thread from the launch-key search); remove the agent from the assignees; clear "Run thread"; "Attempt" `<n>`;
  "Run phase" plan; Status "In progress"; assign the agent (the new claim time); look for a thread titled with the
  new launch key (reuse it on resume, else launch); "Run thread"; remove `blocked`.
- The claimed branch and any pull request are kept: attempt `<n>` plans on the same branch, so earlier commits are
  not lost. When the item has no claimed branch, link one as Claim's branch write does.
- The new route is `earlier-attempt`, placed after `report-only incomplete-claim` and before `blocked`, so a late
  report from an old attempt is dropped even while the item is blocked. It is not `own`, so it never supersedes or
  is superseded.
- The Switch table's answer 2 and the Stop reason "wrong attempt" now mean a later attempt only.
- Tests: an integration test extracts the documented `judge.jq` from `run-github.md` and runs it with `jq` on small
  fixtures (earlier attempt from another sender, earlier attempt from the Run thread, later attempt, current
  attempt), as `launch-line.test.mts` does for the launch-line block.
- No shipped tool code changes, so no `tool.json` bump or `harness:update`.

Design D2 and D4 supersede the precondition and write-order bullets above where they differ (an empty "Run thread"
on a fresh restart, the completion comment, the order inside write 3, the claimed branch by the Judge's rule).

## Review mode

Mode: per-artifact
Source: criteria
- Scope (2 or fewer capabilities): holds — `conductor-wake` and `task-run-thread` modified
- No breaking spec change: unsure — the requirement "Stop for a foreign sender or a wrong attempt" changes: a report from an earlier attempt no longer stops the task
- No migration: holds — skill text and a test only; boards need no change
- Small work (8 or fewer checkboxes): fails — expect about 10 tasks (procedure, Judge, Switch, Stop reason, start instruction, task-run, SKILL.md, test, specs)
- No sensitive area: unsure — the restart interrupts a thread and removes an assignee; reversible, but it acts on running work

## Decided without you

- Review mode: per-artifact (criteria; small work fails).
- Restart is an owner command, not automatic (Alternative A left for later).
- The command names the target attempt, which makes it resumable.
- `blocked` is used as the restart's lock.
- The claimed branch and pull request are kept across attempts.
- An earlier-attempt report is dropped whatever its sender and even while the item is blocked; a later attempt
  still stops.
- The Judge is covered by a new integration test that runs the documented script.
- Restarted attempts reuse the old thread's worktree (`existing_worktree`), keep the branch's change folder and open
  pull request, and the conductor checks the worktree is clean before launching (from the design review).
- Slots does not count a `blocked` item, so a wake during a restart may start one task over `maxParallel`; accepted.
- Planning reviews (per-artifact, reviewer: a separate `claude -p` child on the session's model, claude-opus-5-5,
  read-only): proposal 3 rounds, clean; design 3 rounds, clean; specs 2 rounds, clean; tasks 3 rounds, clean;
  plan 1 round, clean. Low findings of the last rounds were fixed.

- Reviewer: fable for this review (owner instruction: "Review with Fable. Max 5 times"): a review of all planning
  files, at most 5 rounds.
- Fable review of all planning files: 4 rounds, clean. Round 4's first run failed (Fable usage limit, exit 1, no
  verdict); its retry on Fable ran. Rounds 1–3 found 5, 3 and 1 high findings, all fixed; round 4's 7 lows were
  fixed after it.

- Reviewer: claude-opus-5-5 (`--model opus`) for apply reviews (owner instruction: "Use Opus for review").

- Apply reviews (Opus, `claude -p --model opus`): task reviews of tasks 1–4 clean (0 critical, 0 high); whole-branch
  review 2 rounds of 5: round 1 0/0/4 low, fixed in one fix wave; round 2 0/0/1 low (style, left).
- Unrelated failing check: `pnpm run check` fails only on load-dependent timing tests (a different set each run,
  e.g. "gate pattern has no backtracking blow-up", a supervisor fresh-worker test, a telemetry budget test; each
  passes alone; load average 15–22). Retried; reported here for the PR.

- Head review (Opus, owner instruction "Use Opus for review"): 1 round, clean (0 critical, 0 high, 1 low). The low
  (the `## Restart` report always printed "Resume with" the same command, wrong for an already restarted or completed
  item) was fixed: "Resume with", "Next attempt" or "none".

## Open Questions

None blocking. Whether a restart should ever start in a phase other than plan is left for a later change.
