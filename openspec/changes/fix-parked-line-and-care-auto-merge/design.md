## Context

`brainstorm.md` has the two defects and the alternatives. The conductor finds parked questions with `parked.jq` in `run-github.md`. A task thread in care follows "A care turn" in `care-github.md`, which orders the schema's rules: guard, Monitoring and Push and Ready gate, head review, then Review and Auto-merge.

## Goals / Non-Goals

**Goals:**
- A parked question reaches the owner whether or not its line ends with a full stop.
- In care, GitHub never holds auto-merge for a head that no `Head review:` line names, from the first turn that runs the care items on that head.

**Non-Goals:**
- The silent pull request watch (finding 2): a T3 issue.
- Going back to draft in care; making `head-review` a required check.
- Hand-started sessions, and the Superspec schema copy.
- Stopping a merge by hand: the owner may always merge.

## Decisions

### D1. The reader is tolerant, the writer is not

`parked.jq` selects a fourth line that matches `^Parked: .*[^. ]`, so it needs a reason that is more than stops and spaces. The reason is the rest of the line without trailing stops and spaces, so the list prints one full stop in both cases. The position (fourth line) stays: it keeps a quoted `Parked:` line in a plain question from counting.

Park shows the template and two whole example lines, each with its full stop, and no longer says that the reason has none.

### D2. Auto-merge off before a push, on after the review

One rule in "A care turn", replacing the "Ready" paragraph:

- **Off** before every push a turn makes while it runs the items of "A care turn", and, as the first thing of such a turn, when auto-merge is on for a head no `Head review:` line names (someone else pushed, or an attempt armed it under the old rule). The check comes before item 1's guard: a stop line replaces the `Head review:` line, so a stopped head is always unnamed, and the question must not leave it armed. It is the one new write before that question. This includes the turns that run those items before the entry line is complete.
- **On** only at item 4. A head for which the thread turned auto-merge off counts as not tried, so the schema's Auto-merge rule arms it also when the turn died before its push and the head is the same.
- A head review stop leaves auto-merge off.

**Resume routes.** Route 4 ("No line" and "`arming <sha>` only") and `SKILL.md` › Apply enter "A care turn" at item 1's guard or at item 2, and some used to find auto-merge still on and go straight to the hand-off. One rule now holds for them all, for an open, ready pull request whose entry line is absent or bare:

1. Make the auto-merge check first, before the stop guard.
2. Auto-merge on for a named head: the hand-off is due, as today.
3. Otherwise run items 1 to 4, also when the bare line and the `Head review:` line both name the head. A failed check, a conflict or a comment is thus fixed by item 2.
4. Hand off when auto-merge reads `on`, when this turn's arming merged the pull request at once, or when the Auto-merge rule says it cannot be armed.
5. With nothing left to fix and a check unfinished, the line stays bare, the `until: "merged"` watch is held and no report is sent: the wait these routes already have for a merge push.

Turning it off once covers a whole fix: it is already off when the head review pushes its listings.

### D3. The read-back decides

One fence turns auto-merge off and reads `state` and `autoMergeRequest` back; the read-back alone, without the first command, is used after arming. It prints `<state> on` or `<state> off`.

| Printed | After turning off | After arming |
|---|---|---|
| `OPEN off` | go on | not armed: the Auto-merge rule's "cannot be armed" |
| `OPEN on` | failed | armed |
| `MERGED …` | route 1 | merged at once: route 1's exception, the arming turn still makes entry steps 2 to 5 when its line is not past arming |
| `CLOSED …` | route 1 | route 1 |
| nothing (the read failed) | failed | read once more; then ask, as below |

The opening check reads with the same read-back; a failed read counts as `on` for an unnamed head, also when the head is named, so the turn-off fence runs and nothing is handed off on it.

A failed turn-off is retried once. Then the thread pushes nothing and asks the owner by the ask handshake, offering "go on", which runs the step again: the owner can turn auto-merge off on the pull request page first. With an uncleared stop, the stop's question says it too, so there is one question. Nothing is piped, so no other command's exit code stands in for `gh`'s.

### D4. A note in the ADR

The ADR lists disarming as "out of scope for now" and accepts an early merge. Two short notes name the owner's request of 2026-12-09 and the changed requirement; the text stays as the record.

## Risks / Trade-offs

- [The owner takes the pull request over while auto-merge is off] → it stays off; the thread says so in its answer turn.
- [The turn dies after turning auto-merge off] → the next turn runs items 2 to 4 and arms again; until then the pull request waits, which is the safe side. A turn that dies with no later wake leaves it unarmed: the same silent-watch problem as finding 2, and the owner can still merge by hand.
- [The owner approves while auto-merge is off] → the approval stays if the ruleset keeps it for that head, and arming merges at once. A push that comes later dismisses it, as today.
- [Someone else's push is not seen at once] → the gap until the wake stays; the thread cannot act before it knows.
