## Why

The planning skills produce work the owner keeps correcting by hand. Milestones are cut into pull requests far smaller than agents need, `rfc-breakdown` writes outline tasks that the later breakdown throws away, published items wait in Backlog for a person, spikes are pushed into the first tasks, and RFCs fix contract detail so firmly that ordinary implementation needs an amendment. Each comes from what the skill text says today, so each is fixed by rewriting the text that causes it.

## What Changes

**Task size**
- From: a task is exactly one behavior with 2 to 5 acceptance criteria, bounded by a person's review.
- To: a task is a logically complete part of the milestone that can be tested as a whole. The breakdown starts from the milestone as one task and splits only at a seam that leaves both sides complete and buys something named.
- Reason: agents write and review the changes, so the cost of a large pull request no longer justifies thin slices.
- Impact: non-breaking. New breakdowns produce fewer, larger tasks.

**The backlog of a whole RFC**
- From: `rfc-breakdown` breaks down the milestones that can start and writes outline tasks plus one planning item for the rest.
- To: it writes each milestone's plan and one planning item, and slices nothing. Running a planning item breaks its milestone down and publishes the tasks.
- Reason: outlines are replaced by the breakdown that follows and add a replacement step for nothing.
- Impact: non-breaking. Boards that hold outlines keep working: the `outline` kind stays in the board contract, and `task-publishing` keeps the steps that retire one.

**Titles**
- From: the milestone's parent item is `Plan: <milestone name>`, its planning item `Break down <milestone name> into tasks`.
- To: `Complete milestone: <milestone name>` and `Plan milestone: <milestone name>`.
- Reason: the title says what closing the item means.
- Impact: non-breaking. Titles already published are left as they are.

**Status on publish**
- From: Ready only when every blocker is closed, Backlog otherwise, and no move afterwards.
- To: every published item is Ready, set last. Only an item with an unconfirmed start condition, or with a blocker closed without being completed, stays in Backlog.
- Reason: the runner reads the blocker links itself, so Backlog only repeated them and left items waiting for a person.
- Impact: non-breaking for the conductor, which already skips a Ready item with an open blocker.

**Spikes**
- From: a bigger unknown becomes a separate spike task or an open question a milestone checks.
- To: unknowns are spiked in place, before the design in `feature-rfc` and during the breakdown in `milestone-breakdown`. A spike too large for that is talked through with the person and is not written as a task by default.
- Impact: non-breaking.

**Direction, not detail**
- From: the RFC settles contract shapes with a `frozen` or `provisional` stability, and every deviation needs a follow-up RFC.
- To: the RFC fixes direction and marks shapes as illustrations. Implementation may extend or adjust detail while the direction holds, and records it in the plan, the pull request or a decision record. A follow-up RFC is for a change of direction.
- Impact: non-breaking. RFCs accepted with stability levels are read by the new rule.

## Capabilities

### New Capabilities
- `rfc-backlog-publishing`: what `rfc-breakdown` writes for a whole RFC, how the milestone items are titled, and the Status an item gets when it is published.
- `rfc-design-direction`: that an RFC and its decision records fix direction and not detail, what may change without a follow-up RFC, and that unknowns are spiked before the design and the tasks are written.

### Modified Capabilities
- `milestone-task-sizing`: a task is sized by logical completeness and testability, not as exactly one behavior with a criteria cap; the scope stops no longer name frozen and provisional contracts; the stacking rule names the planning item template in place of the breakdown brief.
- `unattended-breakdown-runs`: a breakdown run publishes the milestone's tasks with the "Publish a breakdown" operation and replaces outlines only on a board that still has them; Status follows the new rule; a milestone close stops for a follow-up RFC only when the milestone's outcome is not met.

## Impact

- `modules/planning/skills/feature-rfc`, `rfc-breakdown`, `milestone-breakdown`, `task-publishing`: SKILL.md and references. `rfc-breakdown/references/outline-template.md` becomes `planning-item-template.md`; `breakdown-brief.md` goes with the subagent run it served.
- `tests/support/board-tasks.mts`, `tests/unit/board-tasks.test.mts`: the template's path.
- `modules/planning/tests/integration/`: checks of the new texts.
- `README.md` and `.claude-plugin/marketplace.json`: the skills' descriptions.
- `modules/planning/module.json`: the two new specs.
- `openspec/specs/milestone-task-sizing/spec.md` and `openspec/specs/unattended-breakdown-runs/spec.md`: their Purpose paragraphs, which a delta cannot carry.
- No tool source, no board contract and no conductor change, so no `tool.json` version changes.
