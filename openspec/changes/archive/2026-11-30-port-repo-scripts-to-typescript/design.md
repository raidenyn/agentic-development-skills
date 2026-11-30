## Context

`scripts/skills.py` (636 lines) has five subcommands. `scripts/pages_release.py` (93 lines) picks the
release the Pages job deploys. Their `unittest` suites total about 1,100 lines. They are the only Python
in the repo. Everything else in `scripts/` is strict `.mts` that Node 26 runs directly (type
stripping), checked by `tsc`, Biome (complexity 15, 80 lines per function) and the two Node test suites.

Callers: `.githooks/commit-msg`, `validate.yml` (validate, Python tests), `pr-title.yml` (title
check), `release.yml` (setup-python twice, `pages_release.py`, `build-pages`), `.releaserc.json`
(`verifyReleaseCmd`, `prepareCmd`), `scripts/affected.mts` (`VALIDATE`, the Python test selection, the `py_compile` edit check,
`requirements-dev.txt` in the global list), `scripts/verify.mts` (the Python test run in
`FULL_CHECKS`, the PyYAML probe), `AGENTS.md`, `README.md`, the four main specs that name the Python commands, and
`code-quality-checks`, whose verify requirements name the Python checks.

Constraints:
- `pnpm run test:unit` loads a preload that makes every `child_process` call throw, so code that runs
  git has to be injectable, or tested only in the integration suite.
- Scripts use erasable syntax only. Type-only declarations go in `*.types.mts` or inside a type.
- Every imported package is a direct, exactly pinned devDependency.

## Goals / Non-Goals

**Goals:**
- No Python file, Python dependency or Python CI step left in the repository.
- Same subcommands, flags, stdout and stderr messages, exit codes and output files as before. The only
  exception is the exception text that some messages end with (D4).
- `check-commit-msg` and `install-hooks` run without `node_modules`, as they ran without PyYAML.
- Each Python test case has a TypeScript equivalent in the right suite.

**Non-Goals:**
- No new validation rules and no changes to the catalog format.
- No change to the shipped harness tools under `src/` or to `skills/*/assets/`.
- No rewrite of the archived OpenSpec changes, which stay historical records. The unarchived
  `openspec/changes/publish-skills-releases` is different: its delta specs (`commit-message-convention`,
  `skill-release-pipeline`) would put Python requirements into the main specs when it is archived. This
  change rewrites those deltas to the Node commands (D10).
- No option abbreviations (`--te` for `--text`). argparse accepted them, and `parseArgs` does not.
  Nothing in the repo uses them, so they are dropped on purpose.

## Decisions

**D1. Module layout.** `scripts/skills.mts` is the CLI. It parses arguments with `node:util`
`parseArgs`, dispatches, and prints usage on a bad command. The logic is split by responsibility into
`scripts/skills/`:
`frontmatter.mts` (lazy `yaml`, `readFrontmatter`), `validate.mts` (`checkName`, `validate`), `new.mts`,
`pages.mts` (`skillFiles`, `claudeMarketplace`, `indexPage`, `buildPages`), `commit-msg.mts`
(`checkHeader`, `checkCommitMsg`, `gitCommentChar`), `hooks.mts` (`gitToplevel`, `installHooks`),
`git.mts` and `git.types.mts` (the `Run` type and `realRun`), and `pyformat.mts` (Python `str()`,
`repr()` and `ensure_ascii` formatting, D4). The shared test helper is `tests/support/skills-repo.mts`
(D7). Every entry point decides
whether to run `main` with `import.meta.main`. The repository root is
`resolve(import.meta.dirname, '..')` from `scripts/skills.mts`, as Python's
`Path(__file__).resolve().parent.parent` was. `validate`, `new` and `build-pages` therefore work from
any directory. `process.cwd()` still applies to `install-hooks`, the comment-character lookup, a
relative commit-message path and a relative `--out`. A comparison against `process.argv[1]` fails when the
script is reached through a symlink, for example macOS `/var` → `/private/var`.
Each public function takes `root` or `cwd` the way the Python one did, so tests work on temp repos. The
alternative was one 600-line file. It was rejected because the tests import single modules, and the
`yaml` import must stay out of the commit-msg path.

**D2. YAML.** `yaml@2.9.1`, imported with `await import('yaml')` inside `readFrontmatter`. It parses
with `parseDocument(text, { version: '1.1', uniqueKeys: false, logLevel: 'error', customTags })`.
`uniqueKeys: false` keeps "the last key wins". `logLevel: 'error'` stops `toJS()` from writing
warnings to stderr.

The library's 1.1 schema differs from PyYAML `safe_load` on bools and floats. An array of
`customTags` only appends tags after the built-in ones, which still match first, so `customTags` is
the function form:

```
tags => [boolTag, floatTag, ...tags.filter(t => t.tag !== 'tag:yaml.org,2002:bool' && t.tag !== 'tag:yaml.org,2002:float')]
```

- `boolTag` accepts only PyYAML's
  `yes|Yes|YES|no|No|NO|true|True|TRUE|false|False|FALSE|on|On|ON|off|Off|OFF`. `y` and `n` stay
  strings.
- `floatTag` uses PyYAML's resolver regex. The exponent needs a sign, so `1e3` and `1.0e3` stay
  strings and `1.0e+3` is 1000. The resolver does PyYAML's own conversion, because the filter also
  removes the library's float handling:
  - remove `_`;
  - `±.inf` and `.nan`;
  - sexagesimal parts in base 60, so `190:20:30.15` is 685230.15.

Any document error or warning, for example an unresolved tag such as `!foo`, becomes
`frontmatter is not valid YAML: <message>`. So does a map key that is not a scalar (`? [a, b]`),
which PyYAML rejected and `toJS()` would turn into a string. A `visit` over the document checks the
keys. An alias key is resolved first (`isAlias(k) ? k.resolve(doc) : k`), so `*x : 2` is accepted,
as in PyYAML. The text after the colon comes from the library. Python's `safe_load(...) or {}` turns any
falsy result into `{}`, and so does the port. Falsy means `null`, `false`, `0`, `''`, `[]`, a
`PyFloat` whose value is 0 (`0.0`, `-0.0`, `.0`), or an empty `Set` or `Map`.

"Is a mapping" is `isMapping(v)`:
`v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype`. It is used for
the frontmatter itself and for `metadata`, so a `PyFloat`, a `Date`, a `Set` or a `Map` is never
taken for a mapping. Examples: top-level `1.5` gives the mapping error, and
`metadata: 2024-01-01` gives the metadata error, as in Python. A missing package exits with
`yaml is required: pnpm install --frozen-lockfile`.

**D3. Argument parsing.** `parseArgs` with `strict: false`, `allowPositionals: true` and `tokens: true`,
per subcommand. A small classifier walks the tokens to reproduce argparse's errors. `strict: true` stops
at the first unknown option and cannot list them all. The expected stderr and stdout for every case
below are golden files in `tests/support/fixtures/skills-cli/`. They are recorded in Task 1 by running a
copy of `skills.py` named `skills.mts`, so argparse's `prog` matches. They are recorded with
`env -u FORCE_COLOR -u COLUMNS NO_COLOR=1 PYTHON_COLORS=0`, so the default 80-column wrapping is
used and no ANSI colour is added.

Before recording, the copy's module docstring, which argparse shows as the help description, is
rewritten to the Node text: `Usage:` lines with `node scripts/skills.mts …`, and "Requires Node 26
and, for `validate`, `new` and `build-pages`, the `yaml` package (`pnpm install --frozen-lockfile`)".
That rewritten description is the one intended difference from Python's help.

Each case stores its argv in `<case>.args` (a JSON array) next to its `.out`, `.err` and `.code`.
The rules:
- `-h` or `--help`, top-level or after a subcommand, prints the help to stdout and exits 0.
- A missing positional (`new` without a description), a missing required option, or an option with
  no value prints the subcommand usage, then `skills.mts <cmd>: error: <message>`, to stderr and
  exits 2.
- Extra positionals and unknown options (`check-commit-msg a b`, `validate x`,
  `check-commit-msg --bogus`) are reported by the top-level parser, as argparse did. That is the
  top-level usage, then `skills.mts: error: unrecognized arguments: <extras joined by spaces>`,
  exit 2. Every extra is listed: `validate --bogus x y` → `--bogus x y`.
- A missing subcommand → `skills.mts: error: the following arguments are required: cmd`. An unknown
  one → `skills.mts: error: argument cmd: invalid choice: 'bogus' (choose from validate, new,
  check-commit-msg, install-hooks, build-pages)`. Both come after the top-level usage and exit 2.
- A value given to a flag (`install-hooks --force=1`) →
  `skills.mts install-hooks: error: argument --force: ignored explicit argument '1'`, exit 2.
- `--text=-x` passes `-x` to the checker, so the Python test with `--text=--help` is ported as is.
  `--text -x` exits 2 with `argument --text: expected one argument`, as argparse did.
- The next argument counts as an option, which gives `expected one argument`, only when it starts with
  `-`, is longer than one character, contains no space, and does not look like a negative number
  (argparse 3.14's `^-\.?\d`, matched at the start). So `--text -1`, `--text -1abc`, `--text -` and `--text "-x y"` reach the checker, as in
  argparse. Clustered short flags give several tokens with the same `index`. The classifier reads
  `argv[index]` and ignores duplicates.
- Abbreviated options are not supported (see Non-Goals).

**D4. Output parity.**
- **Messages:** stdout and stderr keep the Python text and order. `new` and `validate` print their
  errors to stdout, `build-pages` and the commit tools to stderr. Messages that interpolate a
  non-string value use the `pyformat.mts` helpers:
  - `pyStr` is Python `str()`: `None`, `True` and `False`; arrays and plain objects through `pyRepr`;
    floats in Python `repr` form, for example `1.0`, `-0.0` (the sign is checked with `Object.is(v, -0)`), `1.5`, `inf`, `-inf` and `nan`. The rule is the
    shortest round-trip digits, in exponent form when the decimal exponent is below −4 or at least 16
    (`1e-05`, `1e+16`, `1.2345678901234568e+17`; the exponent has a sign and at least two digits) and
    in fixed form otherwise, with `.0` added when the value is integral. A YAML date prints as
    `YYYY-MM-DD`.
  - `pyRepr` is Python `repr()`. Strings use Python's quote choice: double quotes when the text has
    `'` and no `"`, otherwise single quotes with `'` escaped as `\'`. The escapes are `\\ \n \r \t`.
    Every other code point that `str.isprintable()` rejects (`/[\p{C}\p{Z}]/u` minus the plain space)
    (the Unicode version of the running Node decides which code points are unassigned, as the Python
    version did) is written as lowercase `\xNN` below 0x100, `\uXXXX` below 0x10000, and `\UXXXXXXXX` above. Lists
    print as `['a', 'b']`, and dicts as `{'k': v}` with nested values through `pyRepr`.

  To keep floats apart from integers, the YAML float resolver returns a
  `PyFloat { value: number }` instance, and `pyStr` formats it. Frontmatter values are only ever
  type-checked ("is a string") and printed, so the wrapper changes no check.

  Examples: `name 'None' must match its directory 'a'`, non-spec keys `['foo', 'x-y']`,
  `found '{'source': 'github', 'repo': 'o/r'}'`, `path segment '..' is not allowed`.
- **Exception text:** a few messages end with the text of an exception:
  - `cannot read: <exc>` (the marketplace);
  - `error: cannot read <path>: <exc>`;
  - `error: <exc>` and `cannot create a build directory in <dir>: <exc>` in `build-pages`.

  As with YAML, the prefix is kept and the text after it comes from Node (`ENOENT: …`, `Expected
  property name … in JSON …`). Tests assert the prefix, and the parity diff in Task 9 runs only on
  successful output.
- **Lengths:** the name, description and header limits count code points (`[...s].length`), as
  Python's `len` did.
- **Reading:** SKILL.md and commit-message files have `\r\n` and lone `\r` turned into `\n`, as
  `Path.read_text` did. Commit files are decoded with
  `new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })`, so invalid UTF-8 gives `cannot read`
  and a BOM stays in the header, where it fails the check as before.
- **Writing:** JSON is `JSON.stringify(value, null, 2)`, passed through `pyformat.mts` `asciiJson`
  wherever Python used the default `ensure_ascii=True`. `asciiJson` writes every UTF-16 unit from
  0x7f up (`/[\u007f-￿]/g`) as lowercase `\uXXXX`, as Python did, surrogate pairs included. That covers:
  - the `{{description}}` value in `new`;
  - `opencode/index.json` and `claude/marketplace.json`;
  - the JSON snippets in `index.html`.
  
  The marketplace that `new` rewrites keeps raw characters (`ensure_ascii=False`). The output is
  therefore byte-identical to Python's. The HTML page escapes `& < > " '` as Python `html.escape` did
  (`&#x27;` for `'`). Skill files are copied with `readFileSync`/`writeFileSync`, so file modes are not
  copied, as with `shutil.copyfile`.
- **Walking skill files:** `skillFiles` runs `lstatSync` on every entry, hidden ones and
  `__pycache__` included, and rejects symlinks before it filters names, as `os.walk` with the symlink
  check did. A hidden symlink such as `.env -> …` fails the build.
- **Listing:** skill folders are found with `statSync`, which follows symlinks as Python's `is_dir()`
  did. A symlinked skill folder is validated, and then `build-pages` rejects it.
- **Sorting:** code-unit order, which matches Python for the names involved.

**D5. Atomic build.** `mkdtemp(join(out.parent, '.build-'))`, write everything, `chmod 0o755`, then
`renameSync(temp, out)`. On Linux and macOS, rename(2) replaces an existing empty directory the way
`os.replace` did, so there is no separate removal and no window in which `out` is missing. A failure
removes `temp` with `rmSync(..., { recursive: true, force: true })`.

**D6. Git calls.** `gitCommentChar`, `gitToplevel`, `installHooks` and the release picker's `lines` use
`spawnSync`. They take a `run` parameter that defaults to the real `spawnSync`, so unit tests pass fakes.
Real-git behaviour is covered in `tests/integrations/scripts/`. The release picker's `lines` throws on
a non-zero status or a spawn error, as `check=True` did. Its error message names the command, and the
exit code is 1. A failing `git tag` must never fall through to `tag=`.

**D7. Test split.** `scripts/skills.test.mts` and per-module tests under `scripts/skills/` cover
validation, `new`, the catalog builder (temp repos), header checks, argument parsing and the README
snippets. `scripts/pages-release.test.mts` covers `selectRelease` and `main` with a fake runner and a
temp `GITHUB_OUTPUT`. `tests/integrations/scripts/skills.test.mts` covers:
- the commit-msg hook, and the `install-hooks` cases, including a linked worktree and a non-checkout;
- real verbose commits with `#` and `;`, `core.commentString` taking precedence over
  `core.commentChar`, and a real merge;
- the PR title passed through `sh -c` with the workflow's exact line, where `$(touch pwned)` stays data;
- the CLI end to end, including `build-pages`;
- the "runs without node_modules" checks: `scripts/` and `.githooks/` are copied to a temp git repo
  with no `node_modules` and given one skill and a `marketplace.json`, so that `validate` reaches the
  `yaml` import;
- `claude plugin validate` on a generated marketplace through
  `pnpm dlx @anthropic-ai/claude-code@2.1.330`, skipped when `pnpm` is missing.

`tests/integrations/scripts/pages-release.test.mts` runs the real script with fake `git` and `gh`
executables on `PATH`. It checks the exact command lines and that a failing `git` exits 1.

Integration tests set `GIT_CONFIG_GLOBAL=/dev/null`, `GIT_CONFIG_NOSYSTEM=1` and a test identity on
`process.env` at the top of the file, so the `tempRepo` helpers inherit them. The fixture runs
`chmodSync(hook, 0o755)` on the working file before `git add`, so the index records 100755 and a
linked worktree checks the hook out executable. Capture hooks in `.git/hooks` are written with
`{ mode: 0o755 }`. `git update-index --chmod=+x` alone is not enough, because it changes only the
index.

The `make_repo` port (`makeRepo`) is used by both suites, so it lives in
`tests/support/skills-repo.mts`, as the node-test-suites spec requires. Tests that rely on file
permissions skip when `process.getuid?.() === 0`.

**D8. Verify and test selection.** The check list is split over two files since #96.
`scripts/affected.mts` maps changed paths to checks, and `scripts/verify.mts` runs them, falling back
to `FULL_CHECKS`.
- **`affected.mts`:**
  - `VALIDATE` becomes `['node', 'scripts/skills.mts', 'validate']`.
  - `PY_ALL`, `pythonEditChecks`, `pythonModules`, `pythonChecks` and their call in `planChecks` are
    removed, and so is `requirements-dev.txt` in `isGlobal`.
  - `isKnown` returns false for a `.py` path, so a new Python file runs `FULL_CHECKS` locally, and
    with them the "No Python toolchain" unit test, which keeps the tree free of Python.
- **`verify.mts`:**
  - `PY_ALL` leaves `FULL_CHECKS`, which becomes
    `[VALIDATE, pnpm run check, ...INSTALL_CHECKS, POINTERS]`.
  - `pyYamlProblem` and its call in `run` are removed.
  - The entry check switches to `import.meta.main`.
- **Test selection needs no new code.**
  - The unit tests next to `scripts/skills/*.mts` reach their modules through imports.
  - `scripts/skills.test.mts` imports `./skills.mts`, so it runs for every module change. This
    needs `skills.mts` to import its modules statically. The only dynamic import is `yaml`, inside
    `frontmatter.mts`, and that is a package, not a repo path.
  - The named-integration rule maps `scripts/skills.mts` and `scripts/pages-release.mts` to
    `tests/integrations/scripts/skills.test.mts` and `pages-release.test.mts`. That is why the
    integration tests carry those names.
  - `scriptImporters` adds `skills.test.mts` for a change to any module that `skills.mts` imports.
  - The golden files under `tests/support/fixtures/skills-cli/` are fixtures, so a change to them
    runs `FULL_CHECKS`, as for any other fixture.
- **Tests that change:**
  - `scripts/affected.test.mts` drops its `.py` fixture files and the "Python source selects its
    test module" case. The deleted-path case uses `scripts/skills/gone.mts`. A new case checks that
    `scripts/skills/pages.mts` selects `scripts/skills/pages.test.mts`, `scripts/skills.test.mts` and
    `tests/integrations/scripts/skills.test.mts`.
  - `scripts/verify.test.mts` drops the `py_compile` and `PY_ALL` expectations and gains the "No
    Python toolchain" test. That test walks the tree, skipping `openspec/`, `node_modules/`, `.git/` and the ignored local
    folders (`.venv/`, `__pycache__/`, `_release-check/`, `_site/`, `.claude/`), and finds no `.py` or
    `requirements*.txt` file. Ignored bytecode is a local cache, not part of the toolchain. Existing
    clones keep `scripts/__pycache__/` after they pull, so the walk skips that folder.
    `__pycache__/` and `*.pyc` stay in `.gitignore`, and task 4.6 removes this worktree's cache. It also checks that the workflows have
    no `setup-python`, `python3` or `pip` step, and that no `FULL_CHECKS` argv starts `python3`.
  - In `tests/integrations/scripts/verify.test.mts`, the PyYAML case is removed. The docs-only case
    replaces its failing `python3` stub with failing `node` and `pnpm` stubs on `PATH`, so it still
    proves that no check starts. The script itself runs through `process.execPath`, not the stub.
- **README edits.** A README change runs no check since #96. The README snippet test in
  `scripts/skills.test.mts` therefore runs on script changes and in CI, as the Python one did after
  #96.

**D9. CI.** `validate.yml` drops setup-python, the pip install and the Python test step, and runs
`node scripts/skills.mts validate` after the pnpm install. `pr-title.yml` adds `actions/setup-node`
(no install, because the title check needs no package) and runs `node scripts/skills.mts
check-commit-msg --text="$TITLE"`. In `release.yml`, the release job drops Python. The pages job sets up
Node before the picker, and after the tag checkout it sets up pnpm, runs `pnpm install
--frozen-lockfile`, then `node scripts/skills.mts build-pages`.

**D10. The pending release change.** `openspec/changes/publish-skills-releases` is not archived. Its
deltas `specs/commit-message-convention/spec.md` and `specs/skill-release-pipeline/spec.md` name
`scripts/skills.py`, PyYAML and `pip install -r requirements-dev.txt`. This change edits those delta
files in place:
- the commands become `node scripts/skills.mts`;
- "Without PyYAML" becomes "Without node_modules", and "the Python standard library only" becomes
  "Node built-ins only";
- the pin requirement drops Python 3.15 and PyYAML 6.0.4 and adds `yaml` 2.9.1;
- `npm ci` and `pip install -r requirements-dev.txt` become `pnpm install --frozen-lockfile`, and
  the remaining `npm ci` and `npm test` mentions (`commit-message-convention` lines 69–70,
  `skill-release-pipeline` line 94) become `pnpm install --frozen-lockfile` and `pnpm test`.

The rest of that change stays as it is. Whichever of the two is archived first, the main specs stay
consistent with `repo-script-tooling`.

## Risks / Trade-offs

- [The Pages job builds with the tag's own scripts, and tags from before this change have only
  `skills.py`] → Dispatch a release right after the merge. Until then, a Pages run that has to fall back
  to an older tag fails, leaving the previous deployment in place. The README's Recovery section says so.
- [`yaml` 1.1 mode differs from PyYAML in rare edge cases] → All committed SKILL.md files must give the
  same validate result before and after. A task compares the two outputs on this repository before
  Python is deleted.
- [Error text after `not valid YAML:`, `cannot read:` and the other exception messages changes]
  → Only the text from the library or from Node changes. Tests assert the prefix.
- [argparse's help and usage layout differs between Python versions] → The golden files come from
  the Python that runs Task 1, and they become the reference from then on.
- [Contributors with old habits run `python3 scripts/skills.py`] → The file is gone, so the error is
  immediate. AGENTS.md and README show the new commands.

## Migration Plan

1. Add the TypeScript scripts and tests next to the Python ones, and compare outputs on this
   repository (validate, build-pages into a temp directory, then diff the two trees).
2. Switch the callers, delete the Python files and `requirements-dev.txt`, and update the docs and
   specs.
3. After the merge, dispatch a release so the newest tag carries `skills.mts`.

Rollback: revert the PR and release the revert. Until that release exists, the picker chooses the
newest tag, which has only the TypeScript scripts, and the restored Python Pages steps fail on it.
The previous deployment stays up meanwhile.

## Open Questions

None.
