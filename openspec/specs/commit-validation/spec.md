# commit-validation Specification

## Purpose
Check commit messages and PR titles against Conventional Commits with one dependency-free Node
validator, shipped as a skill and copied into each repository, whose per-repository settings reach a
team's own rules without a second implementation.

## Requirements

### Requirement: Lint command and inputs
The tool `commits` SHALL provide `lint` with exactly one input: `--file PATH` (a commit message file, as git's commit-msg hook passes it), `--title TEXT` (a PR title, or a title and body as one text) or `--range A..B` (every commit of `git rev-list --no-merges A..B`, oldest first), plus an optional `--repo DIR` whose default is three levels up from the copied folder `.agents/harness/commits/`, else the git top level of the working directory. The argument after `--file`, `--title`, `--range` or `--repo` SHALL always be taken as its value, even when it starts with `-`. A missing input, more than one input, an unknown argument or a flag without a value SHALL print a usage line to stderr and exit 2. The range SHALL reach git after `--end-of-options`, so a range starting with `-` is never read as an option. The tool SHALL use only Node built-ins, and `lint` SHALL write no file.

#### Scenario: Two inputs
- **WHEN** `lint --file msg --title "feat: x"` runs
- **THEN** it prints the usage line and exits 2

#### Scenario: A title that starts with a dash
- **WHEN** `lint --title --help` runs with default settings
- **THEN** it checks `--help` as the header, prints the invalid-header message and exits 1

### Requirement: Output and exit codes
`lint` SHALL print each error reason to stderr and exit 1 when there is at least one error; it SHALL print each warning to stderr as `warning: <reason>` and warnings SHALL NOT change the exit code; it SHALL print nothing and exit 0 when there is no finding. In `--range` mode git SHALL run in the `--repo` directory, and every finding line, each line of a multi-line reason included, SHALL start with `<sha> <header>: `, `<sha>` being the first 7 characters of the commit id, before `warning: ` for a warning. A `--file` that cannot be read or is not valid UTF-8 SHALL print `error: cannot read <PATH>: <reason>` and exit 1; a failing git command in `--range` mode SHALL print `error: git <args>: <stderr line>` and exit 1.

#### Scenario: Warning only
- **WHEN** `body-leading-blank` is `"warning"` and the message `feat: x\nbody` is checked with `--file`
- **THEN** it prints `warning: body must have leading blank line [body-leading-blank]` and exits 0

#### Scenario: Range names the bad commit
- **WHEN** a range holds `feat: a`, `update stuff` and `feat: c`
- **THEN** `lint --range` prints lines starting with the short sha of `update stuff` and its header, and exits 1

#### Scenario: Merge and autosquash commits in a range
- **WHEN** a range holds a merge commit and a `fixup! feat: a` commit, and nothing else
- **THEN** `lint --range` exits 0 with default settings

### Requirement: Modes
In `--file` mode the text SHALL be read with a BOM kept and CRLF and lone CR turned into LF; comment lines (the comment character from `git config core.commentString`, else `core.commentChar`, `auto` or unset meaning `#`, looked up in the working directory after the file is read) and everything from git's scissors line SHALL be removed; the header SHALL be the first line that is neither blank nor a comment; an empty message SHALL pass. In `--title` mode the first line, trailing newlines removed, SHALL be the header and later lines the body; comment lines SHALL NOT be removed and pass patterns SHALL NOT apply. In `--range` mode each commit's message SHALL be read with `git log -1 --format=%B <sha>`, nothing SHALL be removed, the header SHALL be the first non-blank line, and an empty message SHALL pass. The header limit SHALL be `headerMax` in `--file` and `--range` modes and `titleMax` in `--title` mode. A header that matches a pass pattern in `--file` or `--range` mode SHALL pass with no finding.

#### Scenario: Scissors and a custom comment character
- **WHEN** `core.commentChar` is `;` and the file holds `; comment`, `feat: x` and, after the scissors line `; ------------------------ >8 ------------------------`, `garbage`
- **THEN** `lint --file` exits 0

#### Scenario: Title and body as one text
- **WHEN** `breakingNeedsBang` is `true` and `lint --title` gets `feat: x\n\nBREAKING CHANGE: y`
- **THEN** it prints the BREAKING CHANGE reason and exits 1

#### Scenario: Merge-style title
- **WHEN** `lint --title "Merge branch 'feature'"` runs with default settings
- **THEN** it exits 1 with the invalid-header message

### Requirement: Default rules are today's
With no settings, `lint --file` and a one-line `lint --title` SHALL give the same verdict and the same stderr text as `node scripts/skills.mts check-commit-msg` gave before this change: the header pattern `^(feat|fix|perf|docs|chore|ci|build|refactor|test|style|revert)(\([a-z0-9-]+\))?!?: \S.*`; a 100-code-point header limit in file mode and 92 in title mode, checked before the pattern, with the message `header is <n> characters (max <m>)`; the three-line invalid-header message `invalid commit header: '<header>'`, `expected '<type>(<scope>)!: <subject>', e.g. 'feat: add sandbox checks'`, `types: <types joined by ", ">`; and the pass prefixes `Merge `, `Revert "`, `Reapply "`, `fixup! `, `squash! `, `amend! ` in `--file` and `--range` modes, never in `--title` mode.

#### Scenario: The moved cases
- **WHEN** every message case (the title-mode, emoji, file-mode and scissors cases) of the former `scripts/skills/commit-msg.test.mts` runs against the copied `cli.mjs`
- **THEN** each gives the verdict and message it gave before

#### Scenario: Emoji counted as code points
- **WHEN** a title has 93 code points, some of them emoji, and matches the pattern
- **THEN** `lint --title` prints `header is 93 characters (max 92)` and exits 1

### Requirement: Settings
The tool SHALL read the `commits` section of `.agents/harness.json`. A missing file or section SHALL mean `{}`. The keys SHALL be `types` (non-empty array of lower-case words; default the eleven types above), `scope` (a regular expression source for the text inside the parentheses, compiled with the `u` flag only; default `[a-z0-9-]+`), `headerMax` (positive integer; default 100), `titleMax` (positive integer; default 92), `squashSuffix` (boolean; default `false`), `breakingNeedsBang` (boolean; default `false`), `blankSecondLine` (boolean; default `false`), `pass` (array of regular expression sources, each compiled with the `u` flag only; when set it replaces the default pass prefixes) and `conventional` (object of rule name to `"error"`, `"warning"` or `"off"`; default `{}`). An unknown key, a value of the wrong type, an invalid regular expression or an unknown rule name or severity SHALL make `lint` print one `error: .agents/harness.json: <problem>` line per problem and exit 1 without checking any message.

#### Scenario: veles scope
- **WHEN** `scope` is `[a-z0-9][a-z0-9./-]*` and the header is `feat(app/ui.v2): x`
- **THEN** `lint --file` exits 0, while with default settings it exits 1

#### Scenario: line-mcp types
- **WHEN** `types` lists the nine types without `style` and `revert`, and the header is `style: x`
- **THEN** `lint --file` exits 1 with the invalid-header message whose types line lists the nine types

#### Scenario: Unknown key
- **WHEN** the section is `{"typs": []}`
- **THEN** `lint` prints an error naming `typs` and exits 1

#### Scenario: Replaced pass patterns
- **WHEN** `pass` is `["^Merge (branch|pull request|remote-tracking branch)\\b"]` and the header is `fixup! feat: x`
- **THEN** `lint --file` exits 1

### Requirement: Squash suffix
When `squashSuffix` is `true`, one trailing ` (#<digits>)` SHALL be removed from the header before the length limit, the pattern and `header-max-length` are applied; the invalid-header message SHALL still show the original header.

#### Scenario: Suffix not counted
- **WHEN** `squashSuffix` is `true` and the header is a valid 100-code-point header followed by ` (#123)`
- **THEN** `lint --file` exits 0, while with `squashSuffix` `false` it exits 1 with the length message

### Requirement: Breaking change needs a bang
When `breakingNeedsBang` is `true`, a body line starting `BREAKING CHANGE:` or `BREAKING-CHANGE:` SHALL fail unless the header, after `squashSuffix`, matches the header pattern with `!` before `: `; it SHALL fail with `a BREAKING CHANGE footer requires '!' in the header, e.g. '<type>(<scope>)!: ...'`, using the header's own type and scope when it matches the pattern and `<type>(<scope>)` otherwise.

#### Scenario: Missing bang
- **WHEN** `breakingNeedsBang` is `true` and the message is `feat(api): x`, a blank line, `BREAKING CHANGE: y`
- **THEN** `lint --file` fails with `a BREAKING CHANGE footer requires '!' in the header, e.g. 'feat(api)!: ...'`

#### Scenario: With a bang
- **WHEN** the header is `feat(api)!: x` and the same footer follows
- **THEN** `lint --file` exits 0

### Requirement: Blank second line
When `blankSecondLine` is `true`, the line right after the header, when it exists and is not blank (in `--file` mode after comment and scissors removal), SHALL fail with `the second line must be blank (separate header from body)`.

#### Scenario: Body glued to the header
- **WHEN** `blankSecondLine` is `true` and the message is `feat: x\nbody`
- **THEN** `lint --file` fails with the second-line message

### Requirement: Config-conventional rules
The `conventional` setting SHALL turn on any of `body-leading-blank`, `body-max-line-length`, `footer-leading-blank`, `footer-max-line-length`, `header-max-length`, `header-trim`, `subject-case`, `subject-empty`, `subject-full-stop`, `type-case`, `type-empty` and `type-enum`, each as an error or a warning, with `@commitlint/config-conventional` 21's values: 100 for the line-length rules, the header limit of the mode (`headerMax` or `titleMax`) for `header-max-length`, `types` for `type-enum`, `.` for the full stop, lower case for the type, and the forbidden subject cases sentence, start, pascal and upper case. The rules SHALL run on a permissive parse of the header, `^(\w*)(?:\((.*)\))?!?: (.*)$`, and on the body and footer as `conventional-commits-parser` 7.1.0 splits them with issue prefix `#`: the footer starts at the first line after the header matching `^\s*(?:BREAKING CHANGE|[\w-]+)(?::\s+|\s+#).+` or `^[\s|*]*(BREAKING CHANGE|BREAKING-CHANGE)[:\s]+`, case-insensitive. Lengths in these rules SHALL be UTF-16 code units, and a line containing `\bhttps?://\S+` SHALL pass the line-length rules. Each failing rule SHALL add its own line `<commitlint message> [<rule>]` after the base check's and the body rules' reasons, rules in alphabetical order; the base check SHALL still run and keep its message.

#### Scenario: One violation per rule
- **WHEN** only one rule is on, as `"error"`, and a message that violates it is checked
- **THEN** `lint` exits 1 and prints that rule's message with its name in brackets

#### Scenario: Subject case
- **WHEN** `subject-case` is on and the header is `feat: Add thing`
- **THEN** `lint` prints `subject must not be sentence-case, start-case, pascal-case, upper-case [subject-case]`; for `feat: add Thing` and `feat: \`Foo\` bar` it prints nothing for that rule

#### Scenario: Long URL line
- **WHEN** `body-max-line-length` is on and a body line of 140 characters contains `https://example.com/x`
- **THEN** that rule reports nothing

#### Scenario: Trailer starts the footer
- **WHEN** `footer-leading-blank` is `"warning"` and the message is `feat: x`, a blank line, `body`, `Signed-off-by: a`
- **THEN** `lint` prints `warning: footer must have leading blank line [footer-leading-blank]` and exits 0

#### Scenario: Base check and rule together
- **WHEN** `type-case`, `subject-case` and `subject-full-stop` are on and the header is `Feat: X.`
- **THEN** `lint` prints the invalid-header message, then the `subject-case`, `subject-full-stop` and `type-case` lines, and exits 1

### Requirement: Subject case detection
`subject-case` SHALL pass when the raw subject's first character is not a cased letter (`\p{Ll}`, `\p{Lu}`, `\p{Lt}`). Otherwise the subject with every `` `…` ``, `"…"` and `'…'` span removed and trimmed SHALL fail when it is empty, starts with a digit, or its first UTF-16 code unit equals that unit's `toUpperCase()`, as commitlint's `upperFirst` compares.

#### Scenario: Title-case letter
- **WHEN** `subject-case` is on and the subject starts with `ǅ` (U+01C5)
- **THEN** that rule reports nothing

### Requirement: Commits tool commands and skill
The skill `harness-setup` SHALL ship the tool under `assets/commits/` with `tool.json` `{"name": "commits", "version": "<x.y.z>", "handler": false, "plugin": 1}`. `install` and `update`, run from the skill folder, SHALL copy the tool into `.agents/harness/commits/`, record it in the lock, add `"commits": {}` when the section is missing, refuse before writing anything when the existing section is invalid, and need no other tool. `check`, run from the copied folder, SHALL report drifted copies against the lock, a missing section (`no "commits" section; run install`) and every section problem, and exit 1 on any. The tool SHALL write no git or host hook config. The `SKILL.md` of `agent-harness-commits` SHALL have a Config section with the settings table, a Check section and the untrusted-checkout warning, and no Onboard, Update or Remove section. `harness-setup`'s `references/commits.md` SHALL have the Onboard, Update and Remove sections; its Onboard SHALL show the git hook line, the PR-title workflow that runs the copied validator from the base commit with a fallback to the repository's previous checker when the base has no copy, the CI range command and starting sections for veles's and line-mcp's rules; the veles section SHALL name the differences from veles's `--message` mode (pass patterns, comment removal and the empty message in `--file` mode) so its onboarding decides them.

#### Scenario: Setup and settings are apart
- **WHEN** `agent-harness-commits`'s `SKILL.md` and `harness-setup`'s `references/commits.md` are read
- **THEN** the first has the Config and Check sections and none of Onboard, Update and Remove, and the second has those three and names the first for the settings

#### Scenario: Install adds the section
- **WHEN** `install` runs in a git repository whose `.agents/harness.json` has no `commits` section
- **THEN** the tool is copied, the lock lists it and the section `"commits": {}` is added

#### Scenario: Tampered check
- **WHEN** a copied file under `.agents/harness/commits/` is edited and `check` runs
- **THEN** it names the file and exits 1

### Requirement: Commit rule for agents
The tool `commits` SHALL ship the rule `commit-types` as `rules/commit-types.md`, written in `modules/commits/rules/`, so the tool is also a plug-in of the rule engine that offers no stop, proof or guard. Its body SHALL give the Conventional Commits form and the types the tool allows by default, without this repository's release rules or title length. `install`, `update` and `check` SHALL work in a repository without the rule engine, where the rule is not delivered, and SHALL say nothing about the engine. The `agent-harness-commits` skill SHALL say that delivering the rule needs the rule engine and its name in the `rule-engine` settings.

#### Scenario: Without the engine
- **WHEN** `commits` is installed in a repository with neither the hook runtime nor the rule engine
- **THEN** `install` and `check` pass and no message names a missing tool

#### Scenario: With the engine
- **WHEN** the engine is installed, its settings list `commit-types`, and the agent runs its first `git commit` of a session
- **THEN** the command is denied once with the rule's text

#### Scenario: A rule without this repository's policy
- **WHEN** `modules/commits/rules/commit-types.md` is read
- **THEN** its body names neither a version bump nor a title length
