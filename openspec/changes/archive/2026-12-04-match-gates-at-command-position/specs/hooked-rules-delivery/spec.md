## ADDED Requirements

### Requirement: Command text a rule sees
Before any `gates`, `exempt` or `commands` regex is tested, the handler SHALL mask the shell command: every character inside a heredoc body, inside a single-quoted, `$'…'` or double-quoted string, or in a `#` comment SHALL become a space. Newlines, quote characters, a heredoc's delimiter word and closing delimiter line, and the command's length SHALL stay, so masking a masked command changes nothing. An unterminated quote or heredoc SHALL mask to the end of the command, an unterminated substitution SHALL stay unmasked, and masking SHALL NOT fail. A heredoc whose delimiter line closes the `$(…)` or backtick substitution it opened in SHALL leave that closer unmasked, so the commands after the substitution stay matched.

#### Scenario: Command named inside a heredoc is not gated
- **WHEN** a rule gates `\bgit\b[^;&|\n]*?\scommit\b` and was not delivered, and `python3 - <<'EOF'` with a body line `print("run git log -S X to find the commit")` and a closing `EOF` line is about to run
- **THEN** the command is not denied

#### Scenario: Command named inside a quoted argument is not gated
- **WHEN** the same rule was not delivered and `echo "git log, then pick a commit"` is about to run
- **THEN** the command is not denied

#### Scenario: Command named inside a grep pattern delivers nothing
- **WHEN** a rule lists `commands: ["\\bopenspec\\s+instructions\\b"]` and `grep -n 'openspec instructions' README.md` succeeds
- **THEN** that rule is not delivered

#### Scenario: Comment is not a command
- **WHEN** the same rule was not delivered and `ls # then git commit` is about to run
- **THEN** the command is not denied

#### Scenario: Heredoc that closes inside a substitution
- **WHEN** the same rule was not delivered, and `MSG=$(cat <<'EOF'` with a body line `feat: x`, a closing `EOF)` line and a following `git commit -m "$MSG"` line is about to run
- **THEN** the command is denied with the rule's text

#### Scenario: Arithmetic shift is not a heredoc
- **WHEN** the same rule was not delivered and `echo $((1<<2)); git commit -m x` is about to run
- **THEN** the command is denied with the rule's text

#### Scenario: Arithmetic inside double quotes
- **WHEN** the same rule was not delivered and `echo "$((1<<2))"; git commit -m x` is about to run
- **THEN** the command is denied with the rule's text

#### Scenario: Unterminated quote
- **WHEN** `echo "git commit` is about to run
- **THEN** the handler returns without an error and the command is not denied

### Requirement: Command text a rule sees: substitutions
A `$(…)` or backtick substitution inside double quotes, or inside the body of a heredoc whose delimiter is unquoted, SHALL stay unmasked, with the same masking applied inside it. Every other part of such a string or body SHALL be masked.

#### Scenario: Substitution inside double quotes still runs
- **WHEN** a rule gates `\bgit\b[^;&|\n]*?\scommit\b` and was not delivered, and `echo "$(git commit -m x)"` is about to run
- **THEN** the command is denied with the rule's text

#### Scenario: Unquoted heredoc substitution still runs
- **WHEN** the same rule was not delivered and `cat <<EOF` with a body line `$(git commit -m x)` and a closing `EOF` line is about to run
- **THEN** the command is denied with the rule's text

### Requirement: Shipped patterns at a command position
The `gates` and `commands` patterns of `repo-commit-types.md`, `superspec-reminder.md` and `repo-harness-tools.md` in this repository, of `skills/superspec-setup/references/superspec-reminder.md`, and the example rule in `skills/agent-harness-hooked-rules/SKILL.md` SHALL match their program only at a command position: the start of the command, or after `;`, `&`, `|`, a newline, `(` or a backtick, optionally past the assignments and leading words `repo-search-first.md`'s gate allows plus `if`, `elif`, `while` and `until`, and a path before the program name. The `git` patterns SHALL allow git's global options before the subcommand.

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
- **THEN** the test finishes within the existing no-blow-up bound

#### Scenario: Unquoted mention is not gated
- **WHEN** `repo-commit-types.md` was not delivered and `git log --grep commit` is about to run
- **THEN** the command is not denied

#### Scenario: Global options before the subcommand
- **WHEN** `repo-commit-types.md` was not delivered and `git -C sub commit -m "fix: x"` is about to run
- **THEN** the command is denied with that rule's text

### Requirement: Shipped patterns at a command position: copies and guide
The two reminder copies SHALL stay byte-identical. `skills/agent-harness-hooked-rules/SKILL.md` SHALL describe the masking, the command-position prefix for rule authors and the commands masking leaves unseen.

#### Scenario: Reminder copies match
- **WHEN** `.agents/hooked-rules/superspec-reminder.md` and `skills/superspec-setup/references/superspec-reminder.md` are compared
- **THEN** they are byte-identical

#### Scenario: Authoring guide
- **WHEN** a reader opens `skills/agent-harness-hooked-rules/SKILL.md`
- **THEN** it names what the handler masks, gives the command-position prefix and lists `bash -c`, `eval` and `ssh` arguments as unseen

## MODIFIED Requirements

### Requirement: Delivery after a command
At `tool.after` of kind `shell` with `ok: true`, the handler SHALL return as `context` the text of every rule with a `commands` regex that matches anywhere in the masked command (see "Command text a rule sees").

#### Scenario: Successful matching command
- **WHEN** a rule lists `commands: ["\\bpnpm\\s+run\\s+build\\b"]` and `pnpm run build` succeeds
- **THEN** the handler returns that rule's text as context

#### Scenario: Failed command
- **WHEN** the same command arrives at `tool.after` with `ok: false`
- **THEN** no rule is delivered and the rule is not recorded as delivered

#### Scenario: Command only quoted
- **WHEN** the same rule exists and `echo 'pnpm run build'` succeeds
- **THEN** no rule is delivered

### Requirement: Denial before a gated command
At `tool.before` of kind `shell`, the handler SHALL check each rule without `requires` whose `gates` regexes match anywhere in the masked command (see "Command text a rule sees"). A rule not delivered in this agent context SHALL be denied with its text and recorded as pending with the matched patterns. A pending rule SHALL count as delivered, without a deny, when a matched pattern is one of its pending patterns; otherwise it SHALL be denied again and the matched patterns added. A delivered rule SHALL NOT deny.

#### Scenario: First gated command
- **WHEN** a rule gates `\bgit\b[^;&|\n]*?\scommit\b` and was not delivered, and `git commit -m "x"` is about to run
- **THEN** the command is denied with the rule's text

#### Scenario: Retry after the denial
- **WHEN** `git commit -m "y"` is about to run next in the same context
- **THEN** it is not denied, and the rule counts as delivered

#### Scenario: Gate after the skill delivered the rule
- **WHEN** the rule also lists a skill that was invoked earlier in this context
- **THEN** the first `git commit` is not denied

#### Scenario: Retry with a different gate
- **WHEN** the rule was denied for `git commit` and `gh pr create` is about to run next
- **THEN** it is denied again, and both patterns are pending

#### Scenario: Non-shell tool
- **WHEN** a `tool.before` of kind `edit` arrives
- **THEN** no gate is checked

#### Scenario: Gate text only in a quoted argument
- **WHEN** the rule was not delivered and `echo "git log, then pick a commit"` is about to run
- **THEN** the command is not denied and nothing is recorded for the rule

### Requirement: Gate that requires a proof
At `tool.before` of kind `shell`, a rule with `requires` SHALL apply when some segment of the masked command (see "Command text a rule sees"), split at `;`, `&`, `|` and newlines, matches one of its `gates` and none of its `exempt` patterns. The handler SHALL resolve each named proof through `context.proof(name)`.

#### Scenario: Exempt segment
- **WHEN** the same rule has `exempt: ["--dry-run"]` and `git push --dry-run` is about to run
- **THEN** no proof is resolved and the command is not denied

#### Scenario: Exempt only in another segment
- **WHEN** `git push --dry-run && git push` is about to run
- **THEN** the proof is resolved for the second segment and the command is denied while it fails

#### Scenario: Proof not registered
- **WHEN** a rule requires `verify-pass` and the verify gate is not installed
- **THEN** the command is denied with the rule's text and `proof verify-pass is not registered`

#### Scenario: Exempt text in a comment
- **WHEN** a rule gates `git push` with `exempt: ["--dry-run"]` and `git push # --dry-run` is about to run
- **THEN** the proof is resolved, because the comment is masked

#### Scenario: Push only inside a heredoc
- **WHEN** a rule gates `git push` per segment with `requires: ["verify-pass"]`, `verify-pass` fails, and `cat <<'EOF'` with a body line `git push` and a closing `EOF` line is about to run
- **THEN** no proof is resolved, fail-closed is not armed and the command is not denied

### Requirement: Paths that open before arming: settings, sessions and pushes
The list SHALL cover: a runtime hook registered in user or managed settings with a lower timeout, a state folder the runtime cannot create, an OpenCode session owned by another folder (only that folder's instance gates it), and pushes the gate pattern misses (wrapper options, command substitution, commands inside a quoted argument such as `bash -c`, `eval` or `ssh`, aliases, scripts, pushes by other tools such as `gh`) or checks against the wrong checkout (a push of another worktree).

#### Scenario: Settings, session and push paths listed
- **WHEN** a reader opens the list in `skills/agent-harness-hooked-rules/SKILL.md`
- **THEN** it covers a runtime hook registered in user or managed settings with a lower timeout, a state folder the runtime cannot create, an OpenCode session owned by another folder (only that folder's instance gates it) and pushes the gate pattern misses (wrapper options, command substitution, commands inside a quoted argument such as `bash -c`, `eval` or `ssh`, aliases, scripts, pushes by other tools such as `gh`) or checks against the wrong checkout (a push of another worktree)
