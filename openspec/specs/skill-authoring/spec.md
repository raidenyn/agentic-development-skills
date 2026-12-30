# skill-authoring Specification

## Purpose

The module, skill and tool that create an Agent Skill from a template and check skill folders against the conventions in any repository, and the shared convention code and frontmatter reader that this repository uses as well.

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

The frontmatter check SHALL report, with the messages `node scripts/skills.mts validate` printed before this change: as errors, a `name` that is missing, is longer than 64 characters, is not lowercase `a-z`, `0-9` and single hyphens, is a name or prefix Claude Code reserves, or differs from the skill's folder; a `description` that is missing, is longer than 1024 characters, contains `<` or `>`, or does not start with `Use when`; a `metadata` value that is not a map of strings; as warnings, a key outside `name`, `description`, `license`, `compatibility`, `metadata` and `allowed-tools`, and a `SKILL.md` longer than the size limit. The way a non-string value is shown in a message SHALL be given by the caller, so the repository validator keeps its Python-style values.

#### Scenario: The same message from both callers
- **WHEN** a skill's frontmatter has `name: other` in the folder `demo`
- **THEN** the repository validator and the tool's `check` both report `name 'other' must match its directory 'demo'`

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
`cli new <skills-dir> <name> <description>` SHALL create `<skills-dir>/<name>/SKILL.md` from the shared template, with `name` and `description` in the frontmatter, creating `<skills-dir>` when it does not exist, and SHALL print the path it wrote. It SHALL make every check before it writes and print every failure, then exit non-zero and write nothing, when the name breaks a naming convention or ends with a line break, when the description is longer than 1024 characters or contains `<` or `>`, or when `<skills-dir>/<name>` exists. The file it writes SHALL equal what `node scripts/skills.mts new` writes for the same name and description. The shared function that fills the template SHALL write `name` unquoted when it starts with a letter and is not a YAML 1.1 boolean or null word, and double-quoted otherwise (`3d-tools`, `1e3`, `yes`, `on`), so that both the tool's reader and the repository reader read the name back as that string. It SHALL put the description into the template as literal text, so a `$` in a description is written as it was given (today `$$`, `$&` and `$'` are altered by the replacement). These are the only two changes to what `node scripts/skills.mts new` writes. The template SHALL exist once, in the shared code, and SHALL keep the sections of today's `template/SKILL.md`.

#### Scenario: A new skill
- **WHEN** `cli new ./skills demo "Use when testing the generator"` runs
- **THEN** `./skills/demo/SKILL.md` exists with `name: demo` and that description, and `cli check ./skills` exits 0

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
`cli check <skills-dir>` SHALL read every folder directly under `<skills-dir>` as one skill and print one line per finding, `error: <path>: <message>` or `warning: <path>: <message>`, with `<path>` relative to the working directory, then a last line `<n> skill(s), <e> error(s), <w> warning(s)`. It SHALL exit 1 when there is an error and 0 otherwise. Its findings SHALL be a missing `SKILL.md`, frontmatter that is missing or not delimited by `---`, and the findings of the shared frontmatter check. `cli check --json` SHALL print the findings as a JSON array of objects with `level`, `path` and `message`.

The tool SHALL read frontmatter with the shared reader (Requirement: Shared frontmatter reader). For frontmatter that reader does not read it SHALL report `error: <path>: frontmatter uses YAML this check does not read` and no other finding for that skill.

#### Scenario: A clean folder
- **WHEN** `cli check modules/planning/skills` runs on this repository
- **THEN** its last line reports 0 errors and it exits 0

#### Scenario: A name that differs from its folder
- **WHEN** `<skills-dir>/demo/SKILL.md` has `name: other`
- **THEN** `check` prints `error: <skills-dir>/demo/SKILL.md: name 'other' must match its directory 'demo'` and exits 1

#### Scenario: A long skill file
- **WHEN** a `SKILL.md` is longer than the size limit
- **THEN** `check` prints a warning that names the file and exits 0

#### Scenario: Frontmatter the reader does not read
- **WHEN** a frontmatter value uses a YAML anchor, or is an unquoted `yes` or `1e3`
- **THEN** `check` prints `error: <path>: frontmatter uses YAML this check does not read` and exits 1

### Requirement: Skill text
The skill's `SKILL.md` SHALL tell an agent how to create a skill with the tool's `new`, how to check a skills folder with `check`, what each convention is for, what the tool's reader does not read, and to move long material into `references/`. It SHALL name the tool by its path inside the skill folder (`assets/skill-authoring/cli.mjs`) and SHALL NOT name a path of this repository.

#### Scenario: No repository path
- **WHEN** the skill's files are searched for `modules/` and `scripts/`
- **THEN** no match is found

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
