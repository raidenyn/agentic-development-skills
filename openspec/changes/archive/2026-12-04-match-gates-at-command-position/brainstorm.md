## Design Summary

Issue #131: hooked-rule `gates` and `commands` regexes see the whole shell command text, so a command
that only *mentions* another command triggers the rule. A heredoc line `git log -S X … commit` was
denied by the Conventional Commits gate, and `grep 'openspec instructions'` delivered the Superspec
reminder. A rule should fire only when the command it names runs.

The fix has two parts, chosen together (approach C):

1. **The handler masks text that does not run before any pattern sees it.** Heredoc bodies, the
   contents of single-quoted, `$'…'` and double-quoted strings, and `#` comments become spaces; quote
   characters, newlines and the command's length stay. `$(…)` and backticks inside double quotes and in
   unquoted-delimiter heredoc bodies stay, because they run. The masked text is what `gates`, `exempt`
   and `commands` are matched against, and what `requires` rules split into segments.
2. **The shipped patterns match only at a command position**: start of the command, or after `;`, `&`,
   `|`, a newline, `(` or a backtick, past the leading words `env`, `sudo`, `then`, `do`… that
   `repo-search-first` already allows. This covers the commit gate and the `gh pr` gates in
   `repo-commit-types`, the reminder's `gh pr` gate and `git push` / `openspec instructions` commands
   (both the repository copy and the `superspec-setup` template), `repo-harness-tools`' build command,
   and the example in the hooked-rules skill. The skill documents the pattern for rule authors.

## Alternatives Considered

### Alternative A: Mask only
- **Approach**: the handler masks heredocs, quotes and comments; patterns unchanged.
- **Pros**: one code change fixes every rule, including rules other repositories wrote.
- **Cons**: an unquoted mention still fires (`git log --grep commit`, `man git-commit`).
- **Why not chosen**: leaves the shipped patterns loose when tightening them is cheap.

### Alternative B: Anchor the patterns only
- **Approach**: rewrite the shipped patterns to a command position and document it; no code.
- **Pros**: no handler change, no scanner to maintain.
- **Cons**: a heredoc line or a quoted `; git commit` still sits at a "command position" after a newline
  or `;`, so the #131 heredoc case can still fire; third-party rules are not helped.
- **Why not chosen**: does not fix the reported failure.

## Agreed Approach

Alternative C, both parts, chosen by the owner. Masking fixes both reported cases for every rule;
anchoring removes the unquoted false matches in the rules this repository ships.

## Key Decisions

- Mask with spaces, keeping length, newlines and quote characters, so segment splitting and anchors work
  on the same layout and no text moves.
- Keep `$(…)` and backticks inside double quotes and unquoted-delimiter heredoc bodies; mask everything
  inside a quoted-delimiter heredoc (`<<'X'`, `<<"X"`, `<<\X`).
- `<<-` strips leading tabs before comparing the closing delimiter; several heredocs on one line are read
  in order. `<<<` is a here-string, not a heredoc: its word is masked only if quoted.
- An unterminated quote or heredoc masks to the end of the command.
- Matching stays as it is otherwise: deny-once gates and `commands` on the whole (masked) command,
  `requires` gates and `exempt` per segment.

## Decided without you

- Masking `#` comments too: a comment never runs, and `# then git commit` is the same false match.
- Known misses accepted: `bash -c "git commit"`, `eval '…'`, `ssh host 'git push'` are no longer gated,
  because their command is quoted. The spec's list of push misses already covers wrappers and scripts.
- The `superspec-setup` template changes, but repositories that already hold the reminder keep their
  copy (the skill never overwrites it); they get the masking fix through the handler.
- `hooked-rules` tool version goes from 0.7.1 to 0.8.0 (matching behavior changes).
- Review round 1 (fixed): masking also covers `gatedCommand` in `handler.mts` through the exported
  `requiredRules` / `gatePatterns`; the prefix is bounded at separators to avoid quadratic backtracking;
  `if`/`elif`/`while`/`until` and `git -c key="…"` stay gated; `npx` / `pnpm exec openspec instructions`
  still deliver the reminder; three SKILL.md statements and the version test are updated; scanner edge
  cases (`$((…))`, `${#x}`, parenthesis counting) are specified.
- Review round 2 (fixed): the `-C`/`-c` value is one alternative (a separate `-c` alternative
  backtracked exponentially); a heredoc's delimiter word stays unmasked so masking is idempotent;
  `$((…))` is recognized inside double quotes and heredoc bodies and counts its parentheses.
- Plan review (fixed): a quoted `-c` value has one reading (`[^\s"']*` for unquoted values), since
  `\S*` still backtracked exponentially; an unterminated substitution stays unmasked so its gate fires;
  a bare `((…))` is arithmetic.
- `session.mts` still reads `--change` names from the raw command; left out of scope as harmless.
- Task 1: the installed copy was synced with `pnpm run harness:update` at 0.7.1 before the release, so
  every commit keeps the vendored-copy check green; Task 5 still owns the 0.8.0 bump.
- Task 4: the example rule's `commands` pattern was anchored as well as its `gates`, because the spec
  binds "the example rule" and names both fields.
- Task 5: a fifth, regex-escaped `0.7.1` in the CLI test was updated with the bump; the brief counted
  four.
- Final review (fixed): a line continuation after a heredoc opener no longer starts the body early,
  and a `#` straight after a `$(` or arithmetic closer is part of the word, not a comment.
- Final review (documented, not fixed): the command-position prefix does not match a quoted assignment
  whose value contains spaces, `xargs` before the program, or a `-C` value with nested quotes. The
  guide lists them as known misses; widening the prefix across every shipped rule and the design was
  judged too broad for the fix wave, and the quoted-assignment push miss was already accepted.
- Head review (fixed): H1, a heredoc that bash ends on the delimiter line closing its `$(…)` or backtick
  substitution (`EOF)`, `EOF )`, `EOF)"`, the backtick form) now ends its body there and leaves the
  closer to the plain scanner, so later commands stay matched. L1, `maskCommand` catches a pathological
  nesting instead of throwing and returns the raw command. L2, a `#` after an escaped space is no longer
  a comment, and the guide lists a `case` pattern's `)` inside a quoted `$(…)` as unseen. L3, the guide's
  quoted-assignment and nested-`-C` reasons are corrected, and D1 names the `$((…))` closer and the
  deliberate bare `((…))#` fail-closed choice.

## Open Questions

None.
