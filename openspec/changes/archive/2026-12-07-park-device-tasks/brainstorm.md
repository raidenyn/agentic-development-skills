## Design Summary

Input: task #45, "Park a task that needs a device and report parked tasks once"
(`unattended-task-runs/m3-pr-care/3`). In a conductor run the task file is the design approval, so nothing it
settles is asked again; what it leaves open is decided by `openspec/decision-policy.md`.

Reconcile (2026-12-07, `origin/main` at 5d0ff11c): #44 is closed by the merged #167 and #39 is closed; there is
no other start condition. Where the task's references landed:

- the Park row: `openspec/decision-policy.md` and `skills/superspec-setup/references/decision-policy.md`, the same
  row in both, checked by `tests/integrations/superspec-setup/reminder.test.mts`;
- the ask handshake: `skills/task-run/references/ask-owner-github.md`, Ask steps 1 to 8;
- the slot rule: `run-github.md` › Slots already leaves every `blocked` item out of use, so parking needs no change there;
- the resume phase: the item's "Run phase", empty meaning `plan` (`run-github.md` › Resume phase);
- fixtures: `tests/support/doc-fence.mts` runs a documented fence with a stub `gh`.

Nothing in the task's scope, criteria, contracts or assumptions has to change.

The design has two halves:

1. **Park, in the task thread.** A new section Park in `ask-owner-github.md`: try the `homepc` skill's devices
   where the host has it; when that fails, or the skill is missing, run the Ask steps with the question starting
   with the line `Parked: <reason>.`. `task-run/SKILL.md` and the policy's Park row point to it.
2. **Parked, in the wake.** A new step after Start. It finds the parked items from the board read and
   the agent's comments, lists them in every wake report, and, when Start ran and no item is Ready, sends one
   message to the conductor thread. The line `Parked reported: <questions>.` in every wake report records the set.

## Alternatives Considered

### Alternative A: Search the conductor thread for the parked message itself
- **Approach**: send the message in the conductor thread and, on each wake, search the earlier messages for it.
- **Pros**: one write; message and record cannot disagree.
- **Cons**: the search goes back as far as the message, hundreds of runs for a task parked for two weeks.
- **Why not chosen**: the cost grows with the time parked, which is the case this change is for.

### Alternative B: Agent comments on the parked issues
- **Approach**: record the reported set in a comment on one parked issue, or on each of them.
- **Pros**: read together with the question comments.
- **Cons**: the record goes out of sight with the issue that holds it, and a failed comment leaves message and record apart.
- **Why not chosen**: the review of this plan (rounds 1 to 4) found a missed or repeated message in every variant.

### Alternative C: The wake report carries the set reported last
- **Approach**: send the message with `send_to_user`; every wake report has a line with the last reported set, copied from report to report.
- **Pros**: board-wide; one small read per wake; no GitHub write; the pattern of `Webhook owner steps:`.
- **Cons**: a wake that dies between the message and its report sends the message again.

## Agreed Approach

Alternative C. It is the only one whose record does not depend on which issues are parked now, and its cost does not grow.

## Key Decisions

- **A parked item** is open, not archived on the board, labelled `blocked`, and its newest protocol comment by the
  agent (question, answer, conductor stop, started restart) is a question whose fourth line is `Parked: <reason>.`. An
  answered question, or one from before a stop or a restart, no longer parks the item.
- **The set** is the ids of the parked question comments, not the issue numbers, so a task answered and parked
  again counts as a change.
- **The record** is the line `Parked reported: <questions>.` at the top of every wake report.
- **"Nothing else can run"** is: the Start step ran and no item is Ready by the Ready filter's rule. A candidate
  without a free slot, or one a start guard skips, is Ready and holds the message. Tasks still running do not hold the message, as the task file words it
  ("starts nothing because no item is Ready").
- **Unreadable comments** of any blocked item hold the message for that wake, since the set is not known.
- **Reason wording** is free: one short sentence that names what is missing and what was tried.

## Review mode

Mode: batch
Source: criteria
- Scope (2 or fewer capabilities): holds — `task-run-thread` and `conductor-wake`
- No breaking spec change: holds — requirements are added, and the one modified (Wake order) only gains an entry
- No migration: holds — no data, config or install step; an older question without the line is an ordinary question
- Small work (8 or fewer checkboxes): holds — 5 expected
- No sensitive area: holds — one comment and one message; no permission, money, deletion, or Ask or Stop row
Re-check: holds
Batched review: 5 rounds, owner cleared

## Decided without you

- Reviewer: opencode/openai/gpt-6.2-sol#medium for planning reviews (owner instruction: "Use opencode/openai/gpt-6.2-sol#medium for review.")
- Review mode: batch, by the criteria.
- Re-check: holds
- Where the parked message goes: the conductor thread, with T3's `send_to_user`.
- How "already reported" is recorded: the line `Parked reported: <questions>.`, carried by every wake report in the conductor thread.
- A Ready item that the filter skips (untrusted, taken, no T3 project) holds the message, as the task file's "no item is Ready" says; the wake report names it.
- The parked set is compared by question comment ids, so an issue answered and parked again between two wakes is reported again.
- The message is sent right before the wake report: a wake that dies between them sends it once more.
- A parked question that was answered, or that a conductor stop or a restart followed, no longer counts as parked, though the task file names only the newest question comment.
- Stop list of the batched review (5 rounds and the check round). Reviewer in use: opencode/openai/gpt-6.2-sol#medium.
  - Round 5, a long `Parked reported:` line cut by the read: fixed by you: plan.md, design.md, specs/conductor-wake/spec.md. Owner's call: cleared.
  - Round 5, end of reachable history taken as "never sent": fixed by you: design.md (live evidence that the scan reaches the thread's start). Owner's call: cleared.
  - Round 5, overflowing labels not always read whole: fixed by you: plan.md, design.md. Owner's call: cleared.
  - Context, low findings of round 5 fixed after the cap: the brainstorm summary, and the wording "only parked tasks are left" in design.md and plan.md.
  - Check round, high: a read that ends inside the words `Parked reported: ` made the scan take an older report's set. Owner's call: fix. Fixed in plan.md (fence and 5 fixtures), design.md and specs/conductor-wake/spec.md.
  - Check round, low, fixed on the same call: the message goes out after the automatic trigger check, in the skill as in the reference; the line is left out when no complete set was obtained, in the spec as in the plan.
- Batched review: 5 rounds, owner cleared. Stopped open after check, cleared by the owner on 2026-12-07 with "Fix and continue review with Fable".
- Reviewer: fable for planning reviews (owner instruction: "Fix and continue review with Fable")
- Review continued on fable, round 1: 0 critical, 1 high (the scan for the last line had no bound), 4 low; all five fixed.
- Review continued on fable, round 2: clean (0 critical, 0 high, 2 low; both fixed: the size of the read-on, and the pull request number after the `Parked:` line).
- Apply reviews: every task review and the whole-branch review ran on `opencode/openai/gpt-6.2-sol#medium` (owner instruction: "Use opencode/openai/gpt-6.2-sol#medium for review.").
- Apply, task 1: 1 round and 1 fix round; the fix amended the commit message to add the session's attribution line, which the plan's Global Constraints require. Clean after it.
- Apply, task 2: 1 round and 5 fix rounds. Round 1's three high findings were plan-mandated fences; the ruling is that the conductor-wake spec wins over the plan's "copy the fences as they are". Parked at the breaker: a 2-space top-level fence after an ordered-list item can expose a quoted report, and a list item's lazy continuation can hide a genuine report's heading; the whole-branch review required both fixed, and the later rounds address the same fence tracking.
- Apply, task 3: 1 round and 2 fix rounds; the skill's new text was worded to match the reference on parked detection, the `send <questions>` decision and the marker's omission.
- Apply, task 4: 1 round, clean.
- Apply, whole-branch review: round 1 found 3 high and 2 low; rounds 2 to 5 each found one new high in the `set reported last` fence tracking (a missing `body`, a paragraph after a blank line, a paragraph inside the item, a quote at the content indent). All were fixed except the last round's: `Apply, whole-branch review: open high: a marker inside a closed code fence can claim the next fence, so a quoted report in a later list-item fence can count`. Every other whole-branch finding was fixed in the fix waves.
- Apply, deferred low: the `Parked` section's closing sentence on answers was fixed in the fix wave, and the truncated-read cut rule too. The `harness-audit` 509-line validator warning is pre-existing and untouched.
- Head review: 5 rounds on `opencode/openai/gpt-6.2-sol#medium` (owner instruction: "Use opencode/openai/gpt-6.2-sol#medium for review."), outcome clean.
  - Round 1: 2 high, 2 low — a failed Ready filter read as an empty queue, a failed `parked.txt` render still able to send, the known fence-ownership case, and a malformed history page silently skipped.
  - Round 2: 1 high, 2 low — the Parked read could certify stale rows after a failed truncation, a directory at an output path, and a blank history page skipped.
  - Round 3: 2 low — unchecked cleanup before publishing, and a privilege-dependent truncation test.
  - Round 4: 1 low — the prose overstated what a failed cleanup leaves.
  - Round 5: 1 low — the leftover path's state is not promised either way.
  - Deferred low: `skills/project-conductor/SKILL.md:266` says a failed filter run leaves no `<work>/filter.txt`; that holds for a failed run, and the leftover-path case is the cleanup failure the reference now describes.

## Open Questions

None.

## Questions to the owner

### 2026-12-07: Planning review stopped with one open finding

The check round after the 5 review rounds found one high finding: when the read of the last wake report ends
inside the words `Parked reported: `, the conductor takes an older report's set and can send the parked message
once more. May I fix it, with the two low findings, and hand the plan over?

1. Fix the three findings with a fixture for the cut, run no further review round, and report the plan
   (recommended).
2. Accept the finding as it is and report the plan unchanged.
3. Something else, such as another design for the record.

Answer (2026-12-07): "Fix and continue review with Fable". The three findings are fixed, and the review goes on with Fable.

