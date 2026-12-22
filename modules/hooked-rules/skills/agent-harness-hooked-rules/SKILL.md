---
name: agent-harness-hooked-rules
description: "Use when a repo wants rules delivered to an agent at a skill, after a successful command, before a gated command or as a block at a turn end; when writing, reviewing or onboarding rule files in .agents/hooked-rules/; when a rule file is invalid, a gate denies a command or the AGENTS.md pointer block is stale; or when updating or removing the hooked-rules handler."
---

# Agent harness hooked rules

A handler for the agent harness hook runtime (skill `agent-harness-hook-runtime`). It reads the rule
files in `.agents/hooked-rules/*.md` and brings each rule's text to the model at the moments the rule
names: when a skill runs, after a matching command succeeds, as a one-time denial before a gated
command, as a denial on every command whose required proof fails, and, in the main context, as a block
before a turn ends with a change that was applied but not finalized or a conductor run phase that has no
hand-off. It keeps a per-agent-context ledger,
so a rule arrives once per moment and again after an edit or a compaction; the stop reminder's phases are
kept separately, and neither an edit nor a compaction resets them.

Before starting an agent in a clone you do not trust, read its `.claude/settings.json`, `opencode.json`,
`.agents/harness.json` and `.agents/harness/`, its `.agents/hooked-rules/`, and the scripts the
`verify-gate.command` in `.agents/harness.json` runs: these hooks run code on every tool call, and rule
text is injected into the model's context.

## When to use

- A repo has conventions that matter at a particular moment, not every turn: before a commit, before a
  pull request, after a build, when a skill starts, or at a turn end that would otherwise leave an
  applied change unfinalized.
- You are writing, reviewing or validating a rule file, or a rule failed to load.
- `pointers --check` fails, or the `## Hook-delivered rules` block in `AGENTS.md` is missing or stale.
- The handler should be installed, updated or removed.

The hook runtime must be installed first, at 0.8.0 or newer. The handler's `install`, `update` and
`check` refuse an older runtime, because only 0.3.0 and later arm a gate fail-closed and resolve a
proof, and 0.8.0 adds the event fields the writable-child guard reads. Update the runtime before the
handler.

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

| Key        | Kind                                        | Meaning                                                                                                                                                    |
| ---------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pointer`  | a required, non-empty, double-quoted string | the one-line description in the `AGENTS.md` pointer block                                                                                                  |
| `skills`   | list of strings                             | skill names that deliver the rule                                                                                                                          |
| `commands` | list of regexes                             | shell commands whose success delivers the rule                                                                                                             |
| `gates`    | list of regexes                             | shell commands that are matched before they run                                                                                                            |
| `requires` | list of proof names                         | proofs that must hold before a matching gated command runs                                                                                                 |
| `exempt`   | list of regexes                             | command segments a rule's `gates` do not apply to                                                                                                          |
| `stops`    | list of stop predicates                     | turn ends that block with the rule: `superspec-finalize-pending` while a change needs finalize, `conductor-phase-open` while a conductor run phase is open |

- A list is flow (`["a", "b"]`) or block, one `  - "a"` per line, of double-quoted strings.
- The only escapes are `\"` and `\\`; write a regex backslash as `\\`.
- Tabs, indentation, unknown keys, duplicate keys and empty lists are errors.
- A rule needs at least one entry in `skills`, `commands`, `gates` or `stops`.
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

The tool ships rules for common cases: `commit-types`, `push-verified`, `search-first`,
`harness-read-only`, `superspec-finalize`, `conductor-run` and `head-review-ready`. A repository turns one
on with the `rules` key (beside `stops`, see Config) without copying it.
A repository file with the same file name wins. What each rule does and needs (a tool, a proof, a `stops`
entry) is in [references/shipped-rules.md](references/shipped-rules.md); read it before enabling one.

## The moments

A rule is delivered once it matches a moment, with one trigger per match. The stop moment is the
turn-end block described under "Stop reminder" and "Conductor phase stop" below. An edit or a compaction
resets the ordinary moments and delivers a rule again; neither resets a stop phase, which is recorded by
change, apply iteration and verify state, or by launch key and phase for a conductor run.

| Moment  | Event that matches                                                                                                                  | Trigger                    |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| Skill   | `tool.after` with `ok: true` and a `skill` field, or a `prompt` whose first word is `/<name>`                                       | `skill:<name>`             |
| Command | `tool.after` of kind `shell` with `ok: true` whose command matches a `commands` regex                                               | `command:<pattern source>` |
| Gate    | `tool.before` of kind `shell` whose command matches a `gates` regex; denies once, or, with `requires`, denies until its proofs hold | none                       |
| Stop    | `turn.end` in the main context while a pending change's phase has no record, or the worktree's run mark has an open phase           | none                       |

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

## Gate with a proof

A rule with `requires` is a gate that demands a proof, such as `verify-pass`, before the command runs.
Each name is another installed handler's proof, resolved through the runtime's `proof(name)`;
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
  `failClosed("<rule texts>\n\nhooked-rules could not check <names>; retry the command")`. If the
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
  - a hooked-rules copy that differs from the lock, or that loads in over 2 s, is not loaded;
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

## Head review gate

The built-in proof `head-review` stops `gh pr ready` and `gh pr merge` while the PR body's `Head review:` line does not cover the PR head. Enable the shipped rule `head-review-ready`, and copy the CLI call and the workflow from [references/head-review.md](references/head-review.md); it also lists the owner settings and the open paths (`gh api`, the web UI, a self-attested record, an option value that spells `--undo` or `--disable-auto`).

## Once per context and re-delivery

Bookkeeping is one `ledger.json` per agent context, under
`<git dir>/agent-harness/hooked-rules/sessions/<host>-<session>/<agent>/`, so the root agent and every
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

## Stop reminder

With the `superspec-finalize-pending` predicate switched on in the config, the handler also acts at a
turn end: a change with an apply receipt and no finalize receipt is not done, so the turn is blocked once
per phase until the agent runs verify and finalize.

- **Predicate.** A change is pending when a searched checkout holds `openspec/changes/<name>/apply.md`,
  no checkout holds its `finalize.md` or an archive directory `openspec/changes/archive/<YYYY-MM-DD>-<name>`,
  and the `verify.md` beside the newest `apply.md` has no ticked `❌ FAIL` box for that iteration. The
  newest is the highest `**Iteration**:` line, 0 when missing, the first checkout on a tie. The searched
  checkouts are the repository root, the main working tree of its git common directory when that is
  named `.git` and the repository is not bare, and at most 32 linked worktrees in `worktrees/` name
  order. The receipts whose bytes are read and size-checked are `apply.md` and the selected `verify.md`;
  both must decode as valid UTF-8. `finalize.md` and the archive entries are checked only for existence,
  and an archive entry also for its date prefix. An `apply.md` or `verify.md` over 65,536 bytes makes
  only its own change not pending; an unreadable or invalid UTF-8 one fails the turn end open with the
  manual notice.
- **Arming.** Only the `openspec-apply-change` skill arms the session: a `skillVia: "call"` event, or a
  `/<skill>` prompt, whose part after the last `:` is that name. A read of its `SKILL.md` does not arm,
  and neither does a failed call. The flag is session-wide and survives a compaction, so an apply in a
  subagent still arms the main context's turn end. The session file and its lock live in the repository's
  Git-common session directory, `<git common dir>/agent-harness/hooked-rules/sessions/<host>-<session>/`,
  so an apply in a linked worktree arms the main checkout's turn end; the delivery ledgers stay under
  each checkout's `<git dir>`.
- **Change set.** A successful shell call whose command contains the word `openspec` adds every
  `--change <name>` or `--change=<name>` name, quoted with `"` or `'` or not, keeping the 20 newest. A
  failed call records nothing, and a prompt never adds a name.
- **Phases.** A phase is the change name, the newest apply iteration and the verify state: `pass` when
  that iteration's `verify.md` has a ticked `✅ PASS` or `⚠️ PASS WITH WARNINGS` box, otherwise `none`.
  The first pending change by name whose phase has no record blocks, so at most one change blocks per
  turn end.
- **Who blocks.** Only the main agent context, and only when `background` is 0: a subagent's turn end and
  a turn end with running background work pass and record nothing.
- **Verify gate.** The block is this handler's own, so the runtime joins it with another handler's
  turn-end block, such as the verify gate's, in handler-name order, `hooked-rules` first. The stop line
  tells the agent to run verify if it has not run, then finalize, and otherwise to say which rule or
  instruction stops it.
- **Record and release.** The block records its phase in the session file, keeping the 40 newest. It does
  not mark the rules delivered, so they still arrive at a listed skill. The result's `release` removes
  the record, bounded by its own 1 s window rather than the event's deadline, so a block the runtime
  drops or supersedes blocks again at the next turn end. If the removal cannot win the session lock, the
  record stays, which misses one reminder rather than repeating it.
- **Store-scoped changes.** An OpenSpec store keeps its changes outside the checkout's
  `openspec/changes/`, so the predicate does not see them and never blocks for them.

## Conductor phase stop

With the `conductor-phase-open` predicate switched on in the config and listed in a rule's `stops`, the
handler blocks a turn end while the event checkout's run mark has an open phase. `task-run` writes that
mark at `<git dir>/agent-harness/conductor-run.json`, where `<git dir>` is the checkout's `.git`
directory, or the `gitdir:` target of its `.git` file resolved against the checkout.

- **Only the event checkout's mark.** The checkout is the event root, or its nearest ancestor with a
  `.git` directory or file. A mark in a sibling worktree is never read, so a session in one worktree is
  never held by another's phase. The git layout and the mark are read from the filesystem, never by
  running git.
- **Validity.** The mark must be a regular file of at most 65,536 bytes that decodes as UTF-8 and parses
  as a JSON object with a non-empty string `launchKey`, a `phase` of `plan` or `implement`, and a present
  `handoff` of `null`, `plan-reported`, `waiting`, `pr-armed`, `item-closed`, `step-done`, `step-question`,
  `step-waiting` or `step-stopped`. Every other field is ignored. A missing file is no mark.
- **Once per phase.** A phase is the pair `launchKey` and `phase`. The block records it in the session
  file's `runStops`, keeping the 40 newest, so the next turn end in the same phase passes. A mark
  rewritten with `phase` `implement` and `handoff` `null` blocks again.
- **No arming.** The mark is the trigger, so the predicate does not consult the session's apply flag.
  Only `task-run` writes the mark. A checkout with no mark is never held; only the run's owner is held,
  once per phase, and another session in the checkout ends its turn normally and records nothing.
- **Owner.** `<git dir>/agent-harness/conductor-run.owner.json` holds the session that wrote the mark:
  `{launchKey, phase, mark: {ino, mtimeMs, size}, host, sessionId}`, where `mark` is the mark file's
  identity from the `fstat` of the read. A successful main-context shell `tool.after` that sees a new
  mark identity claims the run for its session, and a matching record is never replaced, so a
  reviewer's shell call cannot take it. The claim needs a non-empty session id and a rule that lists
  `conductor-phase-open`, and a session restarted mid-phase without a new mark write is not held until
  its next mark write. Only the handler writes the record. A missing or unmatched record, or an
  unreadable or invalid one, is no owner, so the predicate holds as before.
- **Who blocks.** Only the main agent context, and only when `background` is 0, as for the finalize
  predicate. A subagent's turn end and a turn end with running background work pass and record nothing.
- **Block and release.** The conductor part is a line naming the `launchKey` and phase, one blank line,
  then the texts of the rules that list the predicate in rule-name order, capped at 9000 UTF-8 bytes with
  the line counted against the cap. The line asks the agent to go on by the schema's steps, to record the
  hand-off in the run mark when the phase is done, and otherwise to say it is waiting and end the turn.
  When the finalize predicate blocks the same turn end, the parts are joined by one blank line in
  predicate-name order, `conductor-phase-open` first, and one `release` removes every record that block
  wrote. The release keeps its own 1 s window from the moment it is called; a lost lock keeps the
  records, which misses one reminder rather than repeating it. The block does not mark the rules
  delivered, so they still arrive at a listed skill.
- **A bad mark fails open.** An unreadable path, a non-regular file, a file over 65,536 bytes, invalid
  UTF-8, invalid JSON or a field that breaks the validity rules is a handler failure: the turn end is
  not blocked and the runtime shows the handler's failure notice. The mark is read once per turn end,
  before the session lock.
- **Foreground subagents.** With `conductor-phase-open` in the config's `stops` and a run mark not owned
  by another session, the main agent's Claude Code `Agent` or `Task` call without
  `run_in_background: false`, search agents included, is denied with the deny text so T3 shows the
  subagent's work; no rule needs to list the predicate. A missing or stale owner record is no owner, so
  the call is checked as the run's own. Completion ids are still applied, and a denied call records no
  child start. For subagents, OpenCode, `worktree`/`remote` isolation and a damaged mark the foreground
  check returns no deny, and the existing handling still decides the call. The deny text is
  `hooked-rules: a conductor run starts subagents in the foreground so the owner sees their work in T3. Make the same call again with run_in_background: false.`

A repository where `task-run` runs enables the shipped rule `conductor-run` ([Shipped rules](#shipped-rules)):

```markdown
---
pointer: "In a conductor run, hand off the phase before you stop; see task-run."
stops: ["conductor-phase-open"]
---

This worktree is a conductor run. Before you end the turn, finish the phase by the schema, or record the hand-off in the run mark as `task-run` says.

On Claude Code, start host subagents in the foreground (`Agent` with `run_in_background: false`), so the turn waits on the call and T3 shows the work. Ending the turn is the correct way to wait for work whose end the host reports to this thread and that does not block the turn: a subagent still running after its call (an OpenCode subagent, or a Claude Code subagent continued with `SendMessage` or started in the background before this rule) or a background command on Claude Code. The stop hook does not hold a turn while host subagents run; for other waits this stop comes once per phase, so say what you wait for and end the turn again. Do not poll in a loop with `sleep`, `git log` or `gh pr checks`; the schema's own waits are not polling.
```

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

## Writable-child guard

The handler denies a second writable child (a `writer` subagent or `claude -p` run) while another
writer or a review is still running in the session; this guard never denies a search such as an
`Explore` agent, though in a conductor run a background one is denied first by the foreground check
(Conductor phase stop). It is always on and has no config key. Roles, deny texts, close rules and the
known limits are in [references/writable-child-guard.md](references/writable-child-guard.md).

## Pointer block

`node .agents/harness/hooked-rules/cli.mjs pointers` writes one line per rule, in name order, under a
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

The section is `hooked-rules` in `.agents/harness.json`. Its keys are `rules` (shipped rules) and `stops`,
the stop predicates it switches on; any other key, a duplicate entry, and a value that is not a list of
known names are errors for `install`, `update` and `check`:

```json
"hooked-rules": {"rules": ["push-verified", "conductor-run"], "stops": ["conductor-phase-open"]}
```

A missing `stops` key or an empty list switches no predicate on, and no turn end blocks. Switch
`superspec-finalize-pending` on only in a Superspec repository, whose apply and finalize flow the
reminder names; elsewhere it would block turns with no finalize artifact to run. Switch on
`conductor-phase-open` only where `task-run` runs: only that skill writes the mark the predicate reads,
so elsewhere it never blocks.

## Onboard

1. **Install the hook runtime first**, by its skill's Onboard, at 0.8.0 or newer (on an installed runtime, its Update first).
2. **Install the handler.** From the installed skill folder, run
   `node <skill>/assets/hooked-rules/cli.mjs install --repo <repo>`. Without `--repo` it uses the git
   checkout around the current directory. It copies the tool to `.agents/harness/hooked-rules/`, writes
   its lock entry, adds `"hooked-rules": {}` to `.agents/harness.json` and creates
   `.agents/hooked-rules/`. It does not touch the host configs: the runtime already routes every event.
   Install also creates `~/.config/agent-harness/telemetry.json`, without an address, when it is
   missing; see the Telemetry section of the hook runtime skill.
3. **Write the rules.** One file per moment or topic, with a `pointer` you want to see in `AGENTS.md`.
   Keep each body short, because every delivered rule costs context.
   - Replace an `opsx:` skills entry with its OpenSpec 2 name from the
     [Upgrade to 2.0](https://openspec.dev/docs/upgrade-to-2) table; the parser reports an `opsx:` entry
     as a rule error naming that skill.
   - Switch the stop reminder on only where it applies: in a Superspec repository with
     `"hooked-rules": {"stops": ["superspec-finalize-pending"]}`, and list that predicate under `stops`
     in the rule that says when to verify and finalize. Where `task-run` runs, add
     `conductor-phase-open` and list it in a rule such as the one under "Conductor phase stop".
4. **Write the pointer block.** Run
   `node .agents/harness/hooked-rules/cli.mjs pointers`, then check it with `pointers --check`. Commit
   the generated block in `AGENTS.md`.
5. **CI.** Add `node .agents/harness/hooked-rules/cli.mjs check` and
   `node .agents/harness/hooked-rules/cli.mjs pointers --check` next to the runtime's `check`.
6. **Commit** `.agents/harness.json`, `.agents/harness/`, `.agents/hooked-rules/` and `AGENTS.md`.
7. **Verify live.** Restart the host after the first install or an update: OpenCode loads the plugin and
   its handlers once per process, and a new conversation alone does not reload them. Claude Code loads
   the handler for each hook call. Then, in a fresh session on each host the repo uses:
   - invoke a rule's skill and check that its text arrives once, and not a second time;
   - run a matching command and check that the rule arrives after the call;
   - in a separate fresh context where the rule is still undelivered (it has no ledger entry), run a
     gated command and check that the first call is denied with the rule's text and the retry passes. Do
     not invoke the rule's skill first: that delivers the rule, and its gate then passes.
   - For timings, set `AGENT_HARNESS_TRACE=1`: `<git dir>/agent-harness/hook-runtime/trace.jsonl`
     records each handler outcome.

## Update

1. **Update.** From the newer skill folder, run
   `node <skill>/assets/hooked-rules/cli.mjs update --repo <repo>`.
   - It replaces a copy whose files all match its lock, removes files the new version no longer has and
     rewrites the lock entry.
   - It refuses on an edited, missing or extra file, naming it. Restore the file with
     `git checkout -- .agents/harness/hooked-rules/<file>`, or delete the tool folder and its lock entry
     and install again. There is no override flag.
   - `install` refuses when a different version is installed, so use `update` for that.
2. **Review** the diff of `.agents/`, the rule files and the `AGENTS.md` block.
   - Replace every `opsx:` skills entry with its OpenSpec 2 name from the
     [Upgrade to 2.0](https://openspec.dev/docs/upgrade-to-2) table; `check` reports it with the name to
     list.
   - Keep `stops` switched on only where it applies: `superspec-finalize-pending` only in a Superspec
     repository, and `conductor-phase-open` only where `task-run` runs. A `stops` entry on a predicate
     the config does not switch on fails `check` with the config that switches it on.
3. **Check.** Run `node .agents/harness/hooked-rules/cli.mjs check` and
   `node .agents/harness/hooked-rules/cli.mjs pointers --check`.
4. **Restart the host**, not just start a new conversation: OpenCode loads the plugin and its handlers
   once per process, so an updated handler is not active until that process restarts. Claude Code loads
   the handler for each hook call.

In the skill's own source repo, `assets/hooked-rules/` is generated from TypeScript under
`modules/hooked-rules/src/hooked-rules/`; edit the source, never the assets. When you change it, bump `version` in
`modules/hooked-rules/src/hooked-rules/tool.json` by hand and rebuild. Nothing enforces the bump yet.

## Remove

1. Delete `.agents/harness/hooked-rules/`, the `hooked-rules` entry in `.agents/harness/lock.json` and
   the `hooked-rules` key in `.agents/harness.json`.
2. Delete `.agents/hooked-rules/` and the `## Hook-delivered rules` block in `AGENTS.md`.
3. Delete both `check` steps from CI.
4. Delete local references too: any `hooked-rules` `check` or `pointers --check` call in the repo's own
   verify command or scripts (for example `scripts/verify.mts`), and any `hooked-rules` `update` step in
   an update script. Left behind, the first calls a deleted CLI and the second reinstalls
   the tool.
5. Restart OpenCode after the removal, since it loads the plugin and its handlers once per process.
6. Optionally, delete the `agent-harness/hooked-rules/` folders: the session folder in the repository's
   git common directory and the ledger folders in each checkout's git directory.

The host configs belong to the hook runtime. Remove them with that skill if no handler is left.

A handler failure never blocks the host: if the rules folder, the ledger or a match fails, the call goes
ahead and the model is told `hook hooked-rules failed on <event>: <reason>. Read the hooked rules listed
in AGENTS.md (.agents/hooked-rules/) by hand at the moments they name.`
