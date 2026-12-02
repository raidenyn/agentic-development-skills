## Why

A conductor-started run has no defined way to ask its owner. When the decision policy says ask, the thread stops in its own T3 thread, but nothing on the issue shows that it is waiting, and its slot stays taken, so other Ready tasks cannot start. This completes the Decision policy contract that M3 (#43, #45), M4 (#47) and M5 (#51) consume, and it is the one owner stop that milestone M2 allows (task #39).

## What Changes

**Decision policy template**
- From: generic rows only.
- To: four more rows that apply only in a conductor run, meaning a worktree with the run mark: no size stop; Ask goes to the task's T3 thread, is copied to the issue and the brainstorm file, and sets `blocked` while the slot is freed; a criterion that needs a device or account parks the task after trying the home devices; no timeout counts as consent. Existing rows and the default stay as they are.
- Impact: non-breaking. Only newly onboarded repositories get the rows.

**`task-run` asks the owner**
- From: "tell the owner in this thread and wait", and no label writes.
- To: a fixed handshake. Ask: question comment on the issue, `blocked`, mark `handoff: waiting` with `question`, the question in the thread, end of turn. Answer: answer comment, `blocked` removed only when this thread's question is the newest stop or question comment, `handoff` back to `null`.
- Impact: second exception to the board-edit rule.

**Conductor Slots**
- From: in use is every open issue assigned to the agent or with a "Run thread".
- To: the same, minus issues labelled `blocked`, whoever added the label.
- Impact: a waiting run frees its slot. Repair and Advance are unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `task-run-thread`: the run mark's `question` is written, `handoff: waiting` is recorded while the run asks, the label writes of the handshake become an exception to the board-edit rule, and two new requirements cover asking and going on after the answer.
- `conductor-wake`: "Parallel limit" no longer counts an issue labelled `blocked` as in use.
- `superspec-onboarding`: "Decision policy file from the template" also holds the conductor rows.

## Impact

- `skills/superspec-setup/references/decision-policy.md`: template rows.
- `skills/task-run/SKILL.md`: Rules, Run mark, a new section Ask the owner.
- `skills/project-conductor/references/run-github.md` › Slots, and `skills/project-conductor/SKILL.md`'s Slots line.
- `tests/integrations/superspec-setup/reminder.test.mts`: the template's new rows.
- Specs `task-run-thread`, `conductor-wake` and `superspec-onboarding`.
- No code in `src/`, no tool version bump, no new dependency. This repository's own `openspec/decision-policy.md` is not changed here (task `…/4`).
