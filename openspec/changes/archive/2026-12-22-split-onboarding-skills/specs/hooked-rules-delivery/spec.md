## MODIFIED Requirements

### Requirement: The shipped rule set
The tool SHALL ship these rules, each written in the named module's `rules/` folder: `commit-types` (`commits`), `push-verified`, `search-first` and `harness-read-only` (`hooked-rules`), `superspec-finalize` (`superspec-guards`), `conductor-run` and `head-review-ready` (`execution`). A shipped rule is a preset a repository opts into by name, and the skill SHALL state what each one needs: `commit-types` the `commits` tool, `push-verified` the verify gate, `search-first` a `repo-search` command, `superspec-finalize` Superspec and the stop predicate `superspec-finalize-pending`, `conductor-run` the project conductor and the stop predicate `conductor-phase-open`, `head-review-ready` the `head-review` proof. This repository SHALL enable all of them except `harness-read-only`, which its own `repo-harness-tools.md` covers, so the requirements here that describe them hold for every repository that enables them. `commit-types` SHALL have a body that gives the Conventional Commits form and the types the `commits` tool allows by default, without this repository's release rules or title length. `harness-read-only` SHALL be delivered at the skills `agent-harness-hook-runtime`, `agent-harness-verify-gate`, `agent-harness-hooked-rules`, `agent-harness-instruction-files`, `agent-harness-commits` and `harness-setup`, and its text SHALL say that `.agents/harness/` is an installed release of the tools, that it is never edited by hand, and that it changes only through a tool's `install` or `update`. A test SHALL parse every shipped rule with the tool's own rule reader and fail on an invalid one.

#### Scenario: The set is in the built tool
- **WHEN** the build runs
- **THEN** `dist/skills/harness-setup/assets/hooked-rules/rules/` holds exactly `commit-types.md`, `conductor-run.md`, `harness-read-only.md`, `head-review-ready.md`, `push-verified.md`, `search-first.md` and `superspec-finalize.md`

#### Scenario: Read-only rule at setup
- **WHEN** an agent loads the skill `harness-setup` in a repository that enables `harness-read-only`
- **THEN** the rule is delivered

#### Scenario: A rule without this repository's policy
- **WHEN** `modules/commits/rules/commit-types.md` is read
- **THEN** its body names neither a version bump nor a title length

#### Scenario: One text per shipped rule
- **WHEN** `.agents/hooked-rules/` is compared with the shipped rule names
- **THEN** it holds no `<name>.md` or `repo-<name>.md` for any of them

#### Scenario: An invalid shipped rule
- **WHEN** a file under a module's `rules/` folder has an unknown frontmatter key
- **THEN** the test that parses the shipped rules fails and names the file
