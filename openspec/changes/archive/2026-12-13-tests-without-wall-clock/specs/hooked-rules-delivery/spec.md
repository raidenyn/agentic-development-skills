## MODIFIED Requirements

### Requirement: Shipped patterns at a command position
The `gates` and `commands` patterns of `repo-commit-types.md`, `superspec-reminder.md` and `repo-harness-tools.md` in this repository, of `skills/superspec-setup/references/superspec-reminder.md`, and the example rule in `skills/agent-harness-hooked-rules/SKILL.md` SHALL match their program only at a command position: the start of the command, or after `;`, `&`, `|`, a newline, `(` or a backtick, optionally past the assignments and leading words `repo-search-first.md`'s gate allows plus `if`, `elif`, `while` and `until`, and a path before the program name. The `git` patterns SHALL allow git's global options before the subcommand. In these patterns and in that of `repo-harness-event-contract.md`, whose anchor includes `(` and a backtick, an assignment value, a prefix word's value (`timeout`, `nice -n`), an option value or a path SHALL be matched only when it holds no unquoted `;`, `&`, `|`, newline, backtick, `(` or `)`, a quoted value spans no newline, and any `$(…)` in it holds none of these and no nested substitution. In `repo-search-first.md`, whose anchor is `;`, `&`, `|` and newline only, such a value SHALL hold no unquoted `;`, `&`, `|` or newline and a quoted value no newline. In all of them the words of the command SHALL be separated by whitespace other than a newline (`[^\S\n]`).

#### Scenario: Commit after `&&` is gated
- **WHEN** `repo-commit-types.md` was not delivered and `pnpm run check && git commit -m "fix: x"` is about to run
- **THEN** the command is denied with that rule's text

#### Scenario: Commit inside `if` is gated
- **WHEN** `repo-commit-types.md` was not delivered and `if git commit -m "fix: x"; then :; fi` is about to run
- **THEN** the command is denied with that rule's text

#### Scenario: Quoted config value before the subcommand
- **WHEN** `repo-commit-types.md` was not delivered and `git -c user.name="A B" commit -m "fix: x"` is about to run
- **THEN** the command is denied with that rule's text

#### Scenario: Long command stays fast
- **WHEN** a shipped pattern is tested against `";a"` repeated 30000 times, `"("` repeated 60000 times, or `git ` followed by `-c a=b `, `-c x=" ` or `-c x=' ` repeated 26 times
- **THEN** the backtrack counter reports no fallback and the shape check reports no repeat (`node-test-suites`, Requirements: Backtrack counter for nested quantifiers, Shape check for separator-crossing prefixes)

#### Scenario: Unquoted mention is not gated
- **WHEN** `repo-commit-types.md` was not delivered and `git log --grep commit` is about to run
- **THEN** the command is not denied

#### Scenario: Global options before the subcommand
- **WHEN** `repo-commit-types.md` was not delivered and `git -C sub commit -m "fix: x"` is about to run
- **THEN** the command is denied with that rule's text

### Requirement: Head-review rule in this repository
This repository SHALL install `.agents/hooked-rules/repo-head-review-ready.md` with `requires: ["head-review"]` and one gate: `gh` at a command position (the prefix of `repo-commit-types.md`, which also starts a command after `(` and a backtick), then any `-R`/`--repo` value, then `pr`, then any `-R`/`--repo` value, then `ready` or `merge` as a whole word. A value counts only under the value rule of Requirement: Shipped patterns at a command position: a `-R` value that is a backtick substitution, or a `$(…)` holding a separator or a nested substitution, is not matched, and such a command runs without the head-review check (owner's choice, so that the gate stays linear). It SHALL exempt `--undo` after `ready` and `--disable-auto` after `merge`, as whole words.

#### Scenario: Rule body
- **WHEN** a reader opens `.agents/hooked-rules/repo-head-review-ready.md`
- **THEN** its body names the check, the recovery and that the owner may run the command by hand

#### Scenario: Repository flag before pr
- **WHEN** `gh -R a/b pr merge 5 --auto` is about to run
- **THEN** the rule applies

#### Scenario: Ready on an uncovered head
- **WHEN** an agent in this repository runs `gh pr ready 5` and PR 5's newest commit after its `Head review:` line changes `src/`
- **THEN** the command is denied with the rule's text and the failure naming that commit

#### Scenario: Back to draft
- **WHEN** an agent runs `gh pr ready 5 --undo` on that PR
- **THEN** the rule does not apply and no check runs

#### Scenario: Disable auto-merge
- **WHEN** an agent runs `gh pr merge 5 --disable-auto`
- **THEN** the rule does not apply

#### Scenario: Gated forms
- **WHEN** `if gh pr ready 5; then :; fi`, `` `gh pr ready 5` ``, `x=$(gh pr merge 5 --auto)` or `gh pr -R 'a/b' merge 5 --auto` is about to run
- **THEN** the rule applies

#### Scenario: Mention not gated
- **WHEN** `git commit -m "gh pr ready"` or `grep "gh pr merge" notes.md` is about to run
- **THEN** the rule does not apply

#### Scenario: Long command stays fast
- **WHEN** the gate pattern is tested against `";a"` repeated 30000 times, `"("` repeated 60000 times, or `gh pr ` followed by `-R x ` repeated 26 times
- **THEN** the backtrack counter reports no fallback and the shape check reports no repeat (`node-test-suites`, Requirements: Backtrack counter for nested quantifiers, Shape check for separator-crossing prefixes)

#### Scenario: A computed repository is not gated
- **WHEN** `` gh -R `echo a/b` pr merge 5 `` or `gh -R "$(echo $(x))" pr merge 5` is about to run
- **THEN** the rule does not apply
