# board-ready-sync Specification

## Purpose
The `Project ready` workflow runs `scripts/project-ready.mts` on issue close and reopen, nightly and by hand. The script keeps the Status of board items in step with their blockers: it moves open items between Backlog and Ready as their blocking issues close or reopen, holds back items with a start condition, and holds an item whose blocker the token cannot read in Backlog with a warning instead of failing the run. It reads boards owned by a user account only (`user.projectV2`); organization boards are not supported yet.

## Requirements

### Requirement: Managed items
`scripts/project-ready.mts` SHALL manage only items whose issue is open and whose Status is Backlog or Ready, compared without regard to case. It MUST leave every other item unchanged.

#### Scenario: Item in another Status
- **WHEN** an item's Status is In progress, or its issue is closed
- **THEN** the script does not change it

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

### Requirement: Start condition holds Backlog
An item in Backlog whose body names a start condition SHALL stay in Backlog. A start condition MUST NOT move a Ready item back.

#### Scenario: Ready item with a start condition
- **WHEN** an item in Ready names a start condition and every blocker is completed
- **THEN** it stays in Ready

### Requirement: Unreadable blocker holds the item
When GitHub returns a blocker of a managed item as `null` because the token cannot read that issue, the script MUST set the item to Backlog, or leave it there, with the reason `<n> blocker(s) not readable with this token`, whatever its other blockers are.

#### Scenario: Ready item with a hidden blocker
- **WHEN** an item in Ready has a blocker that the token cannot read
- **THEN** the script sets it to Backlog with the reason `1 blocker(s) not readable with this token`

#### Scenario: Backlog item with a hidden and a completed blocker
- **WHEN** an item in Backlog has one blocker closed as completed and one the token cannot read
- **THEN** it stays in Backlog

### Requirement: Unreadable blocker is reported, not fatal
For every managed item with an unreadable blocker the script SHALL print `::warning::<owner>/<repo>#<number> has a blocker this token cannot read; it is held in Backlog`. An unreadable blocker MUST NOT make the run fail: the script SHALL go on with the other items and boards.

#### Scenario: Warning names the item
- **WHEN** an item in Backlog has a blocker the token cannot read
- **THEN** the run prints the warning naming that item, though its Status does not change

#### Scenario: No warning for an unmanaged item
- **WHEN** a closed item, or an item in In progress, has a blocker the token cannot read
- **THEN** the run prints no warning for it

#### Scenario: Other items still update
- **WHEN** one item of a board has an unreadable blocker and another item's blockers are all completed
- **THEN** the run sets the other item to Ready and exits 0
