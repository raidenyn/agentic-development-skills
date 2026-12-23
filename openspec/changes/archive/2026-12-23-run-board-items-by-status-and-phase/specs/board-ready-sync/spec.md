## MODIFIED Requirements

### Requirement: Status follows blockers
Unless a start condition or an unreadable blocker holds it in Backlog, a managed item that has blockers SHALL be Ready when every issue that blocks it is closed as completed. An item without any blocker SHALL keep its Status: a person, or the tool that publishes it, sets it Ready. A managed item with an open blocker, or with a blocker closed for another reason, SHALL be Backlog.

#### Scenario: Every blocker completed
- **WHEN** an open item in Backlog has only blockers closed as completed and no start condition
- **THEN** the script sets it to Ready with the reason `every blocker is completed`

#### Scenario: Item without a blocker
- **WHEN** an open item in Backlog has no blocker and no start condition
- **THEN** it stays in Backlog with the reason `no blocker: a person sets it Ready`

#### Scenario: Ready item without a blocker
- **WHEN** an open item in Ready has no blocker
- **THEN** it stays in Ready

#### Scenario: Reopened blocker
- **WHEN** an item in Ready has a blocker that is open
- **THEN** the script sets it to Backlog with the reason `1 open blocker(s)`

#### Scenario: Blocker closed as not planned
- **WHEN** an item in Backlog has a blocker closed as not planned
- **THEN** it stays in Backlog
