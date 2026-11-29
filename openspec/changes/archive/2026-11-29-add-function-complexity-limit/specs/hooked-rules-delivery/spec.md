## ADDED Requirements

### Requirement: Function-size rule in this repository
This repository SHALL have a rule file `.agents/hooked-rules/repo-function-size.md` that is delivered at the `openspec-apply-change` skill. Its `pointer` SHALL state the instruction, not only the topic: that functions have lint-enforced complexity and length limits, to write small single-purpose functions, and never to suppress or raise a limit. Its body SHALL name the linter config for each linted path, tell the agent to write small functions from the start, forbid suppressing a check or raising a limit, say that a file with its own higher limit is legacy code whose limit is lowered when the file is simplified, and say not to split a file only to shorten it. The body SHALL NOT state a numeric limit.

#### Scenario: Delivered at apply
- **WHEN** an agent in this repository runs the `openspec-apply-change` skill in a context where the rule was not delivered
- **THEN** the rule's body is delivered, on Claude Code and on OpenCode

#### Scenario: Pointer in AGENTS.md
- **WHEN** `node .agents/harness/hooked-rules/cli.mjs pointers --check` runs
- **THEN** it exits 0, and the `## Hook-delivered rules` block in `AGENTS.md` has a line for `repo-function-size.md` that says to write small single-purpose functions and never to suppress or raise a limit

#### Scenario: No number to drift
- **WHEN** the body of `repo-function-size.md` is searched for digits
- **THEN** none is found

### Requirement: Function-size rule template
The `agent-harness-hooked-rules` skill SHALL ship `references/function-size-rule.md`, linked from its `SKILL.md`. The file SHALL give a generic part that is copied unchanged into every repository, and SHALL mark the repo part that a repository fills in. It SHALL give two forms and say how to choose: a hooked-rule form, one rule for the repository delivered at `openspec-apply-change` whose repo part is a table of path and linter config; and a path-scoped form, one rule per module scoped to that module's source files whose repo part is one line naming that module's linter config, for a repository that already delivers path-scoped rules on every host it uses. It SHALL say that the limit must already fail the repository's verify command before the rule is added, that both the plain and the plugin-namespaced skill name are listed when the OpenSpec skills come from a plugin, and that the hooked-rule form needs the pointer block regenerated and checked. It SHALL NOT state a numeric limit or name a concrete linter.

#### Scenario: Hooked-rule form is a valid rule
- **WHEN** the hooked-rule form is copied to `.agents/hooked-rules/` with one table row filled in
- **THEN** `node .agents/harness/hooked-rules/cli.mjs check` reports no invalid rule

#### Scenario: Same generic part in both forms
- **WHEN** the three behaviour bullets of the hooked-rule form and of the path-scoped form are compared
- **THEN** they are identical, and they are the bullets of this repository's `repo-function-size.md`

#### Scenario: Linked from the skill
- **WHEN** `skills/agent-harness-hooked-rules/SKILL.md` is searched for `references/function-size-rule.md`
- **THEN** a link to it is found
