# Commits checker setup

Installs, updates and removes the `commits` tool: the dependency-free Node checker that judges a commit
message file, a PR title or a commit range against Conventional Commits, copied into
`.agents/harness/commits/` with settings per repository. It is a checker, not a hook handler: it writes no
git or host hook config, needs no other harness tool, and `lint` writes no file. It also ships the rule
`commit-types`, whose delivery needs the [rule engine](rule-engine.md) and the rule's name in `rules` of
the `rule-engine` settings. The settings table, the
rules, the lint output and the `check` command are in the `agent-harness-commits` skill, section Config.

## Onboard

1. **Install.** From this skill's folder, run `node <skill>/assets/commits/cli.mjs install --repo <repo>`.
   Without `--repo` it uses the repository three levels above a copied tool folder, else the git checkout
   around the current directory. It copies the tool to `.agents/harness/commits/`, writes its lock entry
   and adds `"commits": {}` when the section is absent; a repeated install changes nothing
   (`commits <version> is up to date.`). It refuses outside a git work tree, on Node older than 24, on an
   unreadable `.agents/harness.json` and on an error inside an existing section, naming
   `.agents/harness.json`, before writing anything. It writes no git or host config and needs no other
   tool.
2. **Choose the settings** in `.agents/harness.json`. `{}` keeps the default rules; every key is optional
   and filled in with its default. The `agent-harness-commits` skill has the key-by-key table, the
   config-error messages and the two starting points below; read it before you set a key.
3. **Write the git hook.** Save this as `.githooks/commit-msg` and make it executable:

   ```sh
   #!/bin/sh
   exec node "$(git rev-parse --show-toplevel)/.agents/harness/commits/cli.mjs" lint --file "$1"
   ```

   The tool writes no git config, so a contributor enables the hook with `git config core.hooksPath
   .githooks`; a repository's own setup script may do that for its checkout. Git runs the hook from the
   work tree, so the copied validator resolves the repository three levels above itself.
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

   The range step runs both the CLI and `.agents/harness.json` from the checkout under test, so a PR can
   weaken the check that judges it; pin the base commit as the PR-title step does, or judge the change
   accordingly, when the gate must not move. Fetch the base commit first (`fetch-depth: 0`, or `git fetch
   --no-tags origin "$BASE"`) so both ends exist. `--range` reads every non-merge commit oldest first,
   names the short sha and header of a bad commit, skips merge commits and passes headers matching the
   default pass patterns (`Merge `, `Revert "`, `Reapply "`, `fixup! `, `squash! `, `amend! `) unless
   `pass` replaces them. Add `node .agents/harness/commits/cli.mjs check` to the repository's other
   harness install checks, so a hand-edited copy fails too.
6. **Commit** `.agents/harness.json` and `.agents/harness/`, the hook and the workflows.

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
`--file` on a written file holding the title and body (`headerMax`, also 100), or `--title` with the body
as part of its text (`titleMax`, set to 100 here). What differs from veles's `--message` mode: `--file`
applies the pass patterns, removes comment lines and everything after the scissors line, and passes an
empty message. veles's hook and workflow decide which of the two applies.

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

## Update

1. **Update.** From the newer skill folder, run `node <skill>/assets/commits/cli.mjs update --repo <repo>`.
   - It replaces a copy whose files all match its lock, removes files the new version no longer has and
     rewrites the lock entry.
   - It refuses on an edited, missing or extra file, naming it. There is no override flag.
   - `install` refuses when a different version is installed; use `update` for that.
   - The settings are untouched. A key the new version does not know is a config error, so reread the
     settings table in the `agent-harness-commits` skill and fix the section before `lint`.
2. **Review the diff** of `.agents/`. A new version can check a rule or a mode it did not check before, so
   review the findings that appear on the same commits, titles and ranges.
3. **Check.** Run `node .agents/harness/commits/cli.mjs check` and a `lint` on a known-good and a
   known-bad message.

## Remove

1. Delete `.agents/harness/commits/`, the `commits` entry in `.agents/harness/lock.json` and the `commits`
   key in `.agents/harness.json`.
2. Where the repository has the rule engine, take `commit-types` out of `rules` in the `rule-engine`
   section, and run `node .agents/harness/rule-engine/cli.mjs pointers`.
3. Delete the hook line. `.githooks/commit-msg` can go entirely when it holds only the
   `exec ... commits/cli.mjs lint --file "$1"` line, or lose that line when it also runs something else;
   restore the repository's previous checker if it had one. `core.hooksPath` is the repository's setting,
   not the tool's.
4. Delete the PR-title workflow's `lint --title` step, or its `if` branch, and the CI range and `check`
   steps.
5. Delete local references too: any `commits` `check`, `lint` or `update` call in the repository's own
   verify command, scripts or update script. Left behind, they call a deleted CLI, and an update script
   reinstalls the tool.
6. Keep the commit messages, PR titles and workflows themselves: the tool owns none of their content, and
   removing it only stops checking them.
