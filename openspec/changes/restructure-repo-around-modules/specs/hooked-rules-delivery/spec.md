## MODIFIED Requirements

### Requirement: Rule files
The hooked-rules handler SHALL read every `*.md` entry of `.agents/hooked-rules/` as one rule, and every shipped rule the settings enable (Requirement: Shipped rules), all in file-name order. A rule file SHALL be a regular file (not a symlink) of at most 65,536 bytes of valid UTF-8, optionally with a BOM and CRLF or CR line endings. A missing `.agents/hooked-rules/` folder SHALL mean no repository rules; enabled shipped rules are still read. A rule's identity SHALL be its file name, `.md` included, and the sha256 of its raw bytes, for a shipped rule as for a repository rule.

#### Scenario: Flow and block lists
- **WHEN** one rule writes `skills: ["a", "b"]` and another writes `skills:` followed by `  - "a"` and `  - "b"`
- **THEN** both rules list the skills `a` and `b`

#### Scenario: CRLF and BOM
- **WHEN** a rule file starts with a UTF-8 BOM and uses CRLF line endings
- **THEN** it parses, and its body text has LF line endings

#### Scenario: Unknown key
- **WHEN** a rule's frontmatter has `when: "x"`
- **THEN** that rule is an error naming the key, and the other rules still deliver

#### Scenario: Symlinked rule
- **WHEN** `.agents/hooked-rules/a.md` is a symlink
- **THEN** that rule is an error and is not read

#### Scenario: Missing folder
- **WHEN** the folder is missing
- **THEN** there are no repository rules and no error, and a shipped rule the settings enable is still delivered

### Requirement: Config section and rules folder
`install` and `update` SHALL add an empty `hooked-rules` section to `.agents/harness.json` when it is missing, keep an existing section unchanged, and create `.agents/hooked-rules/` when it is missing. The section SHALL accept only the keys `stops`, as the stop reminder's config defines it, and `rules`, an array of shipped rule names without repeats (Requirement: Shipped rules). Any other key, an invalid `stops` value, a `rules` value that is not an array of strings, a repeated name, or a name the installed tool does not ship SHALL be an error for `install`, `update` and `check`.

#### Scenario: Unknown config key
- **WHEN** `.agents/harness.json` has `"hooked-rules": {"x": 1}` and `install` runs
- **THEN** it exits non-zero naming `x`

#### Scenario: Update keeps the switch
- **WHEN** the section is `{"stops": ["superspec-finalize-pending"]}` and `update` runs
- **THEN** the section is unchanged

#### Scenario: An unknown shipped rule
- **WHEN** the section is `{"rules": ["no-such-rule"]}` and `check` runs
- **THEN** it exits non-zero and names `no-such-rule`

### Requirement: Pointer block
`node .agents/harness/hooked-rules/cli.mjs pointers` SHALL write into the root `AGENTS.md` a block between `<!-- hooked-rules:begin -->` and `<!-- hooked-rules:end -->`, with one line `- <pointer> — <path>` per rule in name order, `<path>` being `.agents/hooked-rules/<file>` for a repository rule and `.agents/harness/hooked-rules/rules/<file>` for an enabled shipped rule, right under the heading `## Hook-delivered rules`. A missing block SHALL be appended; an existing one replaced in place, keeping line endings. Duplicate or unpaired markers, or an invalid rule, SHALL make it fail and write nothing.

#### Scenario: Block added
- **WHEN** `AGENTS.md` has no block and two valid rules exist
- **THEN** `pointers` appends the heading and a block with two lines in name order, and `pointers --check` passes

#### Scenario: Invalid rule
- **WHEN** one rule file is invalid and `pointers` runs
- **THEN** it exits non-zero naming the file, and `AGENTS.md` is unchanged

#### Scenario: Missing heading
- **WHEN** the block exists but the line before the begin marker is not `## Hook-delivered rules`
- **THEN** `pointers` writes the heading right before the marker

#### Scenario: A shipped rule in the block
- **WHEN** the settings enable the shipped rule `commit-types` and `pointers` runs
- **THEN** the block has the line `- <pointer> — .agents/harness/hooked-rules/rules/commit-types.md`

## ADDED Requirements

### Requirement: Shipped rules
The built and installed `hooked-rules` tool SHALL hold shipped rules as `rules/<name>.md` in its own folder, in the rule file format. A shipped rule SHALL be read only when the `rules` array of the `hooked-rules` settings names it, and it SHALL then behave as a repository rule file `<name>.md` with the same bytes would. When `.agents/hooked-rules/<name>.md` exists, it SHALL be used and the shipped rule of that name SHALL NOT be read. With no `rules` key, no shipped rule SHALL be read, so a repository onboarded before this change behaves as before. An enabled shipped rule that is invalid SHALL be reported as an invalid rule file is, with its installed path; that includes a shipped rule whose `stops` names a predicate the settings do not switch on. The settings name a shipped rule without `.md`; the rule's name everywhere else is its file name. The handler SHALL read the `rules` key at every event and in the session-start report, as it reads `stops`, and `install`, `update`, `check` and `pointers` SHALL read the same merged set.

#### Scenario: Enabled by name
- **WHEN** the settings are `{"rules": ["push-verified"]}`, `.agents/hooked-rules/` is empty, and an agent runs `git push` with no passing verify
- **THEN** the push is denied with the text of the shipped `push-verified` rule

#### Scenario: Not enabled
- **WHEN** the settings have no `rules` key and `.agents/hooked-rules/` is empty
- **THEN** no rule is delivered and no command is denied

#### Scenario: A repository file with the same name
- **WHEN** the settings enable `commit-types` and `.agents/hooked-rules/commit-types.md` exists
- **THEN** the repository file's text is delivered and the shipped text is not

#### Scenario: A shipped rule needs a stop predicate
- **WHEN** the settings are `{"rules": ["conductor-run"]}` with no `stops` key and `check` runs
- **THEN** it exits non-zero, names `.agents/harness/hooked-rules/rules/conductor-run.md` and shows the `stops` setting that switches `conductor-phase-open` on

#### Scenario: Enabled with its predicate
- **WHEN** the settings are `{"stops": ["conductor-phase-open"], "rules": ["conductor-run"]}` and `check` runs
- **THEN** it passes

#### Scenario: Invalid settings at a session start
- **WHEN** the settings are `{"rules": ["no-such-rule"]}` and a session starts
- **THEN** the session-start report names the `.agents/harness.json` error

#### Scenario: The lock covers shipped rules
- **WHEN** `.agents/harness/hooked-rules/rules/commit-types.md` is edited and `check` runs
- **THEN** it fails and names the file

### Requirement: The shipped rule set
The tool SHALL ship these rules, each written in the named module's `rules/` folder: `commit-types` (`commits`), `push-verified`, `search-first` and `harness-read-only` (`hooked-rules`), `superspec-finalize` (`superspec-guards`), `conductor-run` and `head-review-ready` (`execution`). A shipped rule is a preset a repository opts into by name, and the skill SHALL state what each one needs: `commit-types` the `commits` tool, `push-verified` the verify gate, `search-first` a `repo-search` command, `superspec-finalize` Superspec and the stop predicate `superspec-finalize-pending`, `conductor-run` the project conductor and the stop predicate `conductor-phase-open`, `head-review-ready` the `head-review` proof. `push-verified`, `search-first`, `superspec-finalize`, `conductor-run` and `head-review-ready` SHALL have the bytes of this repository's `repo-<name>.md` as it is when this change is made, so the requirements that describe those files hold for the shipped rules too. `commit-types` SHALL have that file's frontmatter, and a body that gives the Conventional Commits form and the types the `commits` tool allows by default, without this repository's release rules or title length. `harness-read-only` SHALL be delivered at the skills `agent-harness-hook-runtime`, `agent-harness-verify-gate`, `agent-harness-hooked-rules`, `agent-harness-instruction-files` and `agent-harness-commits`, and its text SHALL say that `.agents/harness/` is an installed release of the tools, that it is never edited by hand, and that it changes only through a tool's `install` or `update`. A test SHALL parse every shipped rule with the tool's own rule reader and fail on an invalid one.

#### Scenario: The set is in the built tool
- **WHEN** the build runs
- **THEN** `dist/skills/agent-harness-hooked-rules/assets/hooked-rules/rules/` holds exactly `commit-types.md`, `conductor-run.md`, `harness-read-only.md`, `head-review-ready.md`, `push-verified.md`, `search-first.md` and `superspec-finalize.md`

#### Scenario: A rule without this repository's policy
- **WHEN** `modules/commits/rules/commit-types.md` is read
- **THEN** its frontmatter equals that of `.agents/hooked-rules/repo-commit-types.md` and its body names neither a version bump nor a title length

#### Scenario: A shipped rule equals this repository's rule
- **WHEN** `modules/hooked-rules/rules/push-verified.md` is compared with `.agents/hooked-rules/repo-push-verified.md` as it is on the commit before this change
- **THEN** the two files have the same bytes

#### Scenario: An invalid shipped rule
- **WHEN** a file under a module's `rules/` folder has an unknown frontmatter key
- **THEN** the test that parses the shipped rules fails and names the file
