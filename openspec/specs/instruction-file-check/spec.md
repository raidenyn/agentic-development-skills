# instruction-file-check Specification

## Purpose

Check a repository's agent instruction files against that repository's own settings: the `lint` command
of the shipped `instruction-files` tool, its `instruction-files` config section in
`.agents/harness.json`, the finding format and exit codes it prints, the scoped-rule grammar, and how `harness-setup`
onboards, updates and removes it.

## Requirements

### Requirement: Lint command and finding format
The tool `instruction-files` SHALL provide a `lint [--repo DIR]` command, run from the copied folder `.agents/harness/instruction-files/`, that checks the repository's instruction files against the `instruction-files` section of `.agents/harness.json`. It SHALL print one line per finding to stdout as `<severity> <path>: <message>`, `<severity>` being `error` or `warning`, in group order (legacy, root, nodes, node map, `CLAUDE.md`, rules, always-on rules, moved rules, links), and within a group in veles's emission order over the sorted file list (ported tests compare the full ordered output). It SHALL exit 1 when any finding is an error and 0 otherwise, and SHALL print `instruction-files: ok` when there is no finding. A failure to read the repository (not a git work tree, a failing git query) SHALL be one line `error <repo>: <message>` with exit 1, never a stack trace, `<repo>` being the resolved repository path; the work-tree check SHALL run before the config is read. The files checked SHALL be the tracked files plus untracked files git does not ignore, without nested worktree entries.

#### Scenario: Clean repository
- **WHEN** `lint` runs in a repository that meets every configured setting
- **THEN** it prints `instruction-files: ok` and exits 0

#### Scenario: One error
- **WHEN** `lint` runs in a repository whose `AGENTS.md` is over its cap
- **THEN** it prints `error AGENTS.md: has <n> lines; the cap is <cap> lines` and exits 1

#### Scenario: Not a repository
- **WHEN** `lint --repo` names a folder that is not a git work tree
- **THEN** it prints one `error <folder>: <message>` line and exits 1

#### Scenario: Ignored file
- **WHEN** a legacy file is ignored by `.gitignore`
- **THEN** `lint` reports nothing for it, while the same file untracked and not ignored is reported

### Requirement: Config section
The section `instruction-files` SHALL accept only the keys `root` (`path`, `cap`, `lines`), `nodes` (`paths`, `cap`, `lines`), `claudeMd`, `legacy`, `rules` (`dir`, `cap`, `repoCap`, `alwaysOn`, `moved`) and `links` (`rules`, `skills`), each optional, with defaults: `root.path` `AGENTS.md`, `root.cap` 40, `nodes.cap` equal to `root.cap`, empty `lines` and `paths`, `claudeMd` `none`, `legacy` empty, `rules.dir` `.agents/rules`, `rules.cap` 24000, `rules.repoCap` 4096, `links.rules` and `links.skills` false. `rules` and `links` absent SHALL switch their checks off. An unknown key at any level SHALL be an error naming the key and its object; a value of the wrong type, a non-positive cap, a `root.path` containing `/`, a node folder that is absolute, contains `..`, ends in `/` or repeats, two node folders with the same last segment or a last segment `repo`, an unknown `claudeMd` value, a `legacy` key `CLAUDE.md` or equal to or matching `root.path`, a `root.path` of `CLAUDE.md`, a `rules.moved` key that is not a valid `<scope>-<topic>.md` name, and `links.rules` without `rules` SHALL be errors. Other tools' sections SHALL be ignored. Also errors: an empty `root.path` or node folder; a `rules.dir` that is empty, absolute, contains `..` or ends in `/`; a `rules.alwaysOn` entry that is not a flat `repo-<topic>.md` name; a `rules.moved` key that is not a flat `.md` name or a value that is not a relative path without `..`; a `legacy` value that is not a non-empty string. A missing section, or a missing `.agents/harness.json`, SHALL print exactly `error .agents/harness.json: no "instruction-files" section; run install`; an unreadable or non-JSON `.agents/harness.json` SHALL print one line `error .agents/harness.json: <message>`, the message naming the file. When the section has any error, `lint` SHALL print each as `error .agents/harness.json: <message>`, the message carrying no file prefix of its own, run no check and exit 1.

#### Scenario: Unknown key
- **WHEN** the section is `{"root": {"cap": 40, "colour": 1}}` and `.agents/harness.json` also has `"other-tool": {"x": 1}`
- **THEN** `lint` and `check` fail naming `colour` in `instruction-files.root`, and say nothing about `other-tool`

#### Scenario: Missing section
- **WHEN** `.agents/harness.json` has no `instruction-files` key
- **THEN** `lint` prints one error line telling to run install, and exits 1

#### Scenario: Unparsable config file
- **WHEN** `.agents/harness.json` is not valid JSON
- **THEN** `lint` prints one error line naming the file, and exits 1 without a stack trace

#### Scenario: Empty section
- **WHEN** the section is `{}` in a repository with a 30-line `AGENTS.md` and no `CLAUDE.md`
- **THEN** `lint` exits 0

### Requirement: Legacy paths
For each checked file, the first `legacy` pattern it matches SHALL give `error <path>: is a legacy path; <hint>`, the hint being that pattern's value. A pattern ending in `/` SHALL match files under that folder, a pattern without `/` SHALL match that file name in any folder, and any other pattern SHALL match that exact path. A file named `CLAUDE.md` SHALL never get a legacy finding; the `CLAUDE.md` mode decides it.

#### Scenario: Basename anywhere
- **WHEN** `legacy` is `{"CLAUDE.local.md": "remove it"}` and `docs/CLAUDE.local.md` exists
- **THEN** `lint` reports `error docs/CLAUDE.local.md: is a legacy path; remove it`

#### Scenario: Folder prefix
- **WHEN** `legacy` has `.opencode/` and `.opencode/agent/x.md` exists
- **THEN** that file is reported

### Requirement: Root file
The root file `root.path` SHALL exist (else `is missing`), SHALL contain each `root.lines` entry as a whole line after trimming and line-ending normalisation (else `is missing the required line "<line>"`), and SHALL have at most `root.cap` lines (else `has <n> lines; the cap is <cap> lines`). Lines SHALL be counted on LF-normalised text, a final newline not starting a new line.

#### Scenario: Cap boundary
- **WHEN** the cap is 40 and `AGENTS.md` has 40 lines, then 41 lines
- **THEN** 40 lines passes and 41 lines is reported

#### Scenario: Missing notice
- **WHEN** `root.lines` holds a notice line the root file lacks
- **THEN** `lint` reports the root file with that line

#### Scenario: CRLF file
- **WHEN** the root file uses CRLF line endings and holds the notice
- **THEN** no notice finding is reported

### Requirement: Node files
Each folder in `nodes.paths` SHALL hold `<folder>/<root.path>` (else `is a required <root.path> and is missing`). Every present file of that set, and every tracked nested file named `root.path`, SHALL contain each `nodes.lines` entry as a whole line and have at most `nodes.cap` lines, with the root file's messages.

#### Scenario: Missing node file
- **WHEN** `nodes.paths` is `["android"]` and `android/AGENTS.md` does not exist
- **THEN** `lint` reports it as a required file that is missing

#### Scenario: Unlisted nested file still checked
- **WHEN** a tracked `extra/AGENTS.md` is not in `nodes.paths` and lacks a `nodes.lines` entry
- **THEN** `lint` reports the missing line for it

### Requirement: Root node map
The root file's node map SHALL be its lines matching ``^-\s+`<dir>/`\s+—``, each naming `<dir>/<root.path>`. A listed file that is not a tracked nested file SHALL be reported as `is listed in the root node map but is not a tracked <root.path>`, and a tracked nested file the map does not list as `is not listed in the root node map`.

#### Scenario: Entry without a file
- **WHEN** the root file lists `` - `web/` — the web app`` and no `web/AGENTS.md` is tracked
- **THEN** `web/AGENTS.md` is reported as listed but not tracked

#### Scenario: File without an entry
- **WHEN** `android/AGENTS.md` is tracked and the map does not list `android/`
- **THEN** `android/AGENTS.md` is reported as not listed

### Requirement: CLAUDE.md mode
`claudeMd` SHALL decide the `CLAUDE.md` files. The places SHALL be the folders of the root file and of every node file checked by Node files that exists. With `none`, every `CLAUDE.md` SHALL be reported (`must not exist; claudeMd is "none"`). With `import`, each place SHALL hold a regular-file `CLAUDE.md`, a symlink being reported, whose text, line endings normalised and one trailing newline removed, is exactly `@<root.path>`. With `symlink`, each place SHALL hold a `CLAUDE.md` symlink whose target is `<root.path>`, judged as Links judges a required link. In `import` and `symlink`, a missing one, a wrong one, and a `CLAUDE.md` outside the places SHALL be reported.

#### Scenario: None mode
- **WHEN** `claudeMd` is `none` and `CLAUDE.md` exists at the root
- **THEN** `lint` reports it

#### Scenario: Import mode
- **WHEN** `claudeMd` is `import`, the root `CLAUDE.md` is `@AGENTS.md\n` and no node exists
- **THEN** no `CLAUDE.md` finding is reported; with the text `@AGENTS.md\nmore` it is reported

#### Scenario: Symlink mode
- **WHEN** `claudeMd` is `symlink` and the root `CLAUDE.md` is a symlink to `README.md`
- **THEN** `lint` reports that it points to `README.md` and expected `AGENTS.md`

#### Scenario: Stray CLAUDE.md
- **WHEN** `claudeMd` is `import` and `misc/CLAUDE.md` exists where no node file is
- **THEN** `lint` reports it as not next to a checked file

### Requirement: Scoped rules
When `rules` is set, every file under `rules.dir` SHALL be checked as veles's `check_rules` does: no subfolder, a `.md` name `<scope>-<topic>.md` with a known scope (the longest prefix among `repo` and the last segments of the node folders) and a non-empty topic, a size at most `rules.repoCap` bytes for `repo` and `rules.cap` otherwise (an oversized rule not parsed further), frontmatter in the restricted grammar (keys `trigger`, `globs`, `paths`; plain scalars or one-line or block lists of double-quoted strings with only `\"` and `\\` escapes; a leading BOM and CRLF tolerated; anchors, aliases, nesting, tabs, duplicate keys, empty lists and any other construct rejected), `repo` rules with `trigger: always_on` and no `globs` or `paths`, node rules with `trigger: glob` and equal `globs` and `paths` lists under the node folder without braces or `..`, and each rule listed by its scope's file (the root file for `repo`, `<folder>/<root.path>` for a node). A rule path a scope's file lists that does not exist SHALL be reported, unless it is a moved rule's old path, which Always-on and moved rules reports. When `rules` is absent, none of these checks SHALL run.

#### Scenario: Bad name
- **WHEN** `rules` is set and `.agents/rules/unknown-x.md` exists
- **THEN** it is reported as having no known scope

#### Scenario: Oversized rule
- **WHEN** a `repo` rule is 4097 bytes with `repoCap` 4096
- **THEN** it is reported with its size and the cap, and its frontmatter is not reported

#### Scenario: Bad frontmatter
- **WHEN** a rule's frontmatter has an unknown key, a tab, an alias or an unquoted list item
- **THEN** it is reported as having invalid frontmatter

#### Scenario: Not listed
- **WHEN** `.agents/rules/android-x.md` is valid and `android/AGENTS.md` does not mention `.agents/rules/android-x.md`
- **THEN** it is reported as not listed in `android/AGENTS.md`

#### Scenario: Settings absent
- **WHEN** the section has no `rules` key and `.agents/rules/bad name.txt` exists
- **THEN** no rule finding is reported

### Requirement: Always-on and moved rules
When `rules.alwaysOn` is set, `rules.dir` SHALL hold exactly those `repo-*` rules: another `repo-*` rule, a missing listed rule, and a listed rule the root file does not mention SHALL each be reported. When `rules.moved` is set, a moved rule's old file in `rules.dir`, a mention of its old path in a scope's file, and a missing new path SHALL each be reported naming the new path, and the old file SHALL not get the other rule findings.

#### Scenario: Extra always-on rule
- **WHEN** `alwaysOn` is `["repo-a.md"]` and `.agents/rules/repo-b.md` exists
- **THEN** `repo-b.md` is reported

#### Scenario: Moved rule left behind
- **WHEN** `moved` is `{"repo-old.md": ".agents/hooked-rules/repo-old.md"}` and `.agents/rules/repo-old.md` exists
- **THEN** it is reported naming `.agents/hooked-rules/repo-old.md`

### Requirement: Claude links
When `links.rules` is true, `.claude/rules` SHALL be a symlink to `../<rules.dir>`. When `links.skills` is true, each top-level name under `.agents/skills/` other than `.openspec-target` SHALL have `.claude/skills/<name>` as a symlink to `../../.agents/skills/<name>`, and any other name under `.claude/skills/` SHALL be reported as an orphan. A required link that is missing, a real folder, committed as a regular file, missing from the worktree or pointing elsewhere SHALL be an error. A committed link checked out as a regular file, and an untracked regular file at a required link path, SHALL be a `warning` on Windows and an error elsewhere, as veles judges a stand-in; a committed link's target SHALL still be compared. When `links` is absent, none of these checks SHALL run.

#### Scenario: Missing rules link
- **WHEN** `links.rules` is true and `.claude/rules` does not exist
- **THEN** it is reported as missing with the expected target

#### Scenario: Wrong skill link
- **WHEN** `.claude/skills/a` points to `../../elsewhere/a`
- **THEN** it is reported with the actual and the expected target

#### Scenario: Stand-in on Windows
- **WHEN** `.claude/rules` is committed as a link and checked out as a regular file, and the platform is `win32`
- **THEN** it is a `warning` and `lint` exits 0 if nothing else is wrong

### Requirement: Install, update and check
`install`, `update` and `check` SHALL behave as the vendored layout requires for every tool: `install` copies the tool to `.agents/harness/instruction-files/`, records it in the lock and adds `"instruction-files": {}` when the section is absent; a repeated install changes nothing; `update` replaces an older unedited copy; an edited copied file is refused by name; `check` fails on a tampered, missing or extra copied file and on any section error of Config section. `install` SHALL NOT require another harness tool and SHALL NOT write host config.

#### Scenario: Fresh install
- **WHEN** `install` runs in a git repository with no `.agents/harness/`
- **THEN** the tool folder, its lock entry and `"instruction-files": {}` exist, and `check` and `lint` (on a clean repo) pass

#### Scenario: Tampered copy
- **WHEN** one byte of `.agents/harness/instruction-files/cli.mjs` changes
- **THEN** `check` exits non-zero naming that file

### Requirement: Skill with onboarding guidance
The skill `agent-harness-instruction-files` SHALL document the settings, the `lint` command and its output, and SHALL have the warning to read a checkout's `.agents/harness.json` and `.agents/harness/` before starting an agent in an untrusted clone, and no Onboard, Update or Remove section. `harness-setup`'s `references/instruction-files.md` SHALL have the Onboard (install, choose the settings, add `check` and `lint` to CI, run `lint`), Update (run `update`, review the diff, run `check` and `lint`) and Remove sections.

#### Scenario: Sections present
- **WHEN** the skill's `SKILL.md` and `harness-setup`'s `references/instruction-files.md` are read
- **THEN** the first has the settings, the `lint` output and the untrusted-checkout warning and none of the Onboard, Update and Remove sections, and the second has those three
