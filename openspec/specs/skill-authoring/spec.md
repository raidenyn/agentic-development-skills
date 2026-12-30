# skill-authoring Specification

## Purpose

The module, skill and tool that create an Agent Skill from a template and check skill folders against the conventions in any repository, scan them for security risks and describe how to measure a skill before a release, and the shared convention code and frontmatter reader that this repository uses as well.

## Requirements

### Requirement: Skill-authoring module, skill and tool
The repository SHALL have a module `skill-authoring` that uses no other module and owns this capability. It SHALL publish the skill `skill-authoring`, with a marketplace entry and a README row, whose description starts with "Use when" and names creating a skill and checking skills against the conventions. The skill SHALL ship the tool `skill-authoring`, built from `modules/skill-authoring/src/skill-authoring/` with a `tool.json` whose `handler` is `false`. The tool SHALL use only Node built-ins, SHALL run on Node 24.0.0 and SHALL run from its source without a build. It SHALL NOT be installed into `.agents/harness/`: an agent runs it from the skill's folder.

#### Scenario: The skill is published
- **WHEN** the build runs
- **THEN** `dist/skills/skill-authoring/SKILL.md` and `dist/skills/skill-authoring/assets/skill-authoring/cli.mjs` exist

#### Scenario: The tool runs from source
- **WHEN** `node modules/skill-authoring/src/skill-authoring/cli.mts check modules/planning/skills` runs with no `node_modules`
- **THEN** it exits 0

### Requirement: Shared convention code
The module SHALL offer, in its `api/`, the code that holds the conventions once: the check of a skill name, the check of a skill's parsed frontmatter and text, and the skill template with the function that fills it. That code SHALL take values that are already parsed and SHALL read no file. The tool SHALL copy it, and `scripts/skills/` SHALL import it (`repo-script-tooling`, Requirement: Skill tooling CLI).

The frontmatter check SHALL report, with the messages `node scripts/skills.mts validate` printed before this change: as errors, a `name` that is missing, is longer than 64 characters, is not lowercase `a-z`, `0-9` and single hyphens, is a name or prefix Claude Code reserves, or differs from the skill's folder; a `description` that is missing, is longer than 1024 characters, contains `<` or `>`, or does not start with `Use when`; a `metadata` value that is not a map of strings; as warnings, a key outside `name`, `description`, `license`, `compatibility`, `metadata` and `allowed-tools`, and a `SKILL.md` longer than the size limit. A check of its own SHALL report a `license` that is missing, blank or no string, with the message `no license; name one, for example license: MIT`; its caller SHALL give the level. The way a non-string value is shown in a message SHALL be given by the caller, so the repository validator keeps its Python-style values.

#### Scenario: The same message from both callers
- **WHEN** a skill's frontmatter has `name: other` in the folder `demo`
- **THEN** the repository validator and the tool's `check` both report `name 'other' must match its directory 'demo'`

#### Scenario: One licence message, two levels
- **WHEN** a skill's frontmatter has no `license`
- **THEN** the repository validator reports the message as an error and the tool's `check` reports the same message as a warning

#### Scenario: The checks read nothing
- **WHEN** the shared code is imported with no `node_modules`
- **THEN** it loads, and its checks run on a plain object

### Requirement: Shared frontmatter reader
The module SHALL offer, in its `api/`, one reader of a `SKILL.md`'s frontmatter, which takes the file's text, reads no file and uses no package. The tool and `node scripts/skills.mts validate` SHALL both use it, together with its message for each problem, so a skill reads the same in this repository and in any other. The reader is not a YAML parser and never guesses. It SHALL read: one `key: value` per line at the top level; a plain single-line value that starts with a letter and is not one of the words below; a double-quoted value with the JSON escapes; a single-quoted value; and, for `metadata`, one level of indented `key: value` lines of those forms. For anything else (an anchor, an alias, a tag, a flow collection, a block scalar, a sequence, a deeper mapping, a multi-line value, a second document, a byte order mark, a plain value that starts with a digit, a sign or a dot, a plain value that is `y`, `n`, `yes`, `no`, `on`, `off`, `true`, `false`, `null` or `~` in any letter case, or one that holds `: ` or ` #`) it SHALL give the result "unreadable". For text that does not start with a `---` line, or whose block is not closed, it SHALL give the result "missing". The messages SHALL be `frontmatter uses YAML this check does not read` and `frontmatter is missing or not delimited by '---'`.

#### Scenario: Every skill of this repository
- **WHEN** the reader reads every `SKILL.md` under `modules/*/skills/`
- **THEN** each one is read, with its `name` equal to its folder

#### Scenario: One message for both callers
- **WHEN** a skill's `description` is a block scalar
- **THEN** the repository validator and the tool's `check` both report `frontmatter uses YAML this check does not read` for its `SKILL.md`

#### Scenario: The generator's output reads back
- **WHEN** the shared template is filled for the names `3d-tools`, `1e3`, `yes` and `on`
- **THEN** the reader gives each name back as a string

### Requirement: Creating a skill
`cli new <skills-dir> <name> <description> [--license <license>]` SHALL create `<skills-dir>/<name>/SKILL.md` from the shared template, with `name` and `description` in the frontmatter and, when `--license` is given, `license` after them, creating `<skills-dir>` when it does not exist, and SHALL print the path it wrote. It SHALL make every check before it writes and print every failure, then exit non-zero and write nothing, when the name breaks a naming convention or ends with a line break, when the description is longer than 1024 characters or contains `<` or `>`, when the licence is blank, or when `<skills-dir>/<name>` exists. The file it writes SHALL equal what `node scripts/skills.mts new` writes for the same name and description when `--license MIT` is given. The licence SHALL be written plain when it starts with a letter, holds only letters, digits, `.`, `+` and `-` and is no YAML 1.1 boolean or null word, and double-quoted otherwise, so that the reader gives it back as it was given. The shared function that fills the template SHALL write `name` unquoted when it starts with a letter and is not a YAML 1.1 boolean or null word, and double-quoted otherwise (`3d-tools`, `1e3`, `yes`, `on`), so that both the tool's reader and the repository reader read the name back as that string. It SHALL put the description into the template as literal text, so a `$` in a description is written as it was given (today `$$`, `$&` and `$'` are altered by the replacement). The template SHALL exist once, in the shared code, and SHALL keep the sections of today's `template/SKILL.md`.

#### Scenario: A new skill
- **WHEN** `cli new ./skills demo "Use when testing the generator"` runs
- **THEN** `./skills/demo/SKILL.md` exists with `name: demo` and that description, and `cli check ./skills` exits 0

#### Scenario: A new skill with a licence
- **WHEN** `cli new ./skills demo "Use when x" --license "Apache-2.0 OR MIT"` runs
- **THEN** the reader gives `license` back as `Apache-2.0 OR MIT`, and `cli check ./skills` reports 0 errors and 0 warnings

#### Scenario: A new skill without a licence
- **WHEN** `cli new ./skills demo "Use when x"` runs
- **THEN** `SKILL.md` has no `license` line, and `cli check ./skills` prints one warning and exits 0

#### Scenario: A blank licence
- **WHEN** `cli new ./skills demo "Use when x" --license ""` runs
- **THEN** it exits non-zero, names the licence and writes nothing

#### Scenario: A reserved name and a bad description
- **WHEN** `cli new ./skills claude-helper "Use when <x>"` runs
- **THEN** it exits non-zero, prints one line for the reserved name and one for the description, and writes nothing

#### Scenario: A name that YAML would not read as a string
- **WHEN** `cli new ./skills 3d-tools "Use when x"`, and the same for the names `1e3`, `yes` and `on`, runs
- **THEN** `SKILL.md` has the name in double quotes, `cli check ./skills` exits 0, and `node scripts/skills.mts validate` reads the same name

#### Scenario: A description with dollar signs
- **WHEN** `cli new ./skills demo "Use when debugging $$ and $' in shell"` runs
- **THEN** both readers read that exact description back from `SKILL.md`

#### Scenario: An existing skill
- **WHEN** `./skills/demo` exists and `cli new ./skills demo "Use when x"` runs
- **THEN** it exits non-zero and changes no file

#### Scenario: A description with a non-ASCII character
- **WHEN** `cli new ./skills demo "Use when — x"` runs
- **THEN** `SKILL.md` holds the description as `node scripts/skills.mts new` writes it

### Requirement: Checking skills
`cli check <skills-dir>` SHALL read every folder directly under `<skills-dir>` as one skill and print one line per finding, `error: <path>: <message>` or `warning: <path>: <message>`, with `<path>` relative to the working directory, then a last line `<n> skill(s), <e> error(s), <w> warning(s)`. It SHALL exit 1 when there is an error and 0 otherwise. Its findings SHALL be a missing `SKILL.md`, frontmatter that is missing or not delimited by `---`, the findings of the shared frontmatter check, and a missing licence as a warning. `cli check --json` SHALL print the findings as a JSON array of objects with `level`, `path` and `message`.

The tool SHALL read frontmatter with the shared reader (Requirement: Shared frontmatter reader). For frontmatter that reader does not read it SHALL report `error: <path>: frontmatter uses YAML this check does not read` and no other finding for that skill.

#### Scenario: A clean folder
- **WHEN** `cli check modules/planning/skills` runs on this repository
- **THEN** its last line reports 0 errors and it exits 0

#### Scenario: A name that differs from its folder
- **WHEN** `<skills-dir>/demo/SKILL.md` has `name: other`
- **THEN** `check` prints `error: <skills-dir>/demo/SKILL.md: name 'other' must match its directory 'demo'` and exits 1

#### Scenario: A skill without a licence
- **WHEN** `<skills-dir>/demo/SKILL.md` has no `license` and no other fault
- **THEN** `check` prints `warning: <skills-dir>/demo/SKILL.md: no license; name one, for example license: MIT` and exits 0

#### Scenario: A long skill file
- **WHEN** a `SKILL.md` is longer than the size limit
- **THEN** `check` prints a warning that names the file and exits 0

#### Scenario: Frontmatter the reader does not read
- **WHEN** a frontmatter value uses a YAML anchor, or is an unquoted `yes` or `1e3`
- **THEN** `check` prints `error: <path>: frontmatter uses YAML this check does not read` and exits 1

### Requirement: Skill text
The skill's `SKILL.md` SHALL tell an agent how to create a skill with the tool's `new`, how to check a skills folder with `check`, how to scan one with `scan`, what each convention is for, what the tool's reader does not read, and to move long material into `references/`. It SHALL list the scan's rules with the findings that block a release, the words of `metadata.capabilities`, and what the scan does not see, and SHALL say that a clean scan is no proof that a skill is safe. It SHALL have a release checklist that names `check`, `scan` with its SARIF output for CI, and a reading of each description against what the skill's scripts do. Its description SHALL name scanning skills for security risks. It SHALL name the tool by its path inside the skill folder (`assets/skill-authoring/cli.mjs`) and SHALL NOT name a path of this repository.

#### Scenario: No repository path
- **WHEN** the skill's files are searched for `modules/` and `scripts/`
- **THEN** no match is found

#### Scenario: Every rule is explained
- **WHEN** the ids of the scan's rules are searched in the skill's files
- **THEN** each one is found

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

### Requirement: Held-out eval procedure
The skill SHALL hold, in `references/held-out-eval.md`, a procedure that measures a skill before its release on tasks it was not written for, and `SKILL.md` SHALL link it and say when to read it. The skill's description SHALL name measuring a skill as a trigger. The procedure SHALL need no program of this repository and SHALL name no single agent host as required.

The procedure SHALL tell the reader:

- to use a handful of repository tasks, grouped in buckets by the situations the skill's description names, each with a prompt, a starting commit and a check that is written before any run;
- to run every task in three arms that differ only in the skill: the new skill, its previous release and no skill; a skill with no previous release has two arms;
- to give each run a fresh copy of the repository that holds neither the eval files, the skill's source, the later history nor, in its path, a name that gives them away, and that can run the repository's verify command before the agent starts; and not to count a run that read any of these from elsewhere or that a fault outside the task ended, while a run that reached a limit set for every arm counts as failed;
- to score each run as passed or failed by the repository's own verify command or by a reviewer that does not know the arm, against a check that asks only for what the prompt or the repository states;
- to report, per bucket and in total, the score of each arm and the two differences, new minus previous and new minus none, in percentage points, and per run whether the skill was loaded.

#### Scenario: An agent is asked whether a skill helps
- **WHEN** an agent with the skill is asked to measure a skill before a release
- **THEN** `SKILL.md` sends it to `references/held-out-eval.md`, which names the three arms, the scoring and the two differences

#### Scenario: A skill with no earlier release
- **WHEN** a skill was never released
- **THEN** the procedure has it measured against no skill only

#### Scenario: A check that favours the skill
- **WHEN** a check asks for a convention that neither the prompt nor the repository states
- **THEN** the procedure has the check changed before any run

### Requirement: Held-out set and negative delta rules
The procedure SHALL state that a task touched while the skill was written, which includes the task that motivated it, its examples and any task its text was tried on, stays out of the held-out set; and that someone other than the skill's writer picks the set, without seeing the skill's changes.

It SHALL state that a negative difference in any bucket, in either comparison, blocks the release unless the owner accepts it, with the owner's words and the date in the result. It SHALL allow as remedies only: more runs of the whole set in every arm, dropping the change, or editing the skill. It SHALL state that a task whose result led to an edit is retired from the set and replaced by a fresh one before the skill is measured again, and that a task is never removed, replaced or rerun alone to change a result.

#### Scenario: A failing held-out task leads to an edit
- **WHEN** the skill is edited because of a held-out task's result
- **THEN** the procedure has that task retired, a fresh task picked for its bucket and the skill measured again

#### Scenario: A negative bucket with a positive total
- **WHEN** one bucket's difference is negative and the total is positive
- **THEN** the procedure blocks the release until the owner accepts the result or a remedy removes it

### Requirement: Checked-in eval results
The procedure SHALL keep a skill's eval files outside the skill's folder, in `agent-evals/skills/<skill>/`: `tasks.md` with the held-out set and its retired tasks, and `results.md` with one entry per eval, newest first. An entry SHALL name the date, the commit measured, the previous release, the host and model, the runs per arm, the differences per bucket, the last entry's differences, and the decision: none needed, release blocked, or accepted by the owner. An entry with fewer than three runs per task and arm SHALL say that its differences are only an indication. An entry SHALL NOT be rewritten to change its result.

This repository SHALL hold a first entry for `skill-authoring`, and its README's release steps SHALL say to read the newest entries before a release and that a blocked one stops it.

#### Scenario: The next eval
- **WHEN** a skill with an earlier entry is measured again
- **THEN** the new entry stands first and shows the earlier entry's differences

#### Scenario: The eval files are not published
- **WHEN** the build runs
- **THEN** no file under `dist/skills/` comes from `agent-evals/`

#### Scenario: Before a release
- **WHEN** the owner follows the release steps in the README
- **THEN** a step before starting the workflow has them read the newest eval entries, and says that no check does it for them
