## ADDED Requirements

### Requirement: Gate that requires a proof
At `tool.before` of kind `shell`, a rule with `requires` SHALL apply when some segment of the command, split at `;`, `&`, `|` and newlines, matches one of its `gates` and none of its `exempt` patterns. The handler SHALL resolve each named proof through `context.proof(name)`. When every proof holds, the rule SHALL NOT deny and nothing SHALL be recorded for it. When any proof fails, the rule SHALL deny with its text, a blank line, and each failure text in `requires` order separated by blank lines, and SHALL be recorded as delivered. Such a rule SHALL deny on every matching call while a proof fails; it SHALL NOT use the deny-once confirmation.

#### Scenario: Proof holds
- **WHEN** a rule gates `^\s*git(?:\s+(?:-[Cc]\s+[^-\s]\S*|--?\w[\w-]*(?:=\S+)?))*\s+push\b` with `requires: ["verify-pass"]` and `verify-pass` holds, and `git push` is about to run
- **THEN** the command is not denied

#### Scenario: Proof fails, then repeats
- **WHEN** `verify-pass` returns `verify-pass: the content changed since the last pass` and `git push` is about to run twice in the same context
- **THEN** both calls are denied with the rule's text followed by that failure text

#### Scenario: Pass after the proof holds again
- **WHEN** a push was denied because the proof failed, the verify command then passes, and `git push` runs again
- **THEN** the command is not denied

#### Scenario: Exempt segment
- **WHEN** the same rule has `exempt: ["--dry-run"]` and `git push --dry-run` is about to run
- **THEN** no proof is resolved and the command is not denied

#### Scenario: Exempt only in another segment
- **WHEN** `git push --dry-run && git push` is about to run
- **THEN** the proof is resolved for the second segment and the command is denied while it fails

#### Scenario: Proof not registered
- **WHEN** a rule requires `verify-pass` and the verify gate is not installed
- **THEN** the command is denied with the rule's text and `proof verify-pass is not registered`

### Requirement: Proofs bounded inside the handler deadline
The handler SHALL resolve the proofs of every applying `requires` rule before it takes the ledger lock, each distinct name once and in parallel. A proof not answered 1500 ms before the handler's deadline SHALL count as failed with the text `<name>: proof timed out`, and a rejected `context.proof` call as failed with its error. The handler's `tool.before` budget SHALL be 20 seconds.

#### Scenario: Slow proof denies
- **WHEN** `verify-pass` takes longer than the handler's deadline minus 1.5 seconds
- **THEN** the command is denied with `verify-pass: proof timed out`, and the result arrives before the handler's deadline

#### Scenario: Requires denial over the text cap
- **WHEN** a `requires` rule has a 4096-byte body and its proof fails with a 6000-byte text
- **THEN** the command is denied with a text of at most 9000 bytes that ends with `…`

#### Scenario: One resolution per name
- **WHEN** two applying rules both require `verify-pass`
- **THEN** `context.proof("verify-pass")` is called once for the event

### Requirement: Requires gate fails closed
Once a `requires` rule applies to a command, the handler SHALL arm fail-closed through `context.failClosed(text)` before resolving any proof, with the applying rules' texts and the line `hooked-rules could not check <names>; retry the command`. The handler SHALL decide a `requires` denial from the proofs alone, before the ledger. When a proof failed, a lock that cannot be won, a lock taken over before the write, an expired call, or a state file that cannot be read or written SHALL NOT pass the command: the denial SHALL be returned without being recorded. This SHALL cover the session lock and session file the handler takes before the ledger, as well as every early return of an expired call. When every proof held, a ledger or session failure SHALL NOT deny: the handler SHALL return no result, and a deny-once rule matched by the same command SHALL stay unrecorded.

#### Scenario: Lock held elsewhere on a requires gate
- **WHEN** another dispatch holds the context's lock past the wait, `verify-pass` fails, and `git push` is about to run
- **THEN** the command is denied with the rule's text and the failure text, and the state file is unchanged

#### Scenario: Lock taken over before the write
- **WHEN** `verify-pass` fails and the ledger lock is taken over between the handler's read and its write
- **THEN** the command is denied with the rule's text and the failure text

#### Scenario: Handler crash after arming
- **WHEN** the rules handler's worker exits after arming at a gated push, before it returns
- **THEN** the runtime denies the command with the armed text and the failure reason

#### Scenario: Throw while recording
- **WHEN** the ledger step throws after a proof failed, for example because the state path is a file
- **THEN** the handler returns the rule's text and the failure text as a denial

#### Scenario: Session lock held on a requires gate
- **WHEN** `session.json` is corrupt, the session lock is held past the wait, `verify-pass` fails, and `git push` is about to run
- **THEN** the command is denied with the rule's text and the failure text, and the session file is unchanged

#### Scenario: Ledger failure after the proofs held
- **WHEN** `verify-pass` holds and the ledger step throws because the state path is a file
- **THEN** the command runs

### Requirement: Paths that open before arming
The hooked-rules skill documentation SHALL list the failures that let a gated command run because the rules handler never armed, and SHALL name CI as the backstop. The list SHALL cover: a runtime crash, a hook killed before it starts, a broken `.agents/harness.json`, an event budget an earlier handler used up, a hooked-rules copy that differs from the lock or loads too slowly, no free worker or a disposed plugin on OpenCode, an unreadable rules folder, an invalid rule file, a `git rev-parse` timeout while resolving the checkout, a command in a linked worktree whose copy has no hook runtime or an older one, a session project runtime older than 0.3.0 delegating to a newer worktree, a settings timeout so low that checkout resolution and loading use the whole budget, a session started before the update whose hook snapshot keeps the old 10-second timeout, a runtime hook registered in user or managed settings with a lower timeout, a state folder the runtime cannot create, an OpenCode session owned by another folder (only that folder's instance gates it), and pushes the gate pattern misses (wrapper options, command substitution, aliases, scripts, pushes by other tools such as `gh`) or checks against the wrong checkout (a push of another worktree).

#### Scenario: Documented residual paths
- **WHEN** a reader opens `skills/agent-harness-hooked-rules/SKILL.md`
- **THEN** a section lists each of these paths and says CI is the backstop

## MODIFIED Requirements

### Requirement: Rule file format
A rule file SHALL open with a `---` frontmatter block holding only `pointer` (a required, non-empty, double-quoted scalar) and the lists `skills`, `commands`, `gates`, `stops`, `requires` and `exempt`. A list SHALL be a flow list (`["a"]`) or a block list (`  - "a"`) of double-quoted strings using only the escapes `\"` and `\\`. Each regex in `commands`, `gates` and `exempt` SHALL compile as a JavaScript `u`-flag pattern. `requires` SHALL hold non-empty proof names without duplicates and SHALL need a non-empty `gates`; `exempt` SHALL need a non-empty `requires`. Proof names SHALL NOT be checked against registered proofs at load. The body SHALL have text and be at most 4096 bytes, counted before line endings are normalized.

#### Scenario: Frontmatter errors
- **WHEN** a rule's frontmatter holds a tab, an indented line, a duplicate key or an empty list, or none of `skills`, `commands`, `gates` and `stops` has an entry
- **THEN** that rule is an error

#### Scenario: Body over the limit
- **WHEN** a rule's body is 4097 bytes
- **THEN** that rule is an error naming the 4096-byte limit

#### Scenario: CRLF body counted raw
- **WHEN** a CRLF rule's body is 4000 bytes with LF endings and 4200 bytes as written
- **THEN** that rule is an error naming the 4096-byte limit

#### Scenario: Invalid regex
- **WHEN** a rule has `commands: ["("]`
- **THEN** that rule is an error naming `commands`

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

### Requirement: Denial before a gated command
At `tool.before` of kind `shell`, the handler SHALL check each rule without `requires` whose `gates` regexes match anywhere in the command. A rule not delivered in this agent context SHALL be denied with its text and recorded as pending with the matched patterns. A pending rule SHALL count as delivered, without a deny, when a matched pattern is one of its pending patterns; otherwise it SHALL be denied again and the matched patterns added. A delivered rule SHALL NOT deny.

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

### Requirement: Joined and capped texts
When several rules are delivered or denied by one event, the handler SHALL join their texts in rule-name order with one blank line. Each rule SHALL be included whole, up to 9000 UTF-8 bytes in total. A rule that does not fit SHALL be left out, the next one tried, and only included rules recorded. A failing `requires` rule SHALL NOT be left out: it SHALL be chosen before deny-once rules, and when its denial does not fit, its text SHALL be truncated to fit and end with `…`. The chosen texts SHALL still be emitted in rule-name order.

#### Scenario: Over the cap
- **WHEN** three matched rules of 4000 bytes each are delivered by one event
- **THEN** the context holds the first two in name order, and the third is not recorded as delivered

#### Scenario: Requires rule kept over the cap
- **WHEN** a deny-once rule of 4000 bytes and a failing `requires` rule whose denial text (body plus failure) is 8000 bytes match one command
- **THEN** the denial holds the `requires` rule's text, truncated if needed, and the deny-once rule is left out and not recorded

### Requirement: Rules handler fails open
Outside an applying `requires` gate, a failure of the rules handler (an unreadable rules folder, a broken state file, a regex that throws at match time, a lock that cannot be won) SHALL NOT block or deny the host's call. When only the ledger lock cannot be won, a moment SHALL still return its context without recording it; a lost session lock is covered by the stop reminder's Session lock requirement. A broken state file SHALL be replaced. A failure notice SHALL tell the agent to read the hooked rules listed in `AGENTS.md` by hand.

#### Scenario: Broken state file
- **WHEN** the context's state file is not valid JSON and a gated command arrives
- **THEN** the handler treats the rule as not delivered, denies once, and writes a valid state file

#### Scenario: Lock held elsewhere
- **WHEN** another dispatch holds the context's lock for longer than the wait and a gated command of a rule without `requires` arrives
- **THEN** the command is not denied and the state file is unchanged

#### Scenario: Session lock held at an apply moment
- **WHEN** a rule lists `openspec-apply-change`, the session lock is held past the wait, and the skill is invoked
- **THEN** the handler rejects, the ledger and the session file are unchanged, and the rule is delivered at the next apply event

### Requirement: Install, update and check
The tool SHALL provide `install`, `update` and `check`, as the verify gate does. `install` and `update` SHALL refuse, changing nothing, when Node is older than 22, the target is not a git work tree, or the hook runtime is not installed at version 0.3.0 or newer. Otherwise they SHALL copy the tool to `.agents/harness/hooked-rules/`, record it in the lock, and leave host config files unchanged.

#### Scenario: Old runtime
- **WHEN** `install` runs in a repo whose lock has hook-runtime 0.2.0
- **THEN** it exits non-zero, names the required runtime version 0.3.0, and changes nothing

#### Scenario: Fresh install
- **WHEN** `install` runs in a repo with hook-runtime 0.3.0
- **THEN** `.agents/harness/hooked-rules/` and its lock entry exist, `.agents/harness.json` has `"hooked-rules": {}`, and `.claude/settings.json` and `opencode.json` are unchanged

#### Scenario: Edited copy
- **WHEN** a file under `.agents/harness/hooked-rules/` was edited
- **THEN** `check` fails naming the file, and `update` refuses to overwrite it

### Requirement: Install check
`check` SHALL fail when a copied file differs from the lock, a rule file is invalid, or the hook runtime is older than 0.3.0.

#### Scenario: Check with an old runtime
- **WHEN** the lock's hook-runtime entry is 0.2.0 and `check` runs
- **THEN** it exits non-zero naming the required runtime version 0.3.0

### Requirement: This repository delivers hooked rules
This repository SHALL have hooked-rules installed with at least one rule delivered at a skill, one after a command, one before a gated command, one at a stop, and `repo-push-verified.md`, which gates the `git push` subcommand, anchored per command segment, with `requires: ["verify-pass"]` and exempts the `--dry-run` and `-n` options as whole words after `push`. Its `.agents/harness.json` SHALL switch on `superspec-finalize-pending`. It SHALL have a generated pointer block in `AGENTS.md`. CI and `scripts/verify.mts` SHALL run `check` and `pointers --check`.

#### Scenario: Gate in this repository
- **WHEN** an agent in this repository runs `git commit` in a context where `repo-commit-types.md` was not delivered
- **THEN** the commit is denied once with that rule's text, on Claude Code and on OpenCode

#### Scenario: Stop in this repository
- **WHEN** an agent in this repository invoked `openspec-apply-change`, ran `openspec status --change <name>`, wrote that change's `apply.md` and ends its turn with no `finalize.md`
- **THEN** the turn end is blocked once with `repo-superspec-finalize.md`'s text

#### Scenario: Push before a passing verify
- **WHEN** an agent in this repository edits a file after the last full verify pass and runs `git push`
- **THEN** the push is denied with the rule's text and the `verify-pass` failure text, on Claude Code and on OpenCode, until a full verify run passes

#### Scenario: Push mentioned but not run
- **WHEN** an agent runs `git commit -m "gate push"` or `git stash push -m x` on a tree that changed since the last pass
- **THEN** the push rule does not apply and its proof is not resolved

#### Scenario: Dry-run flag only after push
- **WHEN** an agent runs `nice -n 10 git push` on a tree that changed since the last pass
- **THEN** the push is denied, because `-n` before `git` is not the dry-run flag
