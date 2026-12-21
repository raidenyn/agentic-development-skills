## Why

The repository has grown to 14 skills, six tools and 34 specs in flat folders, and nothing says which
of them belong together or what one part may use of another. Parts reach into each other freely: the
hooked-rules framework carries conductor and Superspec code, the execution skills call the planning
skills by name, and telemetry code sits among the shared install code. The owner cannot analyze or verify
the structure, and an agent has no way to see where a new file belongs. Named modules with declared
dependencies, checked on every run, make the structure visible and keep it from eroding.

## What Changes

- **Module folders.** Every skill and tool, with its tests, moves into one of ten modules under
  `modules/<name>/`: `hook-runtime`, `telemetry`, `verify-gate`, `hooked-rules`,
  `commits`, `instruction-files`, `superspec-guards`, `planning`, `execution` and `onboarding`.
  Nothing a shipped tool or skill does changes, and no skill is renamed. The repository's own
  machinery (`scripts/`, shared test helpers, tests that span modules, `contracts/`, `openspec/`)
  stays at the top level as the repo group.
- **Module manifest.** Each module has a `module.json` that names its layer, the modules it uses,
  what it offers to others and the specs it owns, and a short `AGENTS.md` that states its scope.
- **Public entry.** Code another module may import sits in the module's `api/` folder; the rest is
  private.
- **Boundary check.** A new check in `pnpm run check` and in the verify command fails on a file
  under `modules/` that belongs to no module, a spec that neither a module nor the repo group
  claims, an import or a skill-name mention that crosses into a module not declared as used, an
  import past another module's `api/`, a link out of a skill folder, and a cycle in the declared
  uses. A link between skills keeps the form that resolves in the published catalogs.
- **Misplaced parts.** What sits in one module but belongs to another, and cannot be found as an
  import or a name (the conductor and Superspec code inside hooked rules, the "In a conductor run"
  sections of the planning skills), is listed in the manifest and checked to still be there.
- **Known crossings.** Today's crossings are recorded in one checked-in list. The check accepts a
  listed crossing, fails on a new one, and fails on a listed one that no longer exists. It also
  compares the list with the one on the base branch and fails on an added entry, so the list only
  shrinks.
- **Module map.** A generated page lists every module with its scope, uses, offers, skills, tools and
  specs.
- **Feature inventory by module.** `docs/features.md` is regrouped so that every feature it lists
  sits under the module that owns it, or under the repo group.
- **Repo tooling follows the move.** The build, the skill validator and scaffolder, the Pages
  catalog builder, the affected-test selection, lint and type-check settings and the marketplace
  entries read the new paths.

**Skill and tool locations**
- From: `skills/<name>/`, `src/<tool>/`, `src/shared/`, `tests/integrations/<tool>/`, and the
  helpers in `tests/support/` that one module alone uses
- To: `modules/<module>/skills/<name>/`, `modules/<module>/src/`, `modules/<module>/api/`,
  `modules/<module>/tests/`
- Reason: one folder per module, so that an agent and a path-based check see the same boundary.
- Impact: not breaking. A git-based marketplace reads `.claude-plugin/marketplace.json`, which
  changes in the same commit; the Pages marketplace, the OpenCode catalog and `npx skills add` keep
  working; a manual copy takes the folder from its new place. Repositories that already have the
  tools installed are not affected. The commit type is `refactor:`.

Not in this change: removing the known crossings. Each is a later change (plug-in stop checks in
hooked rules, the planning and execution contract, the telemetry API, the assembled onboarding
skill), followed by the migration of installed repositories.

## Capabilities

### New Capabilities

- `module-structure`: the module folders, the manifest and its fields, the public entry, the nested
  `AGENTS.md`, the assignment of every skill, tool and spec to a module or to the repo group, and the
  generated module map.
- `module-boundary-checks`: the boundary check, what it fails on, the list of known crossings and its
  shrink-only rule, and where the check runs.

### Modified Capabilities

Each of these has requirements that name a path this change moves; the requirement keeps its meaning
and names the new place. Three change more than a path: `harness-source-build`,
`repo-script-tooling` and `code-quality-checks`.

- `harness-source-build`: where tool source is read from and where the built assets are written;
  the per-tool list of copied files moves from `src/build.json` into the manifests, and a listed
  file must come from the tool's own module or from one it uses, directly or through a used module.
- `harness-tool-install`: where each published skill holds its tool assets.
- `skill-distribution-catalogs`: where the catalog builder finds skills.
- `repo-script-tooling`: the skill paths in the validator's messages, and the scaffolder, whose
  `new` command gains the module as an argument.
- `code-quality-checks`: the paths lint, format and the type check cover, the new check in the
  check list, and the verify selection, which runs the new check when a module file, the
  module map or a spec file changes.
- `node-test-suites`: where unit tests, integration tests and test support files live.
- `harness-event-contract`: the paths of the contract tests the guard and the test selection name.
- `hooked-rules-delivery`, `head-review-coverage`: the path of the hooked-rules skill file.
- `task-run-thread`, `conductor-workflow`, `board-onboarding`: the paths of the `task-run` and
  `project-conductor` skill files and templates.
- `telemetry-guidance`: the path of the telemetry skill.
- `unattended-run-setup`, `superspec-ship-proof`, `superspec-migration-proof`: the path of the
  `superspec-setup` skill files.

## Impact

- **Moved:** `skills/`, `src/`, `scripts/skill-tests/`, the per-tool and per-skill folders of
  `tests/integrations/`, and the one-module helpers of `tests/support/`.
- **Removed:** `src/build.json`; the manifests' tool entries replace it.
- **Changed:** `scripts/build.mts`, `scripts/affected.mts`, `scripts/verify.mts`,
  `scripts/unit-tests.mts`, `scripts/skills.mts`, `scripts/skills/{validate,new,pages}.mts`,
  `.claude-plugin/marketplace.json`, `biome.json`, `tsconfig.json`, `.sembleignore`, `package.json`
  scripts, `README.md`, `docs/features.md`, root `AGENTS.md`, `.github/workflows/validate.yml` and other workflows that
  name paths, and `.agents/hooked-rules/` rules that name paths.
- **Harness event contract guard:** `scripts/harness-contract.mts` fingerprints three test files by
  path, and they move. Its file list and `contracts/harness-events/acknowledged.json` change with one
  acknowledgement; no event, attribute or example changes.
- **Added:** `modules/<name>/module.json` and `AGENTS.md`, the boundary check script and its tests,
  the list of known crossings, the generated module map.
- **Dependencies:** none added. The check is a repo script; the path layout leaves room for Semgrep
  or a similar tool later.
- **Releases:** skill names do not change. Each built asset's generated header names its source
  path, and a few source comments name moved paths, so the five tools with a `tool.json` get one
  version bump; the built `.mjs` files change in header and comment lines only, and each copied
  `tool.json` in its version only.
- **Installed repositories:** untouched. Their migration follows the later changes.
