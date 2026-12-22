## MODIFIED Requirements

### Requirement: Settings block in the board readme
The procedure SHALL keep the board's settings in one fenced `text` block following the line `<!-- project-conductor -->` in the board readme. The block has these keys:
- `conductor`: `server:<environment id>`, or `held` while no conductor may act on the board;
- `boardThread`: the thread that gets the board's notices;
- `maxParallel` (default 2: how many open items may be "In progress" at the same time), `reviewRounds` (5), `reconcileMinutes` (30, from 1 to 1440: the minutes a timer tick waits after the board's last full pass before it conducts the board again, at least the timer's 10 minutes in effect; webhook and hand ticks always conduct it);
- `model.plan`, `model.review` and `model.implement`, and optionally `model.switch` (the model of the short helper turns, `model.implement` without it), each written `<providerInstanceId>/<model id>#<effort>`.

Valid keys already in the block MUST be kept as written, `maxAttempts` of an earlier version included, which nothing reads. Onboarding SHALL add neither `maxAttempts` nor `model.switch` on its own.

#### Scenario: Existing values kept
- **WHEN** the block already holds `reconcileMinutes: 2` and no other key
- **THEN** onboarding keeps `reconcileMinutes: 2` and adds the missing keys

### Requirement: Settings block in the board readme: writing the block
Onboarding adds only the missing keys and sets `conductor`. A model changes only when the owner gives another one in the plan. Each model line of the planned block SHALL be resolved by `conductor-workflow`'s "Model resolution", `model.review` too unless it is absent or `none`, and a line that does not resolve SHALL be reported with the owner's step. It MUST write the block with `gh project edit --readme`, keeping the rest of the readme byte for byte, and read it back. A refused write MUST become an owner step showing the block. A line the owner chose is written also when it does not resolve. An implement model the owner did not confirm MUST be left out and reported. While `model.plan` or `model.implement` is missing or does not resolve, a held board stays held; on a board this server already conducts the gap is only reported and `conductor` stays as it is. A `model.review` or a `model.switch` that does not resolve is reported and prevents nothing. The procedure MUST NOT set `PROJECT_URL`, write `.agents/harness.json` or `repo-run-models.md`, or open a pull request.

#### Scenario: Readme with other text
- **WHEN** the board readme holds the marker `<!-- rfc: scratch-rfc -->` and a paragraph
- **THEN** after onboarding both are unchanged and the block follows the `<!-- project-conductor -->` line

#### Scenario: Switch model not confirmed
- **WHEN** the owner agrees to the plan and names no `model.switch`
- **THEN** the key is left out, no gap is reported for it, and the board can be activated

#### Scenario: Implement model not confirmed
- **WHEN** the owner agrees to the plan but confirms no `model.implement`
- **THEN** the key is left out, the report names it, and `conductor` stays `held`

#### Scenario: Mistyped review model
- **WHEN** `model.review` names an effort the model does not offer
- **THEN** the report names the line with the owner's step, and the activation is not prevented by it

#### Scenario: Active board without a switch model
- **WHEN** an active board's block has no `model.switch`
- **THEN** the report names no gap for it and `conductor` still names this server

### Requirement: Workflow files and keeper folder
The procedure SHALL run `cli.mjs check` and install with `cli.mjs install --project <folder>` only when a file differs or no verified keeper folder is set. `<folder>` SHALL be the folder of a T3 project on this server that the plan names. An install that is refused because a run is unfinished MUST be reported with what it names; the procedure MUST NOT cancel a run or delete a store entry. After an install that changed a workflow file, it SHALL ask the owner to restart the T3 server, end its turn, and go on only when `cli.mjs check` reports no difference and the workflows are listed by the server.

#### Scenario: Files are current
- **WHEN** `cli.mjs check` reports no difference and the keeper folder is verified
- **THEN** nothing is installed and no restart is asked for

#### Scenario: Run of another board unfinished
- **WHEN** files differ and the install is refused because a run of another board is unfinished
- **THEN** the report names that run, nothing is cancelled, and no later step is made

#### Scenario: Files replaced
- **WHEN** the install replaced a workflow file
- **THEN** the procedure asks the owner to restart the T3 server and starts no smoke run before that

### Requirement: Smoke run before the activation
Before the activation the procedure SHALL run `cli.mjs smoke --board <url>` (`conductor-workflow`, "Smoke command") and go on only when it exits 0. The report SHALL hold its line for each check, and say what it does not prove: opening a task thread, the model switch, the pull request watch, the timer and the webhook.

#### Scenario: Smoke run passes
- **WHEN** all four checks pass
- **THEN** the procedure goes on to the hooks and the report holds the four lines

### Requirement: Activation
The last write of the procedure on a board that is held SHALL replace `conductor: held` with `conductor: server:<this server's environment id>` and read it back; nothing else in the readme changes. It SHALL be made only when the run fields exist (the smoke run's `settings` check proves it with the preflight's field check), the block has no gap, the discovery finds the board, `model.plan` and `model.implement` resolve, the smoke run passed in this run of the procedure with the files now installed, and the hooks step is done. The report SHALL then name the first tick that conducts the board, or say how to see it with `cli.mjs status`.

#### Scenario: Board activated
- **WHEN** every step before it is done
- **THEN** the block reads `conductor: server:<id>`, the rest of the readme is byte for byte the same, and the next tick conducts the board

#### Scenario: Readme changed meanwhile
- **WHEN** the block holds another `conductor` than `held` when the activation is about to write
- **THEN** nothing is written and the report names the value found
