## Why

When a task's pull request becomes ready, GitHub's project automation moves its item to "In review", and the conductor then stops looking after it: no branch update, no "continue" message. Every task loses its safety net at the moment it needs only the merge. Pull request #222 waited seven hours that way, and the owner had to ask for the merge. The agent also has no rule for a branch that is behind its base, which blocks auto-merge without waking anyone.

## What Changes

**Items the conductor looks after**
- From: only items with Status "In progress"
- To: items with Status "In progress" or "In review", in every step, the slot count included
- Reason: the automation's move is not the owner taking the task over
- Impact: non-breaking for boards without an "In review" option. On other boards a reviewed task now holds its slot until it merges, and an owner who wants a task left alone moves it to another Status or unassigns the agent

**Branch behind its base**
- From: only the conductor updates it, and only for "In progress" items
- To: the agent also updates it before it arms auto-merge and on later wakes; both do it only at the pull request stage, never while the task is being implemented
- Reason: a branch that is behind blocks auto-merge silently
- Impact: non-breaking

**Checks that marking the pull request ready re-ran**
- From: the agent waits for them again and depends on a second wake for the same head
- To: a required check that had passed on that head counts as passed, and auto-merge is armed at once; GitHub still waits for the check
- Reason: the second wake did not come for #222
- Impact: non-breaking

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `conductor-rules`: an item in review counts as in progress
- `conductor-tick`: the slot count, the thread table and the pull request upkeep cover items in review; the upkeep names the pull request stage
- `task-run-thread`: the agent updates a branch that is behind, does not wait for re-run checks, and names the right way to take a task over

## Impact

- `modules/execution/src/conductor/lib/`: the status predicate in `items.mts`, its callers, and `fresh-claim.mts`
- `modules/execution/skills/task-run/`: `SKILL.md`, `references/care-github.md`
- `modules/execution/skills/project-conductor/`: `SKILL.md`, `references/board-thread.md`, `references/onboarding-github.md`
- After the release: `cli.mjs install`, a restart of the T3 server and an update of the account-level `task-run` skill, all by the owner
