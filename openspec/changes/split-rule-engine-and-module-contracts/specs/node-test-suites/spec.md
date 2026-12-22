## MODIFIED Requirements

### Requirement: Test commands: tool tests and globs
`test:tools` SHALL run the tests of the shipped tools (unit tests under `modules/*/src/`, `modules/*/api/`, `modules/*/tests/support/`, `tests/support/` and `tests/unit/`; integration tests under `modules/<module>/tests/integration/` of the modules that hold an installable tool and have such tests, and the top-level areas `tests/integrations/hook-runtime/`, `tests/integrations/rule-engine/` and `tests/integrations/build/`) using only Node built-ins. `test:tools` SHALL NOT build: it SHALL run against a `dist/skills/` built before it starts, which in CI is the artifact of the `build` job (`code-quality-checks`, Requirement: CI runs the checks). All tests SHALL use `node:test` and run on Node without a build step. A test SHALL fail when a test glob in these scripts matches no file.

#### Scenario: A glob that matches nothing
- **WHEN** a test glob in `package.json` names a folder with no `*.test.mts`
- **THEN** `tests/integrations/build/suites.test.mts` fails and names the glob

#### Scenario: Tool tests without an install
- **WHEN** `node --run test:tools` runs in a checkout whose `dist/` was built and whose `node_modules` was then removed
- **THEN** every test passes

### Requirement: Regex speed checks are deterministic
A test that guards a regular expression against a backtracking blow-up SHALL NOT measure time. It SHALL run the backtrack counter below on every `gates`, `commands` and `exempt` pattern of this repository's rule files and of their shipped and test copies, except the one pattern pinned by source, and the shape check below on every such gate and command pattern that starts with a command-position anchor. Each copy SHALL stay byte-identical to its rule file. Production SHALL keep compiling rule patterns with the `u` flag on the backtracking engine.

#### Scenario: The patterns checked
- **WHEN** the regex test runs
- **THEN** it reads the patterns of `.agents/hooked-rules/*.md`, of the superspec-setup reminder template, of the head-review rule example, of the example rules in the `agent-harness-rule-engine` skill and of the test constants that copy them

#### Scenario: Production is unchanged
- **WHEN** the rule engine loads a rule file
- **THEN** it compiles the patterns with the `u` flag on the backtracking engine, as before

#### Scenario: A copy that drifts
- **WHEN** the head-review rule example, `GATE_SOURCE`, `EXEMPT`, `REPO_PUSH_GATE`, `REPO_PUSH_EXEMPT` or the superspec-setup reminder template differs from its rule file, or the command-position prefix in the `agent-harness-rule-engine` skill's guide differs from the prefix of its example rules
- **THEN** the test fails and names the copy

#### Scenario: A rewritten pattern
- **WHEN** a pattern in this repository's rule files or their copies is rewritten for the linear engine or the shape check
- **THEN** a must-match and must-not-match table on the new source passes, and the existing delivery tests pass; the only commands whose result changed are those with an unquoted `;`, `&` or `|` in a prefix word or option value, a newline between the command's words, a quoted value spanning a newline, and, except in `search-first.md`, a backtick substitution or a plain `(` or `)` in a value or a `$(…)` value holding a separator or a nested substitution (no longer matched), and a `$(…)` in any value or path prefix, such as `env A=$(b) git commit` or `$(npm bin)/rg x` (now matched), and, in `search-first.md`, a value that ends in a lone `$` or holds a `$(` opening neither `$((` nor a substitution free of separators and parentheses (no longer matched)

### Requirement: Shape check for separator-crossing prefixes
For a gate or command pattern that starts with a command-position anchor `(?:^|[<separators>])`, the regex test SHALL fail when any `*`, `+` or `{n,}` repeat anywhere after the anchor can match one of the anchor's separator characters, `\n` included. Characters matched by a substitution branch inside the repeated atom do not count; the one branch shape allowed is `\$\([^;&|\n()`]*\)` (a literal `$(`, a class excluding every separator and `)`, the closing `)`), and nothing looser. A backtick substitution branch is not allowed, because a backtick is a separator.

#### Scenario: A path prefix that crosses separators
- **WHEN** a gate's separator-free path prefix is changed to `(?:\S*/)?`
- **THEN** the test fails and names the rule and the repeat

#### Scenario: Whitespace that crosses a newline
- **WHEN** a gate's prefix uses `\s*` or `\s+` instead of horizontal whitespace
- **THEN** the test fails, because `\s` matches the separator `\n`

#### Scenario: An option value that crosses separators
- **WHEN** a gate's git option loop keeps `--?\w[\w-]*(?:=\S+)?`
- **THEN** the test fails, because `\S` matches `;`

#### Scenario: Every shipped gate passes
- **WHEN** the test checks, after the rewrite, this repository's rule files, the superspec-setup reminder template, the head-review rule example, the `gates:` and `commands:` lines of the example rules in the `agent-harness-rule-engine` skill's code fences and the test constants
- **THEN** no repeat is reported

#### Scenario: A substitution in a value
- **WHEN** the rewritten `git … commit` gate of `commit-types.md` is tested on the masked command `git -C "$(git rev-parse --show-toplevel)" commit -m x`
- **THEN** it matches, as the old gate did
