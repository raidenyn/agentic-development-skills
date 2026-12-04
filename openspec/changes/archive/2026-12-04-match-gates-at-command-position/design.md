## Context

`src/hooked-rules/lib/deliver.mts` matches rule regexes against the shell command an event carries:

- `gateRules` tests each deny-once `gates` regex against the whole command.
- `ruleTriggers` tests each `commands` regex against the whole command at a successful `tool.after`.
- `requiredRules` and `gatePatterns` split the command with `segments()` at `;`, `&`, `|` and newlines,
  then test `gates` and `exempt` per segment.

None of them knows what part of the text runs. Heredoc bodies, quoted arguments and comments are matched
like commands, which produced both failures in #131. Only `repo-search-first` and `repo-push-verified`
anchor their patterns at a command start.

## Goals / Non-Goals

**Goals:**
- A rule regex never matches text inside a heredoc body, a quoted string or a comment, except
  `$(…)` and backtick substitutions that the shell runs.
- The patterns this repository ships match only at a command position.
- Rule authors learn the command-position pattern from the hooked-rules skill.

**Non-Goals:**
- `src/hooked-rules/lib/session.mts` (`changeNames`) still reads `--change` names from the raw command;
  a mention there records a change name, which is harmless and out of scope.
- A full shell parser. Aliases, functions, `bash -c` / `eval` payloads and scripts stay unseen.
- Changing which events match, the deny-once ledger, triggers or proofs.
- Rewriting rules other repositories hold; they gain the masking only.

## Decisions

### D1. Mask, do not parse

A new module `src/hooked-rules/lib/mask.mts` exports `maskCommand(command: string): string`. It returns a
string of the same length where every character that does not run is a space. Newlines and the quote
characters themselves stay, so `segments()`, `^` and `\n`-anchored patterns see the same layout.
Alternative: tokenize into words and commands. Rejected: far more code and still not a shell.

The scanner is a small state machine with a mode stack, each mode handled by its own function to stay
inside the Biome complexity limit:

| Mode | Kept | Masked | Leaves on |
|---|---|---|---|
| plain | everything | — | `'` → single, `$'` → ansi, `"` → double, `#` at word start → comment, `<<`/`<<-` → queue heredoc, `$((` → arithmetic (checked before `$(` here and wherever `$(` is recognized: double quotes, unquoted heredoc bodies), `` ` `` / `$(` → push substitution; `)` / `` ` `` close only the matching pushed substitution |
| single `'…'` | the quotes | contents | `'` |
| ansi `$'…'` | the quotes | contents; `\'` does not end the string and is masked | unescaped `'` |
| double `"…"` | the quotes, `$(…)`, `` `…` `` (pushed as plain) | other contents; `\"` does not end the string and is masked | unescaped `"` |
| arithmetic `$((…))` | everything | — (`<<` here is a shift, not a heredoc) | the `))` that brings its own parenthesis count back to zero, so `$(( (1+2)*3 ))` closes at the end |
| comment | — | to end of line | newline |
| heredoc body | `$(…)`, `` `…` `` when the delimiter was unquoted | every other line content, the closing delimiter line kept | a line equal to the delimiter (`<<-`: after leading tabs), or, in a `$(…)` / backtick substitution, a line of the delimiter, optional blanks and that substitution's closer (`EOF)`, `EOF )`, the backtick form); that closer stays for the plain scanner |

- "Word start" for `#` means the command start, whitespace, one of `;&|()<>` or a newline before it, unless
  that character was escaped by an unescaped backslash (`echo a\ #b` keeps its `#`), so `${#x}`, `$#` and
  `a#b` are not comments. A `#` immediately after a closed `$(` or `$((…))` closer is part of the same
  word, not a comment, because the closer and the `#` are one word (`` `$(a)#` `` prints `a#`,
  `$((1))#` prints `1#`). A bare `((…))#` is kept too, deliberately: bash reads that `#` as a comment
  there, and keeping it can only cause a false deny. The `#` of a comment itself is masked, which keeps
  masking idempotent.
- A pushed `$(` substitution counts the parentheses it opens, so `"$( (a) ; git commit )"` closes at
  its own `)`. A `)` or `` ` `` with no matching pushed substitution is plain text and pops nothing.
- A backslash in plain or double mode escapes the next character (`\"`, `\'`, `\$`); the pair is kept
  in plain mode and masked in double mode.
- `<<` followed by `<` is a here-string; its word is ordinary text (masked only if quoted).
- A heredoc delimiter word may be quoted (`'X'`, `"X"`) or escaped (`\X`), which marks the body literal.
  The delimiter word, its quotes and its contents included, is never masked: masking `<<'EOF'` to
  `<<'   '` would make a second pass look for a closing line of spaces and mask the rest of the command.
  Several heredocs opened on one line are read in order after that line's newline.
- Inside a pushed substitution the plain-mode rules apply again, so `"$(echo 'x')"` masks `x`.
- An unterminated quote or heredoc masks to the end of the command; an unterminated `$(…)`, backtick or
  arithmetic stays unmasked, which keeps a gate firing. A heredoc whose delimiter line closes the
  substitution it opened in (`EOF)`, `EOF )`, the backtick form) leaves that closer to the plain
  scanner, so the frame pops and the commands after the substitution stay matched. The scanner never
  throws: a pathological nesting returns the raw command, which errs toward gating.
- `((` at word start in plain mode (a bare arithmetic command, `((x<<2))`) is arithmetic like `$((`. A
  nested subshell written without a space, `((cd a); x)`, then reads as unterminated arithmetic and stays
  unmasked, which errs toward gating.
- Masking is idempotent (`maskCommand(maskCommand(x)) === maskCommand(x)`; this needs the delimiter
  word kept, above), so a command masked twice
  along a call path matches the same.

### D2. Mask in every matching function

Every function that matches a rule regex against a command masks the command it is given:
`momentMatches` before `toolMatches`; `gateRules`; and the exported `requiredRules` and `gatePatterns`,
which `src/hooked-rules/handler.mts` (`gatedCommand`) also calls on the raw command to decide whether a
proof is resolved and fail-closed is armed. Masking inside these functions covers that call site without
changing `handler.mts`; idempotence makes the repeated masking harmless. `segments()` is unchanged and
runs on masked text. Nothing outside matching sees the masked text: the ledger records pattern sources, as now.
Alternative: mask inside each regex test. Rejected: repeated work and easy to miss a call site.

### D3. Command-position prefix for shipped patterns

Shipped patterns start with the prefix `repo-search-first` already uses, widened by `(` and a backtick:

```
(?:^|[;&|\n(`])\s*(?:(?:[A-Za-z_]\w*=[^\s;&|()`]*|env|command|sudo|time|nohup|exec|nice(?:\s+-n\s*[^-\s]\S*|\s+-\d+)?|if|elif|while|until|then|do|else|\{|!|timeout\s+\S+)\s+)*(?:[^\s;&|()`]*/)?
```

followed by the program. The assignment value and the path use `[^\s;&|()`]*` instead of `\S*`, so
each attempt stops at the next separator; with `\S*`, a 60 KB run of `;a` takes seconds. `if`, `elif`,
`while` and `until` keep `if git commit …; then` gated. The `git` patterns add the global-option group
from `repo-push-verified`, with the `-C` / `-c` value widened to `key=value` with a quoted value. One alternative covers both, and an
unquoted value excludes quotes, so a quoted value has exactly one reading; a separate `-c` alternative,
or `\S*` for the value, backtracks exponentially over repeated options:

```
git(?:\s+(?:-[Cc]\s+(?:"[^"]*"|'[^']*'|[^-\s"'=][^\s"'=]*(?:=(?:"[^"]*"|'[^']*'|[^\s"']*))?)|--(?:git-dir|work-tree|namespace)\s+[^-\s]\S*|--?\w[\w-]*(?:=\S+)?))*\s+commit\b
```

The `openspec instructions` command allows an optional `(?:(?:npx|pnpm\s+exec)\s+)?` before
`openspec`, so repositories that run it through a package runner still get the reminder.
Applied to:

| File | Field | Program |
|---|---|---|
| `.agents/hooked-rules/repo-commit-types.md` | `gates` | `git … commit`, `gh pr (create\|edit)` |
| `.agents/hooked-rules/superspec-reminder.md` and `skills/superspec-setup/references/superspec-reminder.md` | `gates` | `gh pr (create\|ready)` |
| same | `commands` | `git … push`, `openspec instructions` |
| `.agents/hooked-rules/repo-harness-tools.md` | `commands` | `pnpm (run )?(build\|harness:update)` |
| `skills/agent-harness-hooked-rules/SKILL.md` | example `gates` | `git … commit` |

The skill gains a short "Match where the command runs" section: what the handler masks, the prefix, and
the known misses. Three statements in the skill become false and change: "A command regex matches
anywhere in the whole command", the `exempt` note that `git push # --dry-run` is exempt (the comment is
now masked, so it is not), and "A pattern matches anywhere in the command; there is no implicit anchor"
(it still has no implicit anchor, but matches the masked command). The two copies of the reminder stay byte-identical.
Alternative: have the handler require a command position itself. Rejected: it would change every
third-party pattern's meaning, and rules may legitimately match arguments.

### D4. Version

`src/hooked-rules/tool.json` goes from 0.7.1 to 0.8.0, then `pnpm run harness:update` rebuilds the
shipped asset and this repository's installed copy. `tests/integrations/hooked-rules/cli.test.mts`
hard-codes the version and is updated with it.

## Risks / Trade-offs

- [A command hidden in a quoted argument (`bash -c "git commit"`, `eval`, `ssh host 'git push'`) is no
  longer gated] → accepted; listed in the skill's known misses next to the existing push-gate misses.
- [A shipped regex backtracks on a long command] → bounded prefix (D3); the new patterns join the
  existing no-blow-up test.
- [A `-C` / `-c` value with a quote mid-word (`-C a"b"`) is no longer matched by the git patterns] →
  accepted as rare; listed in the skill's known misses.
- [A scanner bug masks real commands and silently disables a gate] → unit tests per mode and for
  nesting; integration tests that `git commit` after `&&` and inside `$(…)` in double quotes are still
  gated.
- [An existing repository keeps its loose reminder patterns] → masking still fixes the reported cases
  there; re-running `superspec-setup` update refreshes nothing it keeps, which is accepted.

## Migration Plan

Ship with the next release; repositories pick up the handler through the harness update. Rollback is a
revert of the tool version.

## Open Questions

None.
