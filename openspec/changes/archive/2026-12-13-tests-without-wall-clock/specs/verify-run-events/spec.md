## MODIFIED Requirements

### Requirement: Reporting budget
Reporting SHALL never change a hook's result, add a notice or context, or delay its delivery. The handler SHALL hand its records to the runtime once per hook call and SHALL NOT wait for a send. The runtime SHALL send only after the result was handed to the host, within one budget per hook call of at most 1 second from the report, or the hook runtime's test send budget when one is set (`agent-hook-runtime`, Requirement: Test send budget). What does not fit SHALL be dropped silently and SHALL NOT be retried or stored.

#### Scenario: Stalled receiver on Claude Code
- **WHEN** the receiver accepts connections and never answers and a Claude Code hook's gate run fails
- **THEN** the hook command writes the same decision as with no receiver and exits while the receiver is still stalled, and, with no test send budget set, the sender process ends within 1 second of the report

#### Scenario: Stalled receiver on OpenCode
- **WHEN** the receiver never answers and an OpenCode turn end's gate run fails
- **THEN** the dispatcher receives the handler's result while the receiver is still stalled, and no process is started for the send

#### Scenario: Edit of several files with little slack
- **WHEN** an OpenCode `patch` of three files runs the command three times with a stalled receiver
- **THEN** the command runs once for each of the three files, the hook returns before the receiver has the records of those runs, and its context text is the same as with no receiver
