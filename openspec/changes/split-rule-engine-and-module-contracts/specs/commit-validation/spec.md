## ADDED Requirements

### Requirement: Commit rule for agents
The tool `commits` SHALL ship the rule `commit-types` as `rules/commit-types.md`, written in `modules/commits/rules/`, so the tool is also a plug-in of the rule engine that offers no stop, proof or guard. Its body SHALL give the Conventional Commits form and the types the tool allows by default, without this repository's release rules or title length. `install`, `update` and `check` SHALL work in a repository without the rule engine, where the rule is not delivered, and SHALL say nothing about the engine. The `agent-harness-commits` skill SHALL say that delivering the rule needs the rule engine and its name in the `rule-engine` settings.

#### Scenario: Without the engine
- **WHEN** `commits` is installed in a repository with neither the hook runtime nor the rule engine
- **THEN** `install` and `check` pass and no message names a missing tool

#### Scenario: With the engine
- **WHEN** the engine is installed, its settings list `commit-types`, and the agent runs its first `git commit` of a session
- **THEN** the command is denied once with the rule's text

#### Scenario: A rule without this repository's policy
- **WHEN** `modules/commits/rules/commit-types.md` is read
- **THEN** its body names neither a version bump nor a title length

## MODIFIED Requirements

### Requirement: Commits tool commands and skill
The skill `harness-setup` SHALL ship the tool under `assets/commits/` with `tool.json` `{"name": "commits", "version": "<x.y.z>", "handler": false, "plugin": 1}`. `install` and `update`, run from the skill folder, SHALL copy the tool into `.agents/harness/commits/`, record it in the lock, add `"commits": {}` when the section is missing, refuse before writing anything when the existing section is invalid, and need no other tool. `check`, run from the copied folder, SHALL report drifted copies against the lock, a missing section (`no "commits" section; run install`) and every section problem, and exit 1 on any. The tool SHALL write no git or host hook config. The `SKILL.md` of `agent-harness-commits` SHALL have a Config section with the settings table, a Check section and the untrusted-checkout warning, and no Onboard, Update or Remove section. `harness-setup`'s `references/commits.md` SHALL have the Onboard, Update and Remove sections; its Onboard SHALL show the git hook line, the PR-title workflow that runs the copied validator from the base commit with a fallback to the repository's previous checker when the base has no copy, the CI range command and starting sections for veles's and line-mcp's rules; the veles section SHALL name the differences from veles's `--message` mode (pass patterns, comment removal and the empty message in `--file` mode) so its onboarding decides them.

#### Scenario: Setup and settings are apart
- **WHEN** `agent-harness-commits`'s `SKILL.md` and `harness-setup`'s `references/commits.md` are read
- **THEN** the first has the Config and Check sections and none of Onboard, Update and Remove, and the second has those three and names the first for the settings

#### Scenario: Install adds the section
- **WHEN** `install` runs in a git repository whose `.agents/harness.json` has no `commits` section
- **THEN** the tool is copied, the lock lists it and the section `"commits": {}` is added

#### Scenario: Tampered check
- **WHEN** a copied file under `.agents/harness/commits/` is edited and `check` runs
- **THEN** it names the file and exits 1
