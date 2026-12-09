## Why

The proof run of #170 (#165) showed two defects. A parked question whose `Parked:` line lacks its final full stop is ignored, so the owner is never told that a task waits for them; the instruction itself led the thread to leave it out, twice. And in care, auto-merge stays on while a pushed fix is still unreviewed, so an early approval can merge a head that no review has seen. Both must be fixed before more repositories run unattended.

## What Changes

**Parked line**
- From: the conductor lists a parked question only when its fourth line ends with a full stop, and `task-run`'s Park says the reason has "no full stop at its end".
- To: the conductor accepts the line with or without it, and Park shows whole example lines that end with one.
- Reason: one missing character must not hide a waiting task.
- Impact: non-breaking; every line with a real reason that is accepted today still is.

**Auto-merge in care**
- From: auto-merge is never turned off in care.
- To: the thread turns auto-merge off before every push in care, and when it finds it on for a head that no `Head review:` line names. It turns it on again only after the head review and the ready gate. Reading the pull request back decides whether either worked.
- Reason: an approval must not merge an unreviewed fix, and re-arming must be a real event.
- Impact: non-breaking; the pull request stays ready, and care ends with auto-merge on as before, unless the owner takes the pull request over meanwhile.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `conductor-wake`: a parked question is recognised with or without the final full stop.
- `task-run-thread`: in care, auto-merge is off while the head is not reviewed.

## Impact

- `skills/project-conductor/SKILL.md`, `skills/project-conductor/references/run-github.md` (Parked)
- `skills/task-run/references/ask-owner-github.md` (Park), `skills/task-run/references/care-github.md` (Routing, A care turn), `skills/task-run/SKILL.md` (Apply)
- `tests/integrations/project-conductor/parked.test.mts`, a new test under `tests/integrations/task-run/`
- A note in the ADR `adr-archive-before-review-and-watch-from-the-thread.md`
- No dependency, no tool version, no schema change
