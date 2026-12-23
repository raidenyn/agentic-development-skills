## MODIFIED Requirements

### Requirement: Board registration
The start run, the switch run and the tick SHALL read their settings from the board readme's settings block (`board-onboarding`, "Settings block in the board readme"; what makes it invalid: conductor-rules, "Settings and board preflight: invalid settings block"). Its keys are `conductor`, `boardThread` (optional), `maxParallel`, `maxAttempts`, `reconcileMinutes`, `nudgeMinutes` (optional), `reviewRounds`, `model.plan`, `model.implement`, `model.review`, `model.switch`, `skill.Planning`, `skill.Outline` and `skill.Close`. The three `skill.` keys are optional (conductor-rules, "The skill of an item run"). `maxAttempts` is accepted and ignored, and `model.switch` is optional ("Helper model"). The board names this server when the `conductor` value equals `server:<id>`, `<id>` being the trimmed contents of `<T3 home>/userdata/environment-id`, where `<T3 home>` is `T3CODE_HOME` or `~/.t3`. `boardThread`, when present, SHALL be one token without spaces; it names the thread that gets the board's notices. A board is held when its `conductor` value is exactly `held`: no run and no tick conducts it, and for every check that asks whether the board names this server it is a board of another server. Only `register-hook` accepts it beside a board that names this server. `reconcileMinutes` SHALL set the gap between a board's full passes on timer ticks (`conductor-tick`, "Timer pace by reconcileMinutes"); webhook and hand ticks ignore it. `nudgeMinutes` SHALL set how long a thread that has something to do is left idle before it gets a message (`conductor-tick`, "Thread table: once per state"). Nothing that registers a board, sets it up or decides who conducts it SHALL be stored on the server; the server keeps only its own records (`conductor-tick`, "Server records only").

#### Scenario: Board names another server
- **WHEN** the settings block reads `conductor: server:other` or a thread id
- **THEN** the run writes nothing and ends stopped with the reason

#### Scenario: Held board
- **WHEN** the settings block reads `conductor: held`
- **THEN** a tick reads nothing more of the board and writes nothing, and a run started for it writes nothing and ends stopped

#### Scenario: Held in another spelling
- **WHEN** the settings block reads `conductor: Held`
- **THEN** the board is not held: `register-hook` refuses it, and no run or tick conducts it

#### Scenario: Unknown key
- **WHEN** the settings block holds a key that is not known
- **THEN** it is a settings gap and the run writes nothing

#### Scenario: Board thread replaced
- **WHEN** `boardThread` is edited to another thread id
- **THEN** the next notice goes to the new thread
