## Context

`subagent-driven-development` forbids parallel implementers, and the review rule assumes no writer
changes the worktree while a review reads it. Nothing enforces either: in #108 (PR #141) and #134 a
session started an implementer while another task's implementer, fixer or review still ran.

What exists today:

- **Hook runtime** (`src/hook-runtime/`): normalizes host events for handlers
  (`src/shared/lib/handler.types.mts`). Claude Code `Agent` and OpenCode `subagent` calls have tool
  kind `other` (neither is in the adapters' `KINDS` tables). The normalized `tool.after` carries no tool
  result (`toolFields` in `claude-adapter.mts`, `toolEvent` in `opencode-event.mts`), and a `turn.end`
  carries only `background`, a count of running background subagents (Claude Code: `Stop`
  `background_tasks` of type `subagent`, status `running`; OpenCode: `background()` in
  `opencode-dispatch.mts`). Each subagent context reaches handlers with its own `agentId` and its own
  `turn.end` (Claude Code `SubagentStop` with `agent_id`; OpenCode the child session id). The archived
  spike of `2026-11-25-verify-on-three-triggers` saw subagents launch in the background on both hosts
  (Claude Code `Agent` result `status: "async_launched"`; OpenCode `subagent` returning at once).
- **Hooked-rules handler** (`src/hooked-rules/handler.mts`, tool kinds `shell` and `skill`): denies
  gated shell commands at `tool.before`, and keeps one session file per host session in the Git-common
  directory (`lib/session.mts`, `withSession` under a lock that orders separate hook processes; spec
  `hooked-rules-delivery` "State locations"). Its command masking and segment split (`lib/mask.mts`,
  `lib/deliver.mts`) find a program at a command position. Outside a `requires` gate it fails open.
- **Review recipes** (`openspec/schemas/superspec/INTEGRATION.md`): reviews run as CLI children from
  the shell, read-only as `claude -p … --permission-mode plan` or
  `OPENCODE_CONFIG_CONTENT='{"agent":{"probe-reviewer":{…"edit":"deny"…}}}' opencode run --agent probe-reviewer …`,
  the writable fix as `claude -p … --permission-mode acceptEdits` or `opencode run --agent probe-fixer`.
  On Claude Code they may run in the background (`Bash` with `run_in_background`).

## Goals / Non-Goals

**Goals:**
- Deny, at `tool.before`, a writable child start while the session has a writer or a review open, and a
  review start while a writer is open, on Claude Code and OpenCode, with or without a run mark.
- Never deny or track read-only in-session subagents (searches).
- Close entries reliably for foreground and background children, so a finished child does not keep
  denying.
- Fail open on the guard's own failures, like the rest of the handler outside a `requires` gate.

**Non-Goals:**
- T3 `delegate_task` and other MCP delegation.
- The verify gate's turn-end block for sessions with no edits (#149).
- Containing what a child does (stray writes, Bash writes by a read-only child): the review rule's
  stray-write check stays the guard there.
- Any change to the telemetry wire contract (`contracts/harness-events/`).

## Decisions

### D1. The guard lives in the hooked-rules handler

A new module `src/hooked-rules/lib/children.mts` (classification) and `lib/children-state.mts` (the
session entries and the close rules), called from `handleEvent`. `tool.json` adds the `other` kind and
bumps its version.

- Why: the handler already owns the session-wide file, its lock, a deny path and the fail-open rules,
  and it is already installed wherever the review rule runs.
- Alternatives: a new harness tool (new skill, install and docs for one rule); the verify gate (its
  state is per agent, not per session). Rejected for cost and fit.

### D2. Which calls start a child, and their role

Classification is a pure function of the event, the repo root and the agent definitions on disk,
returning `null` (not a child), `search`, `review` or `writer`.

| Call | Role |
|---|---|
| Claude Code `Agent` / `Task` with `isolation: "worktree"` or `isolation: "remote"` | not a child |
| Claude Code `Agent` / `Task`, type `Explore`, `Plan`, `claude-code-guide`, `web-fetch` | search |
| Claude Code `SendMessage`, OpenCode continuation (tool per spike), naming an id in the session's `known` list | a start with that id's recorded role (D6c) |
| Claude Code `Agent` / `Task`, type with an agent file whose `tools` names none of `Edit`, `Write`, `MultiEdit`, `NotebookEdit`, or whose `disallowedTools` names all four | search |
| Claude Code `Agent` / `Task`, any other type, a fork, a plugin type, no type | writer |
| OpenCode `subagent` / `task`, agent `explore` | search (trusted, best effort: INTEGRATION.md notes the built-in agents do not restrict writes) |
| OpenCode `subagent` / `task`, agent with `permission.edit: "deny"` or `tools` setting `edit`, `write`, `patch` to `false` | search |
| OpenCode `subagent` / `task`, any other agent | writer |
| shell segment whose program is `claude` with `-p`/`--print` and `--permission-mode plan` | review |
| shell segment whose program is `claude` with `-p`/`--print`, any other mode | writer |
| shell segment whose program is `opencode` with `run`, `--agent <a>` given `"edit":"deny"` in the same segment's `OPENCODE_CONFIG_CONTENT=` assignment | review |
| shell segment whose program is `opencode` with `run`, otherwise | writer |

- `"edit":"deny"` means: the `OPENCODE_CONFIG_CONTENT` value, unquoted from the unmasked segment
  (masking blanks quoted text, so the assignment's position is found in the masked text and its value
  read at the same offsets in the original), parses as JSON and `agent.<a>.permission.edit === "deny"`
  for the agent `<a>` that `--agent` names.
- Agent files: Claude Code `<repo root>/.claude/agents/<type>.md`, else `~/.claude/agents/<type>.md`,
  YAML frontmatter `tools` / `disallowedTools` (comma list or YAML list). OpenCode
  `<repo root>/opencode.json[c]` `agent.<name>`, `<repo root>/.opencode/agent/<name>.md` or
  `<repo root>/.opencode/agents/<name>.md` frontmatter,
  else the same under `~/.config/opencode/`. Project wins over user. Any read or parse failure, or no
  definition, means writer (for a named non-built-in type) — conservative.
- Shell segments: the command is masked (`maskCommand`) and split by a separator-keeping split in
  `lib/children.mts` (the gates' `segments()` drops separators): `;`, newline, `&&`, `||`, `|` and `|&`
  are separators at every nesting depth, so a program after one is found inside `(…)`, `$(…)` or
  backticks too (`(cd x; claude -p r)`, `$(true; claude -p r)`); a child segment's own words then run
  to the next separator at its own depth or the close of its group, so the flags of
  `claude -p "$(cat a; cat b)" --permission-mode plan` are all read even though an inner `;` splits
  the nested `cat` commands. Only a lone `&` marks the segment before it as backgrounded; a lone `&` after a group (`(…) &`,
`{ …; } &`) backgrounds every child segment inside that group (an `&` of a
  redirection, `>&`, `<&`, `&>`, `&>>`, is not lone). In each
  segment, the program is the first word at a command position as the shipped gate patterns define it
  (`.agents/hooked-rules/*.md` `gates`): after any of `(`, a backtick, `$(`, `{`, `!`, the keywords
  `if`, `elif`, `while`, `until`, `then`, `do`, `else`, leading `NAME=value` assignments (a quoted
  value, which masking turns into a quote, spaces and a quote, is skipped as one word), and the
  wrappers `env`, `command`, `sudo`, `time`, `nohup`, `exec`, `nice` (with `-n <k>` or `-<k>`) and
  `timeout <n>`; a path prefix is allowed (`/usr/bin/claude`, compared by basename). A segment whose
  program is `bash` or `sh` fed a heredoc (`bash <<'EOF'` … `EOF`, the form INTEGRATION.md gives
  non-bash host shells) has its unmasked heredoc body classified as a command too, one level deep.
  Tests include the INTEGRATION.md reviewer capture snippet, run directly and through the heredoc, and
  `x=$(claude -p … --permission-mode plan)`. Flags are read in both forms, `--permission-mode plan` and `--permission-mode=plan`, and
  `--agent <a>` and `--agent=<a>`. Tests cover `claude -p … && claude -p …` (not backgrounded) and
  `claude -p … &` (backgrounded). A `claude` or `opencode` that only appears in an argument or a string is not a program.
  The JSON in `OPENCODE_CONFIG_CONTENT` is read from the unmasked segment text.
- One shell call that starts several children (`claude -p … ; claude -p …`) is one entry with the
  strongest role of its segments (writer over review), checked once as that role; children inside one
  command are not checked against each other, since the shell runs them in order. A child segment
  backgrounded with a lone `&` is always denied: no host reports when such a job ends, so no rule
  could close its entry; the deny text points to `run_in_background` or the foreground.
- A read-only child keeps Bash; INTEGRATION.md already trusts it there. A search is never recorded: it
  neither waits nor blocks.
- The review rule's fallback reviewer on the in-session subagent tool is a general-purpose agent and so
  a writer; it stays exclusive.

### D3. Additive hook event fields: `launch`, `backgroundIds` and `finishedIds`

The guard must tell a background launch from a finished child and link a child to its own turn end.
The handler interface (`EventPayload`) gains three optional fields, filled by both adapters:

- `launch?: { background: boolean; id?: string }` on `tool.after` of a subagent tool call (Claude Code
  `Agent`/`Task`, OpenCode `subagent`/`task`) and of a Claude Code `Bash` call with
  `run_in_background: true`. `background` is true for Claude Code `tool_response.status ===
  "async_launched"`, for a backgrounded `Bash`, and for an OpenCode `subagent` result whose child the adapter's
  lifecycle state still holds as running when the `tool.after` is built (false when it already
  finished); `id` is the launched agent's id, the background task id, or the OpenCode
  child session id (which is that child's `agentId` in the runtime). Exact result field names come from
  the spike (D7); a field not found leaves `id` out.
- `backgroundIds?: string[]` on a root `turn.end`: Claude Code every `Stop` `background_tasks` entry
  with status `running`, any type, by its id; OpenCode the running child session ids that `background()`
  already counts. `background` keeps its current meaning (subagents only). The adapter sets
  `backgroundIds` only when the host gave the list (Claude Code a `Stop` whose `background_tasks` is an
  array; OpenCode always, from its own tracking); it never fills in `[]` for a missing list.

- `finishedIds?: string[]` on root events: on Claude Code a `prompt` whose text is the host's
  background-completion notice `<task-notification>` (the id of its `<task-id>` element; spike.md);
  on OpenCode every root event from the named child's settling (at once if it already settled) until
  the root's next `turn.end` (below). The OpenCode notice never reaches the prompt hook (spike.md): it
  is the root's `session.inbox.enqueued` event with a synthetic item, `metadata.source: "subagent"`
  and `metadata.childID` (the `sessionID` of its `<background-result kind="subagent">` text); the
  adapter queues that id from the event and delivers it as below. Absent on every other event.
- `waitingIds?: string[]` on a Claude Code root `prompt`: a `<task-notification>` whose `<summary>`
  ends with `is waiting on its own background work` is interim (spike.md): the agent stopped while
  its own background work runs, leaves `background_tasks`, and resumes itself when that work ends,
  with a second notice. Its id goes to `waitingIds`, never to `finishedIds` (owner's decision B).

**Settling on OpenCode.** OpenCode marks a child `idle` at `session.execution.succeeded`
(`applyLifecycle` in `opencode-hooks.mts`) before the child's own turn end is dispatched, and its
`<background-result>` notice comes "when it goes idle, and again after each later round of work". A
hook (the verify gate) may still block that turn end, and `deliverCurrent` then resumes the child. So
the OpenCode adapter treats a child as running for these new fields until its turn-end dispatch has
finished without a block: while its turn end is queued or in flight, or a resume was sent, it is in
`listedChildren` (running or settling; `backgroundIds` is built from it), a launch result gives
`background: true`, and its id is withheld from `finishedIds`. The `background` count keeps reading
lifecycle `running` only (`background()` unchanged), since the verify gate, the hooked-rules stop and
`deliverCurrent` read it.

Settling ends in one of two ways:
- **Settled** — `turnEnd` ends settling in a `finally` unless a resume was sent successfully: the
  dispatch returned with no block, any early return (no gate, disposed, foreign, `run` returned
  null), a throw that `drain` swallows, a block left undelivered because the session turned foreign
  (`!sent` in `deliverCurrent`), or a resume that failed to send or timed out (no confirmation from
  the host within the send budget). A resume sent successfully keeps the child settling until its
  next `session.execution.started`, or, if none follows, its next turn end settles it. The withheld id
  is then delivered as `finishedIds` on every root event (`run` in `opencode-dispatch.mts` attaches it
  when `who.agentId === 'main'`) up to and including the root's next `turn.end`, then dropped; closing
  is idempotent, so repeats are harmless.
- **Failed or interrupted** — the child's `session.execution.failed` or `interrupted` (no turn end is
  queued for it): settling ends, a withheld or launch-queued id is delivered as on settling, and the
  child leaves `listedChildren`.
- **Running again** — the child's next `session.execution.started` (a blocked turn end resumed it,
  or the root continued it): an id being delivered is dropped, an id still withheld goes back to
  withheld for the next settle (so a launch-queued id with no notice is still delivered after the
  resumed round settles; a duplicate of a later notice is harmless), and the child stays listed; OpenCode sends a new notice after that round.
  The id is also dropped once the root's `tool.before` of a subagent-tool call naming that child
  session is dispatched (it is attached to that event, then dropped), since that call continues it.

A launch result built while the child settles (`background: true` only because of settling) puts the
child's id in the pending set itself, so it is delivered as `finishedIds` once the child settles,
with or without a `<background-result>` notice: a foreground OpenCode child, whose turn end runs the
verify gate before its result returns, is then closed as soon as it settles. A child whose blocked
turn end got no resume because it has running children of its own (`deliverCurrent`) stays settling
on purpose: it has not finished, and it settles when its turn-end dispatch later returns unblocked.
The settling set and the pending ids live in the adapter `State` (`opencode.types.mts`,
`opencode-state.mts`); `run` in `opencode-dispatch.mts` receives `state` and reads the pending ids
keyed by `who.sessionId`.

A repeat of an older notice cannot reach a continued child's new entry: the adapter drops the id at
the continuing root `tool.before` (dispatched before the guard records the new entry) and at the
child's `session.execution.started`, and Claude Code never repeats a notice; so `applyFinished`
closes whatever entry a `finishedIds` names. The guard applies `finishedIds` on every event it receives, before its own check
(`applyFinished`,
with the unlocked peek and a lock only when `children` is non-empty), so a root that reads a file or
runs `git status` before its next start still closes the finished child at that start.

All three are additive optional fields (policy: "A contract needs an additive extension: Decide, list in the
PR"); existing handlers ignore them. `src/hook-runtime/tool.json` bumps its version. The telemetry wire
contract is not touched.

- Alternative: read the host payload in the handler (the handler sees only the normalized event) —
  impossible without the runtime; a process scan — not portable, cannot tell sessions apart.

### D4. Session entries

`SessionState` gains an optional `children?: ChildEntry[]` (absent when empty, like `runStops`; an
older handler reading it drops the key, which only loses entries):

```
ChildEntry = { callId: string; role: 'writer' | 'review'; tool: string; starter: string;
               startedAt: number; background?: boolean; id?: string; shell?: boolean;
               continued?: boolean; waiting?: boolean }
```

Two more optional keys, each at most 32 items, newest last, validated the same way: `known`
(`{ callId?: string; id?: string; role: 'writer' | 'review' }[]`, every child the
session recorded, added at its start with its call id and filled with its id when a `launch.id`
arrives, for D6c and the cascade; neither host lets a call address an agent by a launch name, so no
name is kept) and `ended`
(`{ id: string; by: 'turn' | 'notice' }[]`, child ids whose `turn.end` (`turn`) or `finishedIds` or
task-stop result (`notice`) was seen, for the late-`tool.after` case of D6: a `notice`
closes any entry, a `turn` only a subagent-started one).

`parseSession` (`lib/session.mts`) reads and validates `children` the way `readRunStops` does (absent,
a valid list, or corrupt), and `writeSession` drops an empty list, so the handler's other session
writes (`deliver` recording a change name, the turn-end stop records) keep open entries; a test pins
that a `deliver` write keeps an entry.

A start whose `event.tool.callId` is not a non-empty string is allowed, not recorded, and gets the
fail-open notice at its `tool.after` (D8), since no `tool.after` could close it. `tool` is `event.tool.name` as recorded (`Agent`,
`subagent`, `Bash`, `bash`), which is what the deny text names.

`shell` is set for a start from a shell tool (`Bash`, `bash`).

`starter` is the starting context's `agentId` (`main` for the root). At most 32 entries; a parse error
of the key is a corrupt file (the existing repair path). Entries are read and written only inside
`withSession`, and only for a call D2 classifies as `writer` or `review`, or for a close event that can
match an entry; every other call returns before the lock. Concretely: `tool.before` takes the lock only for a
call D2 classifies as `writer` or `review` (never for a search); every subagent
`turn.end`, every root `turn.end`, any event with `finishedIds` or `waitingIds`, a Claude Code root
`session.start`, and the `tool.after` of a subagent-tool call, a child shell call, a continuation
call and the task-stop tool first read the file without the lock (`readSession`, as `stop()` and `deliver()` peek)
and take `withSession` only when `children` is non-empty, writing only when an entry closes or `ended`
changes. A failure on these close paths (including `sessionOf` throwing) is silent: no notice on every
turn end; only `tool.after` adds the fail-open notice (D8).

### D5. Deny

At `tool.before`, for a `writer` or `review` start, under the session lock:

1. Drop expired entries (D6 rule 5).
2. The entries that count: all of them from the root; from a subagent context, those with
   `starter === ctx.agentId`.
3. A `writer` is denied when a counting `writer` or `review` is open; a `review` when a counting
   `writer` is open.
4. Otherwise append the entry and allow; the entry is written before the allow is returned, so a
   parallel start that takes the lock next sees it.

The deny text is one paragraph:
`hooked-rules: <role> <tool> started <hh:mm:ss> (<age> ago) is still running in this session; wait until it finishes before starting another <writable child|review>.`
For a denied writer it adds `A search (an Explore agent) may still start.` Claude Code 2.1.332 has no
task-output tool (spike.md), so no way-out sentence is added: the mid-turn completion notice (rule 4)
reaches a hook before the root's next call. The deny applies on the
shell `tool.before` before the gate check, so a denied start never reaches the gates. When the guard
allowed and recorded a shell start and the gates then deny the same `tool.before`, the handler calls
`childUndo(callId)`, which removes that entry under the lock, so the retry the deny-once gates expect
is not denied as "still running".

### D6. Close rules

An entry closes at the first of:

1. the `tool.after` of its own call (`callId`) without `launch.background`, whatever `ok` is (a
   foreground child that ended, or a failed start) — this runs before the handler's existing
   `ok !== true` early return;
2. for a background subagent entry with an `id` that a subagent started, the `turn.end` whose
   `ctx.agentId` is that id (an entry without an id is not closed by a subagent turn end: a search's
   turn end could not be told from the writer's). A root-started background entry is not closed by
   its child's own `turn.end`: the verify gate can block that turn end and the child then keeps
   working (`verify-gate-triggers`; OpenCode resumes the child, Claude Code continues the agent), so
   root-started background entries close only by the host's own reports, rules 3, 4 and 4b;
3. for a background entry the root started (`starter` `main`) that is not waiting (below), a root `turn.end` that carries
   `backgroundIds` and does not list its id
   (an entry without an id: whose `backgroundIds` is empty). A root `turn.end` without the field (an
   older runtime, a host payload without the list) closes nothing by this rule;
3b. for an entry the root started that never recorded `background: true`, any root `turn.end`
   (with or without `backgroundIds`): a turn end means none of the root's foreground calls still
   runs, so an interrupted call (Esc, a dead child) whose `tool.after` never came is closed;
Rules 3 and 3b close only entries whose `startedAt` is earlier than the turn end's `ctx.receivedAt`
(always set by the runtime): OpenCode dispatches a root turn end detached and builds it before its
handlers run, so the next turn may already have started a child the stale event does not know.

3a. for every shell entry and every id-less entry a subagent context started, the `turn.end` of that
   starting context; the spike showed a subagent's background children outlive it, so its agent
   entries with an id close by rule 2 (its shells keep running too; closing them here is a known
   limit, as their end reaches no hook of that context);
4. for any background entry with an id, a root event whose `finishedIds` (D3) lists that id: the
   host's background-completion notice, which the host sends only when the child has really ended
   (the spike confirmed this for a child whose turn end was blocked; an interim notice goes to
   `waitingIds` instead);
4b. for a background entry with an id (shell or agent), the `tool.after` of the host's task-stop tool
   for that id (Claude Code `TaskStop`, input `task_id`, whatever its result: on a task that already
   ended it fails with "is not running"). There is no task-output tool (spike.md);
5. age over a fixed maximum of 10 800 000 ms (3 hours, above the 2-hour longest host timeout so a
   child at its timeout is not dropped first). It is a constant,
   not a config key: `stopsConfig` (`lib/stops-config.mts`) rejects every key but `stops` and an error
   there switches the stop predicates off, so a key would need a change to `hooked-rules-delivery`
   "Config section and rules folder" for no present need;
6. on Claude Code only, a root `session.start` with `afterCompact` false: a fresh start, a resume or a
   clear runs a new host process, whose earlier children no longer run, so all entries of the session
   are dropped. On OpenCode one plugin process serves many sessions and a root `session.start` is only
   the first event seen for a session, so it clears nothing there.

**Waiting agents.** A root event whose `waitingIds` names an open entry's id marks that entry
`waiting: true` (under the lock, with the unlocked peek first; silent on failure). Rule 3 skips a
waiting entry, since the agent left `background_tasks` but may resume and write; it closes by rule 4
(the agent's final notice), 4b, the cascade, 5 or 6. A waiting id adds nothing to `ended`.

**Cascade.** When an entry with id X closes by rule 1, 3, 4 or 4b, every entry whose `starter` is X
closes with it, and the cascade repeats until no entry closes (a helper's helpers close too): a child
that ended without a turn end of its own (killed, failed) cannot leave its helpers' entries denying
the root. A rule 1 close of a failed foreground call with no `launch.id` cascades through `known`,
which maps the entry's call id to the child id once any event gave it; with no id known, its helpers
close by rules 2, 3a or 5 (known limit).

The tool.after of a launch records `background` and `id` on the entry instead of closing it. If a
`finishedIds` naming that id (rule 4), or for a subagent-started entry a `turn.end` from it (rule 2),
was already seen, the entry closes at once: the session keeps `ended`, the last 32 child ids whose end was seen, so a child's end
that is dispatched before its parent's `tool.after` is not lost. A `tool.after` of a subagent-tool call
or a backgrounded `Bash` that has no `launch` key at all (a runtime older than this change) keeps the
entry open as a background entry without an id and adds the fail-open notice; the hooked-rules
installer's `MIN_RUNTIME` (`src/hooked-rules/cli.mts`, `0.3.0` today) is raised to the hook-runtime
version of this change, which the docs say (update the runtime first) and a handler-install test
pins, so that case needs a hand-copied handler.

### D6c. Continuing a child

A finished child can be given more work: Claude Code `SendMessage` (target: input `to`, an agent
id; a launch name is not reachable, spike.md), OpenCode the same `subagent` tool with input
`sessionID` naming the child session. The session keeps `known`, the last 32 children it recorded:
`{ callId?, id?, role }`, the id once a `launch.id` gives it (the adapter sets `launch.id` on
foreground results too, since they carry `agentId`, so a foreground child is known after it ends). A
continuation call whose target matches a `known` id (a known target wins over the D2 agent row when
OpenCode continues a child with the `subagent` tool), and that has no open entry with that id (a
message to a child still running is not a new start), is a start with that role, checked and
recorded like any other start, with the target's id as `id`, `background: true` and `continued`
true. Both hosts return a continuation at once and report its end again (the resumed agent reappears
in `background_tasks` with a second notice; OpenCode sends a second `<background-result>`), so it is
a background entry closed by rules 3, 3a, 4, 4b and 5, never at its own `tool.after`. Recording it
removes the target's id from `ended`. A target in neither (another session, a teammate) is not a
child. Classifying a continuation reads `known` from the session file without the lock, and only for
the continuation tool names; every other call still reads no file.

### D6a. OpenCode identity

On OpenCode a child session reaches handlers with the root's `sessionId` and its own session id as
`agentId` (`walk` in `src/hook-runtime/lib/opencode-identity.mts`), so it shares the root's session
file. When the parentID walk fails or times out, the child is treated as a root of its own
(`{ sessionId: sid, agentId: 'main' }`): its starts are checked against its own, empty session file
and its turn end closes nothing in the root's file. The guard accepts this: the root's entries still
close by rules 1, 3 and 5. The spike confirms the normal case.

### D6b. Where the guard joins the handler

`handleEvent` calls the guard first in four cases (`tool.before`, `tool.after`, `turn.end` with
`session.start`, and `prompt`), and every one of them applies `finishedIds` first whatever the event, so the function stays within the size limit and
the guard runs before the existing early returns:

- `tool.before`: `childBefore(env, event, ctx)` before the `kind !== 'shell'` return; a deny result is
  returned as is, otherwise the existing gate path continues for shell calls.
- `tool.after`: `childAfter(env, event, ctx)` before the `ok !== true` return (for a subagent-tool
  call, a continuation call and the task-stop tool, besides child shell calls); it never returns a
  result of its own except a fail-open notice, which is merged with the delivery result.
- `turn.end` and `session.start`: `childClose(env, event, ctx)` at the top of each case, before the
  existing `afterCompact` and `isRoot` returns, same merge; at `session.start` it closes nothing when
  `afterCompact` is true or the host is OpenCode.

- `prompt`: `childClose(env, event, ctx)` before `deliver` (it also applies `waitingIds`); on every other event `finishedIds` is
  applied inside `childBefore`, `childAfter` and `childClose`, and an event of a kind the handler
  does not subscribe (`read`, `edit`) is covered by the repeat delivery up to the next root turn end.

They live in `lib/children-state.mts`; classification in `lib/children.mts`.

### D7. Spike first

Task 1 records real payloads on Claude Code and OpenCode (installed versions), into
`openspec/changes/deny-parallel-writable-subagents/spike.md`:

- the id field in a Claude Code `async_launched` `Agent` result and in a backgrounded `Bash` result, and
  the id field of `background_tasks` entries and their types;
- the OpenCode subagent tool's name (`subagent`, `task` or both) and its input field naming the agent,
  and the Claude Code `Agent` input fields (`subagent_type`, `isolation`, `run_in_background`);
- the OpenCode `subagent` result's child session id field, and that the child's `turn.end` reaches
  handlers with the root `sessionId` and the child id as `agentId`;
- that the id in an `async_launched` `Agent` result, and in a backgrounded `Bash` result, is the same
  value as the id of the matching `background_tasks` entry at a later `Stop` (and on OpenCode, that the
  `subagent` result's child id is the id `background()` tracks); where they differ, the adapter sets
  `launch.id` only if one field both payloads carry maps them, else leaves `id` out, so only the
  id-less part of rule 3 and the age limit close the entry; an adapter test pins the match with the
  recorded fixtures;
- whether Claude Code `Stop` `background_tasks` lists agents started by a subagent (it does not
  matter for rule 3, which only closes root-started entries, but is recorded);
- whether OpenCode sends `execute.after` for a call whose `execute.before` threw (a deny), and with
  which status;
- the task-output tool's terminal status values and the task-stop tool's name and input;
- the OpenCode agent folders: `.opencode/agent/` and `.opencode/agents/` (both are read; a miss only
  over-denies);
- whether an OpenCode `subagent` call can return after its child ended (the foreground case), so the
  adapter's lifecycle check for `launch.background` is exercised;
- the host's background-completion notice: whether a Claude Code `<task-notification>` (with its task
  id) reaches `UserPromptSubmit`, and whether OpenCode's `<background-result kind="subagent">` reaches
  the prompt hook, and the exact text forms of the ids in them;
- that a Claude Code `Stop` with nothing running carries `background_tasks: []` (every recorded
  fixture has a non-empty list);
- whether `SubagentStop` fires for a killed or failed Claude Code agent (if not, the cascade and
  rules 3, 4 and 4b close its entries and its helpers'), whether a subagent's own
  background children outlive it, and whether a permission-refused call produces any `PostToolUse`;
- the continuation tools: Claude Code `SendMessage` input (`to`: an agent id or a name given at
  launch), whether a foreground `Agent` result carries `agentId`, and how OpenCode continues a child;
  if `to` can be neither matched to an id nor to a launch `name`, continuations are a listed limit;
- a background `Bash` review that ends while the root is still in its turn (busy with other calls,
  or waiting with the host's task-output tool): whether a `UserPromptSubmit` fires mid-turn, and the
  task-output tool's name, input and completed status (rule 4b);
- whether the host sends its completion notice for a child whose turn end a hook blocked only after
  the child really ended (Claude Code), and on OpenCode the order of `session.execution.succeeded`,
  the `<background-result>` notice, the child's turn-end dispatch and the resume after a block, using
  `tests/support/fixtures/spike/opencode-child-block.mjs`;
- a continuation's result: synchronous or asynchronous, whether the resumed agent reappears in
  `background_tasks`, and whether a second completion notice names it;
- a background `Agent` that ends while the root is still in its turn: whether the task-output tool
  reports it (rule 4b) or a mid-turn `UserPromptSubmit` fires;
- whether the `PreToolUse` hooks of two `Agent` calls in one message both run before either child
  starts, and that the session lock orders them.

The recorded outcomes and their branches are in `spike.md`; the decisions they led to are folded into
D3, D5, D6 and D6c above.

Outcomes: a field found is used by D3; a field not found leaves `id` out and D6's id-less rules apply;
a completion notice found fills `finishedIds` (D3) and D6 rule 4; a task-output result found fills
rule 4b. On OpenCode, if no hook sees a settled child's withheld id inside the root's turn (no event
of the root follows the settling), stop and report. If a completion notice arrives before the child
settled on Claude Code (a blocked
`SubagentStop` still followed by the notice), stop and report: no host report would then be safe to
close on. On OpenCode the adapter's settling state (D3) covers it; if the spike shows the resume can
come after the next root turn end, stop and report too. If neither a completion notice nor a task-output result lets a hook see a Claude Code
background completion while the root is waiting or still in its turn, stop and report (an unobserved
notice counts as not seen): a background review or fix would then deny the next
writer until the controller ends its turn, which ends a headless thread, and the owner decides. If
parallel `PreToolUse` hooks were not ordered by the lock, stop and report: the deny cannot be
guaranteed.

### D8. Fail open

Failures of `applyFinished` are silent on every event (a repeat delivery on OpenCode must not put a
notice on each tool call); the notice applies only to a call that has or is owed an entry. Its
`<reason>` texts: `the start was not recorded` (no entry at the start's `tool.after`), `the launch
result had no launch field` (an older runtime), and `the session file could not be updated` (a
`tool.after` failure).

Any failure inside the guard (agent file read error is not one — it classifies as writer; session file
read error, lost lock, deadline) returns no deny. The notice
`hooked-rules: the writable-child guard could not run (<reason>); start one writable child at a time by hand.`
is given at `tool.after` only, since the runtime accepts only `deny` at `tool.before`
(`agent-hook-runtime` "Result kinds and merging"): a `tool.before` failure returns `null` and adds no
result, and the start's own `tool.after` adds the notice when no entry with its call id exists and
the call, classified again on this no-entry path only (the one place `tool.after` reclassifies), is a
`writer` or `review` start or a continuation that would have been recorded (a search, a message to a
running child and any non-child give `null`), and the call did not fail (`ok` false gives `null`: on
OpenCode a denied `tool.before` throws, and if the host still sends a failed `tool.after` for it, the
spike records this, a deny or a `childUndo` must not be followed by a false notice) — the record failed or the call id was
missing; an allowed start is always recorded before its `tool.after`, and a denied one gets no
`tool.after`. The `<reason>` there is `the start was not recorded`. The guard does not arm
`failClosed`.

## Risks / Trade-offs

- [No hook sees a background completion mid-turn] → the spike saw mid-turn `UserPromptSubmit`
  notices on Claude Code (D7 passed).
- [OpenCode: a blocked child's resume can reach it after the root's next turn end] → the spike saw it;
  settling keeps the child listed at that turn end, so rule 3 does not close it, and it closes once it
  settles and a later root event carries its id. A headless run that exits first leaves the entry in a
  session file no later run reads. Known limit, accepted by the owner (decision A), listed in the PR.
- [Claude Code interim notice for an agent waiting on its own background work] → `waitingIds` keeps
  the entry open (decision B); if its final notice never comes it stays until the maximum age.
- [A permission-refused start with no `tool.after`] → the spike confirmed no `PostToolUse` comes; it
  closes at the root's (3b) or its starter's (3a) turn end; listed in the PR.
- [A read-only subagent that keeps Bash starts a `claude -p` writer while the root's writer runs] →
  starter scoping lets it through; listed as a known limit.
- [Rules 2 and 3a close at a subagent `turn.end` a hook may block] → a helper started by a subagent,
  or a subagent's own children, can be closed while the blocked context continues, and a subagent's
  background shell child closes at that subagent's turn end though it keeps running; known limit,
  listed in the PR (root-started children, the common case, close only by host reports).
- [A start refused by a permission rule or another handler, with no `tool.after`, or denied by a
  gate through the armed fail-closed path (a handler timeout after `ctx.failClosed`, which skips
  `childUndo`)] → its entry denies a retry of the same start until the root's (3b) or the starter's
  (3a) turn end; known limit, listed in the PR.
- [A child inside a masked string: `bash -c '…'`, `sh -c '…'`, `eval '…'`, or a `case` arm] → not
  seen; known limit, listed in the PR (the heredoc form INTEGRATION.md uses is handled).
- [OpenCode `explore` is trusted as a search though it can write] → best effort, listed.
- [The fail-open notice on a failed OpenCode call] → `appendResult` drops a `context` for a
  non-completed result; accepted, since a failed start ran nothing.
- [A foreground `Bash` the host moves to the background on its timeout] → its `tool.after` closes the
  entry by rule 1 while it still runs; known limit, listed in the PR.
- [Unknown agent types count as writers, so two custom read-only agents may deny each other] → the
  agent-file lookup covers explicit `tools` lists; the deny text names the search alternative.
- [A crashed child keeps an entry] → the 3-hour maximum age and, on Claude Code, the root session
  start clear it.
- [A background child with no id found by the spike] → it closes only at a root turn end with no
  background task running, or the maximum age; a session that keeps a background search running holds
  it longer. Listed in the PR if the spike finds no id.
- [Subscribing `other` runs the handler on every MCP call] → classification is a name check before any
  file or lock; measured by the existing handler timing in tests.
- [A child started by another tool (T3 `delegate_task`, a script) is not seen] → out of scope.
- [Host payload fields drift in a new host version, or the runtime is older than the handler] →
  adapter tests pin the fixtures recorded by the spike; a missing `launch.id` degrades to the id-less
  rules, a missing `backgroundIds` closes nothing (rule 3), and a missing `launch` key keeps the entry
  open with a notice (D6), so a missing field never allows a second writer; at worst an entry stays
  until the maximum age. `MIN_RUNTIME` keeps an older runtime from being installed under the handler. Handler tests cover a root `turn.end`
  without `backgroundIds`; adapter tests a `Stop` without `background_tasks`.

## Migration Plan

No data or config migration: the session key is new and optional, and there is no config key.
Rollback is reverting the change; an older handler drops the `children` key on its next write.

## Open Questions

- None: the spike outcomes are recorded in `spike.md`; the owner decided A and B (Risks).
