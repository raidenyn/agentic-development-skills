## Why

The module check passes only because 24 crossings and 35 misplaced parts sit on recorded lists. The rules
framework carries code of the conductor and of the Superspec guards, so neither can be installed, changed
or left out alone. The planning skills hold instructions for the conductor, and the conductor's texts name
the planning skills, so neither works without the other. The restructure left both cuts to this change,
issue #208. After it, a repository installs the guards it uses, planning and execution meet at one written
contract, and both lists are empty: from then on every crossing is an error, not a debt.

## What Changes

**Rule engine**
- From: `hooked-rules` is the framework, its generic rules, and the stops, proof and guards of `execution`
  and `superspec-guards`, in one installed tool.
- To: a new module and tool `rule-engine` delivers rules, runs gates and turn-end stops, and offers an
  extension point. An installed tool can be a plug-in that ships rules and, optionally, stops, proofs and a
  tool-call guard. `hooked-rules` ships only the generic rules.
- Reason: a module that is used names no module that uses it, and the rules belong to their owners.
- Impact: **breaking** for repositories that installed `hooked-rules`: they install `rule-engine` and the
  plug-ins they use, and move their settings from the `hooked-rules` section to `rule-engine`. Until the
  engine is installed, the new `hooked-rules` refuses to update, so an update of all tools together (this
  repository's pin) fails and changes nothing. The migration is documented; no repository is migrated here,
  this one included.

**Guards of the conductor and of Superspec**
- From: built into `hooked-rules`.
- To: two small tools, `conductor-guards` (module `execution`) and `superspec-guards` (module of that name),
  shipped by `harness-setup`. Each refuses to install without the engine. `commits` ships its own rule and
  still installs alone.
- Impact: **breaking** as above. What each guard does, and when, stays the same.
- The `head-review` command moves to `conductor-guards`. **Breaking** for every repository that saved the
  documented head-review workflow: its copy looks for the check under `hooked-rules`, does not find it after
  the migration, and passes without checking. This repository's workflow and the documented one accept both
  places, and the migration updates the copied workflow before the tools.

**Planning and execution**
- From: the conductor's instructions, `task-run` and the three planning skills name each other.
- To: both sides follow the board task contract in `contracts/board-tasks/`. A planning, plan or outline
  item names the skill that runs it, on the second line of its body, and the conductor starts that skill.
  The planning skills have an `Unattended mode` section that any runner can invoke; `task-run` holds only
  the protocol.
- Reason: the owner wants each to work without the other.
- Impact: **breaking** for items that are already published: the conductor holds an item without that line
  and tells the owner in the board thread which line to add. Ordinary tasks are not affected.

**Policy and guides**
- The rows of the decision policy that apply only in a conductor run move from the `superspec-setup`
  template to a reference of `project-conductor`, which adds them to a repository when its board is set up.
- Three day-to-day skills document the new tools. The telemetry guide no longer names the verify gate's
  skill.

**Module lists**
- `modules/crossings.json` and every manifest's `misplaced` are empty.

## Capabilities

### New Capabilities
- `rule-plugin-contract`: what a plug-in of the rule engine is, how the engine finds and calls it, how its
  session data is kept, and how plug-in tools install and check themselves.
- `generic-rule-set`: the rules the `hooked-rules` tool ships and what each one needs.
- `board-task-contract`: the lines, fields and records that `planning` and `execution` share, and the
  unattended mode a skill offers to a runner.
- `unattended-breakdown-runs`: how the planning skills run a planning, plan or outline item without a
  person at the keyboard.

Owners, in this order: `rule-engine`, `hooked-rules`, the repo group (`modules/repo.json`, since the contract
belongs to neither side) and `planning`.

### Modified Capabilities
- `hooked-rules-delivery`: owned by `rule-engine`; tool name, settings section, state folder, shipped rules
  from plug-ins and proofs from plug-ins. The requirements about the conductor and the head review leave it.
- `openspec-stop-reminder`: predicates come from plug-ins; the finalize stop is one; the settings section,
  the session folder and the rule `superspec-finalize`.
- `conductor-phase-stop`: owned by the `conductor-guards` plug-in; gains the conductor rule's text and the
  foreground check.
- `head-review-coverage`: the command and the workflow name `conductor-guards`; gains the proof, the reading
  of the pull request from the command, and the rule.
- `writable-child-guard`: the guard is the `superspec-guards` plug-in's; its texts name that tool.
- `commit-validation`: the `commits` tool ships the rule `commit-types`.
- `conductor-rules`: item runs start the skill the item names, and an item that names none is held; the
  planning, close and outline instructions name no skill and no step of one.
- `conductor-workflow`: the look before a claim reads the skill the item names and hands it to the first
  instruction, and refuses an item run without one.
- `conductor-tick`: an item held for the missing line is reported and the board thread is told; a restart of
  such an item refuses.
- `task-run-thread`: item runs keep only the protocol; what a breakdown, a close or an outline run does
  leaves it.
- `board-onboarding`: adds the conductor rows to the repository's decision policy.
- `superspec-onboarding`: the policy template no longer holds the conductor rows, and the reminder names the
  new tool.
- `superspec-migration`: names the new tool and settings section.
- `unattended-run-setup`: this repository's policy takes its conductor rows from their new home.
- `module-structure`: twelve modules, the new assignment, and empty `misplaced` lists.
- `module-boundary-checks`: the list of known crossings is empty; examples follow the new modules.
- `harness-source-build`: a module's rules are built into its own plug-in tool.
- `harness-setup-skill`: the new tools, their references, the install order and the migration.
- `harness-release-pin`: updates `rule-engine` right after `hook-runtime`; the pin fails while an installed
  plug-in that needs the engine (`hooked-rules`, `conductor-guards`, `superspec-guards`) has none.
- `harness-tool-install`: a tool may have no settings section, and the `check` of those three tools also
  fails when the engine is missing or too old. `commits` installs, updates and passes `check` without it.
- `harness-audit-checklist`: names the tools that now hold each check.
- `code-quality-checks`: the verify gate's file mapping and the lint paths follow the moved files.
- `node-test-suites`: the test globs and the rule files the pattern checks read.
- `agent-hook-runtime`: an example names the new handler.
- `skill-distribution-catalogs`: the group `harness-daily` holds every `agent-harness-*` skill, the three new ones included.
- `harness-event-contract`: a scenario names the new handler; the event contract itself does not change.

## Impact

- **Source:** `modules/rule-engine/` (new), `modules/hooked-rules/`, `modules/execution/src/conductor-guards/`
  (new), `modules/superspec-guards/src/superspec-guards/` (new), `modules/commits/`, and the conductor's
  item-run start in `modules/execution/src/conductor/`.
- **Contract:** `contracts/board-tasks/` (new). The harness event contract does not change.
- **Skills:** `task-run`, `project-conductor`, `rfc-breakdown`, `milestone-breakdown`, `task-publishing`,
  `harness-setup`, `harness-audit`, `superspec-setup`, `agent-harness-hooked-rules`,
  `agent-harness-telemetry`; new `agent-harness-rule-engine`, `agent-harness-conductor-guards`,
  `agent-harness-superspec-guards`.
- **Repository scripts:** the build, the pin, the verify file mapping, the module map, the head-review
  workflow.
- **Dependencies:** none added.
- **Follow-up, not in this change:** migrating this repository and others to the released tools.
