## Why

The conductor starts an issue only when the first line of its body is a hidden marker such as `<!-- task: modularize-project/follow-ups/5 -->`. An issue written by hand is silently skipped until someone invents an RFC slug, a milestone slug and a free number for it. The conductor never uses the value: claims, branches and threads are named by repository and issue number, and trust comes from the author and editors. Milestone close items and planning items need further marker lines. Status, Phase and "Blocked by" on the board already say all of this, where a person can see and change it.

## What Changes

**What may start (breaking)**
- From: an open issue with Status `Ready`, no open blocker, and a task key or plan marker as its first line
- To: an open issue with Status `Ready` and no open blocker
- Reason: the marker decides nothing and must be written by hand
- Impact: on a conducted board, trusted issues in `Ready` without a key start after the upgrade. The trust check, the "taken" check and the limit stay

**What a milestone close item is (breaking)**
- From: an issue whose first line is a plan marker
- To: an issue with Phase `Close`, a new option of the Phase field
- Reason: Phase already tells planning items and outlines apart
- Impact: `task-publishing` sets it on plan items; onboarding sets it on existing ones. Until then the conductor starts no issue that has a plan marker and another Phase; one that already runs is still judged as a close item

**Which skill runs an item (breaking)**
- From: the second line of the body, `<!-- run: <skill> -->`
- To: the settings lines `skill.Planning`, `skill.Outline` and `skill.Close` in the board readme
- Reason: the skill depends on the Phase, not on the item
- Impact: onboarding asks for the three skills. An item whose Phase has no skill is held and reported. One item can no longer name its own skill

**Repair of half-made claims**
- From: repair releases any keyed issue assigned to the agent that has no thread and no work
- To: repair judges only an issue that also has "Attempt" or "Run phase". One with neither is reported and left as it is, except that a `Ready` one without a branch or pull request loses the agent as assignee
- Reason: the key kept issues that people manage by hand out of repair
- Impact: a claim writes "Attempt" before Status, and a release clears it after Status, so every claim or release that breaks off in the new order is still finished by repair. Onboarding lists the ones the old order left

**Board automation of this repository**
- From: `scripts/project-ready.mts` moves every Backlog item without an open blocker to `Ready`
- To: it moves only items that have blockers, once all are completed
- Reason: without the key, a hand-written issue parked in Backlog would be started by itself overnight
- Impact: a person sets an issue without blockers to `Ready`. One with blockers still becomes `Ready` when they are completed, unless its body names a start condition

**Also**
- The owner's restart no longer asks for a key, and takes the skill from the settings.
- Onboarding adds no task keys. It lists the items that will start before it activates a board, and for every board of the server before it installs new workflow files.
- A follow-up task gets a key only when the current task has one.
- The planning skills keep their keys and plan markers and write no run lines. The follow-up a close run creates starts as `Ready`.
- "Blocked by" and "Run thread" already do what is wanted and do not change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `conductor-rules`: the Ready rule, the run kind table, the skill of an item run, the owner's restart, the claim and release order, and repair without a key
- `conductor-tick`: which item runs are held at Start, and their notices
- `conductor-workflow`: the settings keys, the look before claiming and the claim writes
- `board-onboarding`: no keying; the Phase of plan items, the skills of the settings block, the list of Ready items
- `board-task-contract`: how the kind and the skill of an item are told
- `task-run-thread`: a follow-up of a task without a key
- `board-ready-sync`: an item without blockers stays in Backlog
- `unattended-breakdown-runs`: plan items are published with Phase `Close` and without run lines

## Impact

- `modules/execution/src/conductor/` and its tests; the skills `project-conductor` and `task-run`.
- The skills `task-publishing`, `rfc-breakdown` and `milestone-breakdown` of `modules/planning/`.
- `contracts/board-tasks/` and its contract test; `scripts/project-ready.mts`.
- Boards in use: run onboarding of the new version on each. It lists what will start, adds the Phase option, sets it on plan items, installs the files and writes the skill lines. A board that has plan items and no Phase field gets an owner step. No new dependency.
