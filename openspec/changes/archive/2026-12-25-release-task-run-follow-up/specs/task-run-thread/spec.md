## MODIFIED Requirements

### Requirement: Work that does not fit becomes a follow-up task
When the task's "If it does not fit" rule applies, the thread SHALL create the follow-up task before it opens the pull request. The follow-up is an issue in the same repository:
- **First line:** when the current task's first line is a task key, `<!-- task: <rfc-slug>/<milestone-slug>/<next> -->` with the current task's prefix. `<next>` is one above the highest number under that prefix in any issue of the repository, open or closed. A current task without a task key gives a follow-up without one: no key is read, invented or checked, and its body starts with the task format. 
- **Body:** the task format, written from the remaining work, with the current task's design constraints.

#### Scenario: Oversized task without a key
- **WHEN** a task written by hand, with no task key and no milestone, blocks `#9` and does not fit
- **THEN** a new issue without a key and a milestone is on the board in Ready, blocked by the task, `#9` is blocked by it, and the pull request names it

#### Scenario: Oversized task
- **WHEN** a task with key `scratch-rfc/m1-scratch/4`, which blocks `#9` and the plan issue `#12`, does not fit, and the highest key under the prefix is 6
- **THEN** a new issue keyed `scratch-rfc/m1-scratch/7` is on the board in Ready, blocked by the task. `#9` and `#12` are each blocked by it, and the pull request names it

### Requirement: Work that does not fit becomes a follow-up task: placement and links
This requirement holds for a task; an item run creates only what its skill's "Unattended mode" section names.
- **Placement:** the current task's milestone, or none when it has none. It is added to the board named on the instruction's `Board:` line. Its Status SHALL be set to Ready as the last write, after every link is read back and the key is checked, so that it starts when the current task is closed. It SHALL be set to Backlog instead, and named as held in the pull request, only when its "Ready to start when" names a condition the owner has not confirmed. Phase and Area are copied only when the board has that field and the current item holds a value in it.
- **Links:**
  - it MUST be blocked by the current task;
  - every issue the current task blocks, the milestone's plan issue included when the current task has a task key, MUST also be blocked by the follow-up;
  - each link MUST be read back.

#### Scenario: Follow-up links
- **WHEN** the follow-up issue is created
- **THEN** it is blocked by the current task, every issue the current task blocks is also blocked by it, and each link is read back

#### Scenario: Follow-up is released
- **WHEN** the follow-up issue is created and its links are read back
- **THEN** its Status is Ready, set after the links and the key check, and a runner starts it only when the current task is closed

#### Scenario: Follow-up with an unconfirmed condition
- **WHEN** the follow-up's "Ready to start when" names a sign-off the owner has not given
- **THEN** its Status is Backlog and the pull request names it as held with that condition
