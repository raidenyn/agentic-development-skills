# harness-audit-checklist Specification

## Purpose

The checklist an audit walks to find gaps in a repository's agentic-coding harness, the priorities it assigns, and the rules for the tools it recommends.

## Requirements

### Requirement: Tool research for the audited repository
The `harness-audit` skill's Procedure SHALL have a step for tool recommendations. The audit SHALL stay read-only.

#### Scenario: Read-only
- **WHEN** the research step runs
- **THEN** the auditor searches and reads, and installs nothing and changes no file

### Requirement: Tool research for the audited repository: candidates
When a TODO needs a tool, the auditor SHALL search for the options that fit the audited repository's languages, build system, agent hosts and size; SHALL check that each candidate is current by its last release, its maintenance state and whether something has replaced it; SHALL drop a candidate that is abandoned or superseded; and SHALL put two or three variants in the TODO, each with its trade-off, marking the one it would pick and leaving the choice to the user.

#### Scenario: A TODO that needs a tool
- **WHEN** an audit of a Kotlin and Rust repository finds no linter for either language
- **THEN** the TODO lists two or three current options for each language with a trade-off for each, marks one, and says the user chooses

#### Scenario: A superseded tool
- **WHEN** the search finds a tool whose maintainers have archived it or named a successor
- **THEN** the TODO does not offer it

### Requirement: Items name no concrete tool
No item of the `harness-audit` checklist SHALL name a concrete tool in `What`, `Detect`, `Add` or `Confidence`. A concrete tool is a product or package that a repository would install or adopt to satisfy the item, such as a linter, type checker, test or build tool, scanner, graph tool, MCP server, sandbox product, environment manager or dependency bot.

#### Scenario: Per-language checks
- **WHEN** item C2 is read
- **THEN** it describes fast, strict, deterministic checks per language and names no linter, formatter, type checker or test runner

#### Scenario: Boundary sensors
- **WHEN** item C10 is read
- **THEN** it describes machine-enforced layering and module boundaries and names no boundary tool

### Requirement: Items name no concrete tool: allowed names and stable IDs
An item MAY name agent hosts and their built-in features and settings keys, OpenSpec and its commands, git and the forge's own features, file names such as `AGENTS.md`, and formats and standards. Item IDs, titles and base priorities SHALL NOT change.

#### Scenario: IDs are stable
- **WHEN** the item headings before and after this change are compared
- **THEN** every earlier ID and title is present and unchanged

### Requirement: Path-scoped rules on every host
Item A3 SHALL describe rules that load only when matching files are touched, delivered on every agent host the repository uses. Its `Detect` SHALL check each host. Its `Add` SHALL say that a host without native path-scoped rules needs a delivery mechanism, chosen by the tool research step. It SHALL NOT say that other hosts ignore such rules.

#### Scenario: A repository with two hosts
- **WHEN** an audit finds path-scoped rules that load on one of the repository's two hosts
- **THEN** A3 is marked `Partial` and the TODO is to deliver the same rules on the other host

### Requirement: Function complexity and length item
The checklist SHALL have an item `C15. Function complexity and length limits` in section C. Its `What` SHALL be that each language's linter fails a function over a cognitive complexity limit and a length limit as part of the verify command, that legacy code is on a baseline that only shrinks, and that a short rule tells the agent about the limits before it writes code.

#### Scenario: Walk order
- **WHEN** the Procedure's instruction to walk every item from A1 to I7 is followed
- **THEN** C15 is visited after C14 and before D1

### Requirement: Function complexity and length item: detection and scope
Its `Detect` SHALL check, per language module, the linter rule, whether the verify command runs it, the baseline, and the notice. It SHALL say that a file-length cap is not part of the item. It SHALL apply to any repository where agents write code, at priority P1.

#### Scenario: Limit present, notice missing
- **WHEN** an audit finds, in every module, a complexity rule and a length rule that the verify command runs as errors, with a baseline for legacy code, and finds no rule that tells the agent about them
- **THEN** C15 is marked `Partial` and the TODO is step 3 only, naming the template file

### Requirement: Function complexity and length item: steps to add
Its `Add` SHALL produce one implementation task with the steps that are missing, out of three: research and choose the check for each module; enable it as an error with a baseline and confirm the verify command fails on it; create the notice from `references/function-size-rule.md` of the `agent-harness-rule-engine` skill, with the pointer block regenerated only when the hooked-rule form is chosen.

#### Scenario: Only the missing steps
- **WHEN** an audit finds a complexity rule in every module's linter, no length rule, and a notice
- **THEN** C15 is marked `Partial` and the TODO has steps 1 and 2 for the length rule and omits step 3

#### Scenario: Nothing present
- **WHEN** an audit of a three-language repository finds no complexity or length rule, no baseline and no notice
- **THEN** C15 is marked `Missing` and its TODO has the three steps in order, with the first step asking for the options per language to be researched and chosen with the user

### Requirement: Review covers the merged head item
The checklist SHALL have an item `C16. Review covers the merged head` in section C, after C15 and before D1. Its `What` SHALL be that a review records the commit it covered and nothing merges a later commit without a new review, except commits that touch only OpenSpec change folders and clean merges of the base branch, enforced when an agent marks a PR ready or arms auto-merge, and in CI. It SHALL apply where agents open and merge PRs after a review step, at priority P1.

#### Scenario: Walk order
- **WHEN** the Procedure's instruction to walk every item from A1 to I7 is followed
- **THEN** C16 is visited after C15 and before D1

#### Scenario: IDs unchanged
- **WHEN** the item headings before and after this change are compared
- **THEN** every earlier ID, title and base priority is present and unchanged

### Requirement: Review covers the merged head item: detection
Its `Detect` SHALL check for an agent-side hook that denies ready and merge commands while the review record does not cover the PR head, a CI job doing the same check, and whether the forge requires that job.

#### Scenario: Required job missing
- **WHEN** an audit finds the gate and the CI job, and the forge does not require the job
- **THEN** C16 is marked `Partial` and the TODO is step 3 only

### Requirement: Review covers the merged head item: steps to add
Its `Add` SHALL produce one task with the missing steps out of three: the agent-side gate (the `head-review` proof of the `agent-harness-conductor-guards` skill where that tool is installed, else a hook with the same check); a CI job that runs the check from the base commit; making that job a required status check. It SHALL name no concrete tool.

#### Scenario: Gate present, CI missing
- **WHEN** an audit finds the agent-side gate and no CI job for it
- **THEN** C16 is marked `Partial` and the TODO has steps 2 and 3 only

#### Scenario: Nothing present
- **WHEN** an audit of a repository where agents merge reviewed PRs finds none of the three
- **THEN** C16 is marked `Missing` and its TODO has the three steps in order

### Requirement: Setup offer after the report
The `harness-audit` skill's Procedure SHALL end with a step after the report that offers setup. The step SHALL list the setup targets that cover at least one TODO of the report, each with the IDs of those TODOs and the part of each that the target covers, and SHALL ask the user which to set up. It SHALL hand the picked targets to the skill that sets each one up: `harness-setup` first, in that skill's install order, then `superspec-setup`. The audit itself SHALL install nothing and change no file. A picked target SHALL neither change nor replace the variants a TODO offers. The step SHALL offer nothing before the user has the report.

#### Scenario: A covered TODO
- **WHEN** the report has a TODO for C1 and one for B1
- **THEN** the step offers `verify-gate`, naming C1 and that it runs the repository's verify command from the agent hooks, and Superspec, naming B1 and that it sets up one `openspec/` tree validated at setup, and asks which to set up

#### Scenario: The user picks both
- **WHEN** the user picks `verify-gate` and Superspec
- **THEN** the agent goes on with `harness-setup` for `verify-gate`, its prerequisite `hook-runtime` first, and with `superspec-setup` after it

#### Scenario: The user picks nothing
- **WHEN** the user picks no target
- **THEN** the audit ends with its report and nothing is installed

### Requirement: Setup map
The skill SHALL ship `references/setup-modules.md`, linked from the setup step, with one row per setup target, the skill that sets it up, the checklist item IDs it covers and, per item, the part it covers. The targets SHALL be `hook-runtime`, `verify-gate`, `rule-engine`, `hooked-rules`, `conductor-guards`, `superspec-guards`, `commits`, `instruction-files` and `telemetry`, set up by `harness-setup`, and Superspec, set up by `superspec-setup`. An item SHALL be listed for a target only when that target covers at least one part of the item's `What` or `Add`, and the row SHALL name that part. Only `commits` MAY have no item; the step SHALL say that `harness-setup` also sets it up on request.

#### Scenario: The map is in step with the repository
- **WHEN** the map's unit test runs
- **THEN** every item is listed by its own ID with a named part, every `harness-setup` row but `telemetry` names a tool that `harness-setup` ships, every row's skill exists under `modules/onboarding/skills/`, every item ID exists in `SKILL.md` or `references/state-evaluation-automation.md`, and no row but `commits` is without an item

### Requirement: Gates proven on bad input item
The checklist SHALL have an item `C17. Gates proven on bad input` in section C, after C16 and before D1. Its `What` SHALL be that for every gate it is written down what it compares, whether it blocks and when it looks, and that a test exists in which known-bad input makes it fail. It SHALL apply to any repository whose gates decide whether agent work is accepted, at priority P1. It SHALL name no concrete tool.

#### Scenario: Walk order
- **WHEN** the Procedure's instruction to walk every item from A1 to I7 is followed
- **THEN** C17 is visited after C16 and before D1

#### Scenario: IDs unchanged
- **WHEN** the item headings before and after this change are compared
- **THEN** every earlier ID, title and base priority is present and unchanged

### Requirement: Gates proven on bad input item: detection and steps
Its `Detect` SHALL have the auditor list the gates (agent hooks, the verify command, CI jobs, release checks, commit hooks), fill in the table of `references/gate-inventory.md` and look for each gate's test by reading, without running it. The item SHALL be `Present` when every blocking gate has such a test, `Partial` when some have one and `Missing` when none has. Its `Add` SHALL be one task with the missing tests, first for the gates that block a merge or a release, and a fix for each gate that can pass without looking.

#### Scenario: One gate without a test
- **WHEN** an audit finds three blocking gates and a test with bad input for two of them
- **THEN** C17 is `Partial`, the third gate is listed as unverified and not as passing, and the TODO names its missing test

#### Scenario: The audit stays read-only
- **WHEN** a gate's test is found
- **THEN** the auditor cites its file and name and does not run it

### Requirement: Gate inventory reference
The skill SHALL ship `references/gate-inventory.md`, linked from C17. It SHALL hold the table to fill in, with the columns gate, compares, effect, when, goes red in, and passes without seeing, and one example row. It SHALL list the ways a gate passes without looking: the list it compares against contains the checked artefact or is written by the agent under check; it confirms that a step ran and not what the step found; it selects nothing and exits 0; it falls back to a pass when its input is missing. It SHALL say to judge the path and the end state separately for each rule. It SHALL say what a negative control feeds a gate, with these examples: a weakened test, a specification scenario that was not updated, a skill without a licence, and a run that reaches the right end over a forbidden step.

#### Scenario: A gate that compares with its own output
- **WHEN** an audited report is checked against an allow-list built from the same report
- **THEN** the reference has the auditor flag the gate as one that can pass without looking

#### Scenario: No repository path
- **WHEN** the reference is searched for `modules/` and `scripts/`
- **THEN** no match is found

### Requirement: Wording of a green run
The report SHALL have a section `## Gate inventory`, and the Procedure SHALL say that a green run is reported as "form checked" and never as proof that the result is right. C13 SHALL say that a reviewer judges the meaning also when every gate is green.

#### Scenario: All gates pass
- **WHEN** the audited repository's last run passed every gate
- **THEN** the report says that the form was checked and names the gates that are unverified

### Requirement: Meaning audit is advisory guidance
`references/gate-inventory.md` SHALL describe a meaning audit as a step apart from the gates: a reader with a fresh context compares the result with its sources, has a budget of its own of about 1% of the run it audits, and blocks nothing; a finding is confirmed by a second look before anyone acts on it. The skill SHALL run no such audit by itself.

#### Scenario: A fault of meaning
- **WHEN** a scenario was not updated with the code and every gate is green
- **THEN** the reference names it as a fault for the meaning audit and not for a gate
