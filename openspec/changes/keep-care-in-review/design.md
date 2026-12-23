## Context

The approved design, its evidence and the owner's decisions are in `brainstorm.md`. The conductor asks "is this item in work?" in two places: the predicate `inProgress` in `items.mts`, used by the slot count, Repair, Settle, the thread table, the sweep, the status and the end of the board, and a comparison of its own in `fresh-claim.mts`, used before every write.

## Goals / Non-Goals

**Goals:**
- A ready pull request reaches its merge without the owner, also when its item is "In review" and its branch is behind.

**Non-Goals:**
- A change of the tick's conditions for a branch update, of its pace or of its wait before a "continue" message.
- A change of the Superspec schema, which comes from a fork.
- A change of the boards' automations, or a write of "In review" by the conductor.
- A replay of #208 or a live run.

## Decisions

- **One predicate, renamed `inWork`.** It is true for "In progress" exactly and for "In review" in any letter case. `fresh-claim.mts` uses it too, so a read and the check before its write cannot disagree. The option id `fields.inProgress`, which the claim writes, keeps its name.
- **"In review" is optional.** The preflight does not ask for it.
- **The agent updates through GitHub** (`update-branch` with the expected head), not with a local merge. The result is a clean merge commit, so the head stays covered and no head review runs; CI checks it. A refusal says little by its status code (422 covers a moved head, a conflict and an up-to-date branch alike), so the agent starts the whole care turn again, whose fresh reads tell these cases apart, and asks after a second refusal.
- **It waits for a missing approval.** With a review required or changes requested the agent makes no update, since the merge would wait anyway and a push can dismiss an approval; it arms auto-merge, and the tick updates the branch after the approval. The agent does not read GitHub's merge state for this, unlike the tick: `BLOCKED` also shows while a re-run check is pending.
- **The agent's update is part of item 4 of a care turn**, after the ready gate and the covered head. That is the pull request stage by construction. It compares the head with the base, as the tick does, because GitHub's merge state can hide "behind" while a check is pending.
- **Auto-merge is off before the agent's update**, by the schema's rule for every head the flow changes: the base can bring a documented check that GitHub does not enforce, so the gate is judged again for the new head before arming. The tick's update keeps auto-merge on, as today.
- **Both may update.** The expected head makes the second one fail without effect, and the tick acts only on an idle thread.

## Risks / Trade-offs

- [An "In review" item that waits long for the owner holds a slot] → the owner's choice; moving it to another Status frees the slot.
- [A busy base makes several updates per pull request] → at most one per care turn, and per head and base tip in the tick.
- [The wake for the new head is lost while auto-merge is off] → the tick's "continue" message, since a covered, green and unarmed pull request is in its table.
- [A re-run check fails after auto-merge was armed] → GitHub does not merge, and the watch wakes the agent for a failed check.

## Migration Plan

None in the repository. The owner installs the released conductor, restarts the T3 server and updates the account-level `task-run`. Undo: install the previous release.

## Open Questions

None.
