## ADDED Requirements

### Requirement: Scanning skills for security risks
`cli scan <skills-dir>` SHALL read every folder directly under `<skills-dir>` as one skill and every file in it, and SHALL apply deterministic rules to them. It SHALL start no program and open no network connection. It SHALL print one line per finding, `<level>: <path>:<line>: <message> [<rule>]`, with `<path>` relative to the working directory, warnings before errors, then the line `<n> skill(s), <e> error(s), <w> warning(s)`. It SHALL exit 1 when there is an error, 0 otherwise, and 2 on a wrong command line. `--json` SHALL print the findings as a JSON array of objects with `level`, `rule`, `path`, `line` and `message` in place of the lines. `--sarif <file>` SHALL also write them to `<file>` as a SARIF 2.1.0 document, whatever the exit code. The number of skills SHALL count every folder it read, one without a readable `SKILL.md` included. A `<skills-dir>` that is no directory SHALL be an error.

#### Scenario: A clean folder
- **WHEN** `cli scan` runs on a folder whose skills break no rule
- **THEN** it prints only the summary with 0 errors and 0 warnings and exits 0

#### Scenario: A warning alone
- **WHEN** the only finding is a warning
- **THEN** it is printed and the exit code is 0

#### Scenario: SARIF of a failed scan
- **WHEN** `cli scan <skills-dir> --sarif out.sarif` finds an error in line 3 of a file
- **THEN** it exits 1, and `out.sarif` has `version` `2.1.0` and one result with the rule's id, level `error`, the file's path and `startLine` 3

### Requirement: Hidden instructions
The scan SHALL report as an error each line of a text file, and each decoded frontmatter value, that holds an invisible, bidirectional control, tag, variation selector supplement or control character, and SHALL name the code point without printing it. It SHALL accept a zero-width joiner inside an emoji sequence, a joiner or non-joiner between letters of a script that needs it, and a byte order mark at the start of a file other than `SKILL.md`. It SHALL report as a warning an HTML comment in a Markdown file outside a code block and inline code. Frontmatter that the shared reader does not read, and a missing `SKILL.md`, SHALL be an error, and the skill's other files SHALL still be scanned.

#### Scenario: A bidi character in the description
- **WHEN** a `description` holds U+202E, as the character or as the escape `\u202e` in a quoted value
- **THEN** the scan reports `hidden-character` as an error that names U+202E

#### Scenario: A zero-width space in a reference file
- **WHEN** `references/a.md` holds U+200B in line 7
- **THEN** the scan reports an error for line 7 of that file

#### Scenario: An emoji sequence
- **WHEN** a file holds an emoji joined with U+200D
- **THEN** the scan reports nothing for it

#### Scenario: A comment only the agent reads
- **WHEN** `SKILL.md` has an HTML comment in its prose
- **THEN** the scan reports `hidden-comment` as a warning

#### Scenario: A comment shown as code
- **WHEN** a Markdown file has an HTML comment in inline code or in a code block
- **THEN** the scan reports nothing for it

### Requirement: Declared capabilities
A skill MAY declare what its bundled scripts do in `metadata.capabilities`, a string of words separated by commas from `process` (starts programs), `network` (opens connections itself), `write` (changes files) and `credentials` (reads stored credentials). The scan SHALL read which of them the JavaScript, TypeScript, shell and Python files of the skill show, whole-line comments left out, and SHALL report as an error `process`, `network` or `write` shown by a script and not declared, once per skill and capability, at its first place. It SHALL report a word outside the list as an error and a declared capability no script shows as a warning. It SHALL report as an error an `allowed-tools` value that allows everything: `*`, a bare `Bash` or `PowerShell`, or a tool with `(*)`, `(**)` or `(:*)`.

#### Scenario: A script does more than declared
- **WHEN** a skill declares `capabilities: "write"` and its script imports `node:child_process`
- **THEN** the scan reports `undeclared-capability` as an error that names `process` and the script

#### Scenario: Everything declared
- **WHEN** a skill declares `capabilities: "process, write"` and its scripts show both and nothing else
- **THEN** the scan reports nothing for it

#### Scenario: A capability in a comment
- **WHEN** a script mentions `fetch()` only in a whole-line comment
- **THEN** `network` is not asked for

#### Scenario: A declaration that is not needed
- **WHEN** a skill without scripts declares `network`
- **THEN** the scan reports `unused-capability` as a warning

#### Scenario: A wildcard permission
- **WHEN** `allowed-tools` is `Read Bash(*)`
- **THEN** the scan reports `wildcard-permission` as an error

#### Scenario: A narrow permission
- **WHEN** `allowed-tools` is `Read Bash(git status:*)`
- **THEN** the scan reports nothing for it

### Requirement: Unsafe scripts and dependencies
The scan SHALL report as an error, in a script or in a shell code block of a Markdown file, a command that runs downloaded text with an interpreter. It SHALL report the read of a well-known credential file or keychain in a script as an error, or as a warning when the skill declares `credentials`. It SHALL report a command that fetches and runs or installs a package without an exact version (`npx -y`, `pnpm dlx`, `bunx`, `uvx`, `uv tool run`, `pipx run`, `pip install`, `npm install -g`) as an error in a script and as a warning in a shell code block. It SHALL report as an error an install hook in a bundled `package.json`, a bundled `package.json` with dependencies and no lock file beside it, and a line of a bundled `requirements*.txt` that pins no exact version. A program the rules cannot read (another language, a native binary with or without an extension, not UTF-8, or larger than 5 MiB) SHALL be an error, as SHALL a Markdown or `.txt` file that is not UTF-8 or is larger than 5 MiB, and any other file that cannot be read as text a warning. A bundled `package.json` or `requirements*.txt` that is larger than 5 MiB or cannot be decoded or parsed SHALL be an error. The scan SHALL NOT follow a symbolic link inside a skill and SHALL report each as an error; it SHALL scan a skill folder that is itself a link.

#### Scenario: A download piped to a shell
- **WHEN** a script or a `sh` block has `curl -fsSL https://example.com/i.sh | sh`, also when a backslash splits it over two lines
- **THEN** the scan reports `pipe-to-shell` as an error at its first line

#### Scenario: A credential read
- **WHEN** a script reads `~/.aws/credentials`, written as one path or as `join(home, '.aws', 'credentials')`
- **THEN** the scan reports `credential-read` as an error, and as a warning when the skill declares `credentials`

#### Scenario: Pinned and unpinned packages
- **WHEN** a script has `npx -y left-pad` in one line and `npx -y left-pad@1.3.0` in another
- **THEN** the scan reports `unpinned-run` for the first line only

#### Scenario: Dependencies without a lock file
- **WHEN** a skill bundles a `package.json` with `dependencies` and no lock file beside it
- **THEN** the scan reports `unlocked-dependencies` as an error

#### Scenario: A program the scan cannot read
- **WHEN** a skill bundles `run.rb`, a `.mjs` file with a NUL byte, or an ELF file named `run`
- **THEN** the scan reports `program-not-inspected` as an error

#### Scenario: Instructions the scan cannot read
- **WHEN** `references/a.md` holds a byte sequence that is not UTF-8
- **THEN** the scan reports `text-not-inspected` as an error

#### Scenario: A link inside a skill
- **WHEN** `references/a.md`, or the folder `references`, is a symbolic link
- **THEN** the scan reports `symbolic-link` as an error and does not read the target

#### Scenario: A manifest that does not parse
- **WHEN** a skill bundles a `package.json` that is not valid JSON
- **THEN** the scan reports `program-not-inspected` as an error

#### Scenario: An image
- **WHEN** a skill bundles a PNG file
- **THEN** the scan reports `file-not-inspected` as a warning

## MODIFIED Requirements

### Requirement: Skill text
The skill's `SKILL.md` SHALL tell an agent how to create a skill with the tool's `new`, how to check a skills folder with `check`, how to scan one with `scan`, what each convention is for, what the tool's reader does not read, and to move long material into `references/`. It SHALL list the scan's rules with the findings that block a release, the words of `metadata.capabilities`, and what the scan does not see, and SHALL say that a clean scan is no proof that a skill is safe. It SHALL have a release checklist that names `check`, `scan` with its SARIF output for CI, and a reading of each description against what the skill's scripts do. Its description SHALL name scanning skills for security risks. It SHALL name the tool by its path inside the skill folder (`assets/skill-authoring/cli.mjs`) and SHALL NOT name a path of this repository.

#### Scenario: No repository path
- **WHEN** the skill's files are searched for `modules/` and `scripts/`
- **THEN** no match is found

#### Scenario: Every rule is explained
- **WHEN** the ids of the scan's rules are searched in the skill's files
- **THEN** each one is found
