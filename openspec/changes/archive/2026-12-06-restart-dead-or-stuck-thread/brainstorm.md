## Design Summary

Input: issue #44 (task `unattended-task-runs/m3-pr-care/2`), the design approval of this change.

A wake restarts a task whose thread died or got stuck as the next attempt, by itself, with the Restart procedure that
the owner's `restart` command already uses. Both resume in the item's "Run phase", on the kept branch, change folder
and pull request. When the attempts are used up, the wake labels the task `blocked` and reports it.

1. **Dead**: Repair rows 6 (missing or archived "Run thread"), 10 and 12 (work without a thread) restart instead of
   stopping, in Repair, before Advance.
2. **Stuck**: a new wake step after Advance and before Start judges the live threads of items in `plan` or
   `implement`: idle, no pending request, last activity older than 2 × `reconcileMinutes`; or the newest run `failed`.
3. **Resume phase**: Restart launches with the start instruction on the plan model (`plan`, empty) or with the apply
   instruction on the implement model at the remote head (`implement`, `care`), and keeps "Run phase".

### Reconcile with the code (the task's Start section)

- #43 is merged (pull request #166). "Run phase" `care`, the care report and the `Care:` line exist as the task says.
- The Restart procedure, `maxAttempts`, `reconcileMinutes`, Repair's rows 6, 10 and 12 and Switch's change folder
  lookup are where the task says: `skills/project-conductor/references/run-github.md`.
- In `care`, and late in `implement`, the ship flow has archived the change, so the branch adds
  `openspec/changes/archive/<date>-<name>/`. Switch's lookup leaves `archive` out and would find nothing. Restart's
  lookup therefore counts an archived folder the branch adds as its one change folder.
- T3 facts read on 2026-12-06: `t3_thread_read` gives `thread.status`, `activeRunId`, `pendingRequestCount`,
  `pendingBackgroundTasks`, `blockedOnThreadWait`, `recentRuns[]` (`status`, `requestedAt`, `startedAt`,
  `completedAt`) and `items[].updatedAt`; thread states are idle, preparing, queued, starting, running, waiting,
  completed, interrupted, failed, cancelled and rolled_back; `t3_pending_request` `list` answers
  `{"requestIds": []}`; `unwatch_pull_request` takes `threadId` and `url` (its schema). `thread.updatedAt` of a settled thread moved days after its last run, so it is not a measure
  of work.

## Alternatives Considered

### Alternative A: one recovery step for dead and stuck after Advance
- **Approach**: Repair only marks dead items; one later step restarts both kinds.
- **Pros**: one place for restarts.
- **Cons**: Advance would first judge reports of a thread that is gone, and could switch or message an archived one.
- **Why not chosen**: every dead item would need a guard through the whole of Advance, for no gain.

### Alternative B: dead and stuck both in Repair
- **Approach**: Repair also judges live threads.
- **Pros**: one step, no new wake step.
- **Cons**: a planned thread that waits for its switch is idle. After a conductor outage, or a long `blocked`, Repair
  would kill it although its kept plan report only needs an answer.
- **Why not chosen**: it destroys finished work.

### Alternative C: dead in Repair, stuck after Advance (chosen)
- **Approach**: as in the Design Summary.
- **Pros**: each kind is judged when its facts are settled; both share one gate and one procedure.
- **Cons**: one more step in the wake order.

## Agreed Approach

Alternative C. Advance never sees a dead thread, and a kept report is always answered before its thread can be stuck.

## Key Decisions

- The last change of a thread is the newest of its newest activity item and its newest run's times.
- `failed` is the state of a run that ended in a provider or server error; `interrupted` and `cancelled` follow the
  time rule.
- The wake starts only fresh restarts. An unfinished restart is left to the owner's command, which resumes it.
- The restart comment gains a fourth line, `Reason: dead | stuck | error | owner`.
- The decisions are documented `jq` fences, and the integration tests run them.

## Review mode

Mode: per-artifact
Source: criteria
- Scope (2 or fewer capabilities): holds — `conductor-wake` and `task-run-thread`
- No breaking spec change: fails — the owner's `restart` no longer always starts in plan, and Repair no longer stops every dead thread
- No migration: holds — skill text and tests only
- Small work (8 or fewer checkboxes): fails — about 12 expected
- No sensitive area: unsure — the wake interrupts and archives threads by itself

## Decided without you

- Review mode: per-artifact (criteria: No breaking spec change fails).
- Reviewer: opencode/openai/gpt-6.2-sol#medium for planning reviews (owner instruction: "Use opencode/openai/gpt-6.2-sol#medium for review.")
- An archived change folder that the branch adds counts as its one change folder in a restart; `task-run` gets the
  matching sentence (an assumption contradicted by the code, fixed inside scope).
- A thread is not judged stuck in a wake that still owes its report an answer, or in which Advance did not run.
- A thread whose pull request the owner took over (`; ended by the owner.`) is never stuck, and a dead one stops
  instead of restarting. #43 listed this case for #44.
- In `implement` and `care` a branch whose pull requests are all merged or closed is not restarted: a new attempt
  would open a second pull request. In `care` a branch with no open pull request is not restarted either.
- "Run phase" `closeout`, which nothing writes today, stops a restart.
- The restart releases the old thread's pull request watch before archiving it (#43 listed it for #44).
- A worktree with uncommitted changes still stops the restart for the owner, as today.
- Reviewer for proposal: opencode/openai/gpt-6.2-sol#medium failed (exit 1: Error: ChatGPT usage limit reached. Check ChatGPT Settings → Usage for details.); used claude-opus-5-5
- Proposal review: 1 round, clean (2 low, fixed).
- Reviewer for design: opencode/openai/gpt-6.2-sol#medium failed (exit 1: Error: ChatGPT usage limit reached. Check ChatGPT Settings → Usage for details.); used claude-opus-5-5
- Design review: 1 round, clean (4 low, fixed).
- The change folder of a restart is found by comparing two git trees, not by Switch's compare file list, which GitHub cuts at 300 files.
- Reviewer for specs: opencode/openai/gpt-6.2-sol#medium failed (exit 1: Error: ChatGPT usage limit reached. Check ChatGPT Settings → Usage for details.); used claude-opus-5-5
- Specs review: 1 round, clean (5 low, fixed).
- Reviewer for tasks: opencode/openai/gpt-6.2-sol#medium failed (exit 1: Error: ChatGPT usage limit reached. Check ChatGPT Settings → Usage for details.); used claude-opus-5-5
- Tasks review: 1 round, clean (3 low, fixed).
- Reviewer for plan: opencode/openai/gpt-6.2-sol#medium failed (exit 1: Error: ChatGPT usage limit reached. Check ChatGPT Settings → Usage for details.); used claude-opus-5-5
- Plan review: 1 round, clean (2 low, fixed).
- Apply reviews: every task review and the whole-branch review ran on opencode/openai/gpt-6.2-sol#medium. The whole-branch review took 1 round plus 3 fix rounds: 4 high and 3 low findings, then 2 new highs and 1 residual high, all fixed; final re-review clean (0 critical, 0 high, 0 low).
- Ruling: Settle step 1 uses "(Repair handles an open item for it)" rather than tasks.md's "stops", because Repair now restarts a dead item when attempts remain. Cost if wrong: one wording edit.
- Deferred low: `tests/support/doc-fence.mts` does not escape a fence language used as a RegExp; current callers use `bash` and `text`.
- Deferred unrelated: `skills/harness-audit/SKILL.md` is 509 lines and keeps a pre-existing validator warning; trim it in a separate change.
- Head review stopped after 5 rounds at head `692a0547`, reviewer `deepseek-v4.1-flash:1017 (fallback from opencode/openai/gpt-6.2-sol#medium)`, with two open high findings on early-replacement reuse: the synced spec still states the resume-phase model and launch conditions unconditionally, and the top-level SKILL still lists the launch-only preconditions. Owner's call: fix both and review again with Fable.
- Fix of the stop: the spec gains "Restart a task: replacement thread", the one place that defines the replacement thread and the launch-only checks; the other restart requirements, the delta, the design and the conductor skill follow it. Write 7's read-back no longer uses the resume phase reads.
- Reviewer: fable for this review (owner instruction: "Fix the inconveniences. Review with Fable.")
- Rejected low: the gate's model row does not block a reuse. A wake starts only fresh restarts, never a resume, so it has no replacement thread to find.
- Head review on fable after the stop: 0 critical, 0 high, 4 low, all four fixed (leftover restart wording for a finish and for a resume at `<n>` − 1, the pull request list of a reusing resume, one file name used twice in Stuck).

## Open Questions

None blocking. What a provider failure looks like in a real run is observed by #165.
