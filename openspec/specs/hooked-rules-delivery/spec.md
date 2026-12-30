# hooked-rules-delivery Specification

## Purpose

Rules written as files under `.agents/hooked-rules/` are delivered to the agent at the
moments they name (a skill, a successful command) and once as a denial before a gated
command, with a per-context ledger so each rule is shown once per context and again after
an edit or a compaction. The rule engine delivers them, installs itself, checks its copy and rule files,
and maintains the pointer block in the repository's `AGENTS.md`.

## Requirements

### Requirement: Rule files
The handler of the tool `rule-engine` SHALL read every `*.md` entry of `.agents/hooked-rules/` as one rule, and every shipped rule the settings enable (Requirement: Shipped rules), all in file-name order. A rule file SHALL be a regular file (not a symlink) of at most 65,536 bytes of valid UTF-8, optionally with a BOM and CRLF or CR line endings. A missing `.agents/hooked-rules/` folder SHALL mean no repository rules; enabled shipped rules are still read. A rule's identity SHALL be its file name, `.md` included, and the sha256 of its raw bytes, for a shipped rule as for a repository rule.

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
`node .agents/harness/rule-engine/cli.mjs pointers` SHALL write into the root `AGENTS.md` a block between `<!-- hooked-rules:begin -->` and `<!-- hooked-rules:end -->`, with one line `- <pointer> — <path>` per rule in name order, `<path>` being `.agents/hooked-rules/<file>` for a repository rule and `.agents/harness/<tool>/rules/<file>` for an enabled shipped rule, `<tool>` being the plug-in that ships it, right under the heading `## Hook-delivered rules`. A missing block SHALL be appended; an existing one replaced in place, keeping line endings, also one the `hooked-rules` tool wrote before the engine existed. Duplicate or unpaired markers, or an invalid rule, SHALL make it fail and write nothing.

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
- **THEN** the block has the line `- <pointer> — .agents/harness/commits/rules/commit-types.md`

### Requirement: Pointer check
`pointers --check` SHALL exit non-zero, printing the fix command `node .agents/harness/rule-engine/cli.mjs pointers`, when the block is missing, differs from the rules, is not right under its heading, or any rule file is invalid.

#### Scenario: Stale block
- **WHEN** a rule's `pointer` changes after the block was written
- **THEN** `pointers --check` fails and names the fix command

#### Scenario: Heading separated by a blank line
- **WHEN** a blank line sits between `## Hook-delivered rules` and the begin marker
- **THEN** `pointers --check` fails

### Requirement: Install, update and check
The tool `rule-engine` SHALL provide `install`, `update` and `check`, as the verify gate does. `install` and `update` SHALL refuse, changing nothing, when Node is older than 24, the target is not a git work tree, or the hook runtime is not installed at version 0.8.0 or newer. Otherwise they SHALL copy the tool to `.agents/harness/rule-engine/`, record it in the lock, and leave host config files unchanged.

#### Scenario: Old runtime
- **WHEN** `install` runs in a repo whose lock has hook-runtime 0.2.0
- **THEN** it exits non-zero, names the required runtime version 0.8.0, and changes nothing

#### Scenario: Fresh install
- **WHEN** `install` runs in a repo with hook-runtime 0.8.0
- **THEN** `.agents/harness/rule-engine/` and its lock entry exist, `.agents/harness.json` has `"rule-engine": {}`, and `.claude/settings.json` and `opencode.json` are unchanged

#### Scenario: Edited copy
- **WHEN** a file under `.agents/harness/rule-engine/` was edited
- **THEN** `check` fails naming the file, and `update` refuses to overwrite it

### Requirement: Install check
`check` SHALL fail when a copied file differs from the lock, a rule file is invalid, the hook runtime is older than 0.8.0, a plug-in could not be loaded (`rule-plugin-contract`, "Finding plug-ins"), or the settings name a rule or a stop that no loaded plug-in ships or offers. It SHALL name each reason.

#### Scenario: Check with an old runtime
- **WHEN** the lock's hook-runtime entry is 0.2.0 and `check` runs
- **THEN** it exits non-zero naming the required runtime version 0.8.0

#### Scenario: A plug-in was edited
- **WHEN** a file of an installed plug-in differs from the lock and the engine's `check` runs
- **THEN** it exits non-zero and names the plug-in

### Requirement: Config section and rules folder
The settings section SHALL be `rule-engine` in `.agents/harness.json`. `install` and `update` SHALL add an empty section when it is missing, keep an existing section unchanged, and create `.agents/hooked-rules/` when it is missing. The section SHALL accept only the keys `stops`, a list of stop names, and `rules`, a list of shipped rule names. Any other key, a value that is not a list of strings, or a repeated name SHALL be an error for `install`, `update` and `check`, and SHALL switch nothing on at run time. A name that no loaded plug-in ships or offers SHALL be an issue for `check` and for the session-start report only: `install` and `update` SHALL accept it, because plug-ins are installed after the engine, and the other names SHALL stay switched on. The engine SHALL NOT read a `hooked-rules` section.

#### Scenario: Unknown config key
- **WHEN** `.agents/harness.json` has `"rule-engine": {"x": 1}` and `install` runs
- **THEN** it exits non-zero naming `x`

#### Scenario: Update keeps the switch
- **WHEN** the section is `{"stops": ["superspec-finalize-pending"]}` and `update` runs
- **THEN** the section is unchanged

#### Scenario: An unknown shipped rule
- **WHEN** the section is `{"rules": ["no-such-rule", "push-verified"]}`, `hooked-rules` is installed, and `check` runs
- **THEN** it exits non-zero and names `no-such-rule`, and `push-verified` still gates a push

#### Scenario: Settings written before the plug-in is installed
- **WHEN** the section is `{"rules": ["push-verified"]}` and the engine's `install` runs in a repository without `hooked-rules`
- **THEN** it installs the engine

### Requirement: Stop entries
A rule's `stops` entries SHALL each name a stop that the `rule-engine` settings section switches on. An entry that is not switched on SHALL make that rule an error naming the stop and showing the config that switches it on. An entry that is switched on but that no loaded plug-in offers SHALL be an issue that names the rule and the stop: only that entry is dropped, the rule's skills, commands and gates keep working, and `check` fails. A rule that lists only `stops` SHALL be valid and SHALL be delivered only through a stop's block.

#### Scenario: Stop not switched on
- **WHEN** a rule has `stops: ["superspec-finalize-pending"]` and the config section is `{}`
- **THEN** that rule is an error naming `"rule-engine": {"stops": ["superspec-finalize-pending"]}`

#### Scenario: Stop-only rule
- **WHEN** the stop is switched on, a plug-in offers it, and a rule lists only `stops: ["superspec-finalize-pending"]`
- **THEN** the rule loads, appears in the pointer block, and is never delivered at a skill or a command

#### Scenario: Stop nobody offers
- **WHEN** `superspec-finalize-pending` is switched on, `superspec-guards` is not installed, and a repository rule lists that stop and a gate for `gh pr create`
- **THEN** the gate still denies, the session-start report and `check` name the rule and the stop, and no turn end is blocked for it

### Requirement: OpenSpec 2 skill names
A `skills` entry that starts with `opsx:` SHALL make the rule an error saying OpenSpec 2 removed the `/opsx:*` commands. For an `opsx:` name OpenSpec 1.x had, the error SHALL also name the OpenSpec 2 skill to list instead, per the "Upgrade to 2.0" table: `sync` → `openspec-sync-specs`, `propose`, `explore` and `onboard` → `openspec-<x>`, every other → `openspec-<x>-change`.

#### Scenario: Old apply name
- **WHEN** a rule lists `skills: ["openspec-apply-change", "opsx:apply"]`
- **THEN** that rule is an error saying OpenSpec 2 removed `/opsx:*` and to list `openspec-apply-change` instead

#### Scenario: Old sync name
- **WHEN** a rule lists `skills: ["opsx:sync"]`
- **THEN** the error names `openspec-sync-specs`

### Requirement: State locations
The session file and its lock SHALL live in the Git-common session directory, `<git common dir>/agent-harness/rule-engine/sessions/<host>-<session>/`, found from the event root's checkout (the root itself, or its nearest ancestor with a `.git` link when the root is a subdirectory), so every agent context in every worktree shares them. The per-agent delivery ledgers SHALL stay under each checkout's Git directory. Nothing SHALL be read from the `hooked-rules` state folders of an earlier version.

#### Scenario: Session shared across worktrees
- **WHEN** a subagent applies in a linked worktree and the main context ends its turn in the main checkout
- **THEN** the session file is the one in the Git-common directory, and the turn end is blocked

### Requirement: Gate that requires a proof
At `tool.before` of kind `shell`, a rule with `requires` SHALL apply when some segment of the masked command (see "Command text a rule sees"), split at `;`, `&`, `|` and newlines, matches one of its `gates` and none of its `exempt` patterns. The handler SHALL resolve each named proof through the plug-in that offers it, else through `context.proof(name)`. A name a plug-in offers SHALL never be asked of the runtime, and a proof name SHALL never make a rule invalid.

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
- **WHEN** a rule requires `head-review`, `conductor-guards` offers it, and another installed handler registers a runtime proof of that name
- **THEN** `context.proof("head-review")` is never called and the plug-in's check decides

#### Scenario: A proof whose plug-in is missing
- **WHEN** a repository rule requires `head-review` and `conductor-guards` is not installed
- **THEN** the command is denied with the rule's text and `proof head-review is not registered`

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
The handler SHALL resolve the proofs of every applying `requires` rule before it takes the ledger lock, in parallel: each distinct proof name once per event, a plug-in's proof with the gated segments of every rule that requires it. A proof not answered 1500 ms before the handler's deadline SHALL count as failed with the text `<name>: proof timed out`, or the text the plug-in gives for its own proof, and a rejected `context.proof` call as failed with its error. The handler's `tool.before` budget SHALL be 20 seconds.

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
- **WHEN** `gh pr ready 12 && gh pr merge 12 --auto && gh pr ready 34` is about to run under a rule requiring `head-review`, which `conductor-guards` offers
- **THEN** the proof is called once with the three segments, and the plug-in checks PR 12 once and PR 34 once

#### Scenario: One call for a plug-in's proof
- **WHEN** two applying rules require the same proof of a plug-in and each matches another segment of the command
- **THEN** the proof is called once with both segments

### Requirement: Requires gate fails closed
Once a `requires` rule applies to a command, the handler SHALL arm fail-closed through `context.failClosed(text)` before resolving any proof, with the applying rules' texts and the line `rule-engine could not check <names>; retry the command`. The handler SHALL decide a `requires` denial from the proofs alone, before the ledger.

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
The documentation in the `agent-harness-rule-engine` skill SHALL list the failures that let a gated command run because the rules handler never armed, and SHALL name CI as the backstop. The list SHALL cover: a runtime crash, a hook killed before it starts, a broken `.agents/harness.json`, an event budget an earlier handler used up, an engine copy that differs from the lock or loads too slowly, a plug-in that is missing, differs from the lock or cannot be loaded (its own rules, guards and stops are off), no free worker or a disposed plugin on OpenCode, an unreadable rules folder, an invalid rule file.

#### Scenario: Documented residual paths
- **WHEN** a reader opens the `agent-harness-rule-engine` skill's `SKILL.md`
- **THEN** a section lists each of these paths and says CI is the backstop

### Requirement: Paths that open before arming: checkouts and timeouts
The list SHALL cover: a `git rev-parse` timeout while resolving the checkout, a command in a linked worktree whose copy has no hook runtime or an older one, a session project runtime older than 0.3.0 delegating to a newer worktree, a settings timeout so low that checkout resolution and loading use the whole budget, a session started before the update whose hook snapshot keeps the old 10-second timeout.

#### Scenario: Checkout and timeout paths listed
- **WHEN** a reader opens the list in the `agent-harness-rule-engine` skill's `SKILL.md`
- **THEN** it covers a `git rev-parse` timeout while resolving the checkout, a command in a linked worktree whose copy has no hook runtime or an older one, a session project runtime older than 0.3.0 delegating to a newer worktree, a settings timeout so low that checkout resolution and loading use the whole budget and a session started before the update whose hook snapshot keeps the old 10-second timeout

### Requirement: Paths that open before arming: settings, sessions and pushes
The list SHALL cover: a runtime hook registered in user or managed settings with a lower timeout, a state folder the runtime cannot create, an OpenCode session owned by another folder (only that folder's instance gates it), and pushes the gate pattern misses (wrapper options, command substitution, commands inside a quoted argument such as `bash -c`, `eval` or `ssh`, aliases, scripts, pushes by other tools such as `gh`) or checks against the wrong checkout (a push of another worktree).

#### Scenario: Settings, session and push paths listed
- **WHEN** a reader opens the list in the `agent-harness-rule-engine` skill's `SKILL.md`
- **THEN** it covers a runtime hook registered in user or managed settings with a lower timeout, a state folder the runtime cannot create, an OpenCode session owned by another folder (only that folder's instance gates it) and pushes the gate pattern misses (wrapper options, command substitution, commands inside a quoted argument such as `bash -c`, `eval` or `ssh`, aliases, scripts, pushes by other tools such as `gh`) or checks against the wrong checkout (a push of another worktree)

### Requirement: Shipped patterns at a command position
The `gates` and `commands` patterns of `commit-types.md`, `superspec-reminder.md`, `repo-harness-tools.md` and `repo-release-bump.md` in this repository, of the `superspec-setup` skill's `references/superspec-reminder.md`, and the example rule in the `agent-harness-rule-engine` skill's `SKILL.md` SHALL match their program only at a command position: the start of the command, or after `;`, `&`, `|`, a newline, `(` or a backtick, optionally past the assignments and leading words `search-first.md`'s gate allows plus `if`, `elif`, `while` and `until`, and a path before the program name. The `git` patterns SHALL allow git's global options before the subcommand. In these patterns and in that of `repo-harness-event-contract.md`, whose anchor includes `(` and a backtick, an assignment value, a prefix word's value (`timeout`, `nice -n`), an option value or a path SHALL be matched only when it holds no unquoted `;`, `&`, `|`, newline, backtick, `(` or `)`, a quoted value spans no newline, and any `$(…)` in it holds none of these and no nested substitution. In `search-first.md`, whose anchor is `;`, `&`, `|` and newline only, such a value SHALL hold no unquoted `;`, `&`, `|` or newline and a quoted value no newline. In all of them the words of the command SHALL be separated by whitespace other than a newline (`[^\S\n]`).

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
The two reminder copies SHALL stay byte-identical. The `agent-harness-rule-engine` skill's `SKILL.md` SHALL describe the masking, the command-position prefix for rule authors and the commands masking leaves unseen.

#### Scenario: Reminder copies match
- **WHEN** `.agents/hooked-rules/superspec-reminder.md` and the `superspec-setup` skill's `references/superspec-reminder.md` are compared
- **THEN** they are byte-identical

#### Scenario: Authoring guide
- **WHEN** a reader opens the `agent-harness-rule-engine` skill's `SKILL.md`
- **THEN** it names what the handler masks, gives the command-position prefix and lists `bash -c`, `eval` and `ssh` arguments as unseen

### Requirement: Function-size rule in this repository
This repository SHALL have a rule file `.agents/hooked-rules/repo-function-size.md` that is delivered at the `openspec-apply-change` skill. Its `pointer` SHALL state the instruction, not only the topic: that functions have lint-enforced complexity and length limits, to write small single-purpose functions, and never to suppress or raise a limit.

#### Scenario: Delivered at apply
- **WHEN** an agent in this repository runs the `openspec-apply-change` skill in a context where the rule was not delivered
- **THEN** the rule's body is delivered, on Claude Code and on OpenCode

#### Scenario: Pointer in AGENTS.md
- **WHEN** `pointers --check` of the installed tool that delivers rules runs
- **THEN** it exits 0, and the `## Hook-delivered rules` block in `AGENTS.md` has a line for `repo-function-size.md` that says to write small single-purpose functions and never to suppress or raise a limit

### Requirement: Function-size rule in this repository: body
Its body SHALL name the linter config for each linted path, tell the agent to write small functions from the start, forbid suppressing a check or raising a limit, say that a file with its own higher limit is legacy code whose limit is lowered when the file is simplified, and say not to split a file only to shorten it. The body SHALL NOT state a numeric limit.

#### Scenario: No number to drift
- **WHEN** the body of `repo-function-size.md` is searched for digits
- **THEN** none is found

### Requirement: Function-size rule template
The `agent-harness-rule-engine` skill SHALL ship `references/function-size-rule.md`, linked from its `SKILL.md`. The file SHALL give a generic part that is copied unchanged into every repository, and SHALL mark the repo part that a repository fills in. It SHALL NOT state a numeric limit or name a concrete linter.

#### Scenario: Linked from the skill
- **WHEN** the `agent-harness-rule-engine` skill's `SKILL.md` is searched for `references/function-size-rule.md`
- **THEN** a link to it is found

### Requirement: Function-size rule template: forms
It SHALL give two forms and say how to choose: a hooked-rule form, one rule for the repository delivered at `openspec-apply-change` whose repo part is a table of path and linter config; and a path-scoped form, one rule per module scoped to that module's source files whose repo part is one line naming that module's linter config, for a repository that already delivers path-scoped rules on every host it uses.

#### Scenario: Hooked-rule form is a valid rule
- **WHEN** the hooked-rule form is copied to `.agents/hooked-rules/` with one table row filled in
- **THEN** `node .agents/harness/rule-engine/cli.mjs check` reports no invalid rule

#### Scenario: Same generic part in both forms
- **WHEN** the three behaviour bullets of the hooked-rule form and of the path-scoped form are compared
- **THEN** they are identical, and they are the bullets of this repository's `repo-function-size.md`

### Requirement: Function-size rule template: before the rule is added
It SHALL say that the limit must already fail the repository's verify command before the rule is added, that both the plain and the plugin-namespaced skill name are listed when the OpenSpec skills come from a plugin, and that the hooked-rule form needs the pointer block regenerated and checked.

#### Scenario: Verify command fails first
- **WHEN** a reader opens `references/function-size-rule.md`
- **THEN** it says that the limit must already fail the repository's verify command before the rule is added

### Requirement: Hooked rules installed in this repository
The commands and the settings section here are those of the installed release: the tool `hooked-rules` until a pin installs `rule-engine`, that tool from then on. This repository SHALL enable the shipped rules it uses by name and SHALL keep no copy of them; its own rule `repo-release-bump.md` SHALL hold its version-bump and title-length rules and SHALL have the triggers of `commit-types`. It SHALL have hooked-rules installed with at least one rule delivered at a skill, one after a command, one before a gated command and one at a stop. It SHALL have a generated pointer block in `AGENTS.md`. CI and `scripts/verify.mts` SHALL run `check` and `pointers --check`.

#### Scenario: Gate in this repository
- **WHEN** an agent in this repository runs `git commit` in a context where `commit-types.md` was not delivered
- **THEN** the commit is denied once with the texts of that rule and of `repo-release-bump.md`, on Claude Code and on OpenCode

#### Scenario: Install check
- **WHEN** `check` and `pointers --check` of the installed tool that delivers rules run in this repository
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
This repository's `.agents/harness.json` SHALL switch on, in the section of the installed tool that delivers rules, `superspec-finalize-pending` and `conductor-phase-open`, and SHALL enable the shipped rules `superspec-finalize` and `conductor-run`. The rules at the finalize stop SHALL be `superspec-finalize.md`, which only points to `openspec instructions apply` and, for when every task is ticked and the CLI omits the block, to the top-level `apply:` instruction in `openspec/schemas/superspec/schema.yaml`, and `superspec-reminder.md`, installed by `superspec-setup`. The rule at the conductor stop SHALL be `conductor-run.md`. No rule file SHALL restate a Superspec step.

#### Scenario: Stop in this repository
- **WHEN** an agent in this repository invoked `openspec-apply-change`, ran `openspec status --change <name>`, wrote that change's `apply.md` and ends its turn with no `finalize.md`
- **THEN** the turn end is blocked once with the stop line, then the texts of `superspec-finalize.md` and `superspec-reminder.md` in name order

#### Scenario: Conductor run in this repository
- **WHEN** an agent's checkout of this repository has a run mark with `phase` `implement` and `handoff` `null`, no change needs finalize, and the main agent ends its turn with no background work
- **THEN** the turn end is blocked once with the conductor line, a blank line and the text of `conductor-run.md`

#### Scenario: Hand session in this repository
- **WHEN** an agent in a checkout of this repository with no `<git dir>/agent-harness/conductor-run.json` ends its turn and no change needs finalize
- **THEN** the turn end is not blocked and no run stop record is written

### Requirement: Shipped rules
A plug-in (`rule-plugin-contract`) SHALL hold the rules it ships as `rules/<name>.md` in its own installed folder, in the rule file format; the engine ships none. A shipped rule SHALL be read only when the `rules` array of the `rule-engine` settings names it, and it SHALL then behave as a repository rule file `<name>.md` with the same bytes would. When `.agents/hooked-rules/<name>.md` exists, it SHALL be used and the shipped rule of that name SHALL NOT be read. With no `rules` key, no shipped rule SHALL be read. When two loaded plug-ins ship a rule of the same name, neither SHALL be read, and the issue SHALL name both tools. An enabled shipped rule that is invalid SHALL be reported as an invalid rule file is, with its installed path; that includes a shipped rule whose `stops` names a predicate the settings do not switch on. The settings name a shipped rule without `.md`; the rule's name everywhere else is its file name. The handler SHALL read the `rules` key at every event and in the session-start report, as it reads `stops`, and `install`, `update`, `check` and `pointers` SHALL read the same merged set.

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
- **THEN** it exits non-zero, names `.agents/harness/conductor-guards/rules/conductor-run.md` and shows the `rule-engine` `stops` setting that switches `conductor-phase-open` on

#### Scenario: Enabled with its predicate
- **WHEN** the settings are `{"stops": ["conductor-phase-open"], "rules": ["conductor-run"]}` and `check` runs
- **THEN** it passes

#### Scenario: Invalid settings at a session start
- **WHEN** the settings are `{"rules": ["no-such-rule"]}` and a session starts
- **THEN** the session-start report names `no-such-rule` and `.agents/harness.json`

#### Scenario: The lock covers shipped rules
- **WHEN** `.agents/harness/commits/rules/commit-types.md` is edited and the `check` of `commits` or of the engine runs
- **THEN** it fails and names the file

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
`protects` SHALL NOT deny a shell call, so a tool's `install` and `update` and a pin script can change a protected path. The `agent-harness-rule-engine` skill SHALL list what the gate does not see: shell writes, tools of kind `other` such as MCP tools, a path that reaches the file through a symlink or in another letter case, a file of another checkout, and an OpenCode `patch` under a hook runtime older than 0.11.0. It SHALL say that the tools' `check` finds a changed copy afterwards.

#### Scenario: Shell write
- **WHEN** a rule protects `.agents/harness/` and `sed -i s/a/b/ .agents/harness/lock.json` is about to run
- **THEN** `protects` does not deny it

#### Scenario: Open paths documented
- **WHEN** a reader opens the skill's `SKILL.md`
- **THEN** a section on protected paths lists each of these cases

### Requirement: What a shipped rule needs
A shipped rule is a preset a repository opts into by name, and the skill SHALL state what each one needs: `commit-types` the `commits` tool, `push-verified` the verify gate, `search-first` a `repo-search` command, `superspec-finalize` Superspec and the stop predicate `superspec-finalize-pending`, `superspec-scenario` OpenSpec and the stop predicate `superspec-scenario-unchanged`, `conductor-run` the project conductor and the stop predicate `conductor-phase-open`, `head-review-ready` the `head-review` proof.

#### Scenario: Needs documented
- **WHEN** a reader opens the skill's shipped-rules reference
- **THEN** it lists each shipped rule with what it needs

### Requirement: Body of the commit-types rule
`commit-types` SHALL have a body that gives the Conventional Commits form and the types the `commits` tool allows by default, without this repository's release rules or title length.

#### Scenario: Default types
- **WHEN** the rule's body is read
- **THEN** it names the Conventional Commits form and the default types, and neither a version bump nor a title length
