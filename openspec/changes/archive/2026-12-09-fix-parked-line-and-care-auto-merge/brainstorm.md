## Design Summary

The proof run of #170 (evidence comment on #165) found two defects that the owner asked to fix: "Fix 1&3".

**1. A parked question without its final full stop is not seen.** `task-run`'s Park shows the line
`Parked: <reason>.` and then says `<reason>` has "no full stop at its end". The thread left the full stop
out in both questions of the run, and the conductor's Parked fence accepts only `^Parked: .+\.$`. So the
owner got no message.

**3. Auto-merge stays on while a fix is not reviewed.** In care, auto-merge is never disarmed. Between the
push of a fix and the end of its head review, the owner's approval can merge a head no one reviewed.
`head-review` is not a required check here. And since auto-merge was never off, the schema's Auto-merge rule
("arm it while `autoMergeRequest` is null") does not apply to the new head; the thread re-ran the command
through `| tail`, and GitHub showed no change.

Finding 2 of the evidence (a silent pull request watch) is out of scope: the owner takes it as a T3 issue.

## Alternatives Considered

### Alternative A: Only reword the instructions
- **Approach**: fix the sentence in Park, and tell the thread to be careful with auto-merge.
- **Pros**: smallest change.
- **Cons**: one missing character still hides a parked task; an early approval can still merge a fix.
- **Why not chosen**: the defects stay possible.

### Alternative B: Back to draft in care
- **Approach**: run `gh pr ready --undo` before a push and `gh pr ready` after the review.
- **Pros**: a draft cannot merge at all, also by hand.
- **Cons**: GitHub may request reviewers again and the wakes, routing and finalize's "no longer a draft"
  conditions all read the draft state, so the routes of `care-github.md` would change.
- **Why not chosen**: much more change than the defect needs.

### Alternative C: Make `head-review` a required check
- **Approach**: the owner adds the check to the ruleset.
- **Pros**: GitHub enforces it.
- **Cons**: a repository setting, per repository, that `task-run` cannot rely on.
- **Why not chosen**: an owner step, not a fix of the skill; it works together with this change.

### Alternative D: Tolerant parked line, and auto-merge off while a head is unreviewed
- **Approach**: the conductor accepts the line with or without the full stop, and Park shows whole example
  lines. In care, auto-merge is turned off before every push and on again only after the head review.
- **Pros**: closes both gaps with one jq line and one rule; re-arming becomes a real, visible event.
- **Cons**: one more GitHub write per pushed fix, with its failure handling.

## Agreed Approach

Alternative D.

## Key Decisions

- **The thread still writes the full stop.** Only the reader is tolerant, so old and new threads both work.
- **The pull request stays ready in care.** Only auto-merge goes off.
- **The read-back decides**, for off and for on: `state` and `autoMergeRequest` from `gh pr view`, never the
  exit code of a command.
- **No push while auto-merge cannot be turned off.** After one retry the thread asks the owner.
- **The schema is not changed.** `openspec/schemas/superspec/` is a stamped copy of the fork; the rule is
  `task-run`'s, for conductor runs.
- **The ADR gets a note.** It put disarming "out of scope for now" and accepted the early merge; the owner's
  request of 2026-12-09 changes that.

## Review mode

Mode: batch
Source: criteria
- Scope (2 or fewer capabilities): holds — `conductor-wake` and `task-run-thread`.
- No breaking spec change: holds — every parked line accepted today stays accepted; care ends in the same
  state, with auto-merge on for the reviewed head.
- No migration: holds — no data, config or install change.
- Small work (8 or fewer checkboxes): holds — six.
- No sensitive area: holds — it only delays an automatic merge; no permission or policy row is touched.
Re-check: holds
Batched review: 3 rounds, clean

## Decided without you

- Review mode `batch`, by the criteria above.
- Re-check: holds
- Batched review round 1 (reviewer: claude-opus-5-5, the session's model, as a separate read-only child; no run mark): 0 critical, 2 high, 4 low, all fixed. High: an uncleared stop would have asked with auto-merge still on, so the check now comes first; the resume routes would have handed off unarmed, so they now run item 4 before the hand-off.
- Batched review round 2 (same reviewer): 0 critical, 3 high, 3 low, all fixed. High: the resume routes entered at the stop guard and skipped the check; a check that failed during the bare-line wait was not fixed; a pull request merged at once by arming lost its hand-off.
- Batched review round 3 (same reviewer): 0 critical, 0 high, 4 low, all fixed: a failed opening read on a named head, "the one new write", the "end care" answer, and the condition of the scenario "Archived change, open pull request".
- Batched review: 3 rounds, clean
- Executor: `superpowers:executing-plans` in the session, not subagents: the owner did not ask for subagents, and the session's host allows them only then.
- Apply, whole-branch review (reviewer: claude-opus-5-5, the session's model): round 1 had 0 critical, 0 high, 4 low, all fixed; round 2 had no finding.
- Head review (reviewer: claude-opus-5-5, the session's model): 1 round, 0 critical, 0 high, 2 low, both fixed in `care-github.md`: a passed check with auto-merge off is not a no-op wake, and the last sentence of the "No line" bullet names its condition.
- The design was not put up for a second approval: the owner's "Fix 1&3" answers the one question the
  evidence comment left open (whether to turn auto-merge off before a fix is pushed).

## Open Questions

None.
