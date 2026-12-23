## MODIFIED Requirements

### Requirement: Settings block in the board readme
The procedure SHALL keep the board's settings in one fenced `text` block following the line `<!-- project-conductor -->` in the board readme. The block has these keys:
- `conductor`: `server:<environment id>`, or `held` while no conductor may act on the board;
- `boardThread`: the thread that gets the board's notices;
- `maxParallel` (default 2: how many open items may be "In progress" at the same time), `reviewRounds` (5), `reconcileMinutes` (30, from 1 to 1440: the minutes a timer tick waits after the board's last full pass before it conducts the board again, at least the timer's 10 minutes in effect; webhook and hand ticks always conduct it);
- `nudgeMinutes`, optional (default 30, from 1 to 1440: the minutes a thread that has something to do is left idle before the conductor sends it a message, in effect rounded up to the next tick that conducts the board);
- `model.plan`, `model.review` and `model.implement`, and optionally `model.switch` (the model of the short helper turns, `model.implement` without it), each written `<providerInstanceId>/<model id>#<effort>`;
- `skill.Planning`, `skill.Outline` and `skill.Close`, each optional: the skill that runs the items of that Phase (Requirement: Skills of the item runs).

Valid keys already in the block MUST be kept as written, `maxAttempts` of an earlier version included, which nothing reads. Onboarding SHALL add none of `maxAttempts`, `model.switch` and `nudgeMinutes` on its own.

#### Scenario: Existing values kept
- **WHEN** the block already holds `reconcileMinutes: 2` and no other key
- **THEN** onboarding keeps `reconcileMinutes: 2` and adds the missing keys

#### Scenario: Nudge delay kept
- **WHEN** the block already holds `nudgeMinutes: 15`
- **THEN** the onboarding parser reports no gap for it, and the line is kept as written

#### Scenario: Nudge delay not added
- **WHEN** onboarding writes a new block and the owner named no nudge delay
- **THEN** the block has no line `nudgeMinutes`
