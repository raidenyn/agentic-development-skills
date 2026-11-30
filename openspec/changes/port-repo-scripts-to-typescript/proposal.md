## Why

The repo scripts use two languages: `skills.py`, `pages_release.py` and their tests are Python, and
the rest of `scripts/` is strict TypeScript. Every machine and CI job therefore needs Python 3.15 and
PyYAML as well as Node and pnpm, `verify.mts` carries Python-only checks, and the type, lint and
complexity gates skip a third of the scripts. Moving the Python scripts to TypeScript leaves one
toolchain and puts all of the scripts under the same gates.

## What Changes

**Skill tooling CLI**
- From: `python3 scripts/skills.py <validate|new|build-pages|check-commit-msg|install-hooks>`, with
  PyYAML from `requirements-dev.txt`
- To: `node scripts/skills.mts <same subcommands>`, with the same flags, messages and exit codes. The
  frontmatter reader uses the `yaml` package (exact pin, YAML 1.1 mode) through a lazy import, so
  `check-commit-msg` and `install-hooks` still run without `node_modules`
- Reason: one language for the repo scripts
- Impact: contributors switch commands. They do not need to run `install-hooks` again, because the
  committed hook changes in place. Option abbreviations (`--te`) are no longer accepted

**Pages release picker**
- From: `python3 scripts/pages_release.py`
- To: `node scripts/pages-release.mts`, with the same selection rules and `$GITHUB_OUTPUT` lines

**Tests**
- From: `python3 -m unittest discover -s scripts -p 'test_*.py'`
- To: `scripts/*.test.mts` in the unit suite, plus `tests/integrations/scripts/*.test.mts` for the cases
  that run git, a spawned `node` or `npx`

**Callers and toolchain**
- `.githooks/commit-msg`, `validate.yml`, `pr-title.yml`, `release.yml`, `.releaserc.json`,
  `scripts/affected.mts`, `scripts/verify.mts`, `AGENTS.md` and `README.md` call the Node scripts. The Pages job sets up pnpm and
  installs dependencies before `build-pages`
- `requirements-dev.txt`, every `setup-python` step, the PyYAML probe, the Python test selection and the `py_compile` edit check
  are removed

## Capabilities

### New Capabilities
- `repo-script-tooling`: the `skills.mts` and `pages-release.mts` command contract, the commit tools
  without dependencies, and the commit-msg hook

### Modified Capabilities
- `board-onboarding`: the validator scenario names the Node commands and the Node tests
- `conductor-wake`: the same
- `task-run-thread`: the skill is created with `node scripts/skills.mts new`, and the validator scenario
  names the Node commands
- `harness-tool-install`: the catalog scenario names `scripts/skills.mts build-pages`
- `code-quality-checks`: the verify requirements name the Node validate command and lose the Python
  test selection; "Repo scripts are TypeScript run directly" also covers the hook and
  `.releaserc.json`; a new "No Python toolchain" requirement
- `node-package-management`: `yaml` is a direct dependency, and the Pages job installs with pnpm

## Impact

- Code: `scripts/skills.py`, `scripts/pages_release.py`, `scripts/test_*.py` are replaced by
  `scripts/skills.mts`, `scripts/pages-release.mts` and their tests. `scripts/affected.mts`, `scripts/verify.mts` and their tests
  change.
- Dependencies: adds `yaml@2.9.1`, removes PyYAML and `requirements-dev.txt`.
- CI: three workflows and `.releaserc.json`.
- Docs: `AGENTS.md`, `README.md`.
- Releases: Pages builds from the release tag's scripts, so it needs one release after the merge before
  a re-run can build an older tag. See design.
