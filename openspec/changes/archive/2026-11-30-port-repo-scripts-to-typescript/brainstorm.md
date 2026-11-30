## Design Summary

The repository's own scripts use two languages. `scripts/skills.py` (validate, new, build-pages,
check-commit-msg, install-hooks), `scripts/pages_release.py` and their `unittest` suites
(`test_skills.py`, `test_pages_release.py`) are Python. Everything else in `scripts/` is strict
TypeScript that Node 26 runs without a build. Because of this, CI and every contributor need Python
3.15 and PyYAML on top of Node and pnpm, `verify.mts` carries a PyYAML probe and a `py_compile` edit
check, and the repo's lint, type and complexity rules do not cover a third of the scripts.

The owner wants one language: every repo script and its tests in TypeScript, with Python gone from the
toolchain. The behaviour of every command stays the same.

Findings that shape the port:

- The unit suite blocks outside programs. The Python tests that run real git (the commit-msg hook,
  `install-hooks`, real verbose and merge commits, `core.commentChar`) and the `claude plugin validate`
  test become integration tests under `tests/integrations/scripts/`. The rest become unit tests next to
  the source.
- Four main specs name `python3 scripts/skills.py` or "the Python unit tests" (board-onboarding,
  conductor-wake, task-run-thread, harness-tool-install). They get spec deltas.
- Node has no YAML parser. The frontmatter reader uses the `yaml` package.
- The Pages job installs no Node dependencies today. It needs pnpm and an install before `build-pages`,
  because `build-pages` now imports `yaml`.

## Alternatives Considered

### Alternative A: Keep Python, add type checking and lint for it

- **Approach**: Leave the scripts in Python and add ruff and mypy so they get the same gates.
- **Pros**: No port and no risk of a behaviour change.
- **Cons**: Two toolchains remain in CI and on every machine, plus a second set of lint and complexity
  configs to maintain.
- **Why not chosen**: The owner asked for one language. This keeps two.

### Alternative B: Port the scripts but keep the Python tests

- **Approach**: Rewrite `skills.py` in TypeScript and keep the `unittest` suites, run against the CLI.
- **Pros**: The old tests prove the new code behaves the same.
- **Cons**: Python stays in CI. Tests that only call the CLI lose the function-level coverage.
- **Why not chosen**: It does not remove Python. The tests are ported case for case instead, so the
  coverage carries over.

### Alternative C: Hand-written frontmatter parser instead of `yaml`

- **Approach**: Parse the YAML subset the skills use, with no new dependency.
- **Pros**: No dependency, and `validate` runs without `node_modules`.
- **Cons**: Edge cases differ from PyYAML (block scalars, flow maps, escapes), and the parser is code
  this repo would own.
- **Why not chosen**: The owner picked the `yaml` package.

## Agreed Approach

A full port, case for case. `scripts/skills.mts` keeps the same subcommands, flags, messages and exit
codes. Its frontmatter reader loads `yaml` (exact pin, YAML 1.1 mode, the closest match to PyYAML
`safe_load`) through a dynamic import, so `check-commit-msg` and `install-hooks` still run without
`node_modules`. `scripts/pages-release.mts` replaces `pages_release.py` with the same logic. The tests
are ported case for case and split between the unit and integration suites. Every caller switches to
`node scripts/…`, and `requirements-dev.txt` and every Python CI step are removed. This keeps the
behaviour and drops the second toolchain, which is what the owner asked for.

## Key Decisions

- The owner chose an OpenSpec change and the `yaml` npm devDependency.
- My call: `yaml` 2.9.1 (the latest stable), exact pin, parsed with `version: '1.1'` and
  `uniqueKeys: false` so duplicate keys behave as in PyYAML (the last one wins).
- My call: the commit-msg hook runs `node "<top>/scripts/skills.mts" check-commit-msg "$1"`.
- My call: tests split by the existing rule. Pure logic (validation, the catalog builder, header checks,
  release selection, README snippets) goes in the unit suite. Anything that runs git, a spawned `node` or
  `npx` goes in the integration suite.
- My call: the JSON output is byte-identical. Wherever Python's `json.dumps` escaped non-ASCII
  characters (`ensure_ascii`), the port escapes them the same way (design D4).
- My call: the Pages job checks out a release tag and builds from that tag's scripts. Until the first
  release after this change, the newest published tag still has only `skills.py`. Merging this change
  and dispatching a release creates a tag with `skills.mts`. A Pages re-run that falls back to an older
  tag would fail and leave the previous deployment in place. This is accepted, and the README recovery
  section says to release first.

## Open Questions

None.
