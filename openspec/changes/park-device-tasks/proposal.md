## Why

In a conductor run, the decision policy says to park a task whose criterion needs a real device or account, but nothing says how: no step tries the owner's home devices, and a parked question looks like any other question. The conductor skips `blocked` items, so when only parked tasks are left the board goes quiet, and the owner must find that out alone. This is the third part of the M3 outcome, "parked tasks are reported once".

## What Changes

- **Park in the task thread.** A conductor run tries the owner's home devices first (the `homepc` skill, where the host has it). When that fails, it asks by the existing handshake with the line `Parked: <reason>.` in the question comment. A host without the skill parks at once and says so. `blocked`, the freed slot, the wait and the answer stay as they are.
- **Policy row.** The Park row points to this mechanism, in this repository's policy and in the template. No row moves from Ask to Decide.
- **Parked step in the wake.** After Start, the wake reads which items are parked and lists them, with reason and phase, in every wake report.
- **One message when nothing else can run.** When Start ran and no item is Ready, the conductor sends the owner one message in its own thread that lists every parked item. It is sent again only when the set of parked questions changes.

No new label, field, Settings key or dependency. Not breaking: a question without the new line is an ordinary question.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `task-run-thread`: adds how a task is parked (home devices first, then the ask handshake with `Parked: <reason>.`).
- `conductor-wake`: adds the Parked step, the one message and its record; the wake order and the wake report gain it.

## Impact

- `skills/task-run/SKILL.md`, `skills/task-run/references/ask-owner-github.md`
- `skills/project-conductor/SKILL.md`, `skills/project-conductor/references/run-github.md`
- `openspec/decision-policy.md`, `skills/superspec-setup/references/decision-policy.md`
- `README.md` (the two skill rows)
- `tests/integrations/project-conductor/parked.test.mts` (new), `tests/integrations/superspec-setup/reminder.test.mts`
