---
name: agent-harness-rule-engine
description: "Use when writing, reviewing or validating rule files in .agents/hooked-rules/, when a rule file is invalid, a gate denies a command or an edit of a protected path, or the AGENTS.md pointer block is stale, or when changing the rule-engine settings or enabling a shipped rule."
license: MIT
---

# Agent harness rule engine

A handler for the agent harness hook runtime (skill `agent-harness-hook-runtime`). It reads the rule
files in `.agents/hooked-rules/*.md`, and the shipped rules of the installed plug-in tools that the
settings enable, and brings each rule's text to the model at the moments the rule names: when a skill
runs, after a matching command succeeds, as a one-time denial before a gated command, as a denial on
every command whose required proof fails, and, in the main context, as a block before a turn ends while
a plug-in's stop predicate holds. It keeps a per-agent-context ledger,
so a rule arrives once per moment and again after an edit or a compaction; the stop records are
kept separately, and neither an edit nor a compaction resets them.

Setting up, updating or removing the tool belongs to the onboarding module; this skill covers the tool
once it is installed.

Before starting an agent in a clone you do not trust, read its `.claude/settings.json`, `.codex/hooks.json`, `opencode.json`,
`.agents/harness.json` and `.agents/harness/`, its `.agents/hooked-rules/`, and the scripts the
`verify-gate.command` in `.agents/harness.json` runs: these hooks run code on every tool call, and rule
text is injected into the model's context.

## When to use

- A repo has conventions that matter at a particular moment, not every turn: before a commit, before a
  pull request, after a build, when a skill starts, or at a turn end that would otherwise leave work
  half done.
- You are writing, reviewing or validating a rule file, or a rule failed to load.
- `pointers --check` fails, or the `## Hook-delivered rules` block in `AGENTS.md` is missing or stale.

The handler needs hook runtime 0.8.0 or newer: only 0.3.0 and later arm a gate fail-closed and resolve a
proof, and 0.8.0 adds the event fields a plug-in's guard reads.

## Rule files

Every `*.md` file directly in `.agents/hooked-rules/` is one rule. Files are read in file-name order. A
missing folder means no rules, not an error.

A rule file is a regular file of at most 65,536 bytes of valid UTF-8, optionally starting with a BOM and
using CRLF or CR line endings. It opens with a `---` frontmatter block and ends with a `---` line, then a
body.

```markdown
---
pointer: "Conventional Commits: type(scope): summary, PR titles at most 92 characters"
skills: ["openspec-apply-change"]
commands: ["(?:^|[;&|\\n(`])[^\\S\\n]*(?:(?:[A-Za-z_]\\w*=(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*|env|command|sudo|time|nohup|exec|nice(?:[^\\S\\n]+-n[^\\S\\n]*(?:[^-\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*|[^\\S\\n]+-\\d+)?|if|elif|while|until|then|do|else|\\{|!|timeout[^\\S\\n]+(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))+)[^\\S\\n]+)*(?:(?:(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\)))*/)?pnpm[^\\S\\n]+run[^\\S\\n]+build\\b"]
gates: ["(?:^|[;&|\\n(`])[^\\S\\n]*(?:(?:[A-Za-z_]\\w*=(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*|env|command|sudo|time|nohup|exec|nice(?:[^\\S\\n]+-n[^\\S\\n]*(?:[^-\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*|[^\\S\\n]+-\\d+)?|if|elif|while|until|then|do|else|\\{|!|timeout[^\\S\\n]+(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))+)[^\\S\\n]+)*(?:(?:(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\)))*/)?git(?:[^\\S\\n]+(?:-[Cc][^\\S\\n]+(?:\"(?:[^\"\\n;&|()`]|\\$\\([^;&|\\n()`]*\\))*\"|'[^'\\n;&|()`]*'|(?:[^-\\s\"'=;&|()`]|\\$\\([^;&|\\n()`]*\\))(?:[^\\s\"'=;&|()`]|\\$\\([^;&|\\n()`]*\\))*(?:=(?:\"(?:[^\"\\n;&|()`]|\\$\\([^;&|\\n()`]*\\))*\"|'[^'\\n;&|()`]*'|(?:[^\\s\"';&|()`]|\\$\\([^;&|\\n()`]*\\))*))?)|--(?:git-dir|work-tree|namespace)[^\\S\\n]+(?:[^-\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*|--?\\w[\\w-]*(?:=(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))+)?))*[^\\S\\n]+commit\\b"]
---

Before committing, write `type(scope): summary` with one of `feat`, `fix`, `perf`, `docs`, `chore`,
`ci`, `build`, `refactor`, `test`, `style` or `revert`.
```

Frontmatter keys:

| Key        | Kind                                        | Meaning                                                                     |
| ---------- | ------------------------------------------- | --------------------------------------------------------------------------- |
| `pointer`  | a required, non-empty, double-quoted string | the one-line description in the `AGENTS.md` pointer block                   |
| `skills`   | list of strings                             | skill names that deliver the rule                                           |
| `commands` | list of regexes                             | shell commands whose success delivers the rule                              |
| `gates`    | list of regexes                             | shell commands that are matched before they run                             |
| `requires` | list of proof names                         | proofs that must hold before a matching gated command runs                  |
| `exempt`   | list of regexes                             | command segments a rule's `gates` do not apply to                           |
| `stops`    | list of stop predicates                     | turn ends that block with the rule while a predicate a plug-in offers holds |
| `protects` | list of paths                               | files and folders no edit call may touch                                    |

- A list is flow (`["a", "b"]`) or block, one `  - "a"` per line, of double-quoted strings.
- The only escapes are `\"` and `\\`; write a regex backslash as `\\`.
- Tabs, indentation, unknown keys, duplicate keys and empty lists are errors.
- A rule needs at least one entry in `skills`, `commands`, `gates`, `stops` or `protects`.
- `requires` needs `gates`, with no duplicate proof name; `exempt` needs `requires`.

The body is the text the model sees. It is at most 4096 bytes, counted on the raw bytes before line
endings are normalized, and must contain text. Leading and trailing blank lines are trimmed; internal
blank lines stay. An invalid rule file is reported at `session.start` in the main agent context and
skipped; the valid rules still deliver.

To give a repository a notice of its function limits before code is written, use the template in
[references/function-size-rule.md](references/function-size-rule.md): it holds the generic part to copy
unchanged, the hooked-rule and path-scoped forms, and how to choose between them. Read it when creating
that rule; it assumes the limit already fails the repository's verify command.

## Shipped rules

A plug-in tool can ship ready-made rules for common cases, so a repository does not copy them. A repository
turns one on with the `rules` key of `rule-engine` in `.agents/harness.json`, by name without `.md`:

```json
"rule-engine": {"rules": ["push-verified"]}
```

A shipped rule is parsed like a repository rule, and the engine delivers it from the files of the
installed plug-in, so an `update` of that tool brings a changed rule along. A repository file
`.agents/hooked-rules/<name>.md` with the same file name wins over the shipped rule, which is how a
repository gives its own text. A name no installed plug-in ships is an error, and so is a rule that names
a stop the settings do not switch on in `stops`. `pointers` lists a shipped rule with its installed path.
What each rule does and needs is in the skill of the plug-in that ships the rule.

## The moments

A rule is delivered once it matches a moment, with one trigger per match. The stop moment is the
turn-end block of a plug-in's stop predicate (see "Plug-ins"). An edit or a compaction resets the
ordinary moments and delivers a rule again; neither resets a stop record, which the engine keeps under
the key the plug-in gives.

| Moment  | Event that matches                                                                                                                  | Trigger                    |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| Skill   | `tool.after` with `ok: true` and a `skill` field, or a `prompt` whose first word is `/<name>`                                       | `skill:<name>`             |
| Command | `tool.after` of kind `shell` with `ok: true` whose command matches a `commands` regex                                               | `command:<pattern source>` |
| Gate    | `tool.before` of kind `shell` whose command matches a `gates` regex; denies once, or, with `requires`, denies until its proofs hold | none                       |
| Protect | `tool.before` of kind `edit` whose `files` touch a `protects` path; denies every time                                               | none                       |
| Stop    | `turn.end` in the main context while a listed stop predicate holds and has no record for that key                                   | none                       |

- **Skill.** A skill call delivers every rule whose `skills` lists the call's name exactly. A skill file
  read also answers to each listed name's part after the last `:`, so a read of
  `skills/brainstorming/SKILL.md` matches `superpowers:brainstorming`. A prompt only matches when
  `/<name>` is its first whitespace-separated word; a mention later in the prompt does not.
- **Command.** A command regex matches anywhere in the masked command (see "Match where the command
  runs"), after a successful call only. A failed command delivers nothing and records nothing.
- **Gate.** A fresh rule has no ledger entry, so it is undelivered, not pending. The first time a
  command matches a rule's `gates`, the call is denied with the rule's text and the rule is recorded as
  pending with the matched patterns. A retry that matches one of those pending patterns clears that
  rule: it passes and marks the rule delivered, whatever the rest of the command says, but another rule
  whose gate matches can still deny the retry. A disjoint gate for the same rule denies again while the
  rule is pending, and its pattern joins the pending set. A rule that was already delivered at a skill
  or command never denies. A rule with `requires` is not a deny-once gate: it applies on every match and
  denies only while a proof fails (see "Gate with a proof").

## Protected paths

`protects` lists files and folders, relative to the repository root with forward slashes. A path covers
what it names and everything below it, with or without a trailing `/`; `protects: ["dist/"]` covers
`dist/a.js` and not `dist-notes/a.md`. An empty or absolute path, an empty, `.` or `..` segment, and `\`
or `*` are errors. There are no patterns: any other character, such as `?` or `{`, is read literally.

An `edit` call that touches a covered path is denied with the rule's text and the files it names, every
time, whatever was delivered before; the gate keeps no state. It does not see:

- shell writes such as `sed -i`, so a tool's `install`, `update` and a pin script still work;
- tools of kind `other`, such as MCP tools;
- a path that reaches the file through a symlink or in another letter case;
- a file of another checkout;
- an OpenCode `patch` under a hook runtime older than 0.11.0.

The tools' `check` finds a changed copy afterwards. An unreadable rules folder or an invalid rule file
also opens the gate, as in the list under [Gate with a proof](#gate-with-a-proof).

## Gate with a proof

A rule with `requires` is a gate that demands a proof, such as `verify-pass`, before the command runs.
Each name is a plug-in's proof, which the engine resolves itself, or another installed handler's,
resolved through the runtime's `proof(name)`;
`verify-pass` is the verify gate's, and it holds when a full verify run passed for the current tree and
its config has not changed since. An unknown name fails as `proof <name> is not registered`.

- **Repeat deny.** A matching command resolves the proofs every time; there is no pending/delivered
  retry. A failing proof denies with the rule text, a blank line, then each failure in `requires` order,
  for example `verify-pass: no full pass yet` or `verify-pass: the content changed since the last pass`.
  The rule is recorded delivered, and the next matching command denies again until the proofs hold.
- **1.5 s cutoff.** The handler resolves each distinct proof name once, in parallel, and stops 1.5 s
  before its deadline; a proof still running then fails with `<name>: proof timed out`. A failing proof
  never passes the command.
- **20 s budget.** The handler declares `tool.before: 20000`, which fits under the runtime's 30 s
  Claude Code `PreToolUse` timeout. Checkout resolution, handler loading and output add a few seconds,
  so a command can wait up to about 30 s when its proof is slow; normal proofs take under 1 s.
- **Fail closed.** Before the first proof call, the handler arms the runtime with
  `failClosed("<rule texts>\n\nrule-engine could not check <names>; retry the command")`. If the
  handler then fails — a throw, a rejection, an invalid result, its deadline or a dead worker — the
  command is denied with that text and the failure line instead of passing. The text asks for a retry,
  because the failure may be transient. A ledger or session lock it cannot win, or a state file it
  cannot read or write, returns the proof denial unrecorded instead; a command whose proofs held still
  passes.
- **`exempt`.** A command segment matching any `exempt` pattern needs no proof, so `git push --dry-run`
  and `git push -n` pass. Exemption is per segment: `git push --dry-run && git push` still needs the
  proof for the second segment. Masking removes comments and quoted text first, so
  `git push # --dry-run` is not exempt.
- **Paths that open before arming.** These let a gated command run unchecked; CI is the backstop for all
  of them:
  - the runtime crashes, or the host kills the hook before `claude.mjs` starts;
  - a broken `.agents/harness.json` (`configError`) skips the handlers with a notice;
  - an event budget used up by an earlier handler (`spent`) skips the later ones;
  - a rule-engine copy that differs from the lock, or that loads in over 2 s, is not loaded;
  - a plug-in that is missing, differs from the lock or cannot be loaded: its rules, gates, proofs, stops
    and guards do not act, and a proof only it offers fails its gate as not registered;
  - on OpenCode, no free worker before the deadline, or a disposed plugin;
  - an unreadable rules folder, which throws before the handler can know a rule applies;
  - an invalid rule file, which is skipped at load, reported at `session.start` and failed by `check`;
  - a `git rev-parse` timeout while the runtime resolves the checkout;
  - a command in a linked worktree whose own copy has no hook runtime, or only an older one;
  - a session runtime older than 0.3.0 delegating to a newer worktree, whose crash output is empty;
  - a settings timeout so low that checkout resolution and handler loading use the whole work budget;
  - a session started before the update whose hook snapshot keeps the old 10 s timeout;
  - a runtime hook in user or managed settings with a lower timeout, which `claude.mjs` does not read;
  - a state folder the runtime cannot create, which throws before `handle` runs;
  - command forms the gate pattern misses: `sudo -E git push`, `$(git push)`, git aliases, commands
    inside a quoted argument such as `bash -c`, `eval` or `ssh`, scripts that push,
    `if git push; then …; fi`, `while ! git push; do …; done`, `elif`/`until` forms, a quoted assignment
    such as `GIT_SSH_COMMAND="ssh -i k" git push`, and `gh` or MCP pull-request tools;
  - a push of another checkout, whose tree the proof does not check;
  - an OpenCode session owned by another folder, where only that folder's instance gates the call.
- **A lower settings timeout denies.** A `.claude/settings.json` timeout below the mapped 30 s shrinks
  the work deadline to that timeout minus 7 s, so a gated command denies at its proof cutoff instead of
  running past the host's kill. At 10 s, resolution and loading can use the whole budget and skip the
  handler before it arms, one path above. `check` reports a wrong timeout, and `update` writes the
  mapped one (restart running Claude Code sessions or review the hooks in `/hooks`).

## Once per context and re-delivery

Bookkeeping is one `ledger.json` per agent context, under
`<git dir>/agent-harness/rule-engine/sessions/<host>-<session>/<agent>/`, so the root agent and every
subagent keep their own.

- A rule already delivered for a trigger is not delivered again for that trigger in the same generation.
- A new trigger delivers it again. A rule listed under a skill and a command arrives at the skill, then
  again at the command.
- An edited rule file (new sha256) delivers again.
- A `compact` event, or a `session.start` with `afterCompact: true`, starts a new generation in that
  context, so rules deliver again. A subagent's compaction re-arms only the subagent.
- When several rules match one event, their texts are joined in rule-name order with one blank line, up
  to 9000 UTF-8 bytes. A rule that does not fit is left out and the next is tried; only included rules
  are recorded. A deny text uses the same cap, so a rule left out of a denial is not recorded as pending
  and its gate does not deny that event; it applies again at the next matching command.

## Regex dialect

Patterns are JavaScript regular expressions compiled with the `u` flag. Lookbehind is available.

- With `u`, `\b` and `\w` are ASCII-only, unlike Python's `re`.
- A pattern matches anywhere in the masked command; there is no implicit anchor.
- A pattern that does not compile is an error for its file.
- JavaScript never throws while matching, so a pathological regex cannot cooperate with the handler's
  cancellation: the runtime's timer cannot preempt a synchronous match. The supervisor terminates the
  worker at the deadline, so the host's call still settles. Treat rule files as reviewed repo content.

## Match where the command runs

Before testing a rule regex, the handler masks the command: every character the shell does not run
becomes a space. The masked text keeps the command's length, its newlines and its quote characters, so
`^`, `\n` and segment splits see the same layout.

- **Masked.** A heredoc body, the contents of a quoted string from its opening quote, including a `$'…'`
  string, and a `#` comment from a word start.
- **Kept.** `$(…)` and backticks inside double quotes and unquoted-delimiter heredoc bodies, because the
  shell runs them; a heredoc's delimiter word and its closing delimiter line; newlines, quote characters
  and the command's length.

A pattern matches anywhere in this masked text, so it also matches an argument: `git log --grep commit`
matches an unanchored `commit` gate. Start a pattern at a command position with this prefix, in a rule
file's doubled backslashes:

```text
(?:^|[;&|\\n(`])[^\\S\\n]*(?:(?:[A-Za-z_]\\w*=(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*|env|command|sudo|time|nohup|exec|nice(?:[^\\S\\n]+-n[^\\S\\n]*(?:[^-\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*|[^\\S\\n]+-\\d+)?|if|elif|while|until|then|do|else|\\{|!|timeout[^\\S\\n]+(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))+)[^\\S\\n]+)*(?:(?:(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\)))*/)?
```

It matches the command start or a position after `;`, `&`, `|`, a newline, `(` or a backtick, past
assignments, the leading words it lists and a path, so append the program to it. After the anchor
every repeat excludes the separators and `\n`, so each try stops at the next separator and a long
command stays fast; a value may instead hold one `$(…)` substitution, which cannot reach another
start.

These commands stay unseen:

- a command inside a quoted argument such as `bash -c`, `eval` or `ssh`, which the shell runs from a
  string;
- a `-C` or `-c` value with a quote mid-word, such as `git -C a"b" commit`, which the shipped `git`
  patterns' global-option group (see the example rule) does not match;
- a quoted assignment value, such as `GIT_AUTHOR_DATE="2024-01-01 00:00" git commit`, because masking
  replaces the quoted value with spaces, so the prefix's assignment no longer reaches the program;
- `xargs git commit`, because `xargs` is not one of the prefix's leading words;
- a word, option or assignment value holding an unquoted `;`, `&` or `|`, such as `git -C a;b commit`,
  which the shell splits there;
- the command's words separated by a newline, such as `git\ncommit`, which the shell runs as
  separate commands;
- a value holding a backtick substitution, such as ``git -C `pwd` commit``, or a `$(…)` holding a
  separator or a nested substitution, such as `gh -R "$(echo $(x))" pr merge`; use `$(…)` without
  either instead;
- a nested quoted `-C` value, such as `git -C "$(dirname "$f")" commit`, where the inner quote ends
  the global-option group's quoted value early;
- a `case` pattern's `)`, such as `echo "$(case $x in a) cmd ;; esac)"`, which the scanner reads as
  the substitution's closer and masks the rest of the command.

Aliases, functions and scripts stay unseen too.

## Plug-ins

A plug-in is an installed tool whose `tool.json` has a `plugin` key. It ships rules, and can offer stop
predicates, proofs and guards of tool calls; the engine loads those of the tools the lock lists, each only
when its files equal the lock. A plug-in that cannot be loaded is left out and fails `check`; the others
act. It is reported at `session.start` and also, once per agent context, with the next prompt, command
result or denial, so a session that was open when it broke is told. Every stop predicate is switched on with `stops`, and
a plug-in's skill describes what its predicates, proofs and guards do.

- **Who blocks.** Only the main agent context, and only when `background` is 0: a subagent's turn end and
  a turn end with running background work pass and record nothing.
- **Block and release.** Each predicate that blocks adds its line and the texts of the rules that list it,
  capped at 9000 UTF-8 bytes; the parts are joined by one blank line in predicate-name order. The block
  records each part under its key, so the next turn end with the same key passes. The result's `release`
  removes every record that block wrote, within its own 1 s window, so a block the runtime drops or
  supersedes blocks again; a lost lock keeps the records, which misses one reminder rather than repeating
  it. The block does not mark the rules delivered, so they still arrive at a listed skill.
- **A failing predicate fails open.** The turn end is not blocked by it, and the runtime shows the
  handler's failure notice.

## Pointer block

`node .agents/harness/rule-engine/cli.mjs pointers` writes one line per rule, in name order, under a
generated heading in the root `AGENTS.md`:

```markdown
## Hook-delivered rules
<!-- hooked-rules:begin -->
- <pointer> — .agents/hooked-rules/<file>
<!-- hooked-rules:end -->
```

- A missing block is appended; an existing block is replaced in place, keeping the file's line endings.
- The heading must be the line right before the begin marker. `pointers` writes it there when it is
  missing or separated by blank lines.
- Duplicate or unpaired markers, or any invalid rule file, make it exit 1 and write nothing.
- `pointers --check` exits non-zero when the block is missing, stale or not under its heading, and prints
  the fix command. `check` covers the install and the rule files only, not the block, so a repo can also
  run `pointers --check` from its own instruction-file check.

## Config

The section is `rule-engine` in `.agents/harness.json`. Its keys are `rules` (shipped rules) and `stops`,
the stop predicates it switches on; any other key, a duplicate entry, and a value that is not a list of
strings are errors for `install`, `update` and `check`, and `check` also names a rule no plug-in ships
and a predicate no plug-in offers:

```json
"rule-engine": {"rules": ["push-verified"], "stops": []}
```

A missing `stops` key or an empty list switches no predicate on, and no turn end blocks.

An `opsx:` skills entry from OpenSpec 1 is a rule error: replace it with its OpenSpec 2 name from the
[Upgrade to 2.0](https://openspec.dev/docs/upgrade-to-2) table, which `check` names when it reports the
entry.

## Telemetry

The engine reports one `harness.rule` record for each rule that acted on a hook event: its text was
delivered, a gate denied or passed a command, a protected edit was denied, or a turn end was blocked. A
record holds the rule's name, the moment and the outcome, with the session id, agent id, host and time,
and never a command, a path, the rule's text or a proof's text. A record that cannot be sent changes no answer. The fields and what the outcomes mean are
in the skill `agent-harness-telemetry`.

## Check

```sh
node .agents/harness/rule-engine/cli.mjs check
node .agents/harness/rule-engine/cli.mjs pointers --check
```

`check` verifies the installed copy, the plug-ins and the config section, and reports an invalid rule file. `pointers
--check` fails when the `AGENTS.md` block is missing, stale or not under its heading, and prints the fix
command. CI needs both. OpenCode loads the handler once per process, so a new handler is active only
after it restarts; Claude Code loads it for each hook call.

A handler failure never blocks the host: if the rules folder, the ledger or a match fails, the call goes
ahead and the model is told `hook rule-engine failed on <event>: <reason>. Read the hooked rules listed
in AGENTS.md (.agents/hooked-rules/) by hand at the moments they name.`
