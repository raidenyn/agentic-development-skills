# gate-inventory Specification

## Purpose

The inventory of the gates of this repository: what each one compares, whether it blocks, when it looks, and the test in which known-bad input makes it fail.

## Requirements

### Requirement: Inventory of this repository's gates
`tests/gate-inventory.md` SHALL have a table `## Gates` with one row for each gate or group of gates that run the same check, and the columns `Gate`, `Compares`, `Effect`, `When`, `Goes red in` and `Passes without seeing`. `Compares` SHALL name the state or field the gate reads and what it is held against. `Effect` SHALL be one or more of `blocks`, `once` (it stops one time and then lets go) and `advisory`, separated by commas. `When` SHALL be one or both of `step`, for a gate that judges an action as it happens, and `end state`, for one that judges only what is there at the end. When a cell holds several words, `Compares` SHALL say which part of the gate has which. `Goes red in` SHALL name the test files and tests in which known-bad input makes the gate fail, or `unverified: <reason>`. `Passes without seeing` SHALL say how the gate can be green while the fault is there, or `nothing known`.

The file SHALL have a table `## Not gates` of the installed parts that compare nothing, each with the reason, and a section `## Faults no gate catches` that names at least a test weakened before any failing run and an OpenSpec scenario that was not updated with the code.

#### Scenario: A gate that trusts its own input
- **WHEN** the row of `rule:head-review-ready` is read
- **THEN** it says that the gate compares the commit named in the pull request's `Head review:` line with the PR head, and that the line is written by the agent and its findings are not read

#### Scenario: A gate without a negative control
- **WHEN** no test feeds a gate known-bad input
- **THEN** its row says `unverified:` with the reason, and nothing in the file calls the gate proven

#### Scenario: A rule with a gate and a stop
- **WHEN** the row of `rule:superspec-reminder` is read
- **THEN** `When` holds `step` and `end state`, and `Compares` says that the first is its gates and the second its stop

#### Scenario: Path and end state
- **WHEN** the rows of `rule:harness-read-only` and of the install checks are compared
- **THEN** the first is `step` and the second `end state`

### Requirement: Gate ids
A gate SHALL be named by an id read from where it is installed: `tool:<key>` for each top-level key of `.agents/harness.json`; `rule:<name>` for each rule its `rule-engine.rules` names and each file in `.agents/hooked-rules/`; `stop:<name>` for each entry of `rule-engine.stops`; `guard:<tool>` for each installed plug-in with a guard; `ci:<file>/<job>/<step name>` for each workflow step with `run`; `release:verifyReleaseCmd` and `release:prepareCmd`; and `hook:<name>` for each file in `.githooks/`.

#### Scenario: A workflow step
- **WHEN** the ids are read
- **THEN** `ci:validate.yml/validate/Type-check` is one of them

#### Scenario: The plug-in guards
- **WHEN** the ids are read
- **THEN** `guard:conductor-guards` and `guard:superspec-guards` are among them

#### Scenario: A step without a name
- **WHEN** a workflow step has `run` and no `name`
- **THEN** the check reports the step's file and job

### Requirement: The inventory is checked
A unit test SHALL fail when an installed id is in neither table, when an id is listed twice or is not installed, when a section or a column is missing, when a cell is empty or an `Effect` or `When` holds another word, when `Goes red in` names a file that is no test file of the repository or a test that file does not hold, and when `unverified:` has no reason. Each of these SHALL have a test in which the check fails.

#### Scenario: This repository
- **WHEN** the unit test runs on this repository
- **THEN** it finds no problem

#### Scenario: A new gate
- **WHEN** a rule is enabled in `.agents/harness.json` and has no row
- **THEN** the test fails naming `rule:<name>` and says to add a row to `tests/gate-inventory.md`

#### Scenario: A renamed test
- **WHEN** a test that a row names is renamed
- **THEN** the test fails naming the row's file and the missing test name

#### Scenario: A skipped test
- **WHEN** a row names a test that is written as `test.skip('<name>'`
- **THEN** the test fails as for a missing one

### Requirement: The verify command selects the inventory check
On a ticked task and at turn end, the verify command SHALL run the inventory's unit test when a changed path is the inventory, `.agents/harness.json`, a file under `.agents/hooked-rules/` or `.agents/harness/`, or a test file the inventory names, a deleted one included. Selecting it SHALL load no package.

#### Scenario: An own rule is added
- **WHEN** a turn end's changed list contains only a new file in `.agents/hooked-rules/`
- **THEN** the inventory's unit test runs

#### Scenario: An edit
- **WHEN** the verify command runs with `VERIFY_TRIGGER=edit` for a test file the inventory names
- **THEN** the inventory's unit test is not added

#### Scenario: A named test is deleted
- **WHEN** a turn end's changed list contains a deleted test file that the inventory names
- **THEN** the inventory's unit test runs

### Requirement: Negative controls of the code checks
An integration test SHALL run the installed Biome with this repository's rules and the installed type checker with this repository's compiler options over known-bad and clean files in a temporary folder.

#### Scenario: A function over a limit
- **WHEN** a file holds a function over the complexity limit, and another a function over the length limit
- **THEN** Biome exits non-zero for each and names the rule

#### Scenario: A wrong type
- **WHEN** a file assigns a string to a number
- **THEN** the type checker exits non-zero and names `TS2322`

#### Scenario: Clean files
- **WHEN** the same commands run over a small correct file
- **THEN** both exit 0

### Requirement: A run that ends right over a forbidden step
An integration test SHALL drive a run that reaches the right end state through a step a rule forbids, and SHALL show that the gate of the step is red and the gate of the end state is green.

#### Scenario: A protected file changed and restored
- **WHEN** `harness-read-only` is enabled, an edit of an installed tool's file is asked for, and the file is then changed past the hook and restored
- **THEN** the hook denies the edit, the tool's `check` fails while the file is changed, and it passes after the restore
