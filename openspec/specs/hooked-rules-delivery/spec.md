# hooked-rules-delivery Specification

## Purpose

Rules written as files under `.agents/hooked-rules/` are delivered to the agent at the
moments they name (a skill, a successful command) and once as a denial before a gated
command, with a per-context ledger so each rule is shown once per context and again after
an edit or a compaction. The rule engine delivers them, installs itself, checks its copy and rule files,
and maintains the pointer block in the repository's `AGENTS.md`.

## Requirements

### Requirement: Rule files
The hooked-rules handler SHALL read every `*.md` entry of `.agents/hooked-rules/` as one rule, and every shipped rule the settings enable (Requirement: Shipped rules), all in file-name order. A rule file SHALL be a regular file (not a symlink) of at most 65,536 bytes of valid UTF-8, optionally with a BOM and CRLF or CR line endings. A missing `.agents/hooked-rules/` folder SHALL mean no repository rules; enabled shipped rules are still read. A rule's identity SHALL be its file name, `.md` included, and the sha256 of its raw bytes, for a shipped rule as for a repository rule.

#### Scenario: Flow and block lists
- **WHEN** one rule writes `skills: ["a", "b"]` and another writes `skills:` followed by `  - "a"` and `  - "b"`
- **THEN** both rules list the skills `a` and `b`

#### Scenario: CRLF and BOM
- **WHEN** a rule file starts with a UTF-8 BOM and uses CRLF line endings
- **THEN** it parses, and its body text has LF line endings

#### Scenario: Unknown key
- **WHEN** a rule's frontmatter has `when: "x"`
- **THEN** that rule is an error naming the key, and the other rules still deliver

#### Scenario: Symlinked rule
- **WHEN** `.agents/hooked-rules/a.md` is a symlink
- **THEN** that rule is an error and is not read

#### Scenario: Missing folder
- **WHEN** the folder is missing
- **THEN** there are no repository rules and no error, and a shipped rule the settings enable is still delivered

### Requirement: Rule file format
A rule file SHALL open with a `---` frontmatter block holding only `pointer` (a required, non-empty, double-quoted scalar) and the lists `skills`, `commands`, `gates`, `stops`, `protects`, `requires` and `exempt`. A list SHALL be a flow list (`["a"]`) or a block list (`  - "a"`) of double-quoted strings using only the escapes `\"` and `\\`. Each regex in `commands`, `gates` and `exempt` SHALL compile as a JavaScript `u`-flag pattern.

#### Scenario: Frontmatter errors
- **WHEN** a rule's frontmatter holds a tab, an indented line, a duplicate key or an empty list, or none of `skills`, `commands`, `gates`, `stops` and `protects` has an entry
- **THEN** that rule is an error

#### Scenario: Invalid regex
- **WHEN** a rule has `commands: ["("]`
- **THEN** that rule is an error naming `commands`

### Requirement: Rule file format: requires, exempt and body
`requires` SHALL hold non-empty proof names without duplicates and SHALL need a non-empty `gates`; `exempt` SHALL need a non-empty `requires`. Proof names SHALL NOT be checked against registered proofs at load. The body SHALL have text and be at most 4096 bytes, counted before line endings are normalized.

#### Scenario: Body over the limit
- **WHEN** a rule's body is 4097 bytes
- **THEN** that rule is an error naming the 4096-byte limit

#### Scenario: CRLF body counted raw
- **WHEN** a CRLF rule's body is 4000 bytes with LF endings and 4200 bytes as written
- **THEN** that rule is an error naming the 4096-byte limit

#### Scenario: Requires without gates
- **WHEN** a rule has `skills: ["a"]` and `requires: ["verify-pass"]` but no `gates`
- **THEN** that rule is an error saying `requires` needs a non-empty `gates` list

#### Scenario: Exempt without requires
- **WHEN** a rule has `gates: ["x"]` and `exempt: ["y"]` but no `requires`
- **THEN** that rule is an error saying `exempt` needs a non-empty `requires` list

#### Scenario: Unknown proof name parses
- **WHEN** a rule has `gates: ["x"]` and `requires: ["nope"]`
- **THEN** the rule parses and `pointers --check` accepts it

### Requirement: Keys not supported yet
In this version, no frontmatter key of the rule file format SHALL be rejected as not supported: `requires` and `exempt` SHALL parse as the rule file format defines them, and `stops` as the Stop entries requirement defines it.

#### Scenario: Rule with requires
- **WHEN** a rule has `gates: ["\\bgit\\s+push\\b"]` and `requires: ["verify-pass"]`
- **THEN** that rule parses, and its gate resolves `verify-pass` before `git push` runs

#### Scenario: Rule with stops
- **WHEN** a rule has `stops: ["superspec-finalize-pending"]` and the config switches that predicate on
- **THEN** the rule is not an error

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

### Requirement: Delivery at a skill
At `tool.after` with `ok: true` and a `skill` field, and at a `prompt` whose first whitespace-separated word is `/<name>`, the handler SHALL return as `context` the text of every rule whose `skills` list contains the name exactly. A rule's text is its body without leading and trailing blank lines. For a skill file read (`skillVia: "read"`), a listed name SHALL also match by its part after the last `:`.

#### Scenario: Skill tool call
- **WHEN** a rule lists `skills: ["openspec-apply-change"]` and a `tool.after` arrives with `skill: "openspec-apply-change"` and `ok: true`
- **THEN** the handler returns that rule's text as context

#### Scenario: Slash prompt
- **WHEN** a `prompt` event's text is `/openspec-apply-change add-x`
- **THEN** the handler returns that rule's text as context

#### Scenario: Skill file read
- **WHEN** a `tool.after` of kind `read` carries `skill: "openspec-apply-change"` and `ok: true`
- **THEN** the handler returns that rule's text as context

#### Scenario: Plugin skill read
- **WHEN** a rule lists `skills: ["superpowers:brainstorming"]` and a `tool.after` of kind `read` carries `skill: "brainstorming"`, `skillVia: "read"` and `ok: true`
- **THEN** the handler returns that rule's text as context

#### Scenario: Prompt that only mentions a skill
- **WHEN** a `prompt` is `please run /openspec-apply-change`
- **THEN** no rule is delivered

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

### Requirement: Once per context
A rule delivered at a moment SHALL NOT be delivered again in the same agent context for an event whose triggers it has already been delivered for. A trigger is `skill:<name>` or `command:<pattern>`. A new trigger SHALL deliver the rule again. Bookkeeping SHALL be separate per agent context: the root agent and each subagent keep their own.

#### Scenario: Same skill twice
- **WHEN** the same skill is invoked twice in one agent context
- **THEN** the rule is delivered only the first time

#### Scenario: Earlier triggers kept
- **WHEN** a rule is delivered at its skill, then at its command, and the skill is invoked again in the same context
- **THEN** the third event delivers nothing

#### Scenario: A different trigger
- **WHEN** a rule lists a skill and a command, is delivered at the skill, and the command later succeeds
- **THEN** the rule is delivered again at the command

#### Scenario: Subagent
- **WHEN** a rule was delivered to the root agent and a subagent of the same session invokes the same skill
- **THEN** the rule is delivered to the subagent

### Requirement: Re-delivery after an edit or a compaction
An entry SHALL stop counting as delivered when the rule file's content changes, or when a `compact` event, or a `session.start` with `afterCompact: true`, arrives in that agent context.

#### Scenario: After compaction
- **WHEN** a rule was delivered, then a `compact` event arrives in the same context, then the skill is invoked again
- **THEN** the rule is delivered again

#### Scenario: Edited rule
- **WHEN** a delivered rule's body is edited and its skill is invoked again
- **THEN** the edited rule is delivered

#### Scenario: Compaction of another context
- **WHEN** a subagent's context is compacted
- **THEN** the root agent's delivered rules stay delivered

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

### Requirement: Joined and capped texts
When several rules are delivered or denied by one event, the handler SHALL join their texts in rule-name order with one blank line. Each rule SHALL be included whole, up to 9000 UTF-8 bytes in total. A rule that does not fit SHALL be left out, the next one tried, and only included rules recorded. The chosen texts SHALL still be emitted in rule-name order.

#### Scenario: Over the cap
- **WHEN** three matched rules of 4000 bytes each are delivered by one event
- **THEN** the context holds the first two in name order, and the third is not recorded as delivered

### Requirement: Joined and capped texts: requires rules
A failing `requires` rule SHALL NOT be left out: it SHALL be chosen before deny-once rules, and when its denial does not fit, its text SHALL be truncated to fit and end with `…`.

#### Scenario: Requires rule kept over the cap
- **WHEN** a deny-once rule of 4000 bytes and a failing `requires` rule whose denial text (body plus failure) is 8000 bytes match one command
- **THEN** the denial holds the `requires` rule's text, truncated if needed, and the deny-once rule is left out and not recorded

### Requirement: Rules handler fails open
Outside an applying `requires` gate, a failure of the rules handler (an unreadable rules folder, a broken state file, a regex that throws at match time, a lock that cannot be won) SHALL NOT block or deny the host's call. A broken state file SHALL be replaced. A failure notice SHALL tell the agent to read the hooked rules listed in `AGENTS.md` by hand.

#### Scenario: Broken state file
- **WHEN** the context's state file is not valid JSON and a gated command arrives
- **THEN** the handler treats the rule as not delivered, denies once, and writes a valid state file

#### Scenario: Lock held elsewhere
- **WHEN** another dispatch holds the context's lock for longer than the wait and a gated command of a rule without `requires` arrives
- **THEN** the command is not denied and the state file is unchanged

### Requirement: Rules handler fails open: ledger lock at a moment
When only the ledger lock cannot be won, a moment SHALL still return its context without recording it; a lost session lock is covered by the stop reminder's Session lock requirement.

#### Scenario: Session lock held at an apply moment
- **WHEN** a rule lists `openspec-apply-change`, the session lock is held past the wait, and the skill is invoked
- **THEN** the handler rejects, the ledger and the session file are unchanged, and the rule is delivered at the next apply event

### Requirement: No record of a dropped result
The handler SHALL NOT record a delivery or a pending gate when its call was aborted or its deadline passed before it returned.

#### Scenario: Aborted call
- **WHEN** a skill event's call is aborted before the handler records it
- **THEN** the state file is unchanged and the rule delivers at the next matching event

### Requirement: Invalid rules reported at session start
Invalid rule files SHALL be reported once per session, naming each file and its error, as context at a `session.start` that is not a compaction, in the main agent context only.

#### Scenario: Invalid rule at session start
- **WHEN** one rule file is invalid and a session starts
- **THEN** the session-start context names that file and its error

### Requirement: Pointer block
`node .agents/harness/hooked-rules/cli.mjs pointers` SHALL write into the root `AGENTS.md` a block between `<!-- hooked-rules:begin -->` and `<!-- hooked-rules:end -->`, with one line `- <pointer> — <path>` per rule in name order, `<path>` being `.agents/hooked-rules/<file>` for a repository rule and `.agents/harness/hooked-rules/rules/<file>` for an enabled shipped rule, right under the heading `## Hook-delivered rules`. A missing block SHALL be appended; an existing one replaced in place, keeping line endings. Duplicate or unpaired markers, or an invalid rule, SHALL make it fail and write nothing.

#### Scenario: Block added
- **WHEN** `AGENTS.md` has no block and two valid rules exist
- **THEN** `pointers` appends the heading and a block with two lines in name order, and `pointers --check` passes

#### Scenario: Invalid rule
- **WHEN** one rule file is invalid and `pointers` runs
- **THEN** it exits non-zero naming the file, and `AGENTS.md` is unchanged

#### Scenario: Missing heading
- **WHEN** the block exists but the line before the begin marker is not `## Hook-delivered rules`
- **THEN** `pointers` writes the heading right before the marker

#### Scenario: A shipped rule in the block
- **WHEN** the settings enable the shipped rule `commit-types` and `pointers` runs
- **THEN** the block has the line `- <pointer> — .agents/harness/hooked-rules/rules/commit-types.md`

### Requirement: Pointer check
`pointers --check` SHALL exit non-zero, printing the fix command `node .agents/harness/hooked-rules/cli.mjs pointers`, when the block is missing, differs from the rules, is not right under its heading, or any rule file is invalid.

#### Scenario: Stale block
- **WHEN** a rule's `pointer` changes after the block was written
- **THEN** `pointers --check` fails and names the fix command

#### Scenario: Heading separated by a blank line
- **WHEN** a blank line sits between `## Hook-delivered rules` and the begin marker
- **THEN** `pointers --check` fails

### Requirement: Install, update and check
The tool SHALL provide `install`, `update` and `check`, as the verify gate does. `install` and `update` SHALL refuse, changing nothing, when Node is older than 24, the target is not a git work tree, or the hook runtime is not installed at version 0.8.0 or newer. Otherwise they SHALL copy the tool to `.agents/harness/hooked-rules/`, record it in the lock, and leave host config files unchanged.

#### Scenario: Old runtime
- **WHEN** `install` runs in a repo whose lock has hook-runtime 0.2.0
- **THEN** it exits non-zero, names the required runtime version 0.8.0, and changes nothing

#### Scenario: Fresh install
- **WHEN** `install` runs in a repo with hook-runtime 0.8.0
- **THEN** `.agents/harness/hooked-rules/` and its lock entry exist, `.agents/harness.json` has `"hooked-rules": {}`, and `.claude/settings.json` and `opencode.json` are unchanged

#### Scenario: Edited copy
- **WHEN** a file under `.agents/harness/hooked-rules/` was edited
- **THEN** `check` fails naming the file, and `update` refuses to overwrite it

### Requirement: Install check
`check` SHALL fail when a copied file differs from the lock, a rule file is invalid, or the hook runtime is older than 0.8.0.

#### Scenario: Check with an old runtime
- **WHEN** the lock's hook-runtime entry is 0.2.0 and `check` runs
- **THEN** it exits non-zero naming the required runtime version 0.8.0

### Requirement: Config section and rules folder
`install` and `update` SHALL add an empty `hooked-rules` section to `.agents/harness.json` when it is missing, keep an existing section unchanged, and create `.agents/hooked-rules/` when it is missing. The section SHALL accept only the keys `stops`, as the stop reminder's config defines it, and `rules`, an array of shipped rule names without repeats (Requirement: Shipped rules). Any other key, an invalid `stops` value, a `rules` value that is not an array of strings, a repeated name, or a name the installed tool does not ship SHALL be an error for `install`, `update` and `check`.

#### Scenario: Unknown config key
- **WHEN** `.agents/harness.json` has `"hooked-rules": {"x": 1}` and `install` runs
- **THEN** it exits non-zero naming `x`

#### Scenario: Update keeps the switch
- **WHEN** the section is `{"stops": ["superspec-finalize-pending"]}` and `update` runs
- **THEN** the section is unchanged

#### Scenario: An unknown shipped rule
- **WHEN** the section is `{"rules": ["no-such-rule"]}` and `check` runs
- **THEN** it exits non-zero and names `no-such-rule`

### Requirement: Stop entries
A rule's `stops` entries SHALL each name a known stop predicate that the `hooked-rules` config section switches on. An unknown predicate, or one not switched on, SHALL make that rule an error naming the predicate; for one not switched on, the error SHALL show the config that switches it on. A rule that lists only `stops` SHALL be valid and SHALL be delivered only through the stop reminder.

#### Scenario: Stop not switched on
- **WHEN** a rule has `stops: ["superspec-finalize-pending"]` and the config section is `{}`
- **THEN** that rule is an error naming `"hooked-rules": {"stops": ["superspec-finalize-pending"]}`

#### Scenario: Stop-only rule
- **WHEN** the predicate is switched on and a rule lists only `stops: ["superspec-finalize-pending"]`
- **THEN** the rule loads, appears in the pointer block, and is never delivered at a skill or a command

### Requirement: OpenSpec 2 skill names
A `skills` entry that starts with `opsx:` SHALL make the rule an error saying OpenSpec 2 removed the `/opsx:*` commands. For an `opsx:` name OpenSpec 1.x had, the error SHALL also name the OpenSpec 2 skill to list instead, per the "Upgrade to 2.0" table: `sync` → `openspec-sync-specs`, `propose`, `explore` and `onboard` → `openspec-<x>`, every other → `openspec-<x>-change`.

#### Scenario: Old apply name
- **WHEN** a rule lists `skills: ["openspec-apply-change", "opsx:apply"]`
- **THEN** that rule is an error saying OpenSpec 2 removed `/opsx:*` and to list `openspec-apply-change` instead

#### Scenario: Old sync name
- **WHEN** a rule lists `skills: ["opsx:sync"]`
- **THEN** the error names `openspec-sync-specs`

### Requirement: State locations
The session file and its lock SHALL live in the Git-common session directory, `<git common dir>/agent-harness/hooked-rules/sessions/<host>-<session>/`, found from the event root's checkout (the root itself, or its nearest ancestor with a `.git` link when the root is a subdirectory), so every agent context in every worktree shares them. The per-agent delivery ledgers SHALL stay under each checkout's Git directory.

#### Scenario: Session shared across worktrees
- **WHEN** a subagent applies in a linked worktree and the main context ends its turn in the main checkout
- **THEN** the session file is the one in the Git-common directory, and the turn end is blocked

### Requirement: Gate that requires a proof
At `tool.before` of kind `shell`, a rule with `requires` SHALL apply when some segment of the masked command (see "Command text a rule sees"), split at `;`, `&`, `|` and newlines, matches one of its `gates` and none of its `exempt` patterns. The handler SHALL resolve each named proof through `context.proof(name)`, except the reserved name `head-review` (see "Built-in head-review proof").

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

#### Scenario: Reserved name not asked of the runtime
- **WHEN** a rule requires `head-review` and another installed handler registers a runtime proof named `head-review`
- **THEN** `context.proof("head-review")` is never called and the built-in check decides

### Requirement: Gate that requires a proof: denial
When every proof holds, the rule SHALL NOT deny and nothing SHALL be recorded for it. When any proof fails, the rule SHALL deny with its text, a blank line, and each failure text in `requires` order separated by blank lines, and SHALL be recorded as delivered. Such a rule SHALL deny on every matching call while a proof fails; it SHALL NOT use the deny-once confirmation.

#### Scenario: Proof holds
- **WHEN** a rule gates `^\s*git(?:\s+(?:-[Cc]\s+[^-\s]\S*|--?\w[\w-]*(?:=\S+)?))*\s+push\b` with `requires: ["verify-pass"]` and `verify-pass` holds, and `git push` is about to run
- **THEN** the command is not denied

#### Scenario: Proof fails, then repeats
- **WHEN** `verify-pass` returns `verify-pass: the content changed since the last pass` and `git push` is about to run twice in the same context
- **THEN** both calls are denied with the rule's text followed by that failure text

#### Scenario: Pass after the proof holds again
- **WHEN** a push was denied because the proof failed, the verify command then passes, and `git push` runs again
- **THEN** the command is not denied

### Requirement: Proofs bounded inside the handler deadline
The handler SHALL resolve the proofs of every applying `requires` rule before it takes the ledger lock, in parallel: each distinct runtime proof name once, and `head-review` once per distinct selector and `-R` value of its matching segments. A proof not answered 1500 ms before the handler's deadline SHALL count as failed with the text `<name>: proof timed out`, and a rejected `context.proof` call as failed with its error. The handler's `tool.before` budget SHALL be 20 seconds.

#### Scenario: Slow proof denies
- **WHEN** `verify-pass` takes longer than the handler's deadline minus 1.5 seconds
- **THEN** the command is denied with `verify-pass: proof timed out`, and the result arrives before the handler's deadline

#### Scenario: Requires denial over the text cap
- **WHEN** a `requires` rule has a 4096-byte body and its proof fails with a 6000-byte text
- **THEN** the command is denied with a text of at most 9000 bytes that ends with `…`

#### Scenario: One resolution per name
- **WHEN** two applying rules both require `verify-pass`
- **THEN** `context.proof("verify-pass")` is called once for the event

#### Scenario: One head-review check per PR
- **WHEN** `gh pr ready 12 && gh pr merge 12 --auto && gh pr ready 34` is about to run under a rule requiring `head-review`
- **THEN** the check runs once for PR 12 and once for PR 34

### Requirement: Requires gate fails closed
Once a `requires` rule applies to a command, the handler SHALL arm fail-closed through `context.failClosed(text)` before resolving any proof, with the applying rules' texts and the line `hooked-rules could not check <names>; retry the command`. The handler SHALL decide a `requires` denial from the proofs alone, before the ledger.

#### Scenario: Handler crash after arming
- **WHEN** the rules handler's worker exits after arming at a gated push, before it returns
- **THEN** the runtime denies the command with the armed text and the failure reason

### Requirement: Requires gate fails closed: failures after a failed proof
When a proof failed, a lock that cannot be won, a lock taken over before the write, an expired call, or a state file that cannot be read or written SHALL NOT pass the command: the denial SHALL be returned without being recorded. This SHALL cover the session lock and session file the handler takes before the ledger, as well as every early return of an expired call.

#### Scenario: Lock held elsewhere on a requires gate
- **WHEN** another dispatch holds the context's lock past the wait, `verify-pass` fails, and `git push` is about to run
- **THEN** the command is denied with the rule's text and the failure text, and the state file is unchanged

#### Scenario: Lock taken over before the write
- **WHEN** `verify-pass` fails and the ledger lock is taken over between the handler's read and its write
- **THEN** the command is denied with the rule's text and the failure text

#### Scenario: Throw while recording
- **WHEN** the ledger step throws after a proof failed, for example because the state path is a file
- **THEN** the handler returns the rule's text and the failure text as a denial

#### Scenario: Session lock held on a requires gate
- **WHEN** `session.json` is corrupt, the session lock is held past the wait, `verify-pass` fails, and `git push` is about to run
- **THEN** the command is denied with the rule's text and the failure text, and the session file is unchanged

### Requirement: Requires gate fails closed: failures after the proofs held
When every proof held, a ledger or session failure SHALL NOT deny: the handler SHALL return no result, and a deny-once rule matched by the same command SHALL stay unrecorded.

#### Scenario: Ledger failure after the proofs held
- **WHEN** `verify-pass` holds and the ledger step throws because the state path is a file
- **THEN** the command runs

### Requirement: Paths that open before arming
The hooked-rules skill documentation SHALL list the failures that let a gated command run because the rules handler never armed, and SHALL name CI as the backstop. The list SHALL cover: a runtime crash, a hook killed before it starts, a broken `.agents/harness.json`, an event budget an earlier handler used up, a hooked-rules copy that differs from the lock or loads too slowly, no free worker or a disposed plugin on OpenCode, an unreadable rules folder, an invalid rule file.

#### Scenario: Documented residual paths
- **WHEN** a reader opens the `agent-harness-hooked-rules` skill's `SKILL.md`
- **THEN** a section lists each of these paths and says CI is the backstop

### Requirement: Paths that open before arming: checkouts and timeouts
The list SHALL cover: a `git rev-parse` timeout while resolving the checkout, a command in a linked worktree whose copy has no hook runtime or an older one, a session project runtime older than 0.3.0 delegating to a newer worktree, a settings timeout so low that checkout resolution and loading use the whole budget, a session started before the update whose hook snapshot keeps the old 10-second timeout.

#### Scenario: Checkout and timeout paths listed
- **WHEN** a reader opens the list in the `agent-harness-hooked-rules` skill's `SKILL.md`
- **THEN** it covers a `git rev-parse` timeout while resolving the checkout, a command in a linked worktree whose copy has no hook runtime or an older one, a session project runtime older than 0.3.0 delegating to a newer worktree, a settings timeout so low that checkout resolution and loading use the whole budget and a session started before the update whose hook snapshot keeps the old 10-second timeout

### Requirement: Paths that open before arming: settings, sessions and pushes
The list SHALL cover: a runtime hook registered in user or managed settings with a lower timeout, a state folder the runtime cannot create, an OpenCode session owned by another folder (only that folder's instance gates it), and pushes the gate pattern misses (wrapper options, command substitution, commands inside a quoted argument such as `bash -c`, `eval` or `ssh`, aliases, scripts, pushes by other tools such as `gh`) or checks against the wrong checkout (a push of another worktree).

#### Scenario: Settings, session and push paths listed
- **WHEN** a reader opens the list in the `agent-harness-hooked-rules` skill's `SKILL.md`
- **THEN** it covers a runtime hook registered in user or managed settings with a lower timeout, a state folder the runtime cannot create, an OpenCode session owned by another folder (only that folder's instance gates it) and pushes the gate pattern misses (wrapper options, command substitution, commands inside a quoted argument such as `bash -c`, `eval` or `ssh`, aliases, scripts, pushes by other tools such as `gh`) or checks against the wrong checkout (a push of another worktree)

### Requirement: Shipped patterns at a command position
The `gates` and `commands` patterns of `commit-types.md`, `superspec-reminder.md`, `repo-harness-tools.md` and `repo-release-bump.md` in this repository, of the `superspec-setup` skill's `references/superspec-reminder.md`, and the example rule in the `agent-harness-hooked-rules` skill's `SKILL.md` SHALL match their program only at a command position: the start of the command, or after `;`, `&`, `|`, a newline, `(` or a backtick, optionally past the assignments and leading words `search-first.md`'s gate allows plus `if`, `elif`, `while` and `until`, and a path before the program name. The `git` patterns SHALL allow git's global options before the subcommand. In these patterns and in that of `repo-harness-event-contract.md`, whose anchor includes `(` and a backtick, an assignment value, a prefix word's value (`timeout`, `nice -n`), an option value or a path SHALL be matched only when it holds no unquoted `;`, `&`, `|`, newline, backtick, `(` or `)`, a quoted value spans no newline, and any `$(…)` in it holds none of these and no nested substitution. In `search-first.md`, whose anchor is `;`, `&`, `|` and newline only, such a value SHALL hold no unquoted `;`, `&`, `|` or newline and a quoted value no newline. In all of them the words of the command SHALL be separated by whitespace other than a newline (`[^\S\n]`).

#### Scenario: Commit after `&&` is gated
- **WHEN** `commit-types.md` was not delivered and `pnpm run check && git commit -m "fix: x"` is about to run
- **THEN** the command is denied with that rule's text

#### Scenario: Commit inside `if` is gated
- **WHEN** `commit-types.md` was not delivered and `if git commit -m "fix: x"; then :; fi` is about to run
- **THEN** the command is denied with that rule's text

#### Scenario: Quoted config value before the subcommand
- **WHEN** `commit-types.md` was not delivered and `git -c user.name="A B" commit -m "fix: x"` is about to run
- **THEN** the command is denied with that rule's text

#### Scenario: Long command stays fast
- **WHEN** a shipped pattern is tested against `";a"` repeated 30000 times, `"("` repeated 60000 times, or `git ` followed by `-c a=b `, `-c x=" ` or `-c x=' ` repeated 26 times
- **THEN** the backtrack counter reports no fallback and the shape check reports no repeat (`node-test-suites`, Requirements: Backtrack counter for nested quantifiers, Shape check for separator-crossing prefixes)

#### Scenario: Unquoted mention is not gated
- **WHEN** `commit-types.md` was not delivered and `git log --grep commit` is about to run
- **THEN** the command is not denied

#### Scenario: Global options before the subcommand
- **WHEN** `commit-types.md` was not delivered and `git -C sub commit -m "fix: x"` is about to run
- **THEN** the command is denied with that rule's text

### Requirement: Shipped patterns at a command position: copies and guide
The two reminder copies SHALL stay byte-identical. The `agent-harness-hooked-rules` skill's `SKILL.md` SHALL describe the masking, the command-position prefix for rule authors and the commands masking leaves unseen.

#### Scenario: Reminder copies match
- **WHEN** `.agents/hooked-rules/superspec-reminder.md` and the `superspec-setup` skill's `references/superspec-reminder.md` are compared
- **THEN** they are byte-identical

#### Scenario: Authoring guide
- **WHEN** a reader opens the `agent-harness-hooked-rules` skill's `SKILL.md`
- **THEN** it names what the handler masks, gives the command-position prefix and lists `bash -c`, `eval` and `ssh` arguments as unseen

### Requirement: Function-size rule in this repository
This repository SHALL have a rule file `.agents/hooked-rules/repo-function-size.md` that is delivered at the `openspec-apply-change` skill. Its `pointer` SHALL state the instruction, not only the topic: that functions have lint-enforced complexity and length limits, to write small single-purpose functions, and never to suppress or raise a limit.

#### Scenario: Delivered at apply
- **WHEN** an agent in this repository runs the `openspec-apply-change` skill in a context where the rule was not delivered
- **THEN** the rule's body is delivered, on Claude Code and on OpenCode

#### Scenario: Pointer in AGENTS.md
- **WHEN** `node .agents/harness/hooked-rules/cli.mjs pointers --check` runs
- **THEN** it exits 0, and the `## Hook-delivered rules` block in `AGENTS.md` has a line for `repo-function-size.md` that says to write small single-purpose functions and never to suppress or raise a limit

### Requirement: Function-size rule in this repository: body
Its body SHALL name the linter config for each linted path, tell the agent to write small functions from the start, forbid suppressing a check or raising a limit, say that a file with its own higher limit is legacy code whose limit is lowered when the file is simplified, and say not to split a file only to shorten it. The body SHALL NOT state a numeric limit.

#### Scenario: No number to drift
- **WHEN** the body of `repo-function-size.md` is searched for digits
- **THEN** none is found

### Requirement: Function-size rule template
The `agent-harness-hooked-rules` skill SHALL ship `references/function-size-rule.md`, linked from its `SKILL.md`. The file SHALL give a generic part that is copied unchanged into every repository, and SHALL mark the repo part that a repository fills in. It SHALL NOT state a numeric limit or name a concrete linter.

#### Scenario: Linked from the skill
- **WHEN** the `agent-harness-hooked-rules` skill's `SKILL.md` is searched for `references/function-size-rule.md`
- **THEN** a link to it is found

### Requirement: Function-size rule template: forms
It SHALL give two forms and say how to choose: a hooked-rule form, one rule for the repository delivered at `openspec-apply-change` whose repo part is a table of path and linter config; and a path-scoped form, one rule per module scoped to that module's source files whose repo part is one line naming that module's linter config, for a repository that already delivers path-scoped rules on every host it uses.

#### Scenario: Hooked-rule form is a valid rule
- **WHEN** the hooked-rule form is copied to `.agents/hooked-rules/` with one table row filled in
- **THEN** `node .agents/harness/hooked-rules/cli.mjs check` reports no invalid rule

#### Scenario: Same generic part in both forms
- **WHEN** the three behaviour bullets of the hooked-rule form and of the path-scoped form are compared
- **THEN** they are identical, and they are the bullets of this repository's `repo-function-size.md`

### Requirement: Function-size rule template: before the rule is added
It SHALL say that the limit must already fail the repository's verify command before the rule is added, that both the plain and the plugin-namespaced skill name are listed when the OpenSpec skills come from a plugin, and that the hooked-rule form needs the pointer block regenerated and checked.

#### Scenario: Verify command fails first
- **WHEN** a reader opens `references/function-size-rule.md`
- **THEN** it says that the limit must already fail the repository's verify command before the rule is added

### Requirement: Hooked rules installed in this repository
This repository SHALL enable the shipped rules it uses by name and SHALL keep no copy of them; its own rule `repo-release-bump.md` SHALL hold its version-bump and title-length rules and SHALL have the triggers of `commit-types`. It SHALL have hooked-rules installed with at least one rule delivered at a skill, one after a command, one before a gated command and one at a stop. It SHALL have a generated pointer block in `AGENTS.md`. CI and `scripts/verify.mts` SHALL run `check` and `pointers --check`.

#### Scenario: Gate in this repository
- **WHEN** an agent in this repository runs `git commit` in a context where `commit-types.md` was not delivered
- **THEN** the commit is denied once with the texts of that rule and of `repo-release-bump.md`, on Claude Code and on OpenCode

#### Scenario: Install check
- **WHEN** `node .agents/harness/hooked-rules/cli.mjs check` and `pointers --check` run in this repository
- **THEN** both pass

### Requirement: Push rule in this repository
This repository SHALL enable the shipped rule `push-verified`. It SHALL gate the `git push` subcommand, anchored per command segment, with `requires: ["verify-pass"]`, and SHALL exempt the `--dry-run` and `-n` options as whole words after `push`.

#### Scenario: Push before a passing verify
- **WHEN** an agent in this repository edits a file after the last full verify pass and runs `git push`
- **THEN** the push is denied with the rule's text and the `verify-pass` failure text, on Claude Code and on OpenCode, until a full verify run passes

#### Scenario: Push mentioned but not run
- **WHEN** an agent runs `git commit -m "gate push"` or `git stash push -m x` on a tree that changed since the last pass
- **THEN** the push rule does not apply and its proof is not resolved

#### Scenario: Dry-run flag only after push
- **WHEN** an agent runs `nice -n 10 git push` on a tree that changed since the last pass
- **THEN** the push is denied, because `-n` before `git` is not the dry-run flag

### Requirement: Stop rules in this repository
This repository's `.agents/harness.json` SHALL switch on `superspec-finalize-pending` and `conductor-phase-open`, and SHALL enable the shipped rules `superspec-finalize` and `conductor-run`. The rules at the finalize stop SHALL be `superspec-finalize.md`, which only points to `openspec instructions apply` and, for when every task is ticked and the CLI omits the block, to the top-level `apply:` instruction in `openspec/schemas/superspec/schema.yaml`, and `superspec-reminder.md`, installed by `superspec-setup`. The rule at the conductor stop SHALL be `conductor-run.md`. No rule file SHALL restate a Superspec step.

#### Scenario: Stop in this repository
- **WHEN** an agent in this repository invoked `openspec-apply-change`, ran `openspec status --change <name>`, wrote that change's `apply.md` and ends its turn with no `finalize.md`
- **THEN** the turn end is blocked once with the stop line, then the texts of `superspec-finalize.md` and `superspec-reminder.md` in name order

#### Scenario: Conductor run in this repository
- **WHEN** an agent's checkout of this repository has a run mark with `phase` `implement` and `handoff` `null`, no change needs finalize, and the main agent ends its turn with no background work
- **THEN** the turn end is blocked once with the conductor line, a blank line and the text of `conductor-run.md`

#### Scenario: Hand session in this repository
- **WHEN** an agent in a checkout of this repository with no `<git dir>/agent-harness/conductor-run.json` ends its turn and no change needs finalize
- **THEN** the turn end is not blocked and no run stop record is written

### Requirement: Conductor rule text
`conductor-run.md` SHALL list only `stops: ["conductor-phase-open"]`, with no `skills` or other trigger. Its text SHALL tell the agent to finish the phase by the schema or to record the hand-off in the run mark as `task-run` says, and SHALL restate no Superspec step.

#### Scenario: Stop-only delivery
- **WHEN** an agent in this repository invokes any skill or runs any command
- **THEN** `conductor-run.md` is not delivered; it arrives only in a conductor stop block

### Requirement: Conductor rule text: waiting
The text of `conductor-run.md` SHALL say that on Claude Code a conductor run starts host subagents in the foreground (`Agent` with `run_in_background: false`), so that the turn waits on the call; that ending the turn is the correct way to wait for work whose end the host reports to the thread and that does not block the turn (a subagent still running after its call, a background command on Claude Code); that the stop hook does not hold a turn while host subagents run; that for other waits this stop comes once per phase and the agent ends the turn again; and that the agent MUST NOT poll in a loop. Its front matter SHALL stay as "Conductor rule text" requires.

#### Scenario: Waiting is a correct turn end
- **WHEN** a conductor stop block carries `conductor-run.md`
- **THEN** its text says to start host subagents on Claude Code with `run_in_background: false`, that ending the turn is the correct way to wait for work whose end the host reports to the thread, names a subagent still running after its call and a background command on Claude Code, names no pull request watch, says that the stop hook does not hold a turn while host subagents run, that for other waits this stop comes once per phase and the agent ends the turn again, and that the agent must not poll with `sleep`, `git log` or `gh pr checks`

#### Scenario: Example copy matches
- **WHEN** the `agent-harness-hooked-rules` skill's `SKILL.md` shows the example of the shipped rule `conductor-run`
- **THEN** the example's front matter and text equal `modules/execution/rules/conductor-run.md`

### Requirement: Foreground subagents in a conductor run
At `tool.before`, the hooked-rules handler SHALL deny a call when all of these hold: the host is Claude Code; the call is its in-session subagent tool (`Agent` or `Task`, with no `isolation` of `worktree` or `remote`), whatever the subagent type, search agents such as `Explore` included; the call is made by the main agent, not by a subagent; its input does not have `run_in_background` set to the boolean `false`, a missing field counting as background; the config's `stops` lists `conductor-phase-open`; and the event checkout has a run mark at `<git dir>/agent-harness/conductor-run.json` that is not owned by another session. No rule needs to list the predicate for this check.

#### Scenario: Background subagent in a conductor run
- **WHEN** the main agent of the session that owns the run calls `Agent` without `run_in_background`, with it `true`, or with the string `"false"`
- **THEN** the call is denied with the deny text and no child entry is recorded

#### Scenario: Any hand-off
- **WHEN** the run mark's `handoff` is `plan-reported`, `waiting` or `pr-armed` and the owner calls `Agent` in the background
- **THEN** the call is denied

#### Scenario: Retry in the foreground
- **WHEN** the same agent then makes the same call with `run_in_background: false`
- **THEN** the foreground check returns no deny and the existing handling (the writable-child guard, the command gates) decides the call; another open writer can still deny it

#### Scenario: Search agent
- **WHEN** the owner's main agent calls `Agent` with `subagent_type` `Explore` in the background while a writer entry is open
- **THEN** the call is denied; for its foreground retry the foreground check returns no deny and the existing handling (the writable-child guard, the command gates) decides the call, which allows a search and records nothing

#### Scenario: Not a conductor run
- **WHEN** the checkout has no run mark, or the config's `stops` does not list `conductor-phase-open`
- **THEN** for a background `Agent` call the foreground check returns no deny and the existing handling (the writable-child guard, the command gates) decides the call

#### Scenario: Other callers and hosts
- **WHEN** a subagent calls `Agent` in the background, a call has `isolation` `worktree`, the call is `SendMessage`, or the host is OpenCode
- **THEN** the foreground check returns no deny and the existing handling (the writable-child guard, the command gates) decides the call; for example a `SendMessage` that revives a known writer while a review is open is still denied by the guard

### Requirement: Foreground subagents in a conductor run: ownership
A run SHALL be owned by another session when its owner record (`<git dir>/agent-harness/conductor-run.owner.json`) matches the current mark (launch key, phase and file identity) and names another host or session id; then the foreground check returns no deny. A missing, unreadable or invalid owner record, or one for another mark identity, SHALL be no owner, as for the conductor stop: the call is checked as the run's own. So while no owner record matches the mark, every main agent in the checkout is denied a background subagent call, a `claude -p` reviewer session included; its foreground retry passes this check, so the deny costs one retry. Two gaps are accepted: another session's main-context shell call can complete first after a mark write and claim the run (`task-run` writes each mark in its own foreground shell call while no reviewer runs, which makes this rare); and a task thread resumed under a new session id keeps the old session's matching record. The claim is best effort (it is not locked, so concurrent claims can race), so in these cases the task thread gets no deny until no valid owner record matching the current mark names another session (a mark rewrite gives a new identity; a stale, invalid or unreadable record left on disk does not stop the deny); the texts still ask it for the foreground.

#### Scenario: Run owned by another session
- **WHEN** a `claude -p` reviewer session in the run's worktree calls `Agent` in the background while the owner record names the task thread's session for the current mark
- **THEN** the foreground check returns no deny and the existing handling (the writable-child guard, the command gates) decides the call

#### Scenario: Owned elsewhere after a hand-off
- **WHEN** the mark's `handoff` is `pr-armed` and a valid owner record matching the mark names another session
- **THEN** the foreground check returns no deny for that session's background call (unlike the turn-end stop, ownership is checked whatever the hand-off)

#### Scenario: Owner record names this session
- **WHEN** the owner record matches the mark and names this session
- **THEN** a background call is denied

#### Scenario: Ownership unknown
- **WHEN** the owner record is missing, not valid JSON, or holds an older mark identity
- **THEN** a background call from any session's main agent in the checkout is denied

### Requirement: Foreground subagents in a conductor run: order and failure
Before it returns this deny, the handler SHALL make the writable-child guard's existing best-effort update for the event's `finishedIds` (closing those entries) and `waitingIds` (marking those entries waiting). An update that cannot read or lock the session file is skipped silently, as today, and the deny is still returned. A denied call SHALL record no child start. On any failure reading the run mark (an unreadable path, a damaged file, an invalid mark) the foreground check SHALL return no deny; the existing handling still decides the call.

#### Scenario: Deny with a completion notice
- **WHEN** the root has an open writer entry `a1`, and a background `Agent` call carrying `finishedIds: ["a1"]` is denied
- **THEN** the deny is returned and no entry is recorded; when the best-effort update succeeds, entry `a1` is closed and the foreground retry is not denied as a second writer unless another entry blocks it (a synthetic handler event: Claude Code carries these ids on root prompts, not on `PreToolUse`)

#### Scenario: Session update fails
- **WHEN** a background `Agent` call carrying `finishedIds` is denied and the session update fails with an error that settles before the hook's deadline (the file cannot be read, locked or written)
- **THEN** the deny is still returned and the session state is unchanged

#### Scenario: Damaged mark
- **WHEN** the run mark is not valid JSON
- **THEN** for a background `Agent` call the foreground check returns no deny and the existing handling (the writable-child guard, the command gates) decides the call

### Requirement: Foreground subagents in a conductor run: deny text
The deny text SHALL be exactly: `hooked-rules: a conductor run starts subagents in the foreground so the owner sees their work in T3. Make the same call again with run_in_background: false.`

#### Scenario: Deny text
- **WHEN** a background `Agent` call is denied in a conductor run
- **THEN** the deny text is the text above

### Requirement: Built-in head-review proof
The handler SHALL resolve `head-review` itself, by the check of the `head-review-coverage` capability, with the PR each matching segment names. Its processes SHALL be started through the supervisor's `context.spawn`, or a runner given to the handler factory, never by the worker itself. Without either, `head-review` SHALL fail with `head-review: no process runner in this host`.

#### Scenario: No runner
- **WHEN** a rule requires `head-review`, the context has no `spawn` and the factory was given no runner
- **THEN** the command is denied with the rule's text and `head-review: no process runner in this host`

#### Scenario: Injected runner in tests
- **WHEN** the handler is created with a fake runner that answers `gh pr view` and the `git` calls of a covered PR
- **THEN** `gh pr ready` is not denied and no real process is started

### Requirement: Built-in head-review proof: result
For each checked PR a pass or a notice SHALL hold the proof; the failures of all checked PRs SHALL join, in segment order and separated by blank lines, into the one failure text of `head-review`, which the denial then shows as for any proof. The fail-closed text armed before the check SHALL name `head-review`.

#### Scenario: Two PRs, one failing
- **WHEN** `gh pr ready 12 && gh pr ready 34` runs, PR 12 is covered and PR 34 is not
- **THEN** the command is denied with the rule's text and PR 34's failure text only

#### Scenario: Not a Superspec PR
- **WHEN** `gh pr merge 7 --squash` runs and PR 7 changes no path under `openspec/changes/`
- **THEN** the command is not denied

### Requirement: Head-review selector from the segment
The handler SHALL read the PR from the unmasked text of the matched call: the words after the gate's match, read by the option table below, stopping at a word that is or holds `)` or a backtick (cut before it) and at a redirection after the selector; a redirection before the selector fails closed. With no selector it SHALL check the current branch's PR in the hook's checkout.

#### Scenario: Option with a value before the selector
- **WHEN** `gh pr merge --subject fix 12 --squash` is about to run
- **THEN** PR 12 is checked, not a PR or branch named `fix`

#### Scenario: Command substitution
- **WHEN** `x=$(gh pr merge 5 --auto)` is about to run
- **THEN** PR 5 is checked

#### Scenario: Repository flag after pr
- **WHEN** `/usr/bin/gh pr -R a/b ready 5` is about to run in a checkout whose `origin` is `a/b`
- **THEN** PR 5 of `a/b` is checked

#### Scenario: No selector
- **WHEN** `gh pr ready` is about to run on a branch with an open PR
- **THEN** that branch's PR is checked

### Requirement: Head-review selector from the segment: options
The selector reading SHALL treat `-R` and `--repo` (both subcommands) and `merge`'s `-t`, `--subject`, `-b`, `--body`, `-F`, `--body-file`, `-A`, `--author-email` and `--match-head-commit` as taking a value; `ready`'s `--undo`, `merge`'s `--auto`, `--admin`, `-d`, `--delete-branch`, `--disable-auto`, `-m`, `--merge`, `-r`, `--rebase`, `-s`, `--squash`, and `-h`, `--help` as taking none. `--opt=value` SHALL be one word; after `--` every word SHALL be an argument.

#### Scenario: Help word as a value
- **WHEN** `gh pr merge 5 --auto --subject --help` is about to run
- **THEN** PR 5 is checked

### Requirement: Head-review selector from the segment: unreadable
An unknown option, a missing value, a second argument, or a selector or `-R` value holding `$`, `(`, `)`, a backtick, `*`, `?` or `[` SHALL fail with `cannot tell which PR <segment> names`.

#### Scenario: Selector from a variable
- **WHEN** `gh pr ready "$N"` is about to run
- **THEN** the command is denied with `cannot tell which PR` and the segment

### Requirement: Head-review selector from the segment: edge cases
The reader SHALL fail closed when the matched segment ends in an unescaped `\` (`the command continues on the next line; write gh pr ready/merge on one line`), when a second gated call follows in the same segment, on an unterminated quote, `$(` or backtick, and on a `GH_REPO=` or `GH_HOST=` assignment before `gh`. It SHALL stop at a masked `#` comment, read `$(…)` and backtick groups as one word, and read attached short options (`-Ra/b`, `-tfoo`, `-sd`).

#### Scenario: Continued line
- **WHEN** `gh pr merge 5 --auto \` followed by a newline and `--squash` is about to run
- **THEN** the command is denied with `the command continues on the next line`

#### Scenario: Comment after the selector
- **WHEN** `gh pr ready 5 # mark ready` is about to run
- **THEN** PR 5 is checked

#### Scenario: Substitution as an option value
- **WHEN** `gh pr merge 5 --auto --match-head-commit $(git rev-parse HEAD)` is about to run
- **THEN** PR 5 is checked

#### Scenario: Repository from the environment
- **WHEN** `GH_REPO=x/y gh pr merge 5 --auto` is about to run
- **THEN** the command is denied with `cannot tell which repository`

### Requirement: Head-review rule in this repository
This repository SHALL enable the shipped rule `head-review-ready`, with `requires: ["head-review"]` and one gate: `gh` at a command position (the prefix of `commit-types.md`, which also starts a command after `(` and a backtick), then any `-R`/`--repo` value, then `pr`, then any `-R`/`--repo` value, then `ready` or `merge` as a whole word. A value counts only under the value rule of Requirement: Shipped patterns at a command position: a `-R` value that is a backtick substitution, or a `$(…)` holding a separator or a nested substitution, is not matched, and such a command runs without the head-review check (owner's choice, so that the gate stays linear). It SHALL exempt `--undo` after `ready` and `--disable-auto` after `merge`, as whole words.

#### Scenario: Rule body
- **WHEN** a reader opens `modules/execution/rules/head-review-ready.md`
- **THEN** its body names the check, the recovery and that the owner may run the command by hand

#### Scenario: Repository flag before pr
- **WHEN** `gh -R a/b pr merge 5 --auto` is about to run
- **THEN** the rule applies

#### Scenario: Ready on an uncovered head
- **WHEN** an agent in this repository runs `gh pr ready 5` and PR 5's newest commit after its `Head review:` line changes `modules/`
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

### Requirement: Shipped rules
The built and installed `hooked-rules` tool SHALL hold shipped rules as `rules/<name>.md` in its own folder, in the rule file format. A shipped rule SHALL be read only when the `rules` array of the `hooked-rules` settings names it, and it SHALL then behave as a repository rule file `<name>.md` with the same bytes would. When `.agents/hooked-rules/<name>.md` exists, it SHALL be used and the shipped rule of that name SHALL NOT be read. With no `rules` key, no shipped rule SHALL be read, so a repository onboarded before this change behaves as before. An enabled shipped rule that is invalid SHALL be reported as an invalid rule file is, with its installed path; that includes a shipped rule whose `stops` names a predicate the settings do not switch on. The settings name a shipped rule without `.md`; the rule's name everywhere else is its file name. The handler SHALL read the `rules` key at every event and in the session-start report, as it reads `stops`, and `install`, `update`, `check` and `pointers` SHALL read the same merged set.

#### Scenario: Enabled by name
- **WHEN** the settings are `{"rules": ["push-verified"]}`, `.agents/hooked-rules/` is empty, and an agent runs `git push` with no passing verify
- **THEN** the push is denied with the text of the shipped `push-verified` rule

#### Scenario: Not enabled
- **WHEN** the settings have no `rules` key and `.agents/hooked-rules/` is empty
- **THEN** no rule is delivered and no command is denied

#### Scenario: A repository file with the same name
- **WHEN** the settings enable `commit-types` and `.agents/hooked-rules/commit-types.md` exists
- **THEN** the repository file's text is delivered and the shipped text is not

#### Scenario: A shipped rule needs a stop predicate
- **WHEN** the settings are `{"rules": ["conductor-run"]}` with no `stops` key and `check` runs
- **THEN** it exits non-zero, names `.agents/harness/hooked-rules/rules/conductor-run.md` and shows the `stops` setting that switches `conductor-phase-open` on

#### Scenario: Enabled with its predicate
- **WHEN** the settings are `{"stops": ["conductor-phase-open"], "rules": ["conductor-run"]}` and `check` runs
- **THEN** it passes

#### Scenario: Invalid settings at a session start
- **WHEN** the settings are `{"rules": ["no-such-rule"]}` and a session starts
- **THEN** the session-start report names the `.agents/harness.json` error

#### Scenario: The lock covers shipped rules
- **WHEN** `.agents/harness/hooked-rules/rules/commit-types.md` is edited and `check` runs
- **THEN** it fails and names the file

### Requirement: The shipped rule set
The tool SHALL ship these rules, each written in the named module's `rules/` folder: `commit-types` (`commits`), `push-verified`, `search-first` and `harness-read-only` (`hooked-rules`), `superspec-finalize` (`superspec-guards`), `conductor-run` and `head-review-ready` (`execution`). This repository SHALL enable all of them. A test SHALL parse every shipped rule with the tool's own rule reader and fail on an invalid one.

#### Scenario: The set is in the built tool
- **WHEN** the build runs
- **THEN** `dist/skills/harness-setup/assets/hooked-rules/rules/` holds exactly `commit-types.md`, `conductor-run.md`, `harness-read-only.md`, `head-review-ready.md`, `push-verified.md`, `search-first.md` and `superspec-finalize.md`

#### Scenario: Read-only rule at setup
- **WHEN** an agent loads the skill `harness-setup` in a repository that enables `harness-read-only`
- **THEN** the rule is delivered

#### Scenario: A rule without this repository's policy
- **WHEN** `modules/commits/rules/commit-types.md` is read
- **THEN** its body names neither a version bump nor a title length

#### Scenario: One text per shipped rule
- **WHEN** `.agents/hooked-rules/` is compared with the shipped rule names
- **THEN** it holds no `<name>.md` or `repo-<name>.md` for any of them

#### Scenario: An invalid shipped rule
- **WHEN** a file under a module's `rules/` folder has an unknown frontmatter key
- **THEN** the test that parses the shipped rules fails and names the file

#### Scenario: All enabled here
- **WHEN** the `rules` array in this repository's `.agents/harness.json` is compared with the shipped rule names
- **THEN** it holds every one of them

### Requirement: Protected paths in a rule file
`protects` SHALL hold paths relative to the repository root, written with forward slashes. A path SHALL cover the file or folder it names and everything below it, with or without a trailing `/`. A path that is empty, is absolute, has an empty, `.` or `..` segment, or holds a `\` or a `*` SHALL be an error of that rule naming `protects`. `protects` SHALL be enough on its own for a rule to be valid.

#### Scenario: Only protected paths
- **WHEN** a rule has `protects: ["dist/"]` and no other list
- **THEN** the rule parses

#### Scenario: Pattern instead of a path
- **WHEN** a rule has `protects: ["dist/**"]`
- **THEN** that rule is an error naming `protects`

#### Scenario: Path outside the repository
- **WHEN** a rule has `protects: ["../other"]` or `protects: ["/etc"]`
- **THEN** that rule is an error naming `protects`

### Requirement: Denial of an edit of a protected path
At `tool.before` of kind `edit`, the handler SHALL deny the call when one of the event's `files` is covered by a rule's `protects`. It SHALL deny every such call, whether or not the rule was delivered before, and SHALL read and write no ledger or session record for the denial. A call that touches no protected path SHALL NOT be denied by `protects`.

#### Scenario: Edit below a protected folder
- **WHEN** a rule has `protects: [".agents/harness/"]` and an edit call names `.agents/harness/lock.json`
- **THEN** the call is denied with the rule's text

#### Scenario: Retry
- **WHEN** the same call is made again in the same context
- **THEN** it is denied again

#### Scenario: Rule already delivered
- **WHEN** the rule also lists a skill that was invoked earlier in this context
- **THEN** the edit is still denied

#### Scenario: Neighbor with the same beginning
- **WHEN** the edit call names `.agents/harness.json` or `.agents/harness-notes/a.md`
- **THEN** it is not denied

#### Scenario: One protected file among several
- **WHEN** an OpenCode `patch` call updates `src/a.ts` and deletes `.agents/harness/lock.json`
- **THEN** the whole call is denied

### Requirement: Denial text of a protected path
The denial SHALL hold, for each rule that protects a touched path and in rule-name order, the rule's text, a blank line and a line that says the edit was not made and names the protected files it touches. The line SHALL name at most five files and give the number of the others. The denial SHALL be at most 9000 UTF-8 bytes; a longer one SHALL be truncated and end with `…`, never dropped. The rule of "Joined and capped texts" that leaves out a rule that does not fit SHALL NOT apply to this denial.

#### Scenario: File named
- **WHEN** an edit of `.agents/harness/lock.json` is denied
- **THEN** the denial names `.agents/harness/lock.json` after the rule's text

#### Scenario: Many files
- **WHEN** a patch touches seven files below a protected folder
- **THEN** the denial names five of them and says `and 2 more`

### Requirement: Writes a protected path does not stop
`protects` SHALL NOT deny a shell call, so a tool's `install` and `update` and a pin script can change a protected path. The `agent-harness-hooked-rules` skill SHALL list what the gate does not see: shell writes, tools of kind `other` such as MCP tools, a path that reaches the file through a symlink or in another letter case, a file of another checkout, and an OpenCode `patch` under a hook runtime older than 0.11.0. It SHALL say that the tools' `check` finds a changed copy afterwards.

#### Scenario: Shell write
- **WHEN** a rule protects `.agents/harness/` and `sed -i s/a/b/ .agents/harness/lock.json` is about to run
- **THEN** `protects` does not deny it

#### Scenario: Open paths documented
- **WHEN** a reader opens the skill's `SKILL.md`
- **THEN** a section on protected paths lists each of these cases

### Requirement: What a shipped rule needs
A shipped rule is a preset a repository opts into by name, and the skill SHALL state what each one needs: `commit-types` the `commits` tool, `push-verified` the verify gate, `search-first` a `repo-search` command, `superspec-finalize` Superspec and the stop predicate `superspec-finalize-pending`, `conductor-run` the project conductor and the stop predicate `conductor-phase-open`, `head-review-ready` the `head-review` proof.

#### Scenario: Needs documented
- **WHEN** a reader opens the skill's shipped-rules reference
- **THEN** it lists each shipped rule with what it needs

### Requirement: Body of the commit-types rule
`commit-types` SHALL have a body that gives the Conventional Commits form and the types the `commits` tool allows by default, without this repository's release rules or title length.

#### Scenario: Default types
- **WHEN** the rule's body is read
- **THEN** it names the Conventional Commits form and the default types, and neither a version bump nor a title length

### Requirement: The harness-read-only rule
`harness-read-only` SHALL protect `.agents/harness/` and be delivered at the skills `agent-harness-hook-runtime`, `agent-harness-verify-gate`, `agent-harness-hooked-rules`, `agent-harness-instruction-files`, `agent-harness-commits` and `harness-setup`. Its text SHALL say that the folder is an installed release of the tools, that it is never edited by hand, and that it changes only through a tool's `install` or `update` or the repository's own script that pins a release.

#### Scenario: Edit of the installed tools
- **WHEN** a repository enables `harness-read-only` and an agent's edit call names `.agents/harness/lock.json`
- **THEN** the call is denied with the rule's text

#### Scenario: Update of the installed tools
- **WHEN** the same repository's agent runs `node <skill>/assets/hooked-rules/cli.mjs update --repo .` in a shell call
- **THEN** the rule does not deny it
