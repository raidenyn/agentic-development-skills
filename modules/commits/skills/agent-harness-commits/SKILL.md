---
name: agent-harness-commits
description: "Use when a repository's commit messages and PR titles must be checked against Conventional Commits with the copied commits validator: onboarding, updating or removing agent-harness-commits, configuring its commits settings (types, scope, limits, squash suffix, BREAKING CHANGE, config-conventional rules), or wiring its git hook, PR-title workflow or CI range check."
---

# agent-harness-commits

`commits` checks a commit message file, a PR title, or a range of commits against Conventional Commits:
one dependency-free Node tool copied into `.agents/harness/commits/`, with settings per repository. With
an empty section it gives the verdict and message of the harness's previous `check-commit-msg` checker,
unchanged; everything else is a setting, and the twelve config-conventional rules it supports can be
turned on one by one. `install` and `update` copy the tool and `check` verifies the copy, as in every
other harness skill. It is a checker, not a hook handler: it writes no git or host hook config, needs no
other harness tool, and `lint` writes no file.

Before starting an agent in an untrusted clone, read its `.agents/harness.json` and the
`.agents/harness/commits/` copy: the git hook, the PR-title workflow and CI run the copy that lives in
the checkout, `lint` trusts the section for the rules it applies, so a checkout can weaken them, and a
commit message or PR title is text the model reads.

## When to use

- A repository's commit messages, PR titles or a commit range should fail CI unless they follow
  Conventional Commits.
- Its rules should match veles-android's or line-mcp's without keeping those repositories' own checkers.
- The commit-msg hook, the PR-title workflow or a CI range check is being wired.
- The check is being installed, updated or removed, or a `lint` output needs explaining.

## What it checks

### Inputs and modes

| Input          | Text source                                                                                            | Comment lines and scissors              | Pass patterns | Limit             |
| -------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------- | ------------- | ----------------- |
| `--file PATH`  | a commit message file, as git's `commit-msg` hook passes it                                            | removed                                 | applied       | `headerMax` (100) |
| `--title TEXT` | the argument: the first line with trailing newlines removed is the header, later lines the body        | kept                                    | not applied   | `titleMax` (92)   |
| `--range A..B` | `git log -1 --format=%B <sha>` for each sha of `git rev-list --reverse --no-merges A..B`, oldest first | not removed (stored messages have none) | applied       | `headerMax` (100) |

`lint` takes exactly one of `--file`, `--title` and `--range`, plus an optional `--repo DIR`:

```text
node .agents/harness/commits/cli.mjs lint (--file PATH | --title TEXT | --range A..B) [--repo DIR]
```

A missing input, two inputs, an unknown argument or a flag without a value prints a usage line to stderr
and exits 2. The argument after a flag is always its value, even when it starts with `-`, so
`lint --title --help` checks the title `--help`. The range reaches git after `--end-of-options`, so a
range starting with `-` is never read as an option. Without `--repo`, the repository is three levels
above a copied tool folder (`.agents/harness/commits/`), else the git top level of the working directory.

In `--file` mode the file is decoded with a BOM kept and CRLF or a lone CR turned into LF, then comment
lines and everything from git's scissors line are removed. The comment character comes from
`git config core.commentString`, then `core.commentChar` (`auto` or unset means `#`), looked up in the
working directory after the file is read. The header is the first line that is neither blank nor a
comment, and an empty message passes because git aborts it itself. In `--title` mode the first line is
the header and the rest the body, with comment lines kept. In `--range` mode each stored message's first
non-blank line is the header, nothing is removed, and an empty stored message passes.

### The base check

The base check is the default rule, run before any other. It measures the header in code points, so an
emoji counts once, against the mode's limit, and prints `header is <n> characters (max <m>)` when it is
over. Only if that passes it tests the header pattern, which accepts
`type(optional scope)!: subject`, for example `feat(api)!: add sandbox checks`; a mismatch prints three
lines:

```text
invalid commit header: '<header>'
expected '<type>(<scope>)!: <subject>', e.g. 'feat: add sandbox checks'
types: <types joined by ", ">
```

The default types are `feat`, `fix`, `perf`, `docs`, `chore`, `ci`, `build`, `refactor`, `test`, `style`
and `revert`, and the default scope is `[a-z0-9-]+`.

A header matching a pass pattern passes with no finding at all: the base check, the body rules and the
conventional rules are all skipped. The defaults are `^Merge `, `^Revert "`, `^Reapply "`, `^fixup! `,
`^squash! ` and `^amend! ` in `--file` and `--range` modes, never in `--title` mode; setting `pass`
replaces the list.

### Body rules

Two body rules are off by default; veles's rules are built on both.

- `blankSecondLine`: after comment and scissors removal, the line right after the header, when it exists
  and is not blank, fails with `the second line must be blank (separate header from body)`.
- `breakingNeedsBang`: a body line starting `BREAKING CHANGE:` or `BREAKING-CHANGE:` while the header has
  no `!` fails with `a BREAKING CHANGE footer requires '!' in the header, e.g. '<type>(<scope>)!: ...'`,
  filling in the header's own type and scope when it parses.

### Conventional rules

The `conventional` setting turns on any of commitlint's config-conventional rules, as an error or a
warning; each failing rule adds its own line `<message> [<rule>]`.

| Rule                     | Fails when                                                          | Message                                                                                                 |
| ------------------------ | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `body-leading-blank`     | a body exists and the line after the header is not empty            | `body must have leading blank line`                                                                     |
| `body-max-line-length`   | a body line is longer than 100 and contains no `\bhttps?://\S+`     | `body's lines must not be longer than 100 characters`                                                   |
| `footer-leading-blank`   | a footer exists and the line before it is not empty                 | `footer must have leading blank line`                                                                   |
| `footer-max-line-length` | a footer line is longer than 100 and contains no `\bhttps?://\S+`   | `footer's lines must not be longer than 100 characters`                                                 |
| `header-max-length`      | the header, after `squashSuffix`, is longer than the mode's limit   | `header must not be longer than <limit> characters, current length is <n>`                              |
| `header-trim`            | the header starts or ends with white space                          | `header must not start with whitespace`, `... end with whitespace` or `... be surrounded by whitespace` |
| `subject-case`           | the subject starts like sentence, start, pascal or upper case       | `subject must not be sentence-case, start-case, pascal-case, upper-case`                                |
| `subject-empty`          | the subject is empty                                                | `subject may not be empty`                                                                              |
| `subject-full-stop`      | the header ends in `.` but not `...`, and does not end at its colon | `subject may not end with full stop`                                                                    |
| `type-case`              | the type is not lower case                                          | `type must be lower-case`                                                                               |
| `type-empty`             | the type is empty                                                   | `type may not be empty`                                                                                 |
| `type-enum`              | the type is not empty and not in `types`                            | `type must be one of [<types joined by ", ">]`                                                          |

Findings for one message come in this order: the base check, then the body rules, then the conventional
rules in alphabetical order. The base check still runs, so a header can print both the invalid-header
message and, for example, a `type-enum` line. The overlap is on purpose; turning that rule off removes
the second line. Lengths in the conventional rules are UTF-16 code units, as commitlint measures, and a
body or footer line over 100 characters passes when it contains a URL (`\bhttps?://\S+`).

## Lint output

Findings go to stderr. An error prints its text and sets exit 1; a warning prints as
`warning: <text>` and leaves the exit code alone; no finding prints nothing and exits 0. A three-line
reason is one finding printed as three lines, so the default invalid header looks like this:

```text
invalid commit header: 'update stuff'
expected '<type>(<scope>)!: <subject>', e.g. 'feat: add sandbox checks'
types: feat, fix, perf, docs, chore, ci, build, refactor, test, style, revert
```

A warning reads:

```text
warning: body must have leading blank line [body-leading-blank]
```

In `--range` mode every line of a finding starts with `<sha> <header>: `, then `warning: ` for a
warning; `<sha>` is the first seven characters of the commit id, so the bad commit names itself:

```text
47302cd update stuff: invalid commit header: 'update stuff'
47302cd update stuff: expected '<type>(<scope>)!: <subject>', e.g. 'feat: add sandbox checks'
47302cd update stuff: types: feat, fix, perf, docs, chore, ci, build, refactor, test, style, revert
```

Other problems are printed as an `error:` line and exit 1:

- a `--file` that cannot be read or is not valid UTF-8: `error: cannot read <PATH>: <reason>`, exit 1.
- a failing git command in `--range`: `error: git <args>: <stderr line>`, exit 1.
- each settings problem: `error: .agents/harness.json: commits.<key>: <reason>`, exit 1, and no message
  is checked.

`check` is the integrity check and does not lint; see Check.

## Onboard

1. **Install.** From the installed skill folder, run
   `node <skill>/assets/commits/cli.mjs install --repo <repo>`. Without `--repo` it uses the repository
   three levels above a copied tool folder, else the git checkout around the current directory. It
   copies the tool to `.agents/harness/commits/`, writes its lock entry and adds `"commits": {}` when
   the section is absent; a repeated install changes nothing (`commits <version> is up to date.`). It
   refuses outside a git work tree, on Node older than 24, on an unreadable `.agents/harness.json` and
   on an error inside an existing section, naming `.agents/harness.json`, before writing anything. It
   writes no git or host config and needs no other tool. Like every harness tool it creates
   `~/.config/agent-harness/telemetry.json` holding `{}` when it is missing; see the Telemetry section
   of the hook runtime skill.

2. **Choose the settings** in `.agents/harness.json`. `{}` keeps the default rules above; every key is
   optional and filled in with its default.

   | Key                 | Type                                                             | Default                                                                                      | Meaning                                                                                                                       |
   | ------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
   | `types`             | non-empty array of `[a-z]+` strings                              | `feat`, `fix`, `perf`, `docs`, `chore`, `ci`, `build`, `refactor`, `test`, `style`, `revert` | types the header accepts                                                                                                      |
   | `scope`             | regular expression source, compiled with `u` only                | `[a-z0-9-]+`                                                                                 | the text inside the parentheses                                                                                               |
   | `headerMax`         | positive integer                                                 | `100`                                                                                        | code-point header limit in `--file` and `--range`                                                                             |
   | `titleMax`          | positive integer                                                 | `92`                                                                                         | code-point header limit in `--title`                                                                                          |
   | `squashSuffix`      | boolean                                                          | `false`                                                                                      | drop one trailing ` (#<digits>)` before the limit and the pattern; the invalid-header message still shows the original header |
   | `breakingNeedsBang` | boolean                                                          | `false`                                                                                      | require `!` in the header when a `BREAKING CHANGE:` line exists                                                               |
   | `blankSecondLine`   | boolean                                                          | `false`                                                                                      | require a blank line between the header and the body                                                                          |
   | `pass`              | array of regular expression sources, each compiled with `u` only | `^Merge `, `^Revert "`, `^Reapply "`, `^fixup! `, `^squash! `, `^amend! `                    | headers that pass with no finding in `--file` and `--range`; setting it replaces the list                                     |
   | `conventional`      | object of rule name to `"error"`, `"warning"` or `"off"`         | `{}`                                                                                         | the twelve rules above                                                                                                        |

   An unknown key, a value of the wrong type, an invalid regular expression, an unknown rule name and an
   unknown severity are each one `commits.<key>: <reason>` error; one error means `lint` checks nothing
   and `install`/`update` refuse before writing. A missing `.agents/harness.json` or `commits` section
   means `{}`, and `check` reports the missing section.

   **Starting point for veles-android** (its onboarding decides the final section):

   ```json
   "commits": {
     "scope": "[a-z0-9][a-z0-9./-]*",
     "titleMax": 100,
     "squashSuffix": true,
     "breakingNeedsBang": true,
     "blankSecondLine": true,
     "pass": ["^Merge ", "^Revert \"", "^fixup! ", "^squash! ", "^amend! "]
   }
   ```

   veles checks the PR title and body as one message with a 100-character limit. With this tool that is
   `--file` on a written file holding the title and body (`headerMax`, also 100), or `--title` with the
   body as part of its text (`titleMax`, set to 100 here). What differs from veles's `--message` mode:
   `--file` applies the pass patterns, removes comment lines and everything after the scissors line, and
   passes an empty message. veles's hook and workflow decide which of the two applies.

   **Starting point for line-mcp** (its onboarding decides the final section):

   ```json
   "commits": {
     "types": ["feat", "fix", "refactor", "test", "docs", "chore", "ci", "build", "perf"],
     "scope": ".*",
     "titleMax": 100,
     "pass": ["^Merge (branch|pull request|remote-tracking branch)\\b"],
     "conventional": {
       "body-leading-blank": "warning",
       "body-max-line-length": "error",
       "footer-leading-blank": "warning",
       "footer-max-line-length": "error",
       "header-max-length": "error",
       "header-trim": "error",
       "subject-case": "error",
       "subject-empty": "error",
       "subject-full-stop": "error",
       "type-case": "error",
       "type-empty": "error",
       "type-enum": "error"
     }
   }
   ```

   commitlint allows any scope and a 100-character header; the two leading-blank rules stay warnings, as
   commitlint's config has them. This repository's own section is `{}`.

3. **Write the git hook.** Save this as `.githooks/commit-msg` and make it executable:

   ```sh
   #!/bin/sh
   exec node "$(git rev-parse --show-toplevel)/.agents/harness/commits/cli.mjs" lint --file "$1"
   ```

   The tool writes no git config, so a contributor enables the hook with
   `git config core.hooksPath .githooks`; this repository's `node scripts/skills.mts install-hooks` does
   that for its checkout. Git runs the hook from the work tree, so the copied validator resolves the
   repository three levels above itself.

4. **Guard the PR title.** GitHub squashes with the PR title as the subject, so check it in a workflow of
   its own, with the checker checked out from the base commit so the PR cannot weaken it (`ref:
   ${{ github.event.pull_request.base.sha }}`, `persist-credentials: false`) and `setup-node` before the
   step:

   ```yaml
   - name: Check the PR title against Conventional Commits
     run: |
       if [ -f .agents/harness/commits/cli.mjs ]; then
         node .agents/harness/commits/cli.mjs lint --title "$TITLE"
       else
         node scripts/skills.mts check-commit-msg --text="$TITLE"
       fi
     env:
       TITLE: ${{ github.event.pull_request.title }}
   ```

   The `else` branch is the repository's previous checker, here `scripts/skills.mts check-commit-msg`;
   replace it with whatever that repository used. The PR that introduces the copy has a base without it,
   so that one PR takes the fallback and every later PR takes the copied validator. Once the base always
   holds `.agents/harness/commits/cli.mjs`, delete the branch and keep the `lint --title` line. The title
   stays data: it is only ever an environment variable expanded inside double quotes, never pasted into
   the script. To check a title together with its body, write both to a file and use `--file`; `--title`
   passes its text as one argument, so a very large body can reach the system's argument size limit.

5. **Check a commit range in CI.** To check the commits a change adds, run:

   ```sh
   node .agents/harness/commits/cli.mjs lint --range "$BASE..$HEAD"
   ```

   with both ends of the range present in the checkout, for example:

   ```yaml
   - name: Check the pull request's commits
     run: node .agents/harness/commits/cli.mjs lint --range "$BASE..$HEAD"
     env:
       BASE: ${{ github.event.pull_request.base.sha }}
       HEAD: ${{ github.event.pull_request.head.sha }}
   ```

   The range step runs both the CLI and `.agents/harness.json` from the checkout under test, so a PR
   can weaken the check that judges it; pin the base commit as the PR-title step does, or judge the
   change accordingly, when the gate must not move. Fetch the base commit first (`fetch-depth: 0`, or
   `git fetch --no-tags origin "$BASE"`) so both ends exist. `--range` reads every non-merge commit
   oldest first, names the short sha and header of a bad commit, skips merge commits and passes headers
   matching the default pass patterns (`Merge `, `Revert "`, `Reapply "`, `fixup! `, `squash! `,
   `amend! `) unless `pass` replaces them. Add `node .agents/harness/commits/cli.mjs check` to the
   repository's other harness install checks, so a hand-edited copy fails too.

6. **Commit** `.agents/harness.json` and `.agents/harness/`, the hook and the workflows.

## Update

1. **Update.** From the newer skill folder, run
   `node <skill>/assets/commits/cli.mjs update --repo <repo>`.
   - It replaces a copy whose files all match its lock, removes files the new version no longer has and
     rewrites the lock entry.
   - It refuses on an edited, missing or extra file, naming it. Restore the file with
     `git checkout -- .agents/harness/commits/<file>`, or delete the tool folder and its lock entry and
     install again. There is no override flag.
   - `install` refuses when a different version is installed; use `update` for that.
   - The settings are untouched. A key the new version does not know is a config error, so reread the
     settings table and fix the section before `lint`.
2. **Review the diff** of `.agents/`. A new version can check a rule or a mode it did not check before,
   so review the findings that appear on the same commits, titles and ranges.
3. **Check.** Run `node .agents/harness/commits/cli.mjs check` and a `lint` on a known-good and a
   known-bad message.

In the skill's own source repo, `assets/commits/` is generated from TypeScript under `modules/commits/src/commits/`;
edit the source, never the assets. When you change the tool, bump `version` in `modules/commits/src/commits/tool.json`
by hand once per pull request; `pnpm run build` writes the assets, and the tool's own `update` refreshes an
installed copy and its lock.

## Remove

1. Delete `.agents/harness/commits/`, the `commits` entry in `.agents/harness/lock.json` and the `commits`
   key in `.agents/harness.json`.
2. Delete the hook line. `.githooks/commit-msg` can go entirely when it holds only the
   `exec ... commits/cli.mjs lint --file "$1"` line, or lose that line when it also runs something else;
   restore the repository's previous checker if it had one. `core.hooksPath` is the repository's setting,
   not the tool's.
3. Delete the PR-title workflow's `lint --title` step, or its `if` branch, and the CI range and `check`
   steps.
4. Delete local references too: any `commits` `check`, `lint` or `update` call in the repository's own
   verify command, scripts or update script. In the skill's source repo that is
   `scripts/affected.mts` (the install check and the runtime edges) and `scripts/skills/commit-msg.mts` (the
   `check-commit-msg` wrapper that imports the copy). Left behind, they call a deleted CLI, and an update
   script reinstalls the tool.
5. Keep the commit messages, PR titles and workflows themselves: the tool owns none of their content, and
   removing it only stops checking them.

## Check

`check` verifies the installed copy and the settings; it does not lint:

```sh
node .agents/harness/commits/cli.mjs check [--repo DIR]
```

It prints `commits: ok` and exits 0, or one `commits: <issue>` line per problem and exits 1:

- a copied file that differs from its lock entry, is missing or is extra, for example
  `cli.mjs differs from the lock (edited copy)`, `missing file lib/lint.mjs` or
  `extra file lib/extra.mjs is not in the lock`.
- a missing section: `no "commits" section; run install`.
- every section problem: `.agents/harness.json: commits.<key>: <reason>`.
- a lock without the tool: `no lock entry for commits`.

CI needs both `check` and the `lint` steps.
