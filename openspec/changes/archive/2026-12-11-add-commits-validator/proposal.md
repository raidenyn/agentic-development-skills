## Why

Three repositories check Conventional Commits three ways: this one with `scripts/skills/commit-msg.mts`,
veles-android with `scripts/commitlint.py`, line-mcp with npm commitlint. The accepted RFC
(`openspec/design/archive/2026-11-agent-harness/rfc-split-agent-harness-into-node-skills.md`, M3) makes
it one dependency-free Node validator, shipped as the skill `agent-harness-commits` and copied into each
repository, with settings for what each repository checks differently. This change publishes it and
onboards this repository first; veles and line-mcp onboard in their own tasks.

## What Changes

- New shipped tool `commits` (`src/commits/`, built to `skills/agent-harness-commits/assets/commits/`)
  and the skill `agent-harness-commits` with Onboard, Update and Remove sections and the
  untrusted-checkout warning. Commands: `install`, `update`, `check`, and the validator `lint` with one
  input: `--file PATH` (git hook), `--title TEXT` (a PR title, or title and body as one message) or
  `--range A..B` (CI).
- Settings in the `commits` section of `.agents/harness.json`, each off or at today's value by
  default: `types`, `scope`, `headerMax`, `titleMax`, `squashSuffix`, `breakingNeedsBang`,
  `blankSecondLine`, `pass`, and `conventional` for the twelve config-conventional rules line-mcp relies
  on (ten errors, `body-leading-blank` and `footer-leading-blank` as warnings that print and do not fail);
  `type-enum` checks against `types` and `header-max-length` against the header or title limit.
- With no settings the validator gives the same verdict and message as `check-commit-msg` today for a
  commit message file and a one-line title. A multi-line `--title` text is split into header and body,
  which today's whole-text title check does not do; the PR-title workflow passes only the title.

**Commit hook**
- From: `.githooks/commit-msg` runs `node scripts/skills.mts check-commit-msg "$1"`.
- To: it runs `node "<top level>/.agents/harness/commits/cli.mjs" lint --file "$1"`.
- Reason: the RFC's Commit checks row; one validator in every repository.
- Impact: non-breaking; same verdicts with this repository's `"commits": {}`.

**PR-title workflow**
- From: runs `check-commit-msg --text` from the base commit.
- To: runs the copied validator's `lint --title` from the base commit, falling back to the base's
  `check-commit-msg --text` only when the base has no copied validator (the base of this change's PR).
- Reason: the PR cannot weaken the checker; the first PR has no copy at its base.
- Impact: non-breaking.

**`check-commit-msg`**
- From: its own rule code in `scripts/skills/commit-msg.mts`.
- To: a thin wrapper (`scripts/skills/commit-msg.mts`, `checkCommitMsgCli` only) that loads the copied
  validator lazily, same arguments, output and exit codes for a file and a one-line `--text`; a
  multi-line `--text` is now split into header and body. A missing copy is an error naming
  `pnpm run harness:update`. The rule code moves to the tool; its test cases move unchanged in input and
  expected output, the wrapper's own argument cases stay in `scripts/skills/commit-msg.test.mts`.
- Reason: the in-flight change `publish-skills-releases` names the subcommand; one rule implementation.
- Impact: non-breaking.

- This repository onboards the tool: install, `"commits": {}`, CI runs `check`, the verify command runs
  `check` when the tool's files or `.agents/harness.json` change, and the tool is registered wherever the
  other tools are (`src/build.json`, `package.json` scripts, `validate.yml`, marketplace, `README.md`,
  the hooked rule `repo-harness-tools.md`, test asset paths, the lock).

## Capabilities

### New Capabilities
- `commit-validation`: the `commits` validator: inputs, settings and their defaults, the
  config-conventional rules, output and exit codes, and the skill's onboarding guidance.

### Modified Capabilities
- `harness-tool-install`: the commits tool is published and onboarded in this repository, as the
  instruction-file tool is.
- `repo-script-tooling`: the commit-msg hook calls the copied validator; `check-commit-msg` delegates to
  it and still runs without `node_modules` (the "Fresh clone" scenario's copy now includes
  `.agents/harness/commits/`); a multi-line `--text` is split into header and body.
- `code-quality-checks`: the verify gate's list of runtime module loads gains the wrapper's load of the
  copied validator.
- `node-test-suites`: `test:tools` runs the `commits` integration area.

## Impact

- New: `src/commits/**`, `skills/agent-harness-commits/**`, `.agents/harness/commits/**`,
  `tests/integrations/commits/**`.
- Changed: `tests/integrations/scripts/skills.test.mts` (its fixtures also copy
  `.agents/harness/commits/`, and the real-message tests import `checkCommitMsg` and `gitCommentChar`
  from the tool's source, which keeps today's signatures; the workflow-line test reads the step from
  `pr-title.yml` instead of a hardcoded copy; no assertion changes), `scripts/skills/pages.test.mts`,
  `scripts/affected.test.mts`, `scripts/verify.test.mts`, `tests/integrations/build/*.test.mts`,
  `.githooks/commit-msg`, `.github/workflows/pr-title.yml`, `.github/workflows/validate.yml`,
  `.agents/harness.json`, `.agents/harness/lock.json`, `src/build.json`, `package.json`,
  `.claude-plugin/marketplace.json`, `README.md`, `.agents/hooked-rules/repo-harness-tools.md`,
  `scripts/skills.mts`, `scripts/affected.mts`, `tests/support/assets.mts`; `package.json`'s
  `harness:update` chain and `test:tools` glob. New `scripts/skill-tests/agent-harness-commits.test.mts`.
- Reduced: `scripts/skills/commit-msg.mts` to the wrapper, `scripts/skills/commit-msg.test.mts` to the
  wrapper's cases (rule cases moved to the tool).
- The plan amendment of 2026-11-25 holds: this PR follows the merged M2 work and reruns
  `pnpm run harness:update` and the instruction-files `check` and `lint`.
- No new dependency. Consumed later by the veles-android and line-mcp onboarding tasks (`/3`, `/4`).
