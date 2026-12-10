## Why

The instruction-file check exists only in veles-android, as a Python script whose node files, scopes,
notices and caps are constants. This repository, veles-android and line-mcp should each run the same
check from a copied Node tool, with their own cap, node list and `CLAUDE.md` setting, so a broken
`AGENTS.md`, a stray `CLAUDE.md` or a misplaced scoped rule fails CI everywhere. This is the first half
of RFC milestone M3; the onboardings of veles-android and line-mcp install the tool it publishes.

## What Changes

- New shipped tool `instruction-files` (TypeScript source in `src/instruction-files/`, built `.mjs`
  assets) and new skill `agent-harness-instruction-files` with Onboard, Update and Remove sections and
  the untrusted-checkout warning.
- Commands `install`, `update`, `check` as the other tools have them, and `lint`, which runs the
  instruction-file check and prints `error <path>: <message>` lines (plus `warning` lines for the one
  Windows symlink case), exiting 1 on any error.
- The check, driven by the `instruction-files` section of `.agents/harness.json`: legacy paths; the
  root file's required lines and line cap; the required node files' presence, required lines and cap;
  the root node map against the tracked nested files, both ways; the `CLAUDE.md` mode (`none`,
  `import`, `symlink`); optional scoped rules in `.agents/rules/` (names, size caps, restricted
  frontmatter, listing, always-on and moved rules); optional `.claude/` links for rules and skills.
- Ported veles test cases for those groups, plus new cases for what veles lacks (the `import` and
  `symlink` `CLAUDE.md` modes, the settings and config errors), as Node unit tests on in-memory
  snapshots and integration tests on throwaway git repos.
- `lint` emits no harness events; `install` and `update` create the telemetry settings file as the
  other tools do, so the harness event contract does not change.
- The seeded run for the PR: `lint` on a copy of this repository with `AGENTS.md` padded past the cap,
  pasted into the PR description, plus an integration test doing the same. No failing commit is pushed.
- This repository installs the tool with a 60-line `AGENTS.md` cap, no nodes and `CLAUDE.md` as the
  `@AGENTS.md` import, empty `root.lines`, a `legacy` entry for `CLAUDE.local.md`, and no `rules` or
  `links` settings; CI runs `check` and `lint`; the verify command runs `check` and `lint`; the tool is
  registered in `src/build.json`, `harness:update`, `test:tools`, `README.md` and the marketplace.
- No change to other tools' behaviour or config keys, no new dependency, no host hook config.

## Capabilities

### New Capabilities
- `instruction-file-check`: the `lint` command's checks, its config section and settings, its
  finding format and exit codes, and the skill's Onboard, Update and Remove guidance.

### Modified Capabilities
- `harness-tool-install`: one ADDED requirement, "Instruction-file tool published and onboarded":
  the skill is published like the others and this repository installs it, updates it with
  `harness:update`, tests it on Node 24.0.0 and runs its `check` and `lint` in CI and in the verify
  command. Existing requirements that name only the first two skills stay as they are.
- `code-quality-checks`: the verify command's phase-names requirement lists the instruction-file
  `lint` among the `other` phase checks, and "Markdown and skill files" adds that instruction paths
  (`AGENTS.md`, `CLAUDE.md`, `CLAUDE.local.md` at any depth, `.agents/rules/**`, `.claude/**`) also run
  `lint` (`.agents/harness.json` and the tool's folder also run it; see harness-tool-install); other
  Markdown still runs nothing.
- `node-test-suites`: the `test:tools` integration areas include `instruction-files`.

## Impact

- New: `src/instruction-files/`, `skills/agent-harness-instruction-files/`,
  `.agents/harness/instruction-files/`, tests under `src/instruction-files/` and
  `tests/integrations/instruction-files/`, the unit-test helper `tests/support/instruction-snapshot.mts`,
  and `scripts/skill-tests/agent-harness-instruction-files.test.mts`.
- Changed: `src/build.json`, `package.json` (`harness:update`, `test:tools`),
  `.agents/harness.json`, `.agents/harness/lock.json`, `.github/workflows/validate.yml`,
  `scripts/affected.mts`, `scripts/affected.test.mts`, `scripts/verify.mts` (`FULL_CHECKS`,
  `fullUnits()`), `scripts/verify.test.mts`, `scripts/verify-phases.mts` (its `phaseOf` comment) and
  `scripts/verify-phases.test.mts`, `.agents/hooked-rules/repo-harness-tools.md` (skill triggers), `README.md`, `.claude-plugin/marketplace.json`, and every hard-coded tool or
  skill list in tests: `tests/support/assets.mts` (`ASSETS`), `tests/integrations/build/vendored.test.mts`
  (vendored copy parity), `tests/integrations/build/no-tests-shipped.test.mts` (`assetRoots`) and
  `scripts/skills/pages.test.mts`.
- Consumers: veles-android (`/3`) and line-mcp (`/4`) onboard the published tool later.
