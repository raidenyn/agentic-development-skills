## Why

Hooked-rule `gates` and `commands` regexes are matched against the whole shell command text, so a
command that only mentions another one triggers the rule (#131). A heredoc line naming `git log … commit`
was denied by the Conventional Commits gate and the whole script did not run; a `grep` for
`openspec instructions` delivered the Superspec reminder into a session that does not use it. A rule
should fire only when the command it names runs.

## What Changes

**Matching text**
- From: `gates`, `exempt` and `commands` regexes see the raw command, including heredoc bodies, quoted
  strings and comments.
- To: they see the command with heredoc bodies, quoted-string contents and `#` comments replaced by
  spaces; `$(…)` and backticks inside double quotes and unquoted-delimiter heredocs stay, because they
  run.
- Reason: text that does not run must not trigger a rule.
- Impact: behavior change for every rule. Commands hidden in a quoted argument (`bash -c "git commit"`,
  `eval '…'`, `ssh host 'git push'`) are no longer matched.

**Shipped patterns**
- From: the commit and `gh pr` gates in `repo-commit-types`, the reminder's `gh pr` gate and its
  `git push` / `openspec instructions` commands, and `repo-harness-tools`' build command match anywhere.
- To: they match only at a command position (start, or after `;`, `&`, `|`, a newline, `(` or a
  backtick, past leading words such as `env`, `sudo`, `then`, `do`), as `repo-search-first` already does.
  The `superspec-setup` reminder template and the hooked-rules skill's example change the same way, and
  the skill documents the pattern for rule authors.
- Reason: an unquoted mention (`git log --grep commit`) is not a commit either.
- Impact: non-breaking for repositories; an existing reminder copy is kept and still gains the masking.

The `hooked-rules` tool goes to version 0.8.0.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `hooked-rules-delivery`: "Delivery after a command", "Denial before a gated command" and the
  `requires` gate requirement match masked command text instead of the raw command; the shipped rule
  requirements anchor their patterns at a command position.

## Impact

- `src/hooked-rules/lib/` (new masking module and its unit tests), `src/hooked-rules/lib/deliver.mts`
  (whose exported `requiredRules` and `gatePatterns` also serve `gatedCommand` in
  `src/hooked-rules/handler.mts`), `src/hooked-rules/tool.json`; rebuilt `skills/agent-harness-hooked-rules/assets/` and
  `.agents/harness/` via `pnpm run harness:update`.
- `.agents/hooked-rules/repo-commit-types.md`, `superspec-reminder.md`, `repo-harness-tools.md`;
  `skills/superspec-setup/references/superspec-reminder.md`; `skills/agent-harness-hooked-rules/SKILL.md`.
- `tests/integrations/hooked-rules/delivery.test.mts`, `cli.test.mts` (version) and
  `tests/integrations/superspec-setup/reminder.test.mts`.
