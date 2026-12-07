## Context

A run's reviewer comes from the start instruction: its sentence `Use <cell> for review.` is the owner's instruction of the Review rule (`openspec/schemas/superspec/rules/review.md`, step 1), and its `Review model:` field goes to the run mark, which the rule reads second. Neither changes after the launch. The conductor keeps no state between wakes; the board, the issues and the threads hold everything.

## Goals / Non-Goals

**Goals:**
- A changed `model.review` reaches a working run in planning at the next wake, once per change.
- The mark and the listed reviewer instruction both carry the new cell.

**Non-Goals:**
- `reviewRounds` or another model of a running task; runs in `implement` or `care`; a trigger for readme edits; schema, policy or tool changes.

## Decisions

### 1. The thread's own messages say what it was told last

Refresh reads the run thread's messages and takes the newest `user_message` whose `senderThreadId` is the conductor, with the exact line `Launch key: <launch key>` and a `Review model:` line. That is the start instruction or a later refresh. After a send, the thread itself shows the new cell, so the next wake prints `same`. A board field or a comment would be a second record that can differ.

### 2. After Stuck, on its `ok` lines

Stuck's `ok` already means: not `blocked`, reports readable and none open, the item unchanged since the board read, a live thread. Refresh adds only "Run phase" plan. A thread that Stuck restarted got the current cell in its start instruction. When Stuck did not run, Refresh does not run either.

### 3. Only a working thread gets the message

The fence sends when the thread has an active run or background work, and no pending request. An idle thread has reported its plan (the apply instruction carries the new cell), or stopped, and then a message would only reset Stuck's clock. A reviewer that runs in the background counts as work. This is narrower than Stuck's test on purpose: a thread that is still preparing or queued has no turn to steer, so it waits for the next wake.

### 4. Mode `auto`, no fresh context

`auto` steers a running turn. If the turn ended meanwhile, it starts a short turn, which `task-run` ends without a change when the plan is reported. `queue` waits for the end of planning. `restart` interrupts it.

### 5. The message

```text
The board's review model changed while this run is in planning: follow Review refresh of the task-run skill.<start review sentence>

Launch key: <launch key>
Phase: plan
Review model: <model.review cell, or none>
```

It starts with no command, so no skill is invoked and hooked-rules arms nothing. It has no `Head:` and no `Phase: implement` line, so the half-done switch check does not match it. It has no `phase-done`.

### 6. What the thread does

It applies only when `Launch key` equals the mark's `launchKey` and the mark's `phase` is `plan`, and the phase report is not sent. A message that arrives before the mark is written is handled right after the mark is written, since the next wake will not send it again. Then:

1. While a reviewer or fixer it started runs, wait for it first. A mark written now could be claimed by the reviewer's session, and the fixer's stray-write check compares files.
2. Set `reviewModel` with `jq`, in a foreground shell call of its own, keeping `handoff` and `question`.
3. List the new sentence in `brainstorm.md` as a new `Reviewer:` line for `planning reviews`; for `none`, the default line. An owner's own reviewer line wins, and then nothing is listed.
4. Go on with the interrupted work. The next round runs on the new reviewer, also in a review that is on its fallback: the fallback belongs to the reviewer that failed. Completed rounds still count.

A `waiting` run stays `waiting`: the message is not the owner's answer.

## Risks / Trade-offs

- [A steered message may not show in the thread at once, so the read-back fails] → The item is `failed` in the report, and the next wake reads again. A second identical message changes nothing.
- [One more thread read per planning run and wake] → `maxParallel` is small, and the newest page usually holds the message.
- [The change is seen only at the next wake] → Accepted: at most `reconcileMinutes`. The owner can run a manual wake.
- [A run started by an older `task-run`] → The message carries the plain sentence; at worst the run goes on with the old cell, as today.

## Migration Plan

None. The skills' next release carries both halves. Rollback is reverting the pull request.

## Open Questions

None.
