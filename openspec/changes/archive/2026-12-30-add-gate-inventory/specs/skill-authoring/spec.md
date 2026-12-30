## MODIFIED Requirements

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
