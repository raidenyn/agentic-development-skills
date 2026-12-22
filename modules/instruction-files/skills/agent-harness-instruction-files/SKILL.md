---
name: agent-harness-instruction-files
description: "Use when a repository's agent instruction files (AGENTS.md, nested node files, CLAUDE.md, scoped rules in .agents/rules, .claude links) must be checked in CI or by hand, when onboarding, updating or removing the instruction-file check, or when its lint output needs explaining."
---

# agent-harness-instruction-files

`instruction-files` checks a repository's agent instruction files against that repository's own settings:
the root instruction file and every nested node file for required lines and a line cap, the root node map,
the `CLAUDE.md` mode, the scoped rules under `.agents/rules/`, the always-on and moved rules, and the
`.claude/` links. `lint` prints one line per finding and exits 1 on an error; `install` and `update` copy
the tool and `check` verifies the copy, as in every other harness skill. It is a checker, not a hook
handler: it writes no host config, needs no other harness tool, and never edits a file.

The groups are a port of veles-android's `docs/checks/check_agent_files.py`, driven by settings instead
of that repository's constants. The veles-only groups (component overrides, the verify table,
`opencode.json`, CODEOWNERS, hook wiring) stay in veles.

Before starting an agent in an untrusted clone, read its `.agents/harness.json` and its
`.agents/harness/` (the installed tools), and its `AGENTS.md`, `.agents/rules/` and `.claude/` links: the
copy of this tool in `.agents/harness/instruction-files/` runs from the checkout wherever CI or a verify
command calls it, `lint` trusts the checkout for the files it judges, and an `AGENTS.md` or rule file is
text the model follows.

## When to use

- A repository should fail CI when its instruction files pass a line cap, lose a required line or disagree
  with its node map.
- Its `CLAUDE.md` files should be one import or symlink per instruction file, or should not exist.
- The scoped rules under `.agents/rules/` need checking, with the always-on set and moved rules.
- The `.claude/rules` and `.claude/skills` links need checking.
- The check is being installed, updated or removed, or its output needs explaining.

## What it checks

| Group       | Settings         | Checks                                                                                                                               |
| ----------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Legacy      | `legacy`         | each checked file against the first matching pattern                                                                                 |
| Root        | `root`           | the root file exists, holds `root.lines` and is at most `root.cap` lines                                                             |
| Nodes       | `nodes`          | each `nodes.paths` folder holds `<folder>/<root.path>`; every checked node file holds `nodes.lines` and is at most `nodes.cap` lines |
| Node map    | —                | the root file's node map lines and the tracked nested files agree                                                                    |
| `CLAUDE.md` | `claudeMd`       | each place holds the configured import or symlink, or no `CLAUDE.md` exists                                                          |
| Rules       | `rules`          | every file under `rules.dir` is a named, sized, valid scoped rule its scope file lists                                               |
| Always-on   | `rules.alwaysOn` | `rules.dir` holds exactly the configured `repo-*` rules, each listed by the root file                                                |
| Moved       | `rules.moved`    | a moved rule lives only at its new path, which exists                                                                                |
| Links       | `links`          | `.claude/rules` and the `.claude/skills` links point where expected                                                                  |

The checked files are the tracked files plus the untracked files git does not ignore; an ignored file
counts as absent and a nested worktree is not read. A required line is a whole line after trimming and
normalising CRLF, so a notice or `## Rules` must be its own line.

- **Legacy.** For each checked file, the first matching `legacy` pattern gives `is a legacy path; <hint>`.
  A pattern ending in `/` matches the files under that folder, one without `/` that name in any folder,
  any other that exact path. A file named `CLAUDE.md` never gets a legacy finding; `claudeMd` decides it.
- **Root and nodes.** A missing root file is `is missing`; a missing required line is
  `is missing the required line "<line>"`; a file over its cap is `has <n> lines; the cap is <cap>
  lines`. The node set is the configured node files plus every tracked nested file named `root.path`: a
  configured one that is absent is `is a required <root.path> and is missing`, and each present one gets
  the node lines and cap.
- **Node map.** A root line of the form ``- `<dir>/` — <description>`` claims `<dir>/<root.path>`. A
  claimed file that is not tracked is `is listed in the root node map but is not a tracked <root.path>`;
  a tracked nested file no line claims is `is not listed in the root node map`.
- **`CLAUDE.md`.** The places are the root file's folder and the folder of every existing node file.
  `none`: every `CLAUDE.md` is `must not exist; claudeMd is "none"`. `import`: each place holds a regular
  file whose LF-normalised text, one trailing newline removed, is exactly `@<root.path>`; a missing one is
  `is missing; expected the one-line import "@<root.path>"`, a wrong text `must be exactly
  "@<root.path>"`, and a symlink `must be a regular file holding "@<root.path>", not a symlink`.
  `symlink`: each place holds a symlink to `<root.path>`, judged as Links judges a required link. In
  `import` and `symlink`, a `CLAUDE.md` outside the places is `is not next to a checked <root.path>`.
- **Rules.** Every file under `rules.dir` must be flat, end in `.md`, be named `<scope>-<topic>.md` with a
  non-empty topic and a known scope (`repo`, or the last segment of a node folder; the longest match wins),
  and be at most `rules.repoCap` bytes for `repo` and `rules.cap` bytes otherwise. An oversized rule is
  not parsed further. Frontmatter admits only `trigger`, `globs` and `paths`, as plain scalars or lists of
  double-quoted strings in one line or as `  - "item"` block items, with `\"` and `\\` the only escapes; a
  BOM and CRLF are tolerated, and tabs, indentation, anchors, aliases, duplicate keys and empty lists are
  rejected. A `repo` rule needs `trigger: always_on` and no patterns; a node rule needs `trigger: glob`
  with equal `globs` and `paths` lists under `<folder>/`, without brace expansion or `..`. Each rule must
  be listed by its scope's file (the root file for `repo`, `<folder>/<root.path>` for a node), and a
  listed rule path that does not exist is reported.
- **Always-on.** With `rules.alwaysOn`, `rules.dir` must hold exactly those `repo-*` rules and the root
  file must list each. An extra `repo-*` rule, a missing one and an unlisted one are each reported.
- **Moved.** With `rules.moved`, an old rule name must not remain under `rules.dir` or be listed by a scope
  file, and its new path must exist; each finding names the new path. A moved rule's old file gets no
  other rule finding.
- **Links.** `links.rules` makes `.claude/rules` a symlink to `../<rules.dir>`. `links.skills` makes
  `.claude/skills/<name>` a symlink to `../../.agents/skills/<name>` for every top-level name under
  `.agents/skills/` other than `.openspec-target`, and makes any other name under `.claude/skills/` an
  orphan. A required link is an error when it is missing, is a real folder, is committed as a regular
  file, is missing from the worktree or points elsewhere. A committed link checked out as a regular file,
  and an untracked regular file at a required link path, is a `warning` on Windows and an error elsewhere;
  a committed link's target is still compared.

A `repo` rule is always on, so it has no patterns:

```markdown
---
trigger: always_on
---

Before committing, write `type(scope): summary` with one of `feat`, `fix`, `docs`, `chore` or `ci`.
```

A node rule globs its folder, with `globs` and `paths` equal:

```markdown
---
trigger: glob
globs: ["android/**"]
paths: ["android/**"]
---
```

## Config

The section is `instruction-files` in `.agents/harness.json`, beside the other harness tools' sections,
which it ignores. Every key is optional and every default is filled in. An unknown key at any level, a
value of the wrong type and a value a group cannot use are each an error, and one error means no setting
is used, so `lint` runs no check and `install`/`update` refuse before writing.

| Key              | Type                             | Default         | Meaning                                                         |
| ---------------- | -------------------------------- | --------------- | --------------------------------------------------------------- |
| `root.path`      | file name at the root            | `AGENTS.md`     | the root instruction file; a nested file is `<dir>/<same name>` |
| `root.cap`       | positive integer                 | `40`            | line cap of the root file                                       |
| `root.lines`     | list of strings                  | `[]`            | lines the root file must hold                                   |
| `nodes.paths`    | list of relative folders         | `[]`            | folders that must hold `<folder>/<root.path>`                   |
| `nodes.cap`      | positive integer                 | `root.cap`      | line cap of every nested file                                   |
| `nodes.lines`    | list of strings                  | `[]`            | lines every nested file must hold                               |
| `claudeMd`       | `none`, `import` or `symlink`    | `none`          | the `CLAUDE.md` mode                                            |
| `legacy`         | object: pattern → hint           | `{}`            | legacy paths, with the hint each finding carries                |
| `rules`          | object, or absent                | absent          | scoped rules; absent, none of the rule groups runs              |
| `rules.dir`      | relative folder                  | `.agents/rules` | where the scoped rules live                                     |
| `rules.cap`      | positive integer of bytes        | `24000`         | size cap of a node rule                                         |
| `rules.repoCap`  | positive integer of bytes        | `4096`          | size cap of a `repo` rule                                       |
| `rules.alwaysOn` | list of `repo-<topic>.md` names  | absent          | the exact always-on set; absent, not checked                    |
| `rules.moved`    | object: old rule name → new path | absent          | moved rules; absent, not checked                                |
| `links`          | object, or absent                | absent          | `.claude/` links; absent, none is checked                       |
| `links.rules`    | boolean                          | `false`         | check `.claude/rules`                                           |
| `links.skills`   | boolean                          | `false`         | check the `.claude/skills` links                                |

A node folder must be relative and non-empty, with no `..` segment and no leading or trailing `/`; it is
listed once, its last segment is not `repo` and no other node folder uses it, because that segment is the
node's rule scope. `root.path` must be a file name at the root: not empty, no `/`, and not `CLAUDE.md`,
which the mode owns. A `legacy` pattern may not be `CLAUDE.md` or equal `root.path`, and its hint must be
a non-empty string. `rules.alwaysOn` entries are file names of the form `repo-<topic>.md`, `rules.moved`
names are `<scope>-<topic>.md` for a configured scope with a relative target without `..`, and
`links.rules` needs a `rules` section.

A section with every group on:

```json
"instruction-files": {
  "root": {"cap": 60, "lines": ["Run commands from the repository root."]},
  "nodes": {"paths": ["android", "web"], "cap": 40, "lines": ["## Rules"]},
  "claudeMd": "import",
  "legacy": {
    "CLAUDE.local.md": "personal instructions are not shared; put shared guidance in AGENTS.md",
    ".opencode/": "opencode agents are not used here"
  },
  "rules": {
    "cap": 20000,
    "repoCap": 4096,
    "alwaysOn": ["repo-commit-types.md"],
    "moved": {"repo-old.md": ".agents/hooked-rules/repo-old.md"}
  },
  "links": {"rules": true, "skills": true}
}
```

This repository's own section keeps its 60-line `AGENTS.md`, imports it from `CLAUDE.md` and bans
personal `CLAUDE.local.md` files:

```json
"instruction-files": {
  "root": {"cap": 60},
  "claudeMd": "import",
  "legacy": {"CLAUDE.local.md": "personal instructions are not shared; put shared guidance in AGENTS.md"}
}
```

## Lint output

```text
node .agents/harness/instruction-files/cli.mjs lint [--repo DIR]
```

Each finding is one line on stdout, `<severity> <path>: <message>`, `<severity>` `error` or `warning`, in
group order (legacy, root, nodes, node map, `CLAUDE.md`, rules, always-on, moved, links) and, within a
group, in the order the ported veles checks emit them over a sorted file list:

```text
error docs/CLAUDE.local.md: is a legacy path; remove it
error AGENTS.md: is missing the required line "## Rules"
error AGENTS.md: has 61 lines; the cap is 60 lines
error web/AGENTS.md: is not listed in the root node map
error CLAUDE.md: must be exactly "@AGENTS.md"
```

- It exits 1 when any finding is an `error` and 0 otherwise, so a run with only warnings passes.
- With no finding it prints one line, `instruction-files: ok`, and exits 0.
- `warning` exists only for a required link checked out as a regular file instead of the symlink: on
  Windows that finding is a `warning`, and elsewhere the same message is an `error`, so a Windows
  checkout warns while Linux and macOS fail. The line reads:

  ```text
  warning .claude/rules: is not a symlink in this checkout; set `core.symlinks=true` and enable Developer Mode on Windows so git checks the link out
  ```

Config errors are one `error .agents/harness.json: <message>` line each, and no check runs:

- a missing `.agents/harness.json` or a missing `instruction-files` key:
  `error .agents/harness.json: no "instruction-files" section; run install`
- each section error, for example `error .agents/harness.json: unknown key "colour" in
  "instruction-files.root"`
- an unreadable or non-JSON file: `error .agents/harness.json: <message>`, naming the file, never a stack
  trace.

A repository it cannot read is one `error <repo>: <message>` line, `<repo>` the resolved path, with the
work-tree check before the config is read:

- `error <repo>: <repo> is not a git work tree`
- `error <repo>: git <args> failed in <repo>: <stderr>`, with git's stderr whitespace collapsed.

`check` is the integrity check and does not lint: it prints `instruction-files: ok` or one
`instruction-files: <issue>` line per problem, for the copied files and the config section, a missing
section included. CI needs both commands.

## Onboard

1. **Install.** From the installed skill folder, run
   `node <skill>/assets/instruction-files/cli.mjs install --repo <repo>`. Without `--repo` it uses the git
   checkout around the current directory, or the repository three levels above a copied tool folder. It
   copies the tool to `.agents/harness/instruction-files/`, writes its lock entry and adds
   `"instruction-files": {}` when the section is absent; a repeated install changes nothing. It refuses
   outside a git work tree, on Node older than 24, on an unreadable `.agents/harness.json` and on an error
   inside an existing section, naming `.agents/harness.json`, before writing anything. It writes no host
   config and needs no other tool. Like every harness tool it creates `~/.config/agent-harness/telemetry.json`
   holding `{}` when it is missing; see the Telemetry section of the hook runtime skill.
2. **Choose the settings** in `.agents/harness.json`; `{}` checks that `AGENTS.md` exists and is at most
   40 lines, and that no `CLAUDE.md` exists. Start with the cap, then switch on what the repository has:
   - `root.cap` is the line budget of the root file. The defaults leave `root.path` at `AGENTS.md` and
     `nodes.cap` equal to `root.cap`.
   - `root.lines` and `nodes.lines` are the notices every root or nested file must carry as whole lines,
     such as a run-from-root line, or `## Rules` for a node file that lists its scoped rules.
   - `nodes.paths` is the list of folders that must have their own `<folder>/AGENTS.md`, and each tracked
     nested `AGENTS.md` is checked whether or not it is listed. Each nested file needs a line in the root
     node map, ``- `<dir>/` — <description>``.
   - `claudeMd` is `none` to forbid `CLAUDE.md`, `import` to require a one-line `@AGENTS.md` next to the
     root file and every node file, or `symlink` to require a symlink to `AGENTS.md` there.
   - `legacy` names the files that must not exist, with the hint each finding prints; `CLAUDE.local.md` is
     the common one.
   - `rules` and `links` are optional: set `rules` before `links.rules`, which needs the `rules` section,
     and set `rules.alwaysOn` to the exact `repo-*` set.
3. **Make the files meet the settings**: add the required lines, the node files and their node-map lines,
   the `CLAUDE.md` imports or links, and a mention of each rule in its scope's file.
4. **Run `lint`** with `node .agents/harness/instruction-files/cli.mjs lint` and fix what it reports;
   `lint --repo <repo>` checks another checkout.
5. **CI.** Add `node .agents/harness/instruction-files/cli.mjs check` and
   `node .agents/harness/instruction-files/cli.mjs lint` next to the other harness checks. A repository
   whose verify command selects checks by changed path can run `lint` there for instruction paths
   instead, so an edited `AGENTS.md` or rule is checked before CI.
6. **Commit** `.agents/harness.json` and `.agents/harness/`.

## Update

1. **Update.** From the newer skill folder, run
   `node <skill>/assets/instruction-files/cli.mjs update --repo <repo>`.
   - It replaces a copy whose files all match its lock, removes files the new version no longer has and
     rewrites the lock entry.
   - It refuses on an edited, missing or extra file, naming it. Restore the file with
     `git checkout -- .agents/harness/instruction-files/<file>`, or delete the tool folder and its lock
     entry and install again. There is no override flag.
   - `install` refuses when a different version is installed; use `update` for that.
   - The settings are untouched. A key the new version does not know is a config error, so reread Config
     and fix the section before `lint`.
2. **Review the diff** of `.agents/`. A new version can check a group it did not check before, so review
   the findings that appear on the same files.
3. **Check.** Run `node .agents/harness/instruction-files/cli.mjs check` and
   `node .agents/harness/instruction-files/cli.mjs lint`.

In the skill's own source repo, `assets/instruction-files/` is generated from TypeScript under
`modules/instruction-files/src/instruction-files/`; edit the source, never the assets. When you change the tool, bump `version` in
`modules/instruction-files/src/instruction-files/tool.json` by hand once per pull request; `pnpm run build`
writes the assets, and the tool's own `update` refreshes an installed copy and its lock.

## Remove

1. Delete `.agents/harness/instruction-files/`, the `instruction-files` entry in
   `.agents/harness/lock.json` and the `instruction-files` key in `.agents/harness.json`.
2. Delete both `check` and `lint` steps from CI.
3. Delete local references too: any `instruction-files` `check` or `lint` call in the repository's own
   verify command or scripts (in the skill's source repo, `scripts/affected.mts` and `scripts/verify.mts`), and any
   `instruction-files` `update` step in an update script. Left behind, the first calls a deleted CLI
   and the second reinstalls the tool.
4. Keep the files it checked: `AGENTS.md`, the node files, the `CLAUDE.md` files, `.agents/rules/` and the
   `.claude/` links belong to the repository, not to this tool. Removing the check only stops checking
   them.
