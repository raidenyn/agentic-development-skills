# harness-setup-skill Specification

## Purpose

Give a repository's harness one place to be set up, updated and removed: the `harness-setup` skill holds a
reference per harness module, ships the harness tools' assets, states the install order and the rules
every tool's install and update share. The `agent-harness-*` skills keep only the text an agent needs while
it works with an installed tool, and a harness tool that finds the runtime missing or too old names this
skill for the fix.

## Requirements

### Requirement: One skill sets up the harness modules
The repository SHALL publish the skill `harness-setup` in `modules/onboarding/skills/harness-setup/`, with one marketplace entry and one README Skills row. Its `description` SHALL start with "Use when" and name onboarding, updating and removing the harness tools `hook-runtime`, `verify-gate`, `rule-engine`, `hooked-rules`, `conductor-guards`, `superspec-guards`, `commits`, `instruction-files` and telemetry. It SHALL ship the tools `hook-runtime`, `verify-gate`, `rule-engine`, `hooked-rules`, `conductor-guards`, `superspec-guards`, `commits` and `instruction-files` under `assets/<tool>/`.

#### Scenario: Validation passes
- **WHEN** `node scripts/skills.mts validate` and `claude plugin validate .` run
- **THEN** both pass and `harness-setup` appears once in the marketplace and once in the README Skills table

#### Scenario: The tools are in the built skill
- **WHEN** the build runs
- **THEN** `dist/skills/harness-setup/assets/` holds exactly the folders `commits`, `conductor-guards`, `hook-runtime`, `hooked-rules`, `instruction-files`, `rule-engine`, `superspec-guards` and `verify-gate`

### Requirement: Setup references per module
`harness-setup` SHALL hold `references/<tool>.md` for each of the eight tools and `references/telemetry.md`, each linked from `SKILL.md`. The references of the tools SHALL each have Onboard, Update and Remove sections; `references/telemetry.md` SHALL have an Onboard section only. A command that runs a tool from the skill SHALL name it by its path inside the installed skill folder, `<skill>/assets/<tool>/cli.mjs`. Each reference of a tool SHALL name, in words, the day-to-day skill that documents it. No file of `harness-setup` SHALL link into another skill's folder.

#### Scenario: Sections present
- **WHEN** the skill's unit test reads the references
- **THEN** the eight tool references have the three sections, `references/telemetry.md` has Onboard and neither Update nor Remove, and `SKILL.md` links all nine and `references/migrate-hooked-rules.md`

#### Scenario: No setup step is lost
- **WHEN** an install, update, remove, CI or git-hook step of an `agent-harness-*` skill before this change is looked up
- **THEN** it is in `harness-setup`, except the notes for contributors to this repository, which `AGENTS.md` and the repository's hooked rules hold

### Requirement: Install order and shared rules
`SKILL.md` SHALL give the install order: `hook-runtime` first when any of `verify-gate`, `rule-engine` or telemetry is wanted; `rule-engine` before `hooked-rules`, `conductor-guards` and `superspec-guards`, each of which refuses without it; then the other picked tools; telemetry after `hook-runtime`. It SHALL say that `commits` and `instruction-files` need no other tool, and that delivering the rule of `commits` needs `rule-engine`. It SHALL state once what every tool's `install` and `update` share: an unchanged copy is replaced, an edited, missing or extra file is refused with the way to restore it, and `install` refuses another installed version and points to `update`. It SHALL carry the untrusted-checkout warning.

#### Scenario: Only the commits checker
- **WHEN** a user asks to set up only the commits checker
- **THEN** the skill installs `commits` and neither `hook-runtime` nor `rule-engine`

#### Scenario: Hooked rules in a fresh repository
- **WHEN** a user asks for the shipped generic rules in a repository without the hook runtime
- **THEN** the skill has the agent install `hook-runtime`, then `rule-engine`, then `hooked-rules`

#### Scenario: Superspec guards in a fresh repository
- **WHEN** a user asks for the Superspec guards in a repository that has only `hook-runtime`
- **THEN** the skill has the agent install `rule-engine`, then `superspec-guards`

### Requirement: Day-to-day skills hold no setup
The nine `agent-harness-*` skills SHALL keep their names and SHALL have no Onboard, Update or Remove section, no built `assets/`, and no installing, updating, removing or git-hook and CI wiring trigger in their `SKILL.md` and marketplace descriptions. Each SHALL keep its settings reference, its `check` and `lint` commands with what makes them fail, the explanation of its notices and output, telemetry's Host wiring, and the untrusted-checkout warning in the eight skills that document a tool; `agent-harness-rule-engine` SHALL also keep how a shipped rule is enabled, and `agent-harness-conductor-guards` the head-review workflow. None SHALL name `harness-setup`; where a reader needs to know, the text SHALL say that setup and updates come from the onboarding module.

#### Scenario: Setup sections are gone
- **WHEN** the unit test reads the nine `SKILL.md` files
- **THEN** none has a heading that starts with Onboard, Update or Remove, and none contains `harness-setup`

#### Scenario: What an agent meets at work stays
- **WHEN** the `SKILL.md` files of the eight skills that document a tool are read
- **THEN** each names `node .agents/harness/<tool>/cli.mjs check` and what makes it fail, `agent-harness-hook-runtime` explains the `hook ... failed` and `was not loaded` notices, and `agent-harness-rule-engine` holds the paragraph on a handler failure

#### Scenario: The assembled crossings are gone
- **WHEN** `node scripts/modules.mts check` runs on the merged tree
- **THEN** it passes and `modules/crossings.json` holds no entry with `removedBy` `assembled onboarding skill`

#### Scenario: Settings stay reachable
- **WHEN** an agent changes the commits settings in a repository without `harness-setup` installed
- **THEN** `agent-harness-commits` gives it the settings table and the `check` command

### Requirement: Tool messages name the setup skill
When a harness tool's `install` or `update` refuses because `hook-runtime` is missing or too old, its message SHALL name `hook-runtime`, the needed version when it is too old, and the `harness-setup` skill that installs and updates it. The same holds for `rule-engine`, when the `install`, `update` or `check` of a plug-in that needs it refuses.

#### Scenario: Runtime too old for hooked rules
- **WHEN** `rule-engine` `install` runs in a repository whose lock has a `hook-runtime` older than the needed version
- **THEN** it exits non-zero, names `hook-runtime` with the needed version and `harness-setup`, and changes nothing

#### Scenario: Engine missing for a plug-in
- **WHEN** `hooked-rules` `update` runs in a repository without `rule-engine`
- **THEN** it exits non-zero, names `rule-engine` and `harness-setup`, and changes nothing

### Requirement: Migration from the single tool
`harness-setup` SHALL ship `references/migrate-hooked-rules.md`, linked from `SKILL.md` and from `references/hooked-rules.md`, for a repository with `hooked-rules` 0.18 or older. It SHALL give these steps in this order: update a copied head-review workflow to the documented one and merge that first; update `hook-runtime` when it is older than the engine needs and install `rule-engine`; move `rules` and `stops` to the `rule-engine` section and remove the old section; update `hooked-rules`, install `conductor-guards` where the conductor runs or the head-review rule or workflow is used, install `superspec-guards` with or without Superspec, because it holds the writable-child guard, and install or update `commits` where the rule `commit-types` is enabled; regenerate the pointer block with the engine, change the CI and verify paths and run each tool's `check`; restart OpenCode where it is used, then start a new agent session on each host. It SHALL say that between the steps a rule can be shown twice, and that rolling back is reverting the migration's commit.

#### Scenario: A repository with every guard
- **WHEN** the steps are run on a fixture repository with `hooked-rules` 0.17.0, all shipped rules and both stops enabled
- **THEN** the `check` of every tool and `pointers --check` pass, and every rule and both stops of before are enabled

#### Scenario: A repository without Superspec
- **WHEN** the steps are run on a fixture repository that uses no Superspec, and two writable children are then started in one session
- **THEN** `superspec-guards` is installed and the second start is denied

#### Scenario: Commit rule without the commits tool
- **WHEN** the steps are run on a fixture repository that enables `commit-types` and has no `commits` tool
- **THEN** `commits` is installed, the engine's `check` passes, and `commit-types` still gates a commit

#### Scenario: A step is skipped
- **WHEN** `hooked-rules` is updated before `rule-engine` is installed or before the settings are moved
- **THEN** the update refuses and no file has changed

### Requirement: Tiered verification onboarding
The verify-gate setup reference SHALL teach opt-in `gates`, the executable `./verify` wrapper forwarding arguments and status to `node .agents/harness/verify-gate/cli.mjs run`, explicit fast checks at logical steps, cumulative task-end before draft or regular PR creation, and preservation of existing single-command installs. It SHALL guide agents to measure cold, incremental and unchanged runs against 5–10 second and 2–3 minute budgets and keep exhaustive checks in CI.

#### Scenario: Existing verify path
- **WHEN** a repository already has a `verify` path
- **THEN** preserve it, reuse it only if it forwards both levels and exit status correctly, otherwise document the installed Node CLI in agent instructions

#### Scenario: Related tests
- **WHEN** onboarding a test suite
- **THEN** instructions prefer native related-test selection or a repository-owned reverse graph seeded by pending paths, rerun shared tests for new inputs, and broaden for missing or unreadable lists, unknown dependencies, deletions and shared settings

#### Scenario: Pre-PR enforcement
- **WHEN** configuring PR creation
- **THEN** instructions require the local task-end proof on supported commands, explicit checks for uncovered API paths, explicit push and confirmation of source SHA and target including forks

#### Scenario: Tiered repository with hooked rules
- **WHEN** the setup example is installed
- **THEN** the repo-local rule denies direct `gh pr create` including drafts after fast-only verification and allows it after clean task-end; legacy installs receive no rule

#### Scenario: Slow broad checks
- **WHEN** measuring a reset with the pending variable absent
- **THEN** document task-end recovery, a shell timeout above its budget plus cleanup, and moving expensive checks out of the fast level

### Requirement: Guarded test files onboarding
The verify-gate setup reference SHALL tell how to choose `verify-gate.testFiles`: compare the built-in globs with where the repository keeps its tests and test configs, set a list when they do not fit, and add the files behind a verify command that goes through a wrapper, a nested package or another task runner. Its Update section SHALL say that an update turns the guard on and that an empty list turns it off.

#### Scenario: Onboarding a repository with its own test layout
- **WHEN** an agent sets up the gate in a repository that keeps its tests outside the built-in globs
- **THEN** the reference has it set `testFiles` to the repository's test locations

#### Scenario: Updating an existing install
- **WHEN** an agent updates the gate from a version without the guard
- **THEN** the reference tells it that a pass after a rewritten test no longer counts until it is accepted, and names the opt-out
