## MODIFIED Requirements

### Requirement: Parked items
Every wake that read the board whole SHALL find the parked items. An item is parked when its issue is open, not archived on the board and labelled `blocked`, and the agent account's newest comment on it that is a question, an answer, a conductor stop or a started restart is a question whose fourth line is `Parked: <reason>.`, with or without the final full stop. The listed reason SHALL be the same in both cases. A line with no reason after `Parked:` MUST NOT count. Comments by other accounts MUST NOT count. Labels that overflow the board read SHALL be read whole first.

#### Scenario: Plain question
- **WHEN** a `blocked` issue's newest question comment has no `Parked:` line, or has one only further down in its text
- **THEN** the item is not parked

#### Scenario: Answered, stopped or restarted since
- **WHEN** a `blocked` issue has a parked question followed by an answer, a conductor stop or a started restart
- **THEN** the item is not parked

#### Scenario: Comment by another account
- **WHEN** another account posts a comment with the text of a parked question
- **THEN** the item is not parked

#### Scenario: Labels overflow
- **WHEN** an open issue has more labels than the board read returned, and the agent account's newest question on it is parked and unanswered
- **THEN** its labels are read whole, and the item is parked only when `blocked` is among them

#### Scenario: No final full stop
- **WHEN** a `blocked` issue's newest question comment has `Parked: no iPhone is reachable` as its fourth line
- **THEN** the item is parked, and its reason is listed as for `Parked: no iPhone is reachable.`

#### Scenario: No reason
- **WHEN** the fourth line of the question is `Parked: .` or `Parked: `
- **THEN** the item is not parked
