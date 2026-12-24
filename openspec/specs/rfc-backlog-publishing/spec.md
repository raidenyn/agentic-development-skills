# rfc-backlog-publishing Specification

## Purpose

What the backlog of a whole feature RFC holds and how it reaches a tracker: one item per milestone that is closed when the milestone is complete, one item under it that plans the milestone's tasks when the milestone is due, titles that say what closing an item means, and items that are released when they are published, so the blocker links alone give the order of the work.

## Requirements

### Requirement: A whole-RFC backlog holds milestone items only
The `rfc-breakdown` skill, in its Break down mode, SHALL write for every milestone of the RFC that is not done, not dropped and not already broken down one plan and one planning item, and nothing else. A milestone that is already broken down (it has task files, a full plan or a retired planning item) SHALL keep its files and get no new plan and no new planning item. It MUST NOT slice a milestone into tasks, the first milestone included, and it MUST NOT write outline tasks. A planning item SHALL be blocked by the plan of every milestone its own milestone depends on that is not done. An order between two milestones that the RFC does not state and that changes no milestone's outcome MAY be added as such a blocker; it is recorded in both plans and told to the person, and needs no follow-up RFC.

#### Scenario: First breakdown of an RFC with three milestones
- **WHEN** `rfc-breakdown` breaks down an accepted RFC with milestones A, B after A, and C after B, none of them done
- **THEN** the tasks folder holds a plan and one planning item for each milestone, no other task file, B's planning item is blocked by A's plan and C's by B's

#### Scenario: Request for all the tasks
- **WHEN** the person asks to "create all the tasks for this RFC"
- **THEN** the skill writes the same plans and planning items and says that each milestone's tasks are written when its planning item runs

### Requirement: A planning item run writes the milestone's tasks
The Continue mode of `rfc-breakdown` SHALL run one planning item: it breaks the milestone down with `milestone-breakdown`, and, where the tasks are published, hands them to `task-publishing`'s "Publish a breakdown" operation, which publishes them under the milestone's plan item and closes the planning item as its last write. Work that another milestone moved into this one SHALL be read from the other milestones' plans, where each deferral and each closing entry names the milestone that receives it, and SHALL be covered by the breakdown.

#### Scenario: The first milestone
- **WHEN** the planning item of a milestone that depends on nothing is run
- **THEN** the milestone is broken down, its tasks are published as children of the plan item, and the planning item is closed as completed

#### Scenario: Work carried in
- **WHEN** the close of milestone A carried an entry forward to milestone B, which has no tasks yet
- **THEN** A's closing entry names B as the receiver, and B's breakdown reads it and has a task that delivers it

### Requirement: Milestone items say what closing them means
`task-publishing` SHALL title a milestone's plan item `Complete milestone: <milestone name>` and `rfc-breakdown` SHALL title its planning item `Plan milestone: <milestone name>`. The title of a plan item or a planning item SHALL be written only when the item is created: a title that an earlier version published MUST be left as it is and is no difference in a dry run.

#### Scenario: New board
- **WHEN** the backlog of an RFC with the milestone "Saved searches" is published
- **THEN** the board holds "Complete milestone: Saved searches" with the child "Plan milestone: Saved searches"

#### Scenario: Board published earlier
- **WHEN** a publish finds an open plan item titled "Plan: Saved searches"
- **THEN** its title is not changed and the dry run lists no title change for it

### Requirement: Published items are released
`task-publishing` SHALL set the Status of every item it creates to Ready, as the last write for that item, after its blocker links are written and read back and its Phase is set. Two cases SHALL be set to Backlog and reported: an item whose "Ready to start when" names a condition the person has not confirmed, and an item with a blocker that was closed for another reason than completed. An item with no Status SHALL be set by the same rule. When the person confirms the condition that held an item, the confirmation SHALL be recorded in the milestone's plan and the condition SHALL be taken out of the task's "Ready to start when", which reads "no conditions" when none is left. When no condition is left and no blocker was closed for another reason than completed, the run that publishes this SHALL set the item to Ready, whether a blocker is still open or not. Any other item that exists already and is in Backlog with an open blocker SHALL be left there and listed in the report: a board automation may hold blocked items in Backlog and release them itself. When the person says the board has no such automation, or asks to release the board, every Backlog item whose only hold is an open blocker SHALL be set to Ready. The skill MUST NOT ask whether the board has automation that moves Status, and MUST say that Ready relies on the runner reading the blocker links.

#### Scenario: Blocked task
- **WHEN** a task that is blocked by another open task is published
- **THEN** its Status is Ready and its blocker link is in place

#### Scenario: Conditioned task
- **WHEN** a task whose "Ready to start when" names a sign-off nobody has confirmed is published
- **THEN** its Status is Backlog and the report names it with its condition

#### Scenario: Blocker closed as not planned
- **WHEN** a publish finds a Ready item whose blocker was closed as not planned
- **THEN** a run by hand sets it to Backlog and reports it

#### Scenario: Board with a sync automation
- **WHEN** a later publish finds an existing task in Backlog whose blocker is still open
- **THEN** its Status is not changed and the dry run lists nothing for it
