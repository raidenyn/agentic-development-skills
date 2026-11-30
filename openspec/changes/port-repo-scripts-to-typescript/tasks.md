## 1. Groundwork

- [x] 1.1 Add `yaml@2.9.1` as an exact devDependency with `pnpm add -D -E yaml@2.9.1`, and commit the updated `pnpm-lock.yaml`
- [x] 1.2 Record a baseline from the Python scripts in a temp directory outside the repo, for the comparison in 3.7: the `validate` output on this repo, and a `build-pages --version 0.0.0-dev` tree. Also record the argparse golden files in `tests/support/fixtures/skills-cli/`: run a copy of `skills.py` named `skills.mts`, with its docstring rewritten to the Node text, for each help and argument-error case in design D3 (under `env -u FORCE_COLOR -u COLUMNS NO_COLOR=1 PYTHON_COLORS=0`), and keep each case's argv (`.args`), stdout, stderr and exit code

## 2. Skill tooling modules (TDD, porting the cases from `scripts/test_skills.py`)

- [x] 2.1 `scripts/skills/pyformat.mts`: `isMapping`, `pyStr` and `pyRepr` (None/True/False, Python quote choice with `\'` when both quote kinds appear, escapes for everything `isprintable()` rejects, lists, dicts, Python float `repr` through `PyFloat` including exponent form, dates) and `asciiJson` (escapes from 0x7f up, like `ensure_ascii`); add unit tests
- [x] 2.2 `scripts/skills/frontmatter.mts`: `readFrontmatter` with the lazy `yaml` import and `parseDocument` in 1.1 mode with `logLevel: 'error'`. The function-form `customTags` replaces the bool and float tags with PyYAML's, and the float resolver handles `_`, sexagesimal, `±.inf` and `.nan`. Document warnings and non-scalar keys are errors, with alias keys resolved first, any falsy result (including `PyFloat` 0 and an empty set or map) is `{}`, `isMapping` accepts only plain objects, CRLF and lone CR become LF, and a missing package gives the hint. Unit tests cover `yes`, `y`, `n`, `1e3`, `1.0e3`, `1.0e+3`, `.inf`, `190:20:30.15`, `!foo`, `? [a, b]`, the alias key `*x : 2`, CRLF, duplicate keys and the four error messages
- [x] 2.3 `scripts/skills/validate.mts`: `checkName` (code-point length) and `validate(root)` with every error and warning in Python format, including the `None`, list and dict formatting (an object `source` prints as `found '{'source': 'github', 'repo': 'o/r'}'`), and skill folders found with `statSync`. Unit tests run on temp repos built by `tests/support/skills-repo.mts` `makeRepo`
- [x] 2.4 `scripts/skills/new.mts`: scaffold with an `asciiJson` description, add the sorted marketplace entry, and print errors to stdout
- [x] 2.5 `scripts/skills/pages.mts`: `checkPublishPath` (repr in its messages), `skillFiles` (`lstat` every entry, hidden ones included, before filtering, so a hidden symlink fails), `claudeMarketplace`, `indexPage` and `buildPages` (byte copy without the file mode, `asciiJson` output, `chmod 0755`, a rename that replaces an empty directory, cleanup on failure); port the in-process `BuildPagesTests` cases and skip the permission-based one as root
- [x] 2.6 `scripts/skills/git.mts`, `git.types.mts`, `commit-msg.mts` and `hooks.mts`: the `Run` injection, `checkHeader` (code points), `checkCommitMsg`, `gitCommentChar`, a commit-file read with a fatal decoder that keeps the BOM and normalizes CRLF, `gitToplevel` and `installHooks`; port the pure `CommitMsgTests` cases and test the runner-backed functions with fakes
- [x] 2.7 `scripts/skills.mts`: a `parseArgs` CLI with an argparse layer:
  - help exits 0;
  - a missing positional, a missing required option or `--text -x` exits 2 with the subcommand usage and `skills.mts <cmd>: error:`;
  - extra positionals and unknown options exit 2 with the top-level usage and `skills.mts: error: unrecognized arguments: <every extra>`;
  - a missing subcommand gives `the following arguments are required: cmd`, and an unknown one gives `argument cmd: invalid choice: …`;
  - `--force=1` gives `argument --force: ignored explicit argument '1'`;
  - every case matches its golden file from 1.2;
  - `--text=--help`, `--text -1`, `--text -1abc`, `--text -` and `--text "-x y"` reach the checker, as in argparse.

  Parse with `strict: false` and `tokens: true`, and classify the tokens. Take the repo root from `resolve(import.meta.dirname, '..')`, not the cwd, and test it from another directory. Also take the slug from `GITHUB_REPOSITORY` and guard the entry point with `import.meta.main`. Unit tests call `main(argv)` in process
- [x] 2.8 Port `ReadmeInstallTest`, "committed marketplace is unchanged" and "real repo publishes harness assets" to the unit suite

## 3. Pages release picker, hook switch and integration tests

- [x] 3.1 `scripts/pages-release.mts`: `selectRelease`, a `lines` that throws on non-zero status, and `main` with an injectable runner and `GITHUB_OUTPUT`; port the selection and CLI cases to `scripts/pages-release.test.mts` with a fake runner
- [ ] 3.2 Switch `.githooks/commit-msg` to `node "$(git rev-parse --show-toplevel)/scripts/skills.mts" check-commit-msg "$1"`. In the same step, delete `test_hook_accepts_conventional_header`, `test_hook_rejects_non_conventional_header` and `test_hook_applies_in_linked_worktree` from `scripts/test_skills.py`: their fixture copies only `skills.py`, so with the switched hook they fail and would block the verify gate (`FULL_CHECKS` still runs the Python suite until 4.1). Their ports are in 3.3.
- [ ] 3.3 `tests/integrations/scripts/skills.test.mts`, with `GIT_CONFIG_GLOBAL=/dev/null`, `GIT_CONFIG_NOSYSTEM=1` and a test identity set on `process.env`, and hooks made executable with `chmodSync` before `git add`. Capture hooks are written with mode 0755. Cases: the hook (accept, reject, linked worktree); `install-hooks` (idempotent, refuse, not a checkout); real verbose commits with `#` and `;`; `core.commentString` taking precedence; a real merge; the title through `sh -c` staying data; the CLI title and file modes; `build-pages` end to end
- [ ] 3.4 No-dependency cases: copy `scripts/` and `.githooks/` into a temp git repo with one skill and a `marketplace.json` but no `node_modules`. `check-commit-msg` and `install-hooks` pass there, and `validate` exits 1 with the hint
- [ ] 3.5 `claude plugin validate` on a generated marketplace through `pnpm dlx @anthropic-ai/claude-code@2.1.330`, skipped when `pnpm` is missing; `tests/integrations/scripts/pages-release.test.mts` runs the real script with fake `git` and `gh` on PATH (exact command lines, success, orphan, failing git)
- [ ] 3.6 Run `pnpm run test:unit`, `pnpm run test:integration`, `pnpm run typecheck` and `pnpm run lint`, with no new Biome override
- [ ] 3.7 Compare against the 1.2 baseline: the `validate` output is identical, and `diff -r` of the two catalog trees shows nothing

## 4. Switch the remaining callers and remove Python

- [ ] 4.1 `scripts/affected.mts` and `scripts/verify.mts`, per design D8: `VALIDATE` switches to Node, and the Python test selection, the `py_compile` edit check, `requirements-dev.txt` in `isGlobal`, `PY_ALL` in `FULL_CHECKS` and `pyYamlProblem` are removed, with `import.meta.main` in `verify.mts`. Update `scripts/affected.test.mts` (drop the `.py` cases, add the `scripts/skills/pages.mts` selection case), `scripts/verify.test.mts` (new `FULL_CHECKS` and edit expectations) and `tests/integrations/scripts/verify.test.mts` (drop the PyYAML case, re-stub the docs-only case)
- [ ] 4.2 `validate.yml`: drop setup-python, pip and the Python test step; run `node scripts/skills.mts validate` after the pnpm install
- [ ] 4.3 `pr-title.yml`: add setup-node with `node-version-file: .nvmrc` (SHA-pinned like the other workflows) and run the Node title check
- [ ] 4.4 `release.yml`: drop both Python setups and the pip installs. The pages job sets up Node before the picker and runs `node scripts/pages-release.mts`; after the tag checkout it sets up pnpm, runs `pnpm install --frozen-lockfile`, then `node scripts/skills.mts build-pages`
- [ ] 4.5 `.releaserc.json`: `verifyReleaseCmd` and `prepareCmd` use `node scripts/skills.mts`
- [ ] 4.6 Delete `scripts/skills.py`, `scripts/pages_release.py`, `scripts/test_skills.py`, `scripts/test_pages_release.py` and `requirements-dev.txt`, add the "No Python toolchain" test to `scripts/verify.test.mts` (design D8), and delete `scripts/__pycache__/`. `__pycache__/` and `*.pyc` stay in `.gitignore`, and the walk skips `__pycache__/`, which existing clones keep
- [ ] 4.7 Check that both find nothing: `git ls-files '*.py' ':!openspec'`, and `grep -rnE --exclude='*.test.mts' 'python3|setup-python|pip install|requirements-dev' .github scripts .githooks .releaserc.json package.json AGENTS.md README.md (the policy tests name the forbidden words on purpose)`

## 5. Docs and the pending release change

- [ ] 5.1 `AGENTS.md`: the conventions header and workflow steps 0, 1 and 3 (Node commands, no pip, no Python tests); run `pointers --check`
- [ ] 5.2 `README.md`: the layout block, every `python3 scripts/skills.py` command, the CI line, and a Recovery note that Pages builds from the tag's scripts, so release once after this change, or after a revert, before re-running Pages
- [ ] 5.3 Rewrite the delta specs in `openspec/changes/publish-skills-releases` (`commit-message-convention`, `skill-release-pipeline`) to the Node and pnpm commands, as listed in design D10, including the remaining `npm ci` and `npm test` mentions, then run `openspec validate publish-skills-releases`
- [ ] 5.4 Run `node .agents/harness/verify-gate/cli.mjs run`, `claude plugin validate .` and `openspec validate port-repo-scripts-to-typescript`
