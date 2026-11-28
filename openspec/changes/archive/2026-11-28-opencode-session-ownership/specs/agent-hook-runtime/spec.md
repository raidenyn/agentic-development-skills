## ADDED Requirements

### Requirement: OpenCode serves only its own folder's sessions
On OpenCode, a plugin instance SHALL serve a session only when the session's folder (`location.directory`) equals the instance's folder (`ctx.location.directory`) after path normalization (symlinks are not resolved; the host resolves them before it picks an instance). For a session found to be in another folder, it SHALL NOT dispatch events, write state, marks or traces, deny a tool call, append tool-result content, add `system` text or send a synthetic message.

#### Scenario: Turn end of another project's session
- **WHEN** two plugin instances, for checkouts A and B, run in one OpenCode server, B's verify command fails, and a session whose folder is A ends a turn
- **THEN** B's verify command does not run for it, no message reaches that session from B's instance, and no folder for that session exists under B's `.git/agent-harness/`

#### Scenario: Own session is served
- **WHEN** a session whose folder is the instance's folder calls a tool or ends a turn
- **THEN** the instance dispatches the event to its handlers as before

#### Scenario: Checkout used from two folders
- **WHEN** OpenCode runs instances of checkout A's plugin for folder A and for folder `A/sub`, A's verify command fails, and a session whose folder is `A/sub` ends a turn
- **THEN** A's `turn.end` handlers run once, in the instance for `A/sub`, and only that instance sends a message to the session

#### Scenario: Linked worktree or nested checkout
- **WHEN** a session's folder is a linked worktree or a clone inside the instance's folder
- **THEN** the instance serves nothing for it

#### Scenario: Instance without a host folder
- **WHEN** the plugin ctx gives no non-empty `location.directory` or `directory` (only `worktree`, or nothing, so `repoRoot` comes from `worktree` or the process working folder)
- **THEN** the instance serves every session, as before

### Requirement: OpenCode session record lookup
The OpenCode plugin SHALL take a session's folder from its `session.created` event when the instance saw it, else from the `ctx.session.get` read the parentID walk uses, and keep the decision after a successful read; a child whose own folder is already known is decided by it, and otherwise a child with a known parent takes its root's decision. A record without a folder SHALL make the session its own.

#### Scenario: Record without a folder
- **WHEN** `ctx.session.get` returns a record without `location.directory` or `directory` for a session
- **THEN** the instance serves the session and does not read its record again

#### Scenario: Folder known from session.created
- **WHEN** an instance receives `session.created` with `location.directory` for a session, also while a read of that session is in flight, and then events of that session
- **THEN** later decisions use that folder, and no further `ctx.session.get` is started for the session

#### Scenario: Child with a known parent
- **WHEN** a child session whose parent is known from `session.created` or the subagent launch, and whose own folder is not known (for example from `noteLaunch`, or a `session.created` without `location`), and whose parent chain ends at a root (no cycle), sends an event
- **THEN** the instance applies its root's decision and does not look up the child's record

#### Scenario: No extra host calls on a single-folder server
- **WHEN** a session in the instance's own folder, whose record read succeeds, sends several events
- **THEN** `ctx.session.get` is called at most once for that session id

### Requirement: OpenCode failed session lookup
When a session's record read fails or exceeds 2 seconds, the OpenCode plugin SHALL serve the session if one of its hooks, or one of an ancestor's, has reached this instance, and otherwise SHALL skip its stream events. A failed read SHALL be retried only at the session's next execution start, turn end or compaction event.

#### Scenario: Hooked session with a failing lookup
- **WHEN** every `ctx.session.get` fails, a session's `prompt` hook reaches the instance, and the session then ends a turn
- **THEN** the turn end is dispatched to the handlers

#### Scenario: Unhooked session with a failing lookup
- **WHEN** a session that sent no hook to this instance ends a turn and its lookup fails
- **THEN** no handler runs and no message is sent for that turn end, streamed events of the session start no new lookup, and its next execution start or turn end reads the record again

#### Scenario: Tool hook during a retry read
- **WHEN** a session's first lookup failed, a later execution start has started a retry read that is still in flight, and an `execute.before` of that session arrives
- **THEN** the call is dispatched without waiting for the retry read, and a deny still blocks it

#### Scenario: Tool hook during a slow lookup
- **WHEN** a stream event of a session has started a lookup that then times out, and an `execute.before` of that session arrives before the timeout
- **THEN** the call waits for that one lookup only, is dispatched to the handlers, and a deny still blocks it

### Requirement: OpenCode tool paths relative to the session folder
On OpenCode, the plugin SHALL resolve a relative `path` or `filePath` of the native `edit` and `write` tools against the instance's folder, and report it relative to `repoRoot`.

#### Scenario: Relative tool path in a subfolder session
- **WHEN** the instance for folder `A/sub` of checkout A receives an `edit` or `write` tool call whose `path` is `x.ts`
- **THEN** the tool event's `files` is `["sub/x.ts"]`

## MODIFIED Requirements

### Requirement: OpenCode entry
On OpenCode, the host SHALL import the plugin `.agents/harness/hook-runtime/opencode/index.mjs`. For each session the instance serves (see the OpenCode serving requirements), it SHALL map the `execute.before` and `execute.after` tool hooks, the `prompt` session hook, the `session.execution.succeeded` event (turn end) and the `session.compaction.started` event to the six types, and the first event it serves for that session to `session.start`.

#### Scenario: OpenCode turn end becomes turn.end
- **WHEN** the OpenCode plugin observes a `session.execution.succeeded` event for a session it serves
- **THEN** handlers subscribed to `turn.end` are called once for that session, detached from the event stream

#### Scenario: First event starts a session
- **WHEN** the first event the plugin sees for a root session it serves is a `prompt`
- **THEN** handlers receive `session.start` for that session before the `prompt`

### Requirement: OpenCode turn-end slot
On OpenCode, turn-end work SHALL run detached, one slot per session. Turn ends that arrive while the slot is busy SHALL be queued in order, and each that the instance serves SHALL run; a turn end of a session the instance does not serve at that moment SHALL be dropped. A result whose start generation was overtaken by a newer `session.execution.started` SHALL NOT be delivered as a block, and its `release` SHALL be called.

#### Scenario: A later turn fixes the tree
- **WHEN** turn A's slow run fails and turn B starts and fixes the tree before A's result is ready
- **THEN** A's block is not delivered, its `release` is called, and B's run verifies the fixed tree

#### Scenario: Two turn ends during one run
- **WHEN** turn ends B and C arrive while A's run is in flight
- **THEN** both run after A, in order, and only a result whose generation is current is delivered as a block

### Requirement: Re-delivery after compaction
After a compaction, the runtime SHALL dispatch `session.start` with `afterCompact: true` before the model's next request and deliver its context. On OpenCode it SHALL record the compaction in the session's state folder on `session.compaction.ended` for a session it serves, or, while it cannot yet tell whether it serves the session, keep the mark in memory and record it once it serves the session; it SHALL dispatch and deliver once, at the next `context` hook call for that session.

#### Scenario: OpenCode re-delivery
- **WHEN** `session.compaction.ended` arrives for a session and a handler returns `{context: "rule"}` for `session.start` with `afterCompact`
- **THEN** the next `context` hook call for that session has `rule` appended to `system`, and later calls do not repeat it

### Requirement: Skill file reads
A call of the `Read` tool (Claude Code) or the `read` tool (OpenCode) SHALL carry `skill: "<name>"` and `skillVia: "read"` when its path, resolved against the payload's `cwd` on Claude Code or the instance's folder on OpenCode (else the repo root) with backslashes read as slashes, has a real path ending in `/skills/<name>/SKILL.md`. Only a path whose text ends in `SKILL.md` SHALL be resolved. A path that cannot be resolved (including a missing file) or resolves elsewhere, and any other `read`-kind tool, SHALL carry no `skill`.

#### Scenario: Read of a skill file through a symlink
- **WHEN** a read names `.claude/skills/x/SKILL.md`, which is a symlink to `skills/x/SKILL.md`
- **THEN** the event carries `skill: "x"` and `skillVia: "read"`

#### Scenario: Lookalike path
- **WHEN** a read names `docs/skills/x/SKILL.md.bak`, or a `SKILL.md` symlink whose target is `notes/x.md`
- **THEN** the event carries no `skill`

#### Scenario: Grep of a skill file
- **WHEN** OpenCode's `grep` tool runs with `path: "skills/x/SKILL.md"`
- **THEN** the event carries no `skill`

#### Scenario: Relative skill read in a subfolder session
- **WHEN** the OpenCode instance for folder `A/sub` of checkout A receives a `read` whose `filePath` is `../skills/x/SKILL.md` and that file exists in checkout A
- **THEN** the tool event carries `skill: "x"` and `skillVia: "read"`
