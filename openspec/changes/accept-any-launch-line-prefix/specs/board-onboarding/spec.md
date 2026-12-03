## MODIFIED Requirements

### Requirement: Skill and procedure exist: launch line
The procedure MUST start from the command `<c>project-conductor <board URL>` as the first line of the thread's first message, the launch line, and MUST run in that thread. `<c>` is any one non-space character, the host's command character, such as `/` in Claude Code or `$` in OpenCode. The plugin form `<c>project-conductor:project-conductor <board URL>` MUST be accepted too. A first line with no command character, two command characters, or whitespace before it MUST NOT be a launch line. A run in a thread whose first message is not a launch line for this board MUST NOT write; it MAY run as a dry run. That thread MAY be in any T3 project or in "No project".

#### Scenario: Thread without a launch line
- **WHEN** a run starts in a thread whose first message is not a launch line for this board
- **THEN** it does not write

#### Scenario: OpenCode launch line
- **WHEN** the owner starts the thread in OpenCode with `$project-conductor https://github.com/users/raidenyn/projects/5`
- **THEN** the procedure reads board 5 of user `raidenyn` from it and runs the onboarding

#### Scenario: Line without a command character
- **WHEN** the first line is `project-conductor https://github.com/users/raidenyn/projects/5`
- **THEN** it is not a launch line, and a run that would write stops
