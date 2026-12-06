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
Its `Add` SHALL produce one implementation task with the steps that are missing, out of three: research and choose the check for each module; enable it as an error with a baseline and confirm the verify command fails on it; create the notice from `references/function-size-rule.md` of the `agent-harness-hooked-rules` skill, with the pointer block regenerated only when the hooked-rule form is chosen.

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
Its `Add` SHALL produce one task with the missing steps out of three: the agent-side gate (the `head-review` proof of the `agent-harness-hooked-rules` skill where that handler is installed, else a hook with the same check); a CI job that runs the check from the base commit; making that job a required status check. It SHALL name no concrete tool.

#### Scenario: Gate present, CI missing
- **WHEN** an audit finds the agent-side gate and no CI job for it
- **THEN** C16 is marked `Partial` and the TODO has steps 2 and 3 only

#### Scenario: Nothing present
- **WHEN** an audit of a repository where agents merge reviewed PRs finds none of the three
- **THEN** C16 is marked `Missing` and its TODO has the three steps in order
