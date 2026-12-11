## Context

Commit messages and PR titles are checked in this repository by `scripts/skills/commit-msg.mts`
(`check-commit-msg`), called by `.githooks/commit-msg` and by `.github/workflows/pr-title.yml`, which
checks out the PR's base commit so a PR cannot weaken the checker. veles-android checks with
`scripts/commitlint.py` (branch `origin/master`); line-mcp with npm commitlint 21 extending
`@commitlint/config-conventional`. The accepted RFC (M3, Commit checks row) replaces all three with one
dependency-free Node validator, shipped as the skill `agent-harness-commits` and copied into each
repository by the frozen Vendored tool layout. `instruction-files` (#178) is the newest tool and the
pattern to copy: `src/<tool>/` TypeScript, built by `pnpm run build` into
`skills/<skill>/assets/<tool>/`, installed into `.agents/harness/<tool>/` with a lock entry, a section
in `.agents/harness.json`, `install`, `update` and `check` from `src/shared/lib/install.mts`.

`brainstorm.md` holds the agreed approach and every decision on the task's open choices; this file
explains how they fit together.

## Goals / Non-Goals

**Goals:**
- A `commits` tool whose `lint` validates a commit message file, a PR title (optionally with its body)
  and a git range, with settings that reach veles's and line-mcp's rules.
- With no settings, the same verdict and message as `check-commit-msg` today.
- This repository's hook, PR-title workflow and CI use the copied tool.

**Non-Goals:**
- veles's and line-mcp's own hooks and workflows (tasks `/3`, `/4`).
- Changing `.agents/hooked-rules/repo-commit-types.md`; the types and limits it states do not change.
- Gating commits beyond the git hook a contributor enables; writing git or host hook config from the
  tool.
- Exact commitlint parity beyond the twelve named rules (no parser presets, plugins or other rules).

## Decisions

### D1. Module layout: a pure rule core, I/O at the edge

```
src/commits/
  tool.json                 {"name": "commits", "version": "0.1.0", "handler": false}
  cli.mts                   main(argv, {out, err, run}) -> exit code; install|update|check|lint
  cli.types.mts             Io; Runner = (cmd, args, {cwd}) => {status, stdout, stderr?, error?},
                            a superset of scripts/skills/git.types.mts Run; --file reads only status,
                            stdout and error, --range also stderr
  lib/settings.mts          readSettings(repoRoot) -> {settings, errors}; defaults; validation
  lib/settings.types.mts    Settings, Severity, ConventionalRule
  lib/parse.mts             parseMessage(text, mode, commentChar) -> Parsed (header, body, footer, lines)
  lib/parse.types.mts       Parsed
  lib/base.mts              the base header check (pattern, limit) — today's message text
  lib/body.mts              blankSecondLine, breakingNeedsBang
  lib/conventional.mts      the twelve config-conventional rules, one small function each
  lib/subject-case.mts      the subject-case detection (D6)
  lib/lint.mts              lintMessage(text, mode, settings, commentChar) -> Finding[]; formatting
  lib/range.mts             the --range walk: git rev-list, then git log -1 --format=%B per commit
  lib/message.mts           compatibility exports: checkCommitMsg, checkHeader, gitCommentChar,
                            readCommitFile, SCISSORS_TAIL, HEADER_LIMIT, TITLE_LIMIT, COMMIT_TYPES (D8)
  lib/py-repr.mts           Python repr for the unknown-mode message (copied from instruction-files)
```

A finding is `{severity: 'error' | 'warning', text: string}`. Each rule is a function of
`(settings, parsed)` returning findings, so every rule and every setting has its own unit test with an
in-memory message; only `cli.mts` and `range.mts` touch the file system or git, through the injected
runner. `src/build.json` lists the tool with the same shared files as `instruction-files`
(`lib/config.mts`, `lib/state.mts`, `lib/install.mts`, `lib/telemetry.mts`).

Alternative: one module as today with branches per setting (Alternative B in `brainstorm.md`) — rejected
for the function limits and multi-reason output.

### D2. Inputs and modes

`lint` takes exactly one of `--file PATH`, `--title TEXT`, `--range A..B`, plus optional `--repo DIR`
(default as `instruction-files`: three levels up from the copied folder, else the git top level of the
working directory). A missing or extra input, an unknown argument or a value-less flag prints a usage
line and exits 2. The argument after `--file`, `--title`, `--range` or `--repo` is always taken as its
value, even when it starts with `-`, as `instruction-files`' `parseArgs` does, so `lint --title --help`
checks the title `--help` (exit 1 with the header message) and a PR title starting with `-` stays data.

| Mode | Text source | Comment lines and scissors | Pass patterns | Limit |
|---|---|---|---|---|
| `--file` | the file, BOM kept, CRLF and lone CR to LF (today's `readCommitFile`) | removed, comment character from `git config` (today's `gitCommentChar`) | yes | `headerMax` |
| `--title` | the argument | not removed | no | `titleMax` |
| `--range` | `git log -1 --format=%B <sha>` for each sha of `git rev-list --reverse --no-merges A..B` | not removed (stored messages have none) | yes | `headerMax` |

In `--file` mode the header is the first line that is neither blank nor a comment, as today; an empty
message passes (git aborts it itself). `--file` reads and decodes the file first and only then looks up
the comment character, with `gitCommentChar(process.cwd(), run)` as today, so the only git call in that
mode is that lookup, made after a read error has already returned. In `--title` mode the first line,
trailing newlines removed, is the header; the remaining lines are the body. In `--range` mode the header
is the first non-blank line, and an empty stored message passes.

A header that matches a pass pattern (`--file`, `--range`) passes with no finding at all: no base,
body or conventional rule runs on that message.

`--range` passes the range to `git rev-list` after `--end-of-options`.

`--title` takes the text as one argument, so a very large PR body can reach the system's argument size
limit; a caller that checks a body as well should write title and body to a file and use `--file`, as
the skill says. The PR-title workflow passes only the title.

### D3. Settings

Section `commits` of `.agents/harness.json`, read with `readHarnessConfig` from the shared config. Keys
and defaults:

| Key | Type | Default |
|---|---|---|
| `types` | non-empty array of `[a-z]+` strings | `feat, fix, perf, docs, chore, ci, build, refactor, test, style, revert` |
| `scope` | regular expression source, compiled with `u` only | `[a-z0-9-]+` |
| `headerMax` | positive integer | 100 |
| `titleMax` | positive integer | 92 |
| `squashSuffix` | boolean | `false` |
| `breakingNeedsBang` | boolean | `false` |
| `blankSecondLine` | boolean | `false` |
| `pass` | array of regular expression sources, each compiled with `u` only | `^Merge `, `^Revert "`, `^Reapply "`, `^fixup! `, `^squash! `, `^amend! ` |
| `conventional` | object of rule name to `"error"`, `"warning"` or `"off"` | `{}` |

The header pattern is `^(<types joined by |>)(\((<scope>)\))?!?: \S.*`, with named groups
`type`, `scope` and `bang` and the scope source wrapped in a non-capturing group, so that the default
accepts exactly what today's `HEADER_RE` accepts and a scope with `|` or its own groups cannot change
the rest of the pattern. The "types:" line of the invalid-header message lists `types` joined by
`, `, which equals today's `COMMIT_TYPES` for the default. A missing file or section means `{}`. An
unknown key, a wrong type, an invalid regular expression or an unknown rule name or severity is an error
`commits.<key>: <reason>`; with any error, `lint` prints each as `error: .agents/harness.json: <error>`
and exits 1 without checking, and `check` reports them as the other tools do. `check` also reports a
missing section (`no "commits" section; run install`).

### D4. Order of findings and the base check

For one message, findings come in this order: the base check, then the body rules, then the
conventional rules in alphabetical order (`body-leading-blank`, `body-max-line-length`,
`footer-leading-blank`, `footer-max-line-length`, `header-max-length`, `header-trim`, `subject-case`,
`subject-empty`, `subject-full-stop`, `type-case`, `type-empty`, `type-enum`).

The base check keeps today's order and messages: first the length (`header is <n> characters (max <m>)`,
counted in code points), and only if that passes the pattern (the three-line invalid-header message).
With `squashSuffix`, one trailing ` (#<digits>)` is removed before both, and the printed header in the
invalid-header message is the original. The default therefore prints at most one base reason, as today.

Body rules (`D5`) and conventional rules add lines; they never replace the base reason. The overlap
(`header-max-length` beside the base length reason, `type-enum` beside the invalid-header message) is on
purpose: each enabled rule reports its own reason, named in brackets.

### D5. Body rules

- `blankSecondLine`: after comment and scissors removal (`--file`) the line after the header, when it
  exists and is not blank → `the second line must be blank (separate header from body)` (veles's text).
- `breakingNeedsBang`: a body line matching `^(BREAKING CHANGE|BREAKING-CHANGE):` while the header has no
  `!` → `a BREAKING CHANGE footer requires '!' in the header, e.g. '<type>(<scope>)!: ...'` with the
  header's own type and scope when it parses (veles's text).

### D6. Conventional rules

Each rule is a function over a permissive parse of the header,
`^(\w*)(?:\((.*)\))?!?: (.*)$`, giving `type`, `scope` and `subject` (all empty when the header does not
match, as commitlint's parser leaves them null), and over the body and footer split in `brainstorm.md`
(Body and footer: the footer starts at the first line after the header matching the footer-token
pattern `^\s*(?:BREAKING CHANGE|[\w-]+)(?::\s+|\s+#).+` or the notes pattern
`^[\s|*]*(BREAKING CHANGE|BREAKING-CHANGE)[:\s]+`, case-insensitive, as `conventional-commits-parser`
7.1.0 with issue prefix `#`). Lengths in these rules are UTF-16 code units (`String.length`), as
commitlint measures; the base check keeps today's code points. A rule set to `"error"` adds an error, `"warning"` a warning printed as
`warning: <text>`; messages are commitlint's, with the rule name in brackets:

| Rule | Fails when | Message |
|---|---|---|
| `body-leading-blank` | a body exists and the line after the header is not empty | `body must have leading blank line` |
| `body-max-line-length` | a body line is longer than 100 and contains no `\bhttps?://\S+` | `body's lines must not be longer than 100 characters` |
| `footer-leading-blank` | a footer exists and the line before it is not empty | `footer must have leading blank line` |
| `footer-max-line-length` | a footer line is longer than 100 and contains no `\bhttps?://\S+` | `footer's lines must not be longer than 100 characters` |
| `header-max-length` | the header (after `squashSuffix`) is longer than the mode's limit | `header must not be longer than <limit> characters, current length is <n>` |
| `header-trim` | the header starts or ends with white space | `header must not start with whitespace`, `... end with whitespace` or `... be surrounded by whitespace` |
| `subject-case` | D7 | `subject must not be sentence-case, start-case, pascal-case, upper-case` |
| `subject-empty` | the subject is empty | `subject may not be empty` |
| `subject-full-stop` | the header ends in `.` but not `...`, and does not end at its colon | `subject may not end with full stop` |
| `type-case` | the type is not lower case | `type must be lower-case` |
| `type-empty` | the type is empty | `type may not be empty` |
| `type-enum` | the type is not empty and not in `types` | `type must be one of [<types joined by ", ">]` |

The header in these rules is the one the mode picked (D2), before trimming for `header-trim`. In
`--file` mode, comment lines and the scissors tail are already removed. Rules with no subject, type or
body to check pass, as commitlint's do.

### D7. subject-case without es-toolkit

config-conventional forbids `sentence-case`, `start-case`, `pascal-case` and `upper-case`. For a subject
that starts with a letter, each of these four transforms leaves the subject unchanged only when its first
character is already upper case, and `sentence-case` (upper-first) is implied by the other three. So the
rule reduces to: when the raw subject's first character is a cased letter (`\p{Ll}`, `\p{Lu}`,
`\p{Lt}`), remove quoted and backticked spans (`` `.*?` ``, `".*?"`, `'.*?'`) and trim; fail when the
result is empty, starts with a digit, or its first UTF-16 code unit equals that unit's `toUpperCase()`
(the exact `upperFirst` test). A title-case first letter passes, as `upperFirst` changes it. Unit tests take the cases from commitlint's own
`subject-case` tests that apply to the `never` form.

### D8. Compatibility layer and the `check-commit-msg` wrapper

`src/commits/lib/message.mts` exports today's names with today's signatures over the default settings:
`checkCommitMsg(text, mode, commentChar = '#'): string | null` (finding texts joined by `\n`, or null;
`unknown mode: '<mode>'` thrown for another mode), `gitCommentChar(cwd, run)`, `readCommitFile(path)`,
`checkHeader`, `SCISSORS_TAIL`, `HEADER_LIMIT`, `TITLE_LIMIT`, `COMMIT_TYPES`. The CLI uses the same
code, so the compatibility layer is the default path, not a second implementation.

`scripts/skills/commit-msg.mts` keeps only `checkCommitMsgCli(path, text, run)`, now async. It checks
"exactly one of PATH or --text" itself, then resolves the copy from its own location,
`resolve(import.meta.dirname, '../../.agents/harness/commits/cli.mjs')`, with no git call (the fixtures
copy `scripts/` and `.agents/harness/commits/` side by side), checks that it exists, imports it with `await import(pathToFileURL(path).href)` into a local interface
`{ main(argv: string[], io: { out, err, run }): Promise<number> }`, and returns
`main(['lint', '--file', path] | ['lint', '--title', text], { out, err, run })`. `err` writes through
`console.error` without the trailing newline. `scripts/skills.mts` awaits it.

Alternative: spawn `node cli.mjs` — rejected, the unit preload blocks child processes and the wrapper's
unit cases run in process.

### D9. The PR-title workflow

```yaml
- name: Check the PR title against Conventional Commits
  run: |
    if [ -f .agents/harness/commits/cli.mjs ]; then
      node .agents/harness/commits/cli.mjs lint --title "$TITLE"
    else
      node scripts/skills.mts check-commit-msg --text="$TITLE"
    fi
  env:
    TITLE: ${{ github.event.pull_request.title }}
```

The checkout stays at `base.sha` with `persist-credentials: false`. In this change's own PR the base has
no copy, so the old checker runs; it gives the same verdict for a one-line title. From the next PR on,
the copied validator runs. This PR's CI run therefore shows the fallback branch; the copied-validator
branch is proved by the integration test that runs the step's `run` text in a fixture with the copy
(D12). The PR report says so. The title stays data: it is only ever an environment variable expanded in
double quotes. The skill's Onboard section gives other repositories the same shape with their previous
checker in the `else` branch, and says the `else` branch can go once the base always has the copy.

### D10. Install, check and this repository's onboarding

`install` and `update` use `installTool` and `ensureSection(repoRoot, 'commits', {})`, refuse before
writing when the existing section is invalid, and need no other tool (not a handler). `check` is
`checkTool` plus the section's errors and a missing section. This repository:

- `.agents/harness.json` gets `"commits": {}`; `.agents/harness/commits/` and the lock come from
  `pnpm run harness:update`, whose chain gains the commits `update`.
- `.githooks/commit-msg`: `exec node "$(git rev-parse --show-toplevel)/.agents/harness/commits/cli.mjs"
  lint --file "$1"`.
- `validate.yml` runs `node .agents/harness/commits/cli.mjs check` after the other install checks.
- `scripts/affected.mts` adds the commits `check` to the install checks (the full lists and the
  `.agents/harness.json` / `.agents/harness/**` selection), as for `instruction-files`, and two runtime
  edges to `RUNTIME_EDGES`: `['scripts/skills/commit-msg.mts',
  ['skills/agent-harness-commits/assets/commits/cli.mjs']]` (the wrapper loads the copy through
  `pathToFileURL`) and `['tests/integrations/scripts/skills.test.mts',
  ['skills/agent-harness-commits/assets/commits/cli.mjs']]` (its fixtures copy and run the tool). The
  edge targets the built asset, which the graph scans and maps to `src/commits/cli.mts` through its
  generated header, following its `lib/*.mjs` imports; `harness:update` changes the asset together with
  the `.agents` copy, and `check` catches a hand-edited copy. So a change under `src/commits/` selects
  `scripts/skills/commit-msg.test.mts`, `scripts/skills.test.mts` and that integration test.
  `scripts/affected.test.mts` gets a case for it, and `scripts/verify.test.mts` its updated
  `FULL_CHECKS` and `fullUnits` expectations with the commits `check`.
- Registration: `src/build.json`, `package.json` (`harness:update`, `test:tools` integration glob
  `tests/integrations/commits/**`), `.claude-plugin/marketplace.json`, `README.md` Skills table,
  `.agents/hooked-rules/repo-harness-tools.md` skill list, `tests/support/assets.mts`, the
  `scripts/skills/pages.test.mts` harness list, `tests/integrations/build/` vendored lists,
  `scripts/skill-tests/agent-harness-commits.test.mts`.

### D11. The skill

`skills/agent-harness-commits/SKILL.md`, following `agent-harness-instruction-files`: description
starting "Use when"; Onboard (untrusted-checkout warning, install, settings table with veles's and
line-mcp's example sections, the git hook line, the PR-title workflow with the base-commit fallback, the
CI range command `lint --range "$BASE..$HEAD"`), Update, Remove, and Check. The two example sections:

- veles: `{"scope": "[a-z0-9][a-z0-9./-]*", "titleMax": 100, "squashSuffix": true,
  "breakingNeedsBang": true, "blankSecondLine": true, "pass": ["^Merge ", "^Revert \"", "^fixup! ",
  "^squash! ", "^amend! "]}`. veles checks the PR title and body as one message with a 100-character
  limit; with this tool that is `--file` on a written file, or `--title` with the body. The skill names
  what differs from veles's `--message` mode: `--file` applies pass patterns, removes comment lines and
  passes an empty message. Task `/3` chooses.
- line-mcp: `{"types": ["feat", "fix", "refactor", "test", "docs", "chore", "ci", "build", "perf"],
  "scope": ".*", "titleMax": 100, "pass": ["^Merge (branch|pull request|remote-tracking branch)\\b"],
  "conventional": {<the ten error rules>: "error", "body-leading-blank": "warning",
  "footer-leading-blank": "warning"}}`. commitlint allows any scope and a 100-character header.

The onboarding tasks (`/3`, `/4`) own the final sections; these are their starting points.

Unit tests use these two sections for the per-setting cases (criterion 2).

### D12. Tests

- Unit (`src/commits/**/*.test.mts`, no outside program): the moved rule cases (D8), one test per
  setting with a matching and a violating message, one per conventional rule (including a long URL line
  passing the line-length rules, an emoji header measured in UTF-16 units, and a `Signed-off-by:`
  trailer starting the footer), the subject-case table, settings validation, CLI argument handling with
  a fake runner and an explicit `--repo`.
- Integration (`tests/integrations/commits/`, throwaway git repos): every moved rule case against the
  copied `cli.mjs` (criterion 1); `--range` with one bad commit naming it, with a merge commit and a
  `fixup!` commit passing; `--title` with a title and body whose footer is bad (`breakingNeedsBang`),
  naming it; install, repeat, update, edited copy and tampered `check` as for `instruction-files`. These
  use only Node built-ins and run under `test:tools` on Node 24.0.0.
- `tests/integrations/scripts/skills.test.mts`: fixtures also copy `.agents/harness/commits/`; the
  real-message tests import from `src/commits/lib/message.mts`; the workflow-line test reads the step
  from `pr-title.yml`; new cases for the fallback branch (a fixture without the copy whose
  `scripts/skills.mts` is a stub recording its arguments, standing in for the base's own checker, since
  the current wrapper would report the missing copy) and the missing-copy error; the hook rejecting
  a bad header after `install-hooks` now goes through the copied validator (its existing hook tests,
  in this file, prove it).

## Risks / Trade-offs

- [The permissive parse and footer split differ from `conventional-commits-parser` in corner cases]
  → limited to the twelve named rules; the line-mcp onboarding (`/4`) runs its history through `--range`
  and reports differences there.
- [Duplicate reasons when a conventional rule overlaps a base setting] → on purpose and documented in
  the skill; a repository can turn the conventional rule off.
- [The PR-title fallback branch is dead code after this PR] → kept small and named in the skill; a later
  change may drop it.
- [The wrapper imports a copied `.mjs` at run time] → loaded lazily and only by `check-commit-msg`; a
  missing copy is a named error, not a crash of other subcommands.

## Migration Plan

None for users: this repository's section is `{}`, which keeps today's rules. Rollback is reverting the
PR; nothing else reads the `commits` section.

## Open Questions

None.
