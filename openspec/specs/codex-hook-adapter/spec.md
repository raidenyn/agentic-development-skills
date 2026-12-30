# codex-hook-adapter Specification

## Purpose

Defines how the hook runtime serves Codex CLI: the events it maps, how it finds the checkout and judges a call, how results reach the model, and what users are told about hook trust.

## Requirements

### Requirement: Codex entry
On Codex CLI, one command SHALL handle every mapped hook event by running `.agents/harness/hook-runtime/codex.mjs` of the checkout that contains the session's working directory. It SHALL dispatch on `hook_event_name`: `PreToolUse` to `tool.before`, `PostToolUse` to `tool.after`, `UserPromptSubmit` to `prompt`, `Stop` and `SubagentStop` to `turn.end`, `PreCompact` to `compact`, and `SessionStart` to `session.start`, with `host` set to `codex`.

#### Scenario: Turn end on Codex
- **WHEN** `codex.mjs` receives a `Stop` payload
- **THEN** handlers subscribed to `turn.end` are called once with `host: "codex"`, `background: 0` and agent `main`

#### Scenario: Compaction source on Codex
- **WHEN** a `SessionStart` arrives with `source: "compact"`
- **THEN** handlers receive `session.start` with `afterCompact: true`

#### Scenario: Subagent identity
- **WHEN** a `PreToolUse` or `SubagentStop` payload carries `agent_id`
- **THEN** handlers receive that id as the agent and the payload's `session_id` as the session

### Requirement: Codex entry never breaks the host
The Codex entry SHALL exit 0 on every path and SHALL give no output for an event it does not map or input it cannot parse.

#### Scenario: Unmapped event
- **WHEN** `codex.mjs` receives a `PermissionRequest`, or input that is not JSON
- **THEN** no handler is called, the output is empty and the exit code is 0

### Requirement: Codex command in worktrees
The installed command SHALL run the runtime of the checkout the session works in, also when Codex took the hook entries from the main checkout of a linked worktree. It SHALL print nothing to stdout and exit 0 when that checkout has no `codex.mjs`.

#### Scenario: Linked worktree with the runtime
- **WHEN** the command runs with its working directory in a subfolder of a linked worktree that has the runtime
- **THEN** the worktree's own copy handles the event, with the worktree's top level as `repoRoot`

#### Scenario: Worktree without the runtime
- **WHEN** the command runs in a worktree whose revision has no `codex.mjs`
- **THEN** stdout is empty and the exit code is 0

### Requirement: Codex calls in another checkout
When the payload's `cwd` is in a different worktree of the same repository as the process working directory, the Codex entry SHALL hand the event to that worktree's own `.agents/harness/hook-runtime/codex.mjs`, so its handlers, config, state and `repoRoot` are used, and SHALL print nothing when that worktree has none. When git gives no answer within 2 seconds, the session's checkout SHALL handle the event.

#### Scenario: Shell call in another worktree
- **WHEN** a session in the main checkout runs a shell call whose `workdir` is in a linked worktree that has the runtime
- **THEN** that worktree's handlers receive the event with its top level as `repoRoot`

### Requirement: Codex calls outside the repository
The Codex entry SHALL print nothing and exit 0 when the payload's `cwd` is in another repository, in a separate clone or outside any checkout.

#### Scenario: Shell call in another repository
- **WHEN** the payload's `cwd` is in another git repository
- **THEN** no handler is called, the output is empty and the exit code is 0

### Requirement: Codex tool events
On Codex, a `Bash` call SHALL have kind `shell` and carry its `command`. An `apply_patch` call SHALL have kind `edit` and carry, before and after the call, the repo-relative paths its patch adds, updates, deletes or moves to, resolved against the payload's `cwd`, dropping paths outside the repo. Every other tool SHALL have kind `other`.

#### Scenario: Patch with several files
- **WHEN** an `apply_patch` call from the folder `pkg` adds `a.txt`, moves `b.txt` to `c.txt` and deletes `../../outside.txt`
- **THEN** `files` is `["pkg/a.txt", "pkg/b.txt", "pkg/c.txt"]` at `tool.before` and at `tool.after`

#### Scenario: Skill file read through the shell
- **WHEN** a `Bash` command is `cat .agents/skills/demo/SKILL.md` and that file exists
- **THEN** the event keeps kind `shell` and carries `skill: "demo"` and `skillVia: "read"`

### Requirement: Codex call outcome
At `tool.after` on Codex, `ok` for a shell call SHALL be `true` when the exit code the payload's transcript records for that call is 0 and `false` when it is another number; `ok` SHALL be absent when no such record can be read. `ok` SHALL be `false` for an MCP tool whose response says `isError: true`, and `true` for every other call. The transcript SHALL be read only when an installed handler wants the event.

#### Scenario: Failed command
- **WHEN** a `PostToolUse` for `Bash` arrives and the transcript holds that call's `CommandExecution` item with `exit_code` 3
- **THEN** handlers receive `ok: false`

#### Scenario: No record
- **WHEN** the transcript is missing, is not a regular file, or holds no item for the call id
- **THEN** handlers receive the event without `ok`, and the hook does not fail

### Requirement: Result delivery on Codex
On Codex, the runtime SHALL return a deny as `permissionDecision: "deny"` with its reason, context after a tool, on a prompt and at a session start as `additionalContext`, and a block as `decision: "block"` with its `reason`. Turn-end context and notices SHALL go out as `systemMessage`. The fail-open, fail-closed, `ack`, `release` and signal rules of the Claude Code entry SHALL hold for `codex.mjs`.

#### Scenario: Deny on Codex
- **WHEN** a handler returns `{deny: "no"}` for a `PreToolUse`
- **THEN** the output holds `hookSpecificOutput` with `permissionDecision` `deny` and `permissionDecisionReason` `no`

#### Scenario: Block on Codex
- **WHEN** a handler returns `{block: "fix it"}` for a `Stop` or a `SubagentStop`
- **THEN** the output is `{"decision":"block","reason":"fix it"}`, and `ack` is called after it was written

#### Scenario: Armed handler and a signal on Codex
- **WHEN** `codex.mjs` receives SIGTERM while an armed `PreToolUse` handler is still running
- **THEN** it prints the armed deny and exits 0

### Requirement: Codex requirements declaration
The Codex adapter SHALL declare the Codex version it was verified on and every environment requirement as met except `track-background-work`.

#### Scenario: Notice for the unmet requirement
- **WHEN** a root session starts on Codex in a repo with a handler for `turn.end`
- **THEN** the `session.start` context names that handler, `track-background-work` and `codex`

### Requirement: Codex on the wire
The harness event contract SHALL allow `codex` as `agent.host` of `harness.versions`, `harness.verify_run` and `harness.rule`, with an unchanged `event.version`. The runtime SHALL send no `harness.usage` record from Codex.

#### Scenario: Session start from Codex
- **WHEN** a root session starts on Codex and the machine has a receiver
- **THEN** one `harness.versions` record with `agent.host` `codex` and `event.version` 1 is posted

### Requirement: Codex trust guidance
`harness-setup`'s hook runtime reference and `agent-harness-hook-runtime` SHALL say that Codex records trust against a hash of the hook entry, so a changed entry is skipped until it is trusted again in `/hooks`; that Codex does not ask again when only the scripts behind the entry change; that project hooks load only in trusted projects while user hooks still load in untrusted ones; and that a linked worktree uses the main checkout's hook file.

#### Scenario: Guidance present
- **WHEN** the two documents are read
- **THEN** both name `/hooks`, `.codex/hooks.json`, the hash, untrusted projects and worktrees

#### Scenario: Day-to-day skill holds no setup
- **WHEN** `agent-harness-hook-runtime` is read
- **THEN** it explains why a Codex hook may be skipped and does not name `harness-setup`

### Requirement: Codex setup steps for trust
The setup reference SHALL tell the user to trust the runtime's hooks in `/hooks` after an install or update that changes an entry of `.codex/hooks.json`, and to review the diff of `.agents/harness/` at every update. It SHALL limit `--dangerously-bypass-hook-trust` to isolated unattended runs and SHALL list what to check before using it.

#### Scenario: Unattended run
- **WHEN** a user asks how an unattended Codex run gets the hooks
- **THEN** the reference prefers a `CODEX_HOME` in which the hooks were trusted, and names the flag only with its isolation condition and its checks
