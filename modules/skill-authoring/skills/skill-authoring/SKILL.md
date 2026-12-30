---
name: skill-authoring
description: "Use when creating a new Agent Skill, when checking existing skills against the conventions (name, frontmatter keys, description, size and structure), or when measuring whether a skill helps before it is released: scaffolding a skill folder from the template, reviewing a skills folder before publishing, explaining a convention finding, or comparing a skill with its previous release and with no skill on held-out tasks."
---

# skill-authoring

Creates Agent Skills from a template and checks skill folders against the conventions that keep a skill loadable by any agent, by claude.ai and by the Skills API. The tool is `assets/skill-authoring/cli.mjs` inside this skill's folder. It needs Node 24 or later and nothing else: no install, no packages, and it works in any repository.

Below, `cli.mjs` stands for the full path to `assets/skill-authoring/cli.mjs` in this skill's folder.

## When to use

- A new skill is needed: scaffold its folder with `new` instead of writing the frontmatter by hand.
- A skills folder is about to be published, reviewed or merged: run `check` on it.
- A `check` finding needs explaining or fixing: find its convention below.
- A skill is about to be released and it is not known whether it helps: measure it on held-out tasks, see below.

## Create a skill

```sh
node cli.mjs new <skills-dir> <name> "<description>"
```

This writes `<skills-dir>/<name>/SKILL.md` from the template, creating `<skills-dir>` when it does not exist, and prints the path it wrote. It checks everything first and writes nothing when any check fails, printing every failure as an `error:` line and exiting 1:

- the name breaks the naming convention, or is reserved;
- the description is longer than 1024 characters or contains `<` or `>`;
- `<skills-dir>/<name>` already exists.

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
| `metadata` is a map of string values                                                                                                                                  | error   | The spec allows only strings there; quote a number such as `version: "1.0"`.                                                                |
| Frontmatter keys are only `name`, `description`, `license`, `compatibility`, `metadata` and `allowed-tools`                                                           | warning | Other keys work in Claude Code but claude.ai and the Skills API reject the skill.                                                           |
| `SKILL.md` stays under 500 lines                                                                                                                                      | warning | The whole file enters the agent's context when the skill loads.                                                                             |

## Measure a skill before a release

The task that motivated a skill cannot show that it helps on others. Before a release that changes what a skill tells an agent, run a few held-out tasks with the new skill, with its previous release and with no skill, and compare. A negative difference blocks the release or goes to the owner to accept. Read [references/held-out-eval.md](references/held-out-eval.md) before you pick a task or start a run.

## Keeping a skill small

Keep `SKILL.md` to what an agent needs on every use. Move long reference material (tables, schemas, examples, rare procedures) to `references/<topic>.md` in the skill's folder and link it from `SKILL.md` with a line that says when to read it, so it loads only when needed. Name every file or program the skill uses by its path inside the skill folder, never by a path of the repository the skill was written in: the skill must work wherever it is installed.
