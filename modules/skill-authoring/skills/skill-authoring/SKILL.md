---
name: skill-authoring
description: "Use when creating a new Agent Skill, checking existing skills against the conventions (name, frontmatter keys, description, size and structure), scanning skills for security risks, or when measuring whether a skill helps before it is released: scaffolding a skill folder, reviewing a skills folder or an outside skill before installing or publishing it, explaining a finding, or comparing a skill with its previous release and with no skill on held-out tasks."
license: MIT
metadata:
  capabilities: "write"
---

# skill-authoring

Creates Agent Skills from a template, checks skill folders against the conventions that keep a skill loadable by any agent, by claude.ai and by the Skills API, and scans them for security risks. The tool is `assets/skill-authoring/cli.mjs` inside this skill's folder. It needs Node 24 or later and nothing else: no install, no packages, and it works in any repository.

Below, `cli.mjs` stands for the full path to `assets/skill-authoring/cli.mjs` in this skill's folder.

## When to use

- A new skill is needed: scaffold its folder with `new` instead of writing the frontmatter by hand.
- A skills folder is about to be published, reviewed or merged: run `check` on it.
- A `check` finding needs explaining or fixing: find its convention below.
- A skill is about to be released, or a skill from elsewhere is about to be installed: run `scan` on it.
- A `scan` finding needs explaining or fixing: find its rule below.
- A skill is about to be released and it is not known whether it helps: measure it on held-out tasks, see below.

## Create a skill

```sh
node cli.mjs new <skills-dir> <name> "<description>" [--license <license>]
```

This writes `<skills-dir>/<name>/SKILL.md` from the template, creating `<skills-dir>` when it does not exist, and prints the path it wrote. It checks everything first and writes nothing when any check fails, printing every failure as an `error:` line and exiting 1:

- the name breaks the naming convention, or is reserved;
- the description is longer than 1024 characters or contains `<` or `>`;
- the licence is blank;
- `<skills-dir>/<name>` already exists.

Without `--license` the file has no `license` key and `check` warns about it.

Then write the skill:

1. Make the description say when to load the skill: start with "Use when" and name the concrete situations and words a user would say. An agent sees only the description until the skill loads.
2. Replace the template's comment with the instructions an agent follows: when to use it, the procedure as numbered steps, and what it produces.
3. Run `check` on the skills folder and fix every error.

The template writes the description in double quotes with non-ASCII characters escaped, and writes the name in double quotes when YAML would not read it as a string (one that starts with a digit, or a word such as `yes` or `on`).

## Check skills

```sh
node cli.mjs check <skills-dir>
node cli.mjs check <skills-dir> --json
```

Every folder directly under `<skills-dir>` is one skill. Each finding is one line, `error: <path>: <message>` or `warning: <path>: <message>`, with the path relative to the working directory; the last line is `<n> skill(s), <e> error(s), <w> warning(s)`. The exit code is 1 when there is an error and 0 otherwise, so a warning alone does not fail a CI step. With `--json` it prints the findings as a JSON array of objects with `level`, `path` and `message`, and no summary line.

Fix errors before publishing. A warning names something that works in Claude Code but may not elsewhere, or a file that costs an agent more context than it should; fix it unless there is a reason not to.

### What the check does not read

The check reads frontmatter with its own small reader, not a YAML parser, so it never guesses what a value means. It reads:

- one `key: value` per line at the top level, between an opening and a closing `---` line;
- a plain single-line value that starts with a letter;
- a double-quoted value with JSON escapes (`\"`, `\\`, `\n`, `\u2014`), or a single-quoted value (`''` for a quote);
- under `metadata`, one level of indented `key: value` lines of those forms.

Anything else gives one error, `frontmatter uses YAML this check does not read`, and no other finding for that skill: an anchor, an alias, a tag, a flow `{…}` or `[…]`, a block scalar (`|`, `>`), a list, a deeper mapping, a value continued on the next line, a second document, a comment line, a tab, a byte order mark, a duplicate key, and a plain value that starts with a digit, a sign or a dot, is `y`, `n`, `yes`, `no`, `on`, `off`, `true`, `false`, `null` or `~` in any letter case, or holds `: ` or ` #`. Quote such a value: `description: "Use when x: y"`. A plain `1e3` or `yes` is refused on purpose, because YAML readers disagree on whether it is a string.

## The conventions and why each exists

| Convention                                                                                                                                                            | Finding | Why                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `name` is required, at most 64 characters, lowercase `a-z`, `0-9` and single hyphens                                                                                  | error   | The name is an identifier in plugin catalogs, folder names and commands; one portable form loads everywhere.                                |
| `name` is not reserved: not `claude`, `anthropic`, `anthropics`, `claude-code` or `claude-mods`, and no `claude-`, `anthropic-`, `anthropics-` or `cc-plugin-` prefix | error   | Claude Code reserves these for its own plugins and refuses them.                                                                            |
| `name` equals the skill's folder name                                                                                                                                 | error   | Agents and catalogs find a skill by its folder; a different name loads under the wrong name or not at all.                                  |
| `description` is required, at most 1024 characters, with no `<` or `>`                                                                                                | error   | The description is what decides when an agent loads the skill; claude.ai and the Skills API reject a longer one or one with angle brackets. |
| `description` starts with "Use when"                                                                                                                                  | error   | It makes the description name the triggers, so an agent can tell from it alone when to load the skill.                                      |
| `license` names the terms of use                                                                                                                                      | warning | A skill is installed alone, away from its repository; without the key nobody can tell under which terms they may use it.                    |
| `metadata` is a map of string values                                                                                                                                  | error   | The spec allows only strings there; quote a number such as `version: "1.0"`.                                                                |
| Frontmatter keys are only `name`, `description`, `license`, `compatibility`, `metadata` and `allowed-tools`                                                           | warning | Other keys work in Claude Code but claude.ai and the Skills API reject the skill.                                                           |
| `SKILL.md` stays under 500 lines                                                                                                                                      | warning | The whole file enters the agent's context when the skill loads.                                                                             |

## Measure a skill before a release

The task that motivated a skill cannot show that it helps on others. Before a release that changes what a skill tells an agent, run a few held-out tasks with the new skill, with its previous release and with no skill, and compare. A negative difference blocks the release or goes to the owner to accept. Read [references/held-out-eval.md](references/held-out-eval.md) before you pick a task or start a run.

## Keeping a skill small

Keep `SKILL.md` to what an agent needs on every use. Move long reference material (tables, schemas, examples, rare procedures) to `references/<topic>.md` in the skill's folder and link it from `SKILL.md` with a line that says when to read it, so it loads only when needed. Name every file or program the skill uses by its path inside the skill folder, never by a path of the repository the skill was written in: the skill must work wherever it is installed.

## Scan skills

```sh
node cli.mjs scan <skills-dir>
node cli.mjs scan <skills-dir> --json
node cli.mjs scan <skills-dir> --sarif <file>
```

Every folder directly under `<skills-dir>` is one skill, and every file in it is read. The rules are fixed; the scan starts no program and opens no network connection. Each finding is one line, `<level>: <path>:<line>: <message> [<rule>]`, warnings first, then errors, then `<n> skill(s), <e> error(s), <w> warning(s)`. The exit code is 1 when there is an error, 0 otherwise and 2 on a wrong command line. `--json` prints the findings as a JSON array of objects with `level`, `rule`, `path`, `line` and `message`. `--sarif <file>` also writes them as SARIF 2.1.0, whatever the result, for a CI system that reads it.

Nothing silences a single finding. Fix the skill, or the rule when the finding is wrong.

### Rules

| Rule                     | Level                                       | Finds                                                                                                | Fix                                                                      |
| ------------------------ | ------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `frontmatter-unreadable` | error                                       | no `SKILL.md`, or frontmatter the tool does not read                                                 | Write it in the forms listed under "What the check does not read".       |
| `hidden-character`       | error                                       | an invisible, direction-changing, tag or control character in a text file or a frontmatter value     | Delete the named code point.                                             |
| `hidden-comment`         | warning                                     | an HTML comment in Markdown, outside code                                                            | Delete it, or write it as visible text.                                  |
| `wildcard-permission`    | error                                       | `allowed-tools` that allows everything: `*`, a bare `Bash` or `PowerShell`, or `(*)`, `(**)`, `(:*)` | Name the commands, for example `Bash(git status:*)`.                     |
| `invalid-capability`     | error                                       | an unknown word in `metadata.capabilities`                                                           | Use the four words below.                                                |
| `undeclared-capability`  | error                                       | a bundled script does something the skill does not declare                                           | Read the script, then declare the word or remove the behaviour.          |
| `unused-capability`      | warning                                     | a declared word no bundled script shows                                                              | Delete the word.                                                         |
| `pipe-to-shell`          | error                                       | downloaded text run by an interpreter, in a script or a shell block                                  | Download a pinned version, verify it, then run it.                       |
| `credential-read`        | error, warning with `credentials` declared  | a bundled script reads a well-known credential file or keychain                                      | Remove the read, or declare `credentials` and say so in the description. |
| `unpinned-run`           | error in a script, warning in a shell block | a package run or installed without an exact version                                                  | Pin it, for example `package@1.2.3` or `package==1.2.3`.                 |
| `install-hook`           | error                                       | an install script in a bundled `package.json`                                                        | Remove it.                                                               |
| `unlocked-dependencies`  | error                                       | bundled dependencies with no lock file beside them, or a requirement without `==`                    | Commit the lock file, or pin the version.                                |
| `program-not-inspected`  | error                                       | another language, a native binary, or a script or manifest that cannot be read or parsed             | Ship readable JavaScript, TypeScript, shell or Python.                   |
| `symbolic-link`          | error                                       | a link inside a skill, which the scan does not follow                                                | Replace it with the file.                                                |
| `text-not-inspected`     | error                                       | a Markdown or `.txt` file that is not UTF-8 or is over 5 MiB                                         | Save it as UTF-8, or split it.                                           |
| `file-not-inspected`     | warning                                     | any other file that cannot be read as text                                                           | Keep it only when the skill needs it.                                    |
| `not-a-directory`        | error                                       | `<skills-dir>` is no directory                                                                       | Name the folder that holds the skill folders.                            |

### Declare what bundled scripts do

`metadata.capabilities` is one string of words separated by commas, so that a reader sees what a skill's scripts do before running them. It grants an agent nothing.

```yaml
metadata:
  capabilities: "process, write"
```

- `process`: a script starts programs, whatever those programs then do. Every shell script does.
- `network`: a script opens connections itself.
- `write`: a script changes files.
- `credentials`: a script reads stored credentials.

### What the scan does not see

A clean scan is no proof that a skill is safe. It does not follow code built at run time, a command or path split over several lines, or what a program started under `process` does. It follows no data from one place to another, looks up no known vulnerabilities and does not judge the instructions themselves. Read an outside skill before you install it.

## Before a release

1. Run `check` on the skills folder and fix every error.
2. Run `scan` on the folder that ships, after any build step, and fix every error. In CI, run `scan <skills-dir> --sarif <file>` and keep the file also when the step fails.
3. Read each description against what the skill's bundled scripts do and against `metadata.capabilities`: a user decides from the description whether to load the skill.
4. When the release changes what a skill tells an agent, measure it on held-out tasks, see "Measure a skill before a release".
