## Why

Skills run with the trust of the agent that loads them. Our checks read frontmatter keys and file size, so a hidden character in a description, a `curl | sh` in a helper script or a script that does more than the skill says would be published unnoticed. A study cited in arXiv 2612.38115 found a vulnerability in 26.1% of 31,132 marketplace skills. We publish skills with bundled scripts to two catalogs and need a gate before a release.

## What Changes

- The `skill-authoring` tool gets a `scan` command. It reads every file of each skill with deterministic rules and prints text, JSON or SARIF. An error makes it exit 1.
- Skills with bundled scripts declare what the scripts do in `metadata.capabilities`; undeclared behaviour is an error. `harness-setup`, `project-conductor` and `skill-authoring` get the field.
- `node scripts/skills.mts scan` builds the skills and scans the built result. CI runs it and keeps the SARIF report; `pnpm run check` runs it.
- A release stops before the tag when the scan fails.
- The `skill-authoring` skill explains the findings and gets a release checklist.

All of it is additive. A skill without `metadata.capabilities` still passes `check` and `validate`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `skill-authoring`: the scan command, its rules, the capabilities field and the skill text that explains them.
- `repo-script-tooling`: the `scan` subcommand and its run in CI.
- `skill-release-pipeline`: the scan is one of the checks that must pass before the tag.

## Impact

- Code: `modules/skill-authoring/src/skill-authoring/`, `scripts/skills.mts`, `scripts/affected.mts`.
- Configuration: `package.json` script `check`, `.releaserc.json`, `.github/workflows/validate.yml`, `.gitignore`.
- Skills: the frontmatter of three skills, the text of `skill-authoring`; `AGENTS.md` and `README.md`.
- Dependencies: none added.
