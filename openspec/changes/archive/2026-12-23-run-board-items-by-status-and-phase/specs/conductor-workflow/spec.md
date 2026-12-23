## MODIFIED Requirements

### Requirement: Board registration
The start run, the switch run and the tick SHALL read their settings from the board readme's settings block (`board-onboarding`, "Settings block in the board readme"; what makes it invalid: conductor-rules, "Settings and board preflight: invalid settings block"). Its keys are `conductor`, `boardThread` (optional), `maxParallel`, `maxAttempts`, `reconcileMinutes`, `reviewRounds`, `model.plan`, `model.implement`, `model.review`, `model.switch`, `skill.Planning`, `skill.Outline` and `skill.Close`. The three `skill.` keys are optional (conductor-rules, "The skill of an item run"). `maxAttempts` is accepted and ignored, and `model.switch` is optional ("Helper model"). The board names this server when the `conductor` value equals `server:<id>`, `<id>` being the trimmed contents of `<T3 home>/userdata/environment-id`, where `<T3 home>` is `T3CODE_HOME` or `~/.t3`. `boardThread`, when present, SHALL be one token without spaces; it names the thread that gets the board's notices. A board is held when its `conductor` value is exactly `held`: no run and no tick conducts it, and for every check that asks whether the board names this server it is a board of another server. Only `register-hook` accepts it beside a board that names this server. `reconcileMinutes` SHALL set the gap between a board's full passes on timer ticks (`conductor-tick`, "Timer pace by reconcileMinutes"); webhook and hand ticks ignore it. Nothing that registers a board, sets it up or decides who conducts it SHALL be stored on the server; the server keeps only its own records (`conductor-tick`, "Server records only").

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

### Requirement: Look before claiming
Before its first write, the run SHALL re-read the issue, its board item with the Status value's `updatedAt`, and the readme. It SHALL write nothing unless every check of conductor-rules' "Look before claiming" passes, the issue's repository has exactly one T3 project, a default branch and the agent's push permission, and also:
- the item is not archived;
- Status is Ready with the key's ready stamp;
- the project folder's `origin` names `github.com/<repo>`;
- the plan and implement models resolve;
- the claimed branch exists neither locally nor in a worktree of the project ("Open a task thread");
- no thread of the project is titled exactly with the launch key;
- the item is not held by conductor-rules' "The skill of an item run".

The `origin` comparison SHALL ignore case. A failed read or search SHALL count as not passing.

On success, the run SHALL use these claim facts for its writes:
- the item and issue ids;
- the canonical repository name;
- the agent and the default branch;
- the branch name;
- the issue revision;
- every claim field's value before the claim;
- the kind of item run by conductor-rules' "Run kind table", `planning` for Phase Planning, `outline` for Phase Outline and `close` for Phase Close; none for an ordinary task, and facts without a kind are an ordinary task's;
- for an item run, the skill the settings read in this look name for its Phase, which the first instruction starts.

#### Scenario: Untrusted edit
- **WHEN** the issue body was edited by an account that is neither the agent nor the repository's owner
- **THEN** the run makes no write and ends stopped, naming the editor

#### Scenario: Thread with the launch key exists
- **WHEN** the project already has a thread titled `o/r#7 attempt 1`
- **THEN** the run makes no write and ends stopped as taken

#### Scenario: Planning item
- **WHEN** the Ready item has Phase Planning, the settings name its skill, and every other check passes
- **THEN** the run claims it like a task, on a `chore/` branch, and its facts hold the kind `planning` and that skill

#### Scenario: Outline
- **WHEN** the Ready item has Phase Outline, the settings name its skill, and every other check passes
- **THEN** the run claims it like a task, on a `chore/` branch, and its facts hold the kind `outline` and that skill

#### Scenario: Switch model missing
- **WHEN** the settings block has no `model.switch` and every other check passes
- **THEN** the run claims the item

#### Scenario: Implement model missing
- **WHEN** the settings block has no `model.implement`
- **THEN** the run makes no write and ends stopped with the gap, before any thread is opened

#### Scenario: Item without a run line
- **WHEN** the Ready item has Phase Planning, its body has no run line, the settings hold `skill.Planning`, and every other check passes
- **THEN** the run claims the item

#### Scenario: Item run without a skill
- **WHEN** the Ready item has Phase Planning and the settings have no `skill.Planning`
- **THEN** the run makes no write and ends stopped, naming the missing settings line

#### Scenario: Plan marker without the Phase
- **WHEN** the Ready item's first line is a plan marker and its Phase is Feature
- **THEN** the run makes no write and ends stopped, naming the Phase to set

### Requirement: Claim writes
The run SHALL make the claim writes of conductor-rules' "Claim order", in that order, in the same step as its look:
1. assign the agent;
2. set Attempt `1`;
3. set Status "In progress";
4. set Run phase `plan`;
5. create the facts' branch from the default branch and link it.

Before each write a fresh read SHALL show the issue open and at the facts' revision, the board naming this server, and every claim field at the value the earlier writes left. After each write it SHALL be read back. A mismatch or a failure SHALL stop the run with no further write. The run SHALL keep no record of its claim: a claim that broke off is healed by conductor-rules' "Half-made claims".

The run SHALL then open the thread ("Open a task thread") and write Run thread, from empty to the thread's id, after the same fresh read, and read it back.

#### Scenario: Body edited after look
- **WHEN** the issue body changes between look and the first claim write
- **THEN** no write is made and the run ends stopped

#### Scenario: Owner changes the Status during the claim
- **WHEN** the owner moves the item to Backlog after the run set "In progress"
- **THEN** the run writes nothing more and ends stopped

#### Scenario: Run dies during its claim
- **WHEN** the server stops after the run assigned the agent, set Attempt and set "In progress", and no thread exists
- **THEN** the run ends stopped when it goes on, and the next tick's Repair releases the claim

#### Scenario: Plan thread on another branch
- **WHEN** the opened thread reports a branch other than the facts' branch
- **THEN** Run thread is not written, the run ends stopped and a notice names the thread

#### Scenario: Run thread set by someone else during planning
- **WHEN** Run thread holds another value when the run is about to write it
- **THEN** it is not overwritten and the run ends stopped
