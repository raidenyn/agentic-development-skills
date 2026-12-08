## Design Summary

Input: raidenyn/agentic-development-skills#136, the follow-up to #133's fix idea 3. Its body is the design
approval; it has no Start section and no "If it does not fit" rule.

### Intent

The owner changes `model.review` on the board while a task is in planning, usually because the old model is
out of quota. The run keeps the old cell until its apply instruction, so every planning review first calls a
model that cannot run. The conductor should tell a run that is still in planning about the new cell.

### What exists today (observed)

- The start instruction carries the cell twice: the sentence `Use <cell> for review.` on its first line and
  the field `Review model: <cell>`. `task-run` writes the field to the run mark's `reviewModel` and takes the
  sentence as the owner's reviewer instruction for the planning reviews.
- The Review rule takes the owner's instruction before the run mark. So changing only the mark would not
  change the reviewer: the sentence must be replaced too.
- `task-run` already says that a newer conductor sentence for the same phase replaces an older one, but also
  that a message from another thread changes nothing unless it is a start or apply instruction.
- A run's launch message is readable in its thread with `senderThreadId` set to the conductor's id (read on
  this run's own thread, 2026-12-07), so the cell a run was told last can be read from its thread.
- `t3_thread_send` in mode `queue` starts a new turn after the current one. Planning is mostly one long turn,
  so a queued message would come after the last review. Mode `auto` steers a running turn and starts an idle
  thread.
- A plan report's answer `act` already sends the current cell in the apply instruction. Only the planning
  reviews before it are affected.

### Goals

- A wake that finds another review cell on the board than the one a planning run was told last sends the run
  one message with the new cell. The next wake sends nothing more.
- The thread updates `reviewModel` in its mark and uses the new cell from the next review round on.
- `model.review` removed or set to `none` is a change too: the run goes back to the default reviewer.

### Non-goals

- `reviewRounds`, the plan model and the implement model of a running task.
- Runs in `implement` or `care`.
- Any change to the Superspec schema, `openspec/decision-policy.md` or the hooked-rules tool.
- A new wake when the board's readme changes: the next wake (a webhook, a report or the timer) sees it.

### Anti-goals

- A refresh that restarts planning, sends a second phase report, wakes a run that has reported its plan, or is
  taken as the owner's answer.
- State of the conductor's own.

## Alternatives Considered

### Alternative A: The conductor writes `reviewModel` into the run mark itself
- **Approach**: the wake finds the thread's worktree and edits the file.
- **Pros**: no message to the thread.
- **Cons**: only `task-run` writes the mark; a rewrite from outside gives the mark a new file identity and
  breaks the run's owner record; the sentence of the start instruction still wins over the mark; it needs the
  worktree on the conductor's machine.
- **Why not chosen**: it would not change the reviewer.

### Alternative B: Answer it in the phase report
- **Approach**: the conductor's answer to the plan report carries the new cell.
- **Pros**: no new step.
- **Cons**: it exists already (the apply instruction), and the planning reviews are over by then.
- **Why not chosen**: it does not meet the issue.

### Alternative C: A refresh message from the wake
- **Approach**: after Stuck, the wake compares the cell the run was told last with the board's and sends one
  message in mode `auto`; `task-run` gets a rule for it.
- **Pros**: uses the rule that a newer sentence replaces an older one; needs no state; reaches a running turn.
- **Cons**: one thread read per planning run and wake; it acts only at the next wake.

## Agreed Approach

Alternative C.

**Conductor.** A step Refresh runs right after Stuck, on each item that Stuck left `ok` in "Run phase" plan.
Stuck has then already checked that the item is not `blocked`, has no open report and has a live thread with
the right title. Refresh reads the thread's messages, newest first, and takes the newest one of the conductor
with this launch key and a `Review model:` line. A fence prints `same`, `send`, `wait` or `unknown`. Only
`send` sends, and only to a thread that is working: an idle one either reported its plan or is Stuck's.

**Task thread.** A section "Review refresh" in `task-run`: check the launch key, the phase and that the plan
is not reported; write `reviewModel`; list the new sentence; go on with the interrupted work.

## Key Decisions

- My call: the message is its own short text, not a second start instruction, which would rewrite the mark and
  restart planning.
- My call: the message has the lines `Launch key:`, `Phase: plan` and `Review model:`, and neither `Head:` nor
  `Phase: implement`, so Switch never takes it for the apply message.
- My call: mode `auto` without a fresh context. `queue` comes too late, `restart` loses work.
- My call: the new cell applies from the next round on, also within a review that is running or already on
  its fallback. A batched planning review is the only review of its plan, so "from the next review" could mean
  never.
- My call: Refresh is skipped when Stuck did not run. The report says so.
- My call: an owner who named a reviewer in the thread keeps it; the mark still takes the new cell.

## Review mode

Mode: batch
Source: criteria
- Scope (2 or fewer capabilities): holds — conductor-wake and task-run-thread
- No breaking spec change: holds — a step and a message are added; nothing is removed or renamed
- No migration: holds — skill text only; runs already in planning on the old text ignore or follow the sentence
- Small work (8 or fewer checkboxes): holds — five checkboxes
- No sensitive area: holds — no security, permission, money or data loss; the contract extensions are additive
Re-check: holds
Batched review: 1 rounds, clean

## Decided without you

- Review mode: batch (criteria).
- Re-check: holds
- Batched review: 1 rounds, clean
- Reviewer: claudeAgent/claude-fable-5-2#medium for planning reviews (owner instruction: "Use claudeAgent/claude-fable-5-2#medium for review.")
- Additive contract extensions: the wake gains the step Refresh and a report list; a task thread accepts a
  third kind of conductor message.
- Reviewer: claudeAgent/claude-fable-5-2#medium for apply reviews, head review (owner instruction: "Use claudeAgent/claude-fable-5-2#medium for review.")
- Apply reviews: four task reviews and the whole-branch review ran on claudeAgent/claude-fable-5-2#medium, with one fix round on Task 2 and one fix wave after the whole-branch review; both ended clean.
- Apply, Task 2: the Refresh fence counts a thread wait (`blockedOnThreadWait`) as work, as Stuck does and as the spec's background-reviewer case needs; `design.md` decision 3 keeps its narrower status list on purpose. Cost if wrong: a preparing or queued thread sees the new cell one wake later.
- Apply, Task 4: `plan.md`'s verbatim `## Review refresh` section took `skills/task-run/SKILL.md` to 93 lines, and `tests/integrations/hooked-rules/delivery.test.mts` pins that file at 85. The section was compressed to one paragraph with the same behaviour, and the test was not touched.
- Apply, Task 4: `tests/integrations/verify-gate/telemetry.test.mts` failed once under the full suite and passed alone and in two later full runs; it is the load-sensitive telemetry timing test, unrelated to this change.
- Apply, whole-branch review: one open finding was fixed — the Refresh fence now also reads `<work>/pending-<f>.json`, as Stuck does, so a thread waiting for the owner gets no refresh message. The remaining low findings are in the executor's ledger; none is load-bearing.
- Head review: `Head review: 2 rounds, reviewer claudeAgent/claude-fable-5-2#medium, clean` — round 1 found 0 critical, 0 high, 2 low; both lows were fixed in commit `46a6ea9c` and round 2 (the scoped re-review of that fix) found 0 critical, 0 high, 0 low.
- Head review, round 1: low finding fixed — the fence's told cell is now trimmed of trailing whitespace (`sub("\\s+$"; "")`), so a `Review model:` line ending in a space no longer sends one needless refresh message.
- Head review, round 1: low finding fixed — `task-run`'s description now names the conductor's review refresh message as a trigger, so a refresh message that starts a turn of its own loads the skill; the conductor's own description is unchanged.

## Open Questions

None.
