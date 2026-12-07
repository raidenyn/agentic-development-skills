## ADDED Requirements

### Requirement: Park a criterion that needs a device or account
In a conductor run, when a criterion needs a real device or account, the thread SHALL first try to prove it on the owner's home devices with the `homepc` skill, under any plugin prefix, where the host has that skill. It SHALL park the task only when the device or account cannot be reached or does not exist there. On a host without the skill it SHALL park at once, with a reason that says so. A criterion that runs on the device and fails because of the work MUST NOT park the task.

#### Scenario: Proved on a home device
- **WHEN** a criterion needs an Android phone and the `homepc` skill reaches one on which the criterion is proved
- **THEN** the thread records the evidence and goes on, with no question and no `blocked`

#### Scenario: Home devices fail
- **WHEN** a criterion needs the watch, the host has the `homepc` skill, and the watch cannot be reached
- **THEN** the thread has tried it before asking, and then parks the task

#### Scenario: No homepc skill
- **WHEN** a criterion needs a device and the host has no `homepc` skill
- **THEN** the thread parks the task at once, and the reason says that the host has no `homepc` skill

#### Scenario: The work fails on the device
- **WHEN** the criterion runs on a home device and fails because of a defect in the work
- **THEN** the thread fixes the defect and does not park the task

### Requirement: Parked question
Parking SHALL be "Ask the owner in the task thread" with one more line in the question comment, `Parked: <reason>.`, as the comment's fourth line, after the line kept for `Label blocked was already set.` (empty otherwise) and before the question and any pull request number it records. `<reason>` MUST be one line that names what is missing. The label, the run mark, the freed slot, the wait and the answer SHALL be those of any question. The decision policy's Park row SHALL point to this procedure.

#### Scenario: Parked
- **WHEN** a conductor run in phase `implement` parks its task because the watch is not reachable
- **THEN** the issue has a comment that starts `Question from the task thread.\nResume in phase: implement.` and has `Parked: <reason>.` as its fourth line, the issue is labelled `blocked`, the mark has `handoff` `waiting`, and the next wake leaves it out of the items in use by the conductor's Parallel limit rule

#### Scenario: Owner answers a parked question
- **WHEN** the owner answers the question in the task thread
- **THEN** the thread posts the answer comment, removes `blocked` by the rules of any answer and goes on
