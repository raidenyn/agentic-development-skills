## ADDED Requirements

### Requirement: Protected paths in a rule file
`protects` SHALL hold paths relative to the repository root, written with forward slashes. A path SHALL cover the file or folder it names and everything below it, with or without a trailing `/`. A path that is empty, is absolute, has an empty, `.` or `..` segment, or holds a `\` or a `*` SHALL be an error of that rule naming `protects`. `protects` SHALL be enough on its own for a rule to be valid.

#### Scenario: Only protected paths
- **WHEN** a rule has `protects: ["dist/"]` and no other list
- **THEN** the rule parses

#### Scenario: Pattern instead of a path
- **WHEN** a rule has `protects: ["dist/**"]`
- **THEN** that rule is an error naming `protects`

#### Scenario: Path outside the repository
- **WHEN** a rule has `protects: ["../other"]` or `protects: ["/etc"]`
- **THEN** that rule is an error naming `protects`

### Requirement: Denial of an edit of a protected path
At `tool.before` of kind `edit`, the handler SHALL deny the call when one of the event's `files` is covered by a rule's `protects`. It SHALL deny every such call, whether or not the rule was delivered before, and SHALL read and write no ledger or session record for the denial. A call that touches no protected path SHALL NOT be denied by `protects`.

#### Scenario: Edit below a protected folder
- **WHEN** a rule has `protects: [".agents/harness/"]` and an edit call names `.agents/harness/lock.json`
- **THEN** the call is denied with the rule's text

#### Scenario: Retry
- **WHEN** the same call is made again in the same context
- **THEN** it is denied again

#### Scenario: Rule already delivered
- **WHEN** the rule also lists a skill that was invoked earlier in this context
- **THEN** the edit is still denied

#### Scenario: Neighbor with the same beginning
- **WHEN** the edit call names `.agents/harness.json` or `.agents/harness-notes/a.md`
- **THEN** it is not denied

#### Scenario: One protected file among several
- **WHEN** an OpenCode `patch` call updates `src/a.ts` and deletes `.agents/harness/lock.json`
- **THEN** the whole call is denied

### Requirement: Denial text of a protected path
The denial SHALL hold, for each rule that protects a touched path and in rule-name order, the rule's text, a blank line and a line that says the edit was not made and names the protected files it touches. The line SHALL name at most five files and give the number of the others. The denial SHALL be at most 9000 UTF-8 bytes; a longer one SHALL be truncated and end with `…`, never dropped. The rule of "Joined and capped texts" that leaves out a rule that does not fit SHALL NOT apply to this denial.

#### Scenario: File named
- **WHEN** an edit of `.agents/harness/lock.json` is denied
- **THEN** the denial names `.agents/harness/lock.json` after the rule's text

#### Scenario: Many files
- **WHEN** a patch touches seven files below a protected folder
- **THEN** the denial names five of them and says `and 2 more`

### Requirement: Writes a protected path does not stop
`protects` SHALL NOT deny a shell call, so a tool's `install` and `update` and a pin script can change a protected path. The `agent-harness-hooked-rules` skill SHALL list what the gate does not see: shell writes, tools of kind `other` such as MCP tools, a path that reaches the file through a symlink or in another letter case, a file of another checkout, and an OpenCode `patch` under a hook runtime older than 0.11.0. It SHALL say that the tools' `check` finds a changed copy afterwards.

#### Scenario: Shell write
- **WHEN** a rule protects `.agents/harness/` and `sed -i s/a/b/ .agents/harness/lock.json` is about to run
- **THEN** `protects` does not deny it

#### Scenario: Open paths documented
- **WHEN** a reader opens the skill's `SKILL.md`
- **THEN** a section on protected paths lists each of these cases

### Requirement: What a shipped rule needs
A shipped rule is a preset a repository opts into by name, and the skill SHALL state what each one needs: `commit-types` the `commits` tool, `push-verified` the verify gate, `search-first` a `repo-search` command, `superspec-finalize` Superspec and the stop predicate `superspec-finalize-pending`, `conductor-run` the project conductor and the stop predicate `conductor-phase-open`, `head-review-ready` the `head-review` proof.

#### Scenario: Needs documented
- **WHEN** a reader opens the skill's shipped-rules reference
- **THEN** it lists each shipped rule with what it needs

### Requirement: Body of the commit-types rule
`commit-types` SHALL have a body that gives the Conventional Commits form and the types the `commits` tool allows by default, without this repository's release rules or title length.

#### Scenario: Default types
- **WHEN** the rule's body is read
- **THEN** it names the Conventional Commits form and the default types, and neither a version bump nor a title length

### Requirement: The harness-read-only rule
`harness-read-only` SHALL protect `.agents/harness/` and be delivered at the skills `agent-harness-hook-runtime`, `agent-harness-verify-gate`, `agent-harness-hooked-rules`, `agent-harness-instruction-files`, `agent-harness-commits` and `harness-setup`. Its text SHALL say that the folder is an installed release of the tools, that it is never edited by hand, and that it changes only through a tool's `install` or `update` or the repository's own script that pins a release.

#### Scenario: Edit of the installed tools
- **WHEN** a repository enables `harness-read-only` and an agent's edit call names `.agents/harness/lock.json`
- **THEN** the call is denied with the rule's text

#### Scenario: Update of the installed tools
- **WHEN** the same repository's agent runs `node <skill>/assets/hooked-rules/cli.mjs update --repo .` in a shell call
- **THEN** the rule does not deny it

## MODIFIED Requirements

### Requirement: Rule file format
A rule file SHALL open with a `---` frontmatter block holding only `pointer` (a required, non-empty, double-quoted scalar) and the lists `skills`, `commands`, `gates`, `stops`, `protects`, `requires` and `exempt`. A list SHALL be a flow list (`["a"]`) or a block list (`  - "a"`) of double-quoted strings using only the escapes `\"` and `\\`. Each regex in `commands`, `gates` and `exempt` SHALL compile as a JavaScript `u`-flag pattern.

#### Scenario: Frontmatter errors
- **WHEN** a rule's frontmatter holds a tab, an indented line, a duplicate key or an empty list, or none of `skills`, `commands`, `gates`, `stops` and `protects` has an entry
- **THEN** that rule is an error

#### Scenario: Invalid regex
- **WHEN** a rule has `commands: ["("]`
- **THEN** that rule is an error naming `commands`

### Requirement: The shipped rule set
The tool SHALL ship these rules, each written in the named module's `rules/` folder: `commit-types` (`commits`), `push-verified`, `search-first` and `harness-read-only` (`hooked-rules`), `superspec-finalize` (`superspec-guards`), `conductor-run` and `head-review-ready` (`execution`). This repository SHALL enable all of them. A test SHALL parse every shipped rule with the tool's own rule reader and fail on an invalid one.

#### Scenario: The set is in the built tool
- **WHEN** the build runs
- **THEN** `dist/skills/harness-setup/assets/hooked-rules/rules/` holds exactly `commit-types.md`, `conductor-run.md`, `harness-read-only.md`, `head-review-ready.md`, `push-verified.md`, `search-first.md` and `superspec-finalize.md`

#### Scenario: Read-only rule at setup
- **WHEN** an agent loads the skill `harness-setup` in a repository that enables `harness-read-only`
- **THEN** the rule is delivered

#### Scenario: A rule without this repository's policy
- **WHEN** `modules/commits/rules/commit-types.md` is read
- **THEN** its body names neither a version bump nor a title length

#### Scenario: One text per shipped rule
- **WHEN** `.agents/hooked-rules/` is compared with the shipped rule names
- **THEN** it holds no `<name>.md` or `repo-<name>.md` for any of them

#### Scenario: An invalid shipped rule
- **WHEN** a file under a module's `rules/` folder has an unknown frontmatter key
- **THEN** the test that parses the shipped rules fails and names the file

#### Scenario: All enabled here
- **WHEN** the `rules` array in this repository's `.agents/harness.json` is compared with the shipped rule names
- **THEN** it holds every one of them
