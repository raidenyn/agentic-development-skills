# generic-rule-set Specification

## Purpose

The rules that any repository can use, whatever workflow it follows: what the `hooked-rules` tool ships, what each rule needs, and that the tool holds content only and needs the rule engine to deliver it.

## Requirements

### Requirement: The generic rules
The tool `hooked-rules` SHALL be a plug-in of the rule engine that ships exactly the rules `push-verified`, `search-first` and `harness-read-only`, written in `modules/hooked-rules/rules/`, and offers no stop, no proof and no guard. A shipped rule is a preset a repository opts into by name in the `rule-engine` settings. The `agent-harness-hooked-rules` skill SHALL state what each rule needs: `push-verified` the verify gate, whose proof `verify-pass` it requires, `search-first` a `repo-search` command, `harness-read-only` nothing. The skill SHALL name no rule, stop or guard of another plug-in as its own.

#### Scenario: The set is in the built tool
- **WHEN** the build runs
- **THEN** `dist/skills/harness-setup/assets/hooked-rules/rules/` holds exactly `harness-read-only.md`, `push-verified.md` and `search-first.md`, and the tool has no `handler.mjs`

#### Scenario: An invalid shipped rule
- **WHEN** a file under any module's `rules/` folder has an unknown frontmatter key
- **THEN** the test that parses every module's shipped rules with the engine's own rule reader fails and names the file

### Requirement: Harness read-only rule
`harness-read-only` SHALL protect `.agents/harness/` and be delivered at the skills `agent-harness-hook-runtime`, `agent-harness-verify-gate`, `agent-harness-rule-engine`, `agent-harness-hooked-rules`, `agent-harness-instruction-files`, `agent-harness-commits`, `agent-harness-conductor-guards`, `agent-harness-superspec-guards` and `harness-setup`, each plain and behind its plugin prefix. Its text SHALL say that `.agents/harness/` is an installed release of the tools, that it is never edited by hand, and that it changes only through a tool's `install` or `update` or the repository's own script that pins a release.

#### Scenario: Read-only rule at setup
- **WHEN** an agent loads the skill `harness-setup` in a repository that enables `harness-read-only`
- **THEN** the rule is delivered

#### Scenario: Edit of the installed tools
- **WHEN** a repository enables `harness-read-only` and an agent's edit call names `.agents/harness/lock.json`
- **THEN** the call is denied with the rule's text

#### Scenario: Update of the installed tools
- **WHEN** the same repository's agent runs `node <skill>/assets/hooked-rules/cli.mjs update --repo .` in a shell call
- **THEN** the rule does not deny it

### Requirement: Shipped rules in this repository
This repository SHALL enable every rule its installed plug-ins ship, and SHALL keep no copy of a shipped rule.

#### Scenario: One text per shipped rule
- **WHEN** `.agents/hooked-rules/` is compared with the names of all shipped rules
- **THEN** it holds no `<name>.md` or `repo-<name>.md` for any of them

### Requirement: Refusal while the old settings stand
`install`, `update` and `check` of `hooked-rules` SHALL refuse, changing nothing, while `.agents/harness.json` has a `hooked-rules` section with `rules` or `stops`. The message SHALL say to move them to the section `rule-engine` and name the `harness-setup` skill. An empty `hooked-rules` section SHALL NOT be refused.

#### Scenario: Settings not moved
- **WHEN** the engine is installed, the section `"hooked-rules": {"rules": ["push-verified"]}` is still there, and `hooked-rules` `update` runs
- **THEN** it exits non-zero, names `rule-engine` as the new section, and no file has changed

#### Scenario: Settings moved
- **WHEN** the same names are in `rule-engine` and the old section is gone
- **THEN** `update` passes, and `push-verified` gates a push once the host has loaded the engine (on OpenCode, after a restart)
