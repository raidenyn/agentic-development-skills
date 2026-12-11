## Design Summary

Input: task `agent-harness/m3-instruction-files-and-commits/2`,
[issue #20](https://github.com/raidenyn/agentic-development-skills/issues/20). The task file is the
design approval; what it leaves open is decided below by `openspec/decision-policy.md`.

A new shipped tool `commits` (TypeScript under `src/commits/`, built to
`skills/agent-harness-commits/assets/commits/`, copied to `.agents/harness/commits/`) validates commit
messages and PR titles against the `commits` section of `.agents/harness.json`. With an empty section
it gives the same verdict and message as `node scripts/skills.mts check-commit-msg` today. Settings
reach what veles-android (`scripts/commitlint.py` on `origin/master`) and line-mcp
(`commitlint.config.cjs` on `main`, extending `@commitlint/config-conventional` 21.2.0) check. The tool
is not a hook handler and writes no host or git hook config.

Commands, as the other tools have them: `install` and `update` (from the skill folder), `check` (the
copied files against the lock, plus the config section), and the validator `lint` with one of three
inputs: `--file PATH` (git's commit-msg hook), `--title TEXT` (a PR title, or a title and body joined as
one message) and `--range A..B` (CI: every non-merge commit in the range).

This repository onboards it: install with `"commits": {}` (today's rules); `.githooks/commit-msg` and
`.github/workflows/pr-title.yml` call the copied `lint`; the PR-title workflow keeps checking out the
base commit; CI runs `check`; `check-commit-msg` stays as a thin wrapper over the copied validator.

## Alternatives Considered

### Alternative A: Pure rule core over a parsed message, git only at the edge
- **Approach**: one module parses a message (comment character, scissors, header, body, footer) into a
  plain object; each rule is a pure function of (settings, parsed message) returning findings. The CLI
  reads the file, the git comment character and the range's commits, then calls the core. Unit tests
  build messages in memory; integration tests run `lint` against throwaway git repos.
- **Pros**: unit tests start no outside program, as the unit preload requires; each rule is small enough
  for Biome's limits; one unit test per setting is natural; the same pattern `instruction-files` uses.
- **Cons**: a parsed-message type to design; the comment-character lookup and the range walk are covered
  only by integration tests.
- **Why not chosen**: chosen.

### Alternative B: Move `scripts/skills/commit-msg.mts` into the tool unchanged and bolt settings on
- **Approach**: copy today's module into `src/commits/` and add `if` branches for each setting inside
  `checkHeader` and `checkCommitMsg`.
- **Pros**: smallest diff; default behavior obviously identical.
- **Cons**: two functions grow past the complexity limit once twelve conventional rules, the squash
  suffix, the footer rule and the blank-line rule land; no single place for multi-reason output, which
  veles and commitlint both give (several reasons per message).
- **Why not chosen**: breaks the function-size rule and cannot report several reasons cleanly.

### Alternative C: Vendor `@commitlint` for the config-conventional rules
- **Approach**: ship a bundled copy of `@commitlint/lint` and `config-conventional` and call it when a
  conventional rule is set.
- **Pros**: exact commitlint parity for line-mcp.
- **Cons**: a new dependency the task does not name (Ask under the policy); contradicts the frozen
  Vendored tool layout's dependency-free `.mjs` and the RFC's Node-only decision; pulls
  `conventional-changelog` and `es-toolkit`.
- **Why not chosen**: violates a frozen contract and the "no new dependencies without asking" scope line.

## Agreed Approach

Alternative A. It keeps the frozen skill name and layout, adds no dependency, keeps unit tests free of
outside programs, and gives each setting its own small rule with its own test.

## Key Decisions

- **Command:** `lint`, the name `instruction-files` uses for its content check; `check` stays the
  install check every tool has. Exactly one input: `--file PATH`, `--title TEXT` or `--range A..B`;
  `--repo DIR` as the other tools.
- **Output:** each error reason on stderr, exit 1; each warning on stderr as `warning: <reason>`, exit
  unchanged; nothing on success. In `--range` mode every output line, each line of a multi-line reason
  included, is prefixed with the commit's short sha and header: `<sha> <header>: `. Usage errors exit 2.
  A `--file` that cannot be read or is not UTF-8 prints today's `error: cannot read <PATH>: <reason>`
  and exits 1; a failing git in `--range` mode prints `error: git <args>: <stderr line>` and exits 1.
- **Default messages are today's, byte for byte:** with no settings, `--file` and `--title` print what
  `check-commit-msg` prints for each case in `scripts/skills/commit-msg.test.mts`: at most one reason,
  since today's length check and header check never both report. Settings that add reasons only add
  lines.
- **Missing settings mean today's rules:** a missing `.agents/harness.json`, or one without a
  `commits` section, makes `lint` use `{}`, so fixture repos and fresh checkouts behave as today. An
  unreadable or invalid file or section makes `lint` print one `error: .agents/harness.json: <reason>`
  line per problem and exit 1. `check` still reports a missing section, as the other tools' `check` does.
- **Config keys** (section `commits`; unknown keys rejected by name; every key optional, so `{}` is
  valid and means today's rules):
  - `types`: array of type names (default the eleven of today);
  - `scope`: a regular expression source for the text inside `( )` (default `[a-z0-9-]+`; veles
    `[a-z0-9][a-z0-9./-]*`);
  - `headerMax` (default 100) and `titleMax` (default 92);
  - `squashSuffix`: `true` strips one trailing ` (#N)` before the header is measured and matched,
    by `headerMax` and by `header-max-length` alike (default `false`);
  - `breakingNeedsBang`: `true` fails a `BREAKING CHANGE:` or `BREAKING-CHANGE:` footer line without `!`
    in the header (default `false`);
  - `blankSecondLine`: `true` fails a non-blank second line (default `false`), counted after comment
    lines and everything from the scissors line are removed in `--file` mode;
  - `pass`: an array of regular expression sources; a header matching one passes without other checks
    in `--file` and `--range` modes. When set it replaces today's pass prefixes (`Merge `, `Revert "`,
    `Reapply "`, `fixup! `, `squash! `, `amend! `), which is the default, so line-mcp can turn off
    commitlint's default ignores as its `defaultIgnores: false` does;
  - `conventional`: an object of rule name to `"error"`, `"warning"` or `"off"`, for the twelve
    config-conventional rules the task names. Absent rules are off. `type-enum` checks against `types`
    and `header-max-length` against `headerMax` (`titleMax` in `--title` mode), so line-mcp's nine types
    are its `types`; every other rule uses config-conventional 21's own value (100-character body and
    footer lines, `.` full stop, the forbidden subject cases, lower-case type).
- **Conventional rules beside the base check:** the base check (header pattern from `types` and
  `scope`, after the length limit, as today) always runs and keeps today's message. The conventional rules run on
  a permissive commitlint-style parse of the same header (`^(\w*)(?:\((.*)\))?!?: (.*)$`) and each
  failing rule adds its own line,
  `<commitlint message> [<rule>]`, in alphabetical rule order (`design.md` D4 is authoritative). So
  with those three rules on, `Feat: X.` prints the base "invalid commit header" message plus
  `subject must not be sentence-case, start-case, pascal-case, upper-case [subject-case]`,
  `subject may not end with full stop [subject-full-stop]` and `type must be lower-case [type-case]`; a 101-character
  header prints the base length message and `header must not be longer than 100 characters, current
  length is 101 [header-max-length]`. The overlap is on purpose: each rule a repository turns on reports
  its own reason.
- **`subject-case` detection:** as commitlint does it in effect, without `es-toolkit`: the subject with
  quoted and backticked spans removed and trimmed fails when its first character equals its
  `toUpperCase()` (sentence, start, pascal and upper case all start that way; a title-case letter
  passes, as commitlint's `upperFirst` changes it), or when it is empty or starts with a digit after removal; a
  subject whose raw first character is not a cased letter passes.
- **Body and footer:** as `conventional-commits-parser` 7.1.0 (commitlint 21) splits them with the
  conventionalcommits preset: the footer starts at the first line after the header that matches the
  footer-token pattern `^\s*(?:BREAKING CHANGE|[\w-]+)(?::\s+|\s+#).+` or the notes pattern
  `^[\s|*]*(BREAKING CHANGE|BREAKING-CHANGE)[:\s]+` (both case-insensitive) and runs to the end, so
  trailers such as `Signed-off-by: a` and `Refs: #1` start it; the body is the lines between the header
  and the footer, blank lines trimmed at both ends. `footer-leading-blank` wants a blank line before that first footer line;
  `body-leading-blank` a blank second line when there is a body.
- **`--title` input:** the first line is the header, measured against `titleMax` with no pass
  patterns (today's strict title mode); any further lines are the body, checked by the body rules that
  are on (`blankSecondLine`, `breakingNeedsBang`, conventional body and footer rules). Comment lines are
  not stripped, since a PR body's Markdown headings start with `#`. A single line, which is all the
  PR-title workflow passes, gets today's verdict and message. A multi-line text differs from today on
  purpose: today checks the whole text as one header (its length includes the body); the task's
  title-and-body input needs the split.
- **Compatibility functions:** the tool's core also exports today's `checkCommitMsg(text, mode,
  commentChar)` (default settings, `string | null`, reasons joined by newlines) and
  `gitCommentChar(cwd, run)`, `readCommitFile(path)` and `SCISSORS_TAIL`, and keeps the
  `unknown mode: '<mode>'` error with its Python-style quoting, so the moved rule cases and the integration tests in
  `tests/integrations/scripts/skills.test.mts` that call them (lines 216 to 253) change only their import
  path, to `src/commits/lib/message.mts`, with every assertion unchanged.
- **`check-commit-msg` stays as a thin wrapper** in `scripts/skills/commit-msg.mts`, which keeps only
  `checkCommitMsgCli`, and loads the copied validator lazily, only inside
  that subcommand, with a dynamic `import()` of `.agents/harness/commits/cli.mjs`, found from the
  wrapper's own location (`../../` from `scripts/skills/`, no git call), through a
  computed path, typed by a local interface (no `allowJs`, no spawned process, so the in-process CLI
  tests keep working under the unit preload). It maps `--text` to `--title` and a path to `--file` and
  passes the exit code through; its own usage error (`error: pass exactly one of PATH or --text`, exit 1)
  stays in the wrapper. A missing copy prints
  `error: .agents/harness/commits/cli.mjs is missing; run pnpm run harness:update` and exits 1.
  `validate`, `new`, `install-hooks` and `build-pages` never load it. The wrapper is async; the
  command table awaits it.
- **Injectable CLI:** the commits CLI's `main(argv, { out, err, run })` takes output functions and the
  git runner, as `instruction-files`' `main` takes `out` and `err`. The wrapper passes its own `run`
  (the fake in unit tests) and an `err` that writes with `console.error` without the trailing newline,
  so the wrapper's unit tests keep their fake git and their `console.error` capture; their capture
  helper becomes async.
- **Which tests move:** of `scripts/skills/commit-msg.test.mts`, the rule cases move to
  `src/commits/lib/message.test.mts`, unchanged in input and expected output: the six `title mode`
  and emoji cases, the ten `file mode`, `unknown mode` and `scissors` cases, the four
  `gitCommentChar` cases and `readCommitFile normalizes CRLF and lone CR`. The seven
  `checkCommitMsgCli` cases stay, run through the wrapper against the copied validator:
  `needs exactly one of path and text`, `checks a title`, `checks a file with its comment char`,
  `reports an unreadable file`, `invalid UTF-8 is unreadable`, `a BOM before the header fails the
  check`, `a CRLF file passes`. The integration test `tests/integrations/commits/` runs the moved rule
  cases' messages against the copied `cli.mjs` too (criterion 1). The comment-character lookup keeps its
  injectable runner, so its cases stay unit tests.
  Reason for keeping the wrapper: the in-flight change `publish-skills-releases` adds a
  `commit-message-convention` capability that names `check-commit-msg`, and the subcommand must keep
  running without `node_modules`.
- **Workflow line test:** `tests/integrations/scripts/skills.test.mts`' test "the title stays data
  through the workflow shell line" hardcodes today's step. It changes to read the step's `run` text from
  `.github/workflows/pr-title.yml` and run it in a fixture that has the copied validator, so it tests the
  line the workflow runs; its assertions (the title arrives as data) stay. New integration cases run the
  same step in a fixture without `.agents/harness/commits/` whose `scripts/skills.mts` is a stub
  recording its arguments (the fallback to `check-commit-msg --text`)
  and run `check-commit-msg` without the copy (the missing-copy error).
- **Test fixtures that copy `scripts/`:** `tests/integrations/scripts/skills.test.mts` builds repos from
  `scripts/` and `.githooks/` only; its fixtures also copy `.agents/harness/commits/` from now on. This is
  a declared change of the fixture setup, required because the hook and the wrapper now run the copied
  validator. Besides that setup and the import path above, no assertion changes.
- **PR title from the base commit:** the workflow still checks out `base.sha`. Its step runs the copied
  validator when `.agents/harness/commits/cli.mjs` exists there and falls back to
  `node scripts/skills.mts check-commit-msg --text` otherwise, which is only the base of the PR that adds
  the tool. The skill's Onboard section tells other repos to use the same shape with their old checker.
- **Hook path:** `.githooks/commit-msg` keeps today's top-level form:
  `exec node "$(git rev-parse --show-toplevel)/.agents/harness/commits/cli.mjs" lint --file "$1"`.
- **Range mode:** `git rev-list --no-merges A..B`, oldest first; every commit is linted with `--file`
  rules and the repo's comment character is not applied (a stored message has no comments). Merge
  commits are skipped; autosquash commits pass by the pass patterns.
- **Install needs no other tool:** `tool.json` `{"name": "commits", "version": "0.1.0", "handler":
  false}`; `install` adds `"commits": {}`.
- **Plan amendment of 2026-11-25:** M2 and M3 PRs merge one after another here; this PR reruns
  `pnpm run harness:update` and the instruction-files `check` and `lint` before it is ready.
- **This repo's verify command runs `check`** when `.agents/harness/commits/` or `.agents/harness.json`
  changes, next to the other tools' install checks in `scripts/affected.mts`.

## Review mode

Mode: per-artifact
Source: criteria
- Scope (2 or fewer capabilities): fails — a new `commit-validation` capability and modified
  `harness-tool-install`, `repo-script-tooling`, `code-quality-checks` and `node-test-suites` (the last
  two added at the design review)
- No breaking spec change: holds — `check-commit-msg` keeps its interface and default verdicts
- No migration: holds — a new tool and config section; nothing existing moves
- Small work (8 or fewer checkboxes): fails — a new tool, ported tests, skill and onboarding need well
  over 8 tasks
- No sensitive area: holds — read-only check; no new dependency; no Ask or Stop row applies

## Decided without you

- Reviewer: claudeAgent/claude-opus-5-5#medium for planning reviews (owner instruction: "Use claudeAgent/claude-opus-5-5#medium for review.")
- Review mode: per-artifact (criteria; Scope and Small work fail).
- Task facts filled in (also for the PR description): veles-android's default branch is `master`, not
  `main` as the task says; its validator is `scripts/commitlint.py` there. line-mcp's commitlint 21.2.1
  extends `config-conventional` 21.2.0 with nine types and `defaultIgnores: false`, ignoring only
  `Merge (branch|pull request|remote-tracking branch)`.
- Differences left to the onboarding tasks (not settings here, so not dropped silently): veles fails an
  empty message (`commit message is empty`) and strips `#` lines in `--message` mode, while this
  validator leaves an empty commit message to git as today; the veles onboarding (`/3`) decides whether
  its hook needs that.
- Open choices from the task, decided by the policy's "open design choice" row: command `lint` with
  `--file`, `--title`, `--range`; config keys as in Key Decisions; `subject-case` detection as above;
  `check-commit-msg` stays as a thin wrapper; the PR-title workflow falls back to the base's
  `check-commit-msg` when the base has no copied validator.
- Review fixes that widen the plan: `check-commit-msg` loads the copy lazily from its own location and
  takes an injectable runner; the real-message integration tests and the workflow-line test change
  their import path or read the step from `pr-title.yml` (no assertion changes); two `RUNTIME_EDGES`
  to the built asset (`code-quality-checks`); `commits` joins `test:tools`' integration areas
  (`node-test-suites`); the conventional rules follow `conventional-commits-parser` 7.1.0's footer split,
  commitlint's URL exception and UTF-16 lengths; `--range` passes `--end-of-options`.
- Planning reviews (claudeAgent/claude-opus-5-5#medium): proposal 4 rounds, clean; design 4 rounds,
  clean; specs 2 rounds, clean; tasks 1 round, clean; plan 2 rounds, clean. Low findings of the last
  rounds were fixed.
- Reviewer for task 3.1: claudeAgent/claude-opus-5-5#medium failed (exit 1: You've hit your 5-hour limit · resets 5:40am (UTC) · out of usage credits); used ollama-cloud/deepseek-v4.1-flash:1017.
- Reviewer for task 3.2: claudeAgent/claude-opus-5-5#medium failed (exit 1: You've hit your 5-hour limit · resets 5:40am (UTC) · out of usage credits); used ollama-cloud/deepseek-v4.1-flash:1017.
- Reviewer for task 3.2 re-review: claudeAgent/claude-opus-5-5#medium failed (exit 1: You've hit your 5-hour limit · resets 5:40am (UTC) · out of usage credits); used ollama-cloud/deepseek-v4.1-flash:1017.
- Reviewer for task 4.1: claudeAgent/claude-opus-5-5#medium failed (exit 1: You've hit your 5-hour limit · resets 5:40am (UTC) · out of usage credits); used ollama-cloud/deepseek-v4.1-flash:1017.
- Reviewer for task 4.2: claudeAgent/claude-opus-5-5#medium failed (exit 1: You've hit your 5-hour limit · resets 5:40am (UTC) · out of usage credits); used ollama-cloud/deepseek-v4.1-flash:1017.
- Reviewer for task 4.2 re-review: claudeAgent/claude-opus-5-5#medium failed (exit 1: You've hit your 5-hour limit · resets 5:40am (UTC) · out of usage credits); used ollama-cloud/deepseek-v4.1-flash:1017.
- Reviewer for task 5.1: claudeAgent/claude-opus-5-5#medium failed (exit 1: You've hit your 5-hour limit · resets 5:40am (UTC) · out of usage credits); used ollama-cloud/deepseek-v4.1-flash:1017.
- Reviewer for task 5.2: claudeAgent/claude-opus-5-5#medium failed (exit 1: You've hit your 5-hour limit · resets 5:40am (UTC) · out of usage credits); used ollama-cloud/deepseek-v4.1-flash:1017.
- Reviewer for task 5.3: claudeAgent/claude-opus-5-5#medium failed (exit 1: You've hit your 5-hour limit · resets 5:40am (UTC) · out of usage credits); used ollama-cloud/deepseek-v4.1-flash:1017.
- Reviewer for task 6.1: claudeAgent/claude-opus-5-5#medium failed (exit 1: You've hit your 5-hour limit · resets 5:40am (UTC) · out of usage credits); used ollama-cloud/deepseek-v4.1-flash:1017.
- Head review (head): 1 round, reviewer claudeAgent/claude-opus-5-5#medium, clean, head
  ab864d0cf5f52cf3cb14542e0e63660d9f2c429a. One low finding left as is: a value-less flag prints
  `unknown argument --file` (or `--repo`) before the usage line instead of naming the missing value;
  the spec's requirement (usage line, exit 2) is met.
- Head review (head) round 2: clean on the merged head `bf4ad2c3`, after merging `origin/main` at
  `ce61dde7` (no conflicts, `pnpm run check` exit 0). The same low finding carries forward.
- Merge of the base to satisfy the strict up-to-date rule: `bf4ad2c3` merged `origin/main`
  (`prepare-milestone-close`, #179) with no conflicts; auto-merge was turned off before the push,
  read back `OPEN off`, and re-armed after the round 2 review.

## Open Questions

None.
