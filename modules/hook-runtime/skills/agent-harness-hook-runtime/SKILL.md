---
name: agent-harness-hook-runtime
description: "Use when wiring agent hooks for Claude Code and OpenCode into a repo, onboarding, updating or removing the agent harness hook runtime, writing a hook handler for it (tool.before, tool.after, prompt, turn.end, compact, session.start), or checking which environment requirements an agent host must meet and which the Claude Code and OpenCode adapters meet. Also use when an agent harness hook failed and printed a notice, or before installing the verify gate."
---

# Agent harness hook runtime

A small Node runtime that is copied into a repo, under `.agents/harness/hook-runtime/`, and wired to the hooks of an agent host through a host adapter. It turns the host's hook calls into six host-neutral events and runs the installed handlers on them. The handlers never see a host API. The first handler is the verify gate (skill `agent-harness-verify-gate`).

## Environment requirements

The runtime does not depend on a particular host. It states what it needs from the agent host it runs under, and each host adapter declares, in its own module, which of these it meets. The adapters that exist are Claude Code (`claude-code`, verified on 2.1.332) and OpenCode (`opencode`, verified on 2.4.1); both meet every requirement. A new adapter only declares its own list.

| Id                           | What the host must do                                                                                                 | Needed by handlers of              |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `deny-tool-call`             | Refuse a tool call before it runs and give the model the reason.                                                      | `tool.before`                      |
| `identify-tool-calls`        | Name the tool, its input and one call id, the same before and after the call, and whether it succeeded.               | `tool.before`, `tool.after`        |
| `context-after-tool`         | Add text to the model context after a tool call.                                                                      | `tool.after`                       |
| `context-on-prompt`          | Add text to the model context when a prompt is submitted.                                                             | `prompt`                           |
| `block-turn-end`             | Refuse a turn end and resume the agent with a reason.                                                                 | `turn.end`                         |
| `report-compaction`          | Report that the context is about to be compacted.                                                                     | `compact`                          |
| `context-at-session-start`   | Add text to the model context when a session starts.                                                                  | `session.start`                    |
| `redeliver-after-compaction` | Add text to the model context again right after a compaction.                                                         | `session.start`                    |
| `identify-subagents`         | Tell a subagent's events from its root session's and name the subagent.                                               | every event                        |
| `track-background-work`      | Report the subagents and background tasks a tool call launched, which still run at a turn end, and when one finishes. | `tool.after`, `turn.end`, `prompt` |

The runtime itself also needs Node 24.0.0 or newer to run its hook code, and a git checkout.

`node .agents/harness/hook-runtime/cli.mjs capabilities` prints this list and, for each adapter, which requirements it meets and the host version it was verified on. It reads only the adapters' declarations and starts no handler. At `session.start` the running adapter's declaration is checked against the events of the installed handlers: each handler event that needs a requirement the adapter does not meet adds the context line `hook-runtime: <handler> needs <id> for <events>, which <host> does not meet. Do these steps by hand.`

Before starting an agent in a clone you do not trust, read its `.claude/settings.json`, `opencode.json`, `.agents/harness.json` and `.agents/harness/`, and the scripts the `verify-gate.command` in `.agents/harness.json` runs: these hooks run code on every tool call, and that command runs on the first edit and at every turn end.

## When to use

- A repo should get agent hooks: install this runtime first, then the handlers (the verify gate refuses to install without it).
- You are writing a handler and need the event, result and context shapes.
- A hook printed `hook <name> failed on <event>: ...`, or you need to know whether a host meets a requirement such as deny, block or re-deliver context.
- A new runtime version should be brought into a repo, or the hooks should be removed.

## What it installs

The tool runs on Node 24.0.0 or newer, has no npm dependencies, and uses plain `.mjs` files.

| Path                                     | What it is                                                                                                                                                     |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.agents/harness/hook-runtime/`          | The copied tool. Never edit it: `check` and every later `install` or `update` refuse an edited copy.                                                           |
| `.agents/harness/lock.json`              | One entry per tool: `{version, files: {relpath: sha256}}`. Handlers load only when their copy matches it.                                                      |
| `.agents/harness.json`                   | Config, one top-level key per tool. `install` adds `"hook-runtime": {}`.                                                                                       |
| `.claude/settings.json`                  | One hook entry per Claude Code event, all running `node "$CLAUDE_PROJECT_DIR/.agents/harness/hook-runtime/claude.mjs"`.                                        |
| `opencode.json`                          | `./.agents/harness/hook-runtime/opencode` added to `plugins`.                                                                                                  |
| `<git dir>/agent-harness/<tool>/`        | Runtime state per tool and per session. It is outside the work tree and never committed.                                                                       |
| `~/.config/agent-harness/telemetry.json` | Telemetry settings, created holding `{}` when it is missing. It is outside the repository and never overwritten; add `endpoint` there to send (see Telemetry). |

Claude Code hook timeouts written by `install`: `PostToolUse`, `PostToolUseFailure`, `Stop` and
`SubagentStop` 1800 s; `UserPromptSubmit`, `PreCompact` and `SessionStart` 10 s; `PreToolUse` 30 s,
because a proof-gated `tool.before` may wait for its proof.

On Claude Code, `claude.mjs` does not assume the file: at each hook call it reads the `timeout` of every
hook entry whose command contains `claude.mjs` in `.claude/settings.json` and `settings.local.json`, and
uses the smallest as the host budget. An entry without a valid timeout counts as 10 s at `PreToolUse` and
as the mapped value elsewhere. User and managed settings are not read.

The runtime's own config key is `hook-runtime.deadlines`: `{"<event>": milliseconds}`. It overrides the 5 s default deadline for events where a handler declares no `timeouts` of its own. Unknown keys and unknown events fail `check`.

The second key is `hook-runtime.buildFiles`: a non-empty list of repository-relative paths whose content describes the build, for example `{"hook-runtime": {"buildFiles": ["package.json", "pnpm-lock.yaml"]}}`. The listed files are hashed again into the `build.config` field of the telemetry record (see Telemetry): the first 12 hex digits of the sha256 over `"<path>\n<sha256 of the file>\n"` for each path, sorted and without duplicates, so the order does not matter. `check` rejects a value that is not such a list — an absolute path or one that climbs out with `..` — and rejects an existing listed path whose resolved target is outside the repository, naming the key. At runtime `build.config` is left out when a listed file is missing, unreadable, not a regular file or resolves outside the repository; the record is still sent.

## Telemetry

The runtime can post a `harness.versions` record when a root session starts, so a team can tell which tool and skill versions run where. It also posts the records a handler reports (see `report` below). It sends nothing unless the machine's settings file gives a receiver.
For host wiring, onboarding a repository and what each harness metric means, see the `agent-harness-telemetry` skill.

**Settings.** The address lives in `~/.config/agent-harness/telemetry.json`, under the home folder; `XDG_CONFIG_HOME` is not read. It is a user-level file outside the repository:

```json
{"endpoint": "http://127.0.0.1:4318"}
```

`install` and `update` of any harness tool create it holding `{}` when it is missing, and print its path; an existing file is left byte for byte as it was, a refused install creates nothing, and a file that cannot be created is reported without failing the install. Adding `endpoint` turns sending on and removing it turns it off. Only a string that parses as an `http` or `https` URL counts: trailing slashes are dropped, and an address that carries a username or password is refused. A missing file, invalid JSON, a missing address or any other value sends nothing. The repository cannot set the address and there is no environment variable for it.

**One record per root session.** Each host posts exactly one record at the start of a root session, whether or not a handler is installed. A start that follows a compaction, and the start of a subagent or a child session, send nothing. A Claude Code `resume` can send a second record for one session.

**The record** is an OTLP/HTTP JSON log record: a `POST` to `<endpoint>/v1/logs` with the resource attribute `service.name` `agent-harness` and the attributes `event.name` `harness.versions` and `event.version` 1. The fields:

| Field            | Value                                                                                                                                                                                                                                                                                                                    | Left out when                                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `session.id`     | the root session, as the host reports it                                                                                                                                                                                                                                                                                 | never                                                                                                                           |
| `agent.id`       | `main`                                                                                                                                                                                                                                                                                                                   | never                                                                                                                           |
| `agent.host`     | `claude-code` or `opencode`                                                                                                                                                                                                                                                                                              | never                                                                                                                           |
| `harness.tools`  | the lock's tools as `name@version`, sorted by name, comma separated: `hook-runtime@0.5.0,verify-gate@0.4.0`                                                                                                                                                                                                              | the lock is unreadable or lists no tool                                                                                         |
| `harness.config` | the first 12 hex digits of the sha256 of the bytes of `.agents/harness.json`                                                                                                                                                                                                                                             | the file is unreadable                                                                                                          |
| `harness.skills` | on Claude Code, the one release version of the `agentic-development-skills` plugins that apply to the repository; on OpenCode, the highest `metadata.agentic-development-skills-release` stamp among the cached skills under `$XDG_CACHE_HOME/opencode/skills` (default `~/.cache/opencode/skills`), for example `0.8.0` | no matching plugin, or versions that differ or are not releases (Claude Code); no cached skill holds a release stamp (OpenCode) |
| `build.config`   | the hash of the `hook-runtime.buildFiles` list, described under What it installs                                                                                                                                                                                                                                         | no valid list, or a listed file is missing, unreadable, not a regular file or outside the repository                            |

A field whose source cannot be read is left out and the record is still sent. The record carries no prompt, command, file name, path, tool output or file contents; the build values are hashes only.

**A send never fails or blocks.** The POST times out after 900 ms, so a send stays inside the 1 s a hook may take for it; that is not a limit on the hook as a whole. Every failure — a refused connection, an error status, a receiver that never answers — is swallowed: the hook keeps its result, no notice appears and no second request is made. A dropped record is not retried, queued or written to disk. On Claude Code the send runs beside the handlers; on OpenCode no hook waits for it.

**Behind a proxy.** Claude Code hooks run on Node, whose `fetch` ignores proxy variables by default. The OpenCode plugin runs on Bun, whose `fetch` honours `HTTP_PROXY` and `HTTPS_PROXY`: when OpenCode runs with a proxy set, list the receiver in `NO_PROXY`, or the post goes to the proxy.

## Handler interface

A handler is its own tool folder `.agents/harness/<name>/` with a lock entry, a `tool.json` of `{"name", "version", "handler": true, "tools"?}` and a `handler.mjs` whose default export is the handler object. The verify gate (the `agent-harness-verify-gate` skill's `assets/verify-gate/`) is the reference: its `cli.mjs` installs it with the shared `lib/install.mjs`. A tool without `"handler": true` is not loaded. A copy that differs from its lock is not loaded, and a `hook <tool> was not loaded` notice says why: on Claude Code at every event that has a channel and reaches handler loading, on OpenCode at `session.start`. On Claude Code, a tool call whose kind every installed handler's `tools` list provably excludes returns before handlers load and prints nothing.

```
handler: { name, events, handle(event, context) -> result | null,
           proofs?: { name: check(context) -> null | failure text },
           timeouts?: { <event>: ms },          // addition: per-event deadline
           tools?: [kind],                      // addition, from tool.json
           manual?: text }                      // addition: what to do by hand when the handler fails
event:   { type: tool.before | tool.after | prompt | turn.end | compact | session.start,
           host: "claude-code" | "opencode",
           tool?: { name, kind: shell|edit|read|skill|other, input, callId },  // callId: addition
           command?, files?, prompt?, afterCompact?,
           skill?, skillVia?: "call"|"read", ok?,  // additions, tool events
           background?,                         // addition, turn.end: running subagents of this agent
           launch?, backgroundIds?,             // additions: tool.after / root turn.end
           finishedIds?, waitingIds? }          // additions: root events
result:  { deny: text } | { context: text, stale?: string }        // stale: addition
       | { block: text, stale?: string, ack?: () -> void,
           release?: () -> void }        // ack, release, stale: additions
context: { repoRoot, host, sessionId, agentId, deadline, signal, stateDir, config,
           receivedAt, hostCreatedAt, report(records),  // additions
           proof(name), trace(outcome), failClosed(text) }  // signal, trace, failClosed: additions
```

The names marked as additions are optional and extend the RFC's handler shape without changing it.

- **`events`** lists the types the handler wants. `handle` is called once per event, handlers one at a time in name order.
- **`tools`** lists the tool kinds (`shell`, `edit`, `read`, `skill`, `other`) the handler needs on `tool.before` and `tool.after`. Only a non-empty list of known kinds filters: a missing key, an empty array, a non-array value or an unknown kind means every kind is eligible. When it filters, a tool call of another kind is not dispatched to the handler. A handler that declares `skill` is also called for any tool event that carries a `skill`, whatever its kind, so a rule handler can see a `SKILL.md` read without declaring `read`. On Claude Code, handler loading is skipped only when every installed handler's `tool.json` proves it excludes the call's kind; a missing lock file is an empty lock and still skips, while an error thrown by a lock or `tool.json` metadata read loads handlers as before.
- **`tool`** is set on `tool.before` and `tool.after`. `command` is set for shell calls. `files` lists repo-relative paths for edit calls; paths outside the repo are dropped. On OpenCode a `patch` call lists its files only at `tool.after`, so its `tool.before` has `files: []`. `callId` is the same on a call's `tool.before` and `tool.after`.
- **`skill`, `skillVia` and `ok`** are additions on tool events. `skill` names the invoked skill: on a `skill`-kind call it is Claude Code's `Skill` tool input `skill`, or on OpenCode the tool argument `id`, falling back to `name` (never the hook input's call id). On a plain `Read` or `read` whose real path ends in `/skills/<name>/SKILL.md` it is `<name>`, and the call keeps kind `read`. `skillVia` says which, `"call"` or `"read"`. A path that cannot be resolved has no `skill`. `ok` is set on `tool.after` and is `true` when the call completed: Claude Code `PostToolUse`, or OpenCode status `completed` and, for a shell call, exit `0`. It is `false` otherwise, for example on `PostToolUseFailure` or an OpenCode call that did not complete.
- **`afterCompact: true`** on `session.start` means the context was compacted. Re-deliver whatever the model must not forget.
- **`background`** is set at `turn.end`: the number of this agent's subagents still running. It is always 0 at a Claude Code subagent's turn end. A subagent's own turn end is a `turn.end` too, with `agentId` set to the subagent.
- **`launch`** is set on a `tool.after` of the in-session subagent tool (Claude Code `Agent` or `Task`, OpenCode `subagent` or `task`) and of a Claude Code `Bash` call with `run_in_background: true`: `{ background, id? }`. `background` is true for an `async_launched` result, a backgrounded `Bash`, and an OpenCode child still running or settling; false on a failed call. `id` is the agent id, background task id or OpenCode child session id, left out when the result has none. Other tools carry no `launch`.
- **`backgroundIds`** is set on a root `turn.end` only when the host gave the list: the ids of the background tasks still running (Claude Code: every `running` entry of the `Stop` payload's `background_tasks`; OpenCode: always, including a child that is still settling). It is never filled in as an empty list when the host gave none.
- **`finishedIds`** is set on a root event that delivers a background completion notice: a Claude Code `<task-notification>` prompt carries its `<task-id>`; on OpenCode a settled child's id is carried on every root event up to and including the next root `turn.end`.
- **`waitingIds`** is set on a root `prompt` for a `<task-notification>` whose summary ends with `is waiting on its own background work`; that id is not in `finishedIds`.
- **`repoRoot`** is the checkout the agent is in. On Claude Code, when the event's `cwd` is in another worktree of the session's repository (same git common directory), that is the worktree's top level, and the event runs from the worktree's own copy of the runtime, so its tools and `.agents/harness.json` apply. A worktree reached through a symlink keeps that spelling. Otherwise it is `$CLAUDE_PROJECT_DIR`, as given, or the git top level of `cwd` when `CLAUDE_PROJECT_DIR` is unset. On OpenCode, it is the git top level of the folder OpenCode set the plugin up for.
- **`sessionId`** is the root session. **`agentId`** is `"main"` for the root agent and the subagent's id otherwise. An identity that cannot be resolved is treated as a root.
- **`stateDir`** is `<git dir>/agent-harness/<tool>/sessions/<host>-<session>/<agent>`.
- **`config`** is the handler's own section of `.agents/harness.json`, read fresh for every event.
- **`deadline`** is the epoch ms after which the result is discarded. **`signal`** aborts at that moment; stop writing state when it does.
- **`receivedAt`** is the runtime's receipt time of the triggering event in epoch ms. A queued OpenCode turn end keeps its completion's arrival time, not the time its run started. It is the dispatch start when the source gave no time.
- **`hostCreatedAt`** is the host's creation time of the event in epoch ms, set only when the host gave a finite positive number (truncated to an integer); on OpenCode that is the completion's `created`. It is absent otherwise.
- **`report(records)`** hands telemetry records to the runtime. A record is an object with a string `name`; optional `sessionId`, `agentId` and `host`, filled from the dispatch context when absent; optional `fields` object of string or integer values; optional finite `timeMs`. Invalid records are dropped and at most 32 are kept per call. The runtime sends one batch per hook call, only after the hook's result exists: on Claude Code from a detached sender started after the output is written, only when the settings give a receiver; on OpenCode from the plugin process after the dispatch result exists. On Claude Code the batch is also capped at 24 KiB and records beyond it are dropped. Sending is bounded by 1 s from the report and is never awaited by the handler. Reports are dropped once the handler's call ends, from a replaced worker, and from a proof, which cannot report. A handler under an older hook-runtime, or a delegated call to an older copy, has its reports dropped.
- **`proof(name)`** runs another handler's named check, such as `verify-pass`, and returns null or a failure text.
- **`failClosed(text)`** arms a deny for the current `tool.before` call. Only there, only while the call is open, and only for a non-empty string; elsewhere it does nothing. After arming, any failure of the handler for that event — a throw, a rejection, an invalid result, its deadline or a dead worker — becomes `{deny: text + "\n\n" + failure line}` instead of the fail-open notice. A clean result keeps whatever result the handler returned, and a clean null passes; the arm is never remembered beyond the event.
- **`trace(outcome)`** names what the handler did, for example `"no-change"`. With `AGENT_HARNESS_TRACE=1`, each event appends a line to `<git dir>/agent-harness/hook-runtime/trace.jsonl` with the timings and every handler's outcome.
- **`stale`** is the text to show if the result is superseded; the result itself is not delivered. Claude Code never uses it, because it never supersedes a result.

Result kinds per event. Any other kind is dropped and reported as a hook failure.

| Event                                   | Accepted result    |
| --------------------------------------- | ------------------ |
| `tool.before`                           | `deny`             |
| `tool.after`, `prompt`, `session.start` | `context`          |
| `turn.end`                              | `block`, `context` |
| `compact`                               | none               |

When several handlers answer, any `deny` wins, and the `block` and `context` texts are joined in handler-name order. The `stale` texts are joined in handler-name order too.

On a block, the runtime calls `ack` once the host accepted it and `release` when it is known not to have been delivered. Charge any limit before returning the block, confirm it in `ack` and refund it in `release`.

**Deadlines.** A handler's deadline is `timeouts[event]`, else `hook-runtime.deadlines[event]`, else 5000 ms. Each event also has a work deadline that the handler deadline cannot pass:

- On Claude Code, the host timeout is the smallest `timeout` the project's settings files give this runtime's hook entry, falling back to the mapped value when no settings file has a runtime entry (an entry without a valid timeout counts as 10 s at `PreToolUse`). The work deadline is the host timeout minus 7 s, which leaves about 23 s for the 30 s `PreToolUse`, about 3 s for the 10 s events and 1793 s for the 1800 s ones.
- On OpenCode, the work deadline of an event is the largest budget among the handlers subscribed to it (each `timeouts[event]`, else `hook-runtime.deadlines[event]`, else 5000 ms), not their sum, even though the handlers run one after another; the host deadline adds 6 s for cleanup. The clock of a turn end starts when its queued entry starts running.

A settings timeout lower than the mapped value shrinks the work deadline with it, which is a path that can pass a gated command: it usually denies at its proof cutoff, but at 10 s the handler can be skipped before it arms. `check` fails on a runtime entry whose timeout differs from the mapped value, naming the found and expected values.

A handler that would start after the work deadline is skipped and reported. Loading a handler is bounded at 2 s.

**Fail open.** A throw, a rejection, a timeout or an invalid result skips that handler, and the host call proceeds. Where the event has a model channel, the model gets `hook <name> failed on <event>: <reason>.`, followed by the handler's `manual` text or `Do this step by hand.`.

- A `tool.before` handler that armed with `failClosed` is the exception: every such failure becomes `{deny: armed text + "\n\n" + the failure line}`. `claude.mjs` also prints the armed text when its own process crashes or is killed after the arm and before it wrote output, so the command is denied rather than run.
- On Claude Code, a `PreToolUse` failure of a handler that did not arm goes out as `additionalContext` with no permission decision, so the command still runs.
- On Claude Code, a `Stop` notice is a `systemMessage`, which only the user sees. A `SubagentStop` notice is sent the same way, as `systemMessage` like a root `Stop` notice, so it reaches the user, not the model. Only a `block` reason reaches the model. `PreCompact` notices are dropped.
- On OpenCode, a notice with no channel of its own, such as one at `tool.before` or after a failed tool call, is added to the system prompt at the session's next `context` hook.
- The Claude Code entry always exits 0.

**Workers.** Each handler runs in its own worker thread, with a pool of up to four per handler. A handler that loops synchronously, in its import or in `handle`, freezes only its own worker. At the deadline the worker is terminated and a fresh one serves later events.

Termination kills only the process groups that the supervisor started for that worker. The bundled handlers start their processes through the supervisor's `spawn` message, which is runtime-internal plumbing and not part of the published interface. A process that a handler starts itself with `child_process` is not tracked and is not killed at the deadline, so such a handler must stop its own children when `signal` aborts.

Before the supervisor takes the gate lock a handler requested for a directory (the verify gate's `gate.lock.*`), it reads the newest lock in that directory. If the lock is unreleased, its holder's `pid` is dead and it was taken less than 24 h ago, the supervisor first terminates the groups the lock records that it may signal; a group that answers EPERM is skipped. The reap is bounded by the requesting event's deadline, or by 2 s when that request has none, and always sends SIGKILL before it gives up. The lock is taken only once those groups are gone; otherwise the acquisition reports the lock as busy.

On Claude Code, on the first SIGTERM, SIGHUP or SIGINT, if `main()` has returned a result that is not yet delivered, its `release` is awaited first, bounded at about 1 s. Then every runtime the run started is closed, including a delegated checkout's copy when that copy has `closeAll`, with a 4.5 s cleanup deadline. Then the process exits 0 by 5 s with empty stdout, and `ack` is never called. An older delegated copy without `closeAll` is cleaned up by the next run.

## Adapters

How each existing adapter meets the environment requirements:

| Requirement                  | Claude Code 2.1.332                                                                                                 | OpenCode 2.4.1                                                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `deny-tool-call`             | `PreToolUse` `hookSpecificOutput.permissionDecision: "deny"` with `permissionDecisionReason`                        | throw `Error(text)` from the `execute.before` tool hook                                                        |
| `identify-tool-calls`        | `tool_name`, `tool_input` and `tool_use_id`; `PostToolUse` or `PostToolUseFailure`                                  | the tool, its arguments and `callID`; the `execute.after` status                                               |
| `context-after-tool`         | `PostToolUse` `hookSpecificOutput.additionalContext`                                                                | in `execute.after` with `status: "completed"`, append `{type: "text", text}` to `input.result.content`         |
| `context-on-prompt`          | `UserPromptSubmit` `additionalContext`                                                                              | the session hook `prompt`                                                                                      |
| `block-turn-end`             | `Stop` or `SubagentStop` output `{decision: "block", reason}`                                                       | on `session.execution.succeeded`, `ctx.session.synthetic({sessionID, text, resume: true})`                     |
| `report-compaction`          | `PreCompact`                                                                                                        | `session.compaction.started`                                                                                   |
| `context-at-session-start`   | `SessionStart` `additionalContext`                                                                                  | system text at the session's first `context` hook                                                              |
| `redeliver-after-compaction` | `SessionStart` with `source: "compact"`, `additionalContext`                                                        | on `session.compaction.ended`, mark the session; at the next `context` hook, append the text to `input.system` |
| `identify-subagents`         | `agent_id` in the hook input                                                                                        | `ctx.session.get` returns `parentID` for a child session                                                       |
| `track-background-work`      | the `Agent` and backgrounded `Bash` results, the `Stop` payload's `background_tasks`, `<task-notification>` prompts | child sessions and their execution events                                                                      |

Event mapping:

| Event           | Claude Code                                                             | OpenCode                                                                                           |
| --------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `tool.before`   | `PreToolUse`                                                            | `execute.before`                                                                                   |
| `tool.after`    | `PostToolUse`, `PostToolUseFailure`                                     | `execute.after` (any status)                                                                       |
| `prompt`        | `UserPromptSubmit`                                                      | session hook `prompt`                                                                              |
| `turn.end`      | `Stop`, `SubagentStop` (except compaction's own `agent_type: ""` agent) | `session.execution.succeeded`, detached and queued per session                                     |
| `compact`       | `PreCompact`                                                            | `session.compaction.started`                                                                       |
| `session.start` | `SessionStart`                                                          | the first event seen for a session the copy serves, and the next `context` hook after a compaction |

Tool kinds:

| Kind    | Claude Code                                  | OpenCode                             |
| ------- | -------------------------------------------- | ------------------------------------ |
| `shell` | `Bash`                                       | `shell`, `bash`                      |
| `edit`  | `Edit`, `Write`, `MultiEdit`, `NotebookEdit` | `patch`, `edit`, `write`             |
| `read`  | `Read`, `Glob`, `Grep`                       | `read`, `glob`, `grep`               |
| `skill` | `Skill`                                      | `skill`                              |
| `other` | everything else, `Agent` included            | everything else, `subagent` included |

A `Read` or `read` of a skill's `SKILL.md` stays kind `read` and carries `skill`/`skillVia: "read"`, so a handler that declares `read` sees it as before. Use `skill` in a handler's `tools` to receive skill calls, and also any such read. A handler that declares only `other` no longer receives a Skill call, because a Skill call is now kind `skill`; declare `skill` (or no `tools` list) to keep seeing it.

Host behaviour to know when you write a handler:

- **Background subagents.** A background subagent can still edit when a root turn ends, which is what `background` is for, and both hosts start a new root turn when a background subagent finishes. A Claude Code `Agent` call with `run_in_background: false` returns the subagent's result in the current turn instead, so no turn end comes while it runs.
- **On OpenCode, a plugin copy serves only the sessions of its own folder.** One OpenCode server can host several projects, worktrees and folders of one checkout. It sets up one copy of the plugin per session folder and sends a session's hooks to that copy only, but every copy receives every session's events. A copy serves a session's turn ends and compactions only when the session's folder is the copy's folder, so each turn end runs once, in the copy OpenCode set up for that folder; a session started in a subfolder is served by the subfolder's copy, which loads the same checkout's handlers. When OpenCode reports no folder, the session is served. When the lookup fails, a copy serves a session that has hook evidence: any of its hooks reached it (its prompt, a tool call or a `context` hook), or one of a known ancestor's, since a subagent's hooks reach its parent's copy. It skips the other sessions' turn ends and compactions, and reads the record again at the session's next execution start, turn end or compaction only while ownership remains undecided; hook evidence, or a later `session.created` folder, can decide it first, and then no further read is made. A slow lookup never skips a tool hook or its deny. A nested checkout or submodule is served by its own folder's copy, not the outer one. The fix is complete on a server only once every checkout it hosts runs 0.2.2: a copy of 0.2.1 still serves every session.
- **On OpenCode, the parent is handed every round of a blocked subagent's work.** That includes the failing round before the fix, and the round after it.
- **On OpenCode, a superseded turn-end result is not delivered as a block.** A result is superseded when a later turn has started before the result is ready. Its `release` is called. If no later turn end is queued and the result has `stale`, that text is sent as a message that does not resume the agent.
- **One-shot `opencode run --standalone` gets no turn-end checks or blocks.** The process exits when the session goes idle, which kills the detached turn-end check, and the turn ends unverified. Use the long-lived server (`opencode serve` or the TUI), or run `node .agents/harness/verify-gate/cli.mjs run` afterwards.
- **On OpenCode, context after a failed tool call is not delivered.** The model gets a notice that it was not delivered.
- **On Claude Code, the runtime follows the agent into a linked worktree of the same repository.** It reads the git top level and common directory of the event's `cwd`, with two git calls that run in parallel, each bounded at 2 s. A `cwd` in another repository, a separate clone or submodule, outside any checkout, or in a worktree without `.agents/harness/hook-runtime/`, gets no output at all. When git cannot answer, `$CLAUDE_PROJECT_DIR` is used. A tool call that moves the agent has its `tool.before` in the old checkout and its `tool.after` in the new one, and `session.start` does not repeat after a move. Commands still see the session's original `CLAUDE_PROJECT_DIR` in their environment. OpenCode's session directory does not move.

## Onboard

1. **Install.** From the installed skill folder, run `node <skill>/assets/hook-runtime/cli.mjs install --repo <repo>`. Without `--repo`, it uses the git checkout around the current directory.
   - It checks Node 24 and that the target is a git work tree. It copies the tool, merges both host configs and writes the lock last.
   - It refuses before writing anything if `.claude/settings.json` or `opencode.json` is not plain JSON, for example with comments. In that case it prints the entries to add by hand.
   - Running it twice changes nothing.
2. **Config.** `"hook-runtime": {}` needs nothing. Add `deadlines` only if a handler without its own `timeouts` needs more than 5 s.
3. **CI.** Add `node .agents/harness/hook-runtime/cli.mjs check` to CI. It exits 1 when a copied file is missing, extra or differs from the lock, when the section has errors, or when a runtime hook entry is missing or its timeout differs from the mapped value (naming the event, the found and expected values and the `update` command). A repo with no `.claude/settings.json` passes: there is no entry to drift.
4. **Commit** `.agents/`, `.claude/settings.json` and `opencode.json`.
5. **Install handlers.** For example, run the `agent-harness-verify-gate` Onboard.
6. **Verify live.** Start a new session on each host the repo uses, then:
   - make one edit and let one turn end;
   - run `node .agents/harness/hook-runtime/cli.mjs capabilities` and confirm the host's adapter meets every requirement;
   - confirm that the handlers' effects show up and that no `hook ... failed` or `was not loaded` notice appears.
   - For timings, set `AGENT_HARNESS_TRACE=1` and read `trace.jsonl`. `AGENT_HARNESS_SEND_BUDGET_MS` (a positive integer of ms that replaces the telemetry send windows) is for tests only; do not set it in a repo in use.

## Update

1. **Update.** From the newer skill folder, run `node <skill>/assets/hook-runtime/cli.mjs update --repo <repo>`.
   - It replaces a copy whose files all match its lock, removes files the new version no longer has, rewrites the lock entry, merges the host configs again, and sets each of its own hook entries' `timeout` to the mapped value.
   - When it changed a timeout, it prints `restart Claude Code sessions, or review the hooks in /hooks, so the new timeouts apply`: a running session can keep the hook snapshot it started with, including an old timeout.
   - It refuses on an edited, missing or extra file, naming it. Restore the file with `git checkout -- .agents/harness/<tool>/<file>`, or delete the tool folder and its lock entry and install again. There is no override flag.
   - `install` refuses when a different version is installed, so use `update` for that.
2. **Review** the diff of `.agents/` and the host configs.
3. **Check.** Run `node .agents/harness/hook-runtime/cli.mjs check`; it also fails on a runtime hook entry whose timeout is not the mapped one.
4. **Restart host sessions.** OpenCode reloads the hook-runtime plugin when files in its plugin folder change, at its next request (handler workers load again with it); if a session still runs the old copy, restart OpenCode. An update that changes only a handler tool (for example the verify gate alone) does not touch the plugin's files, so restart OpenCode for it. Claude Code loads the runtime for each hook call.

In the skill's own source repo, `assets/hook-runtime/` is generated from TypeScript under `modules/hook-runtime/src/hook-runtime/`; edit the source, never the assets. When you change it, bump `version` in `modules/hook-runtime/src/hook-runtime/tool.json` by hand and rebuild. Nothing enforces the bump yet. The lock's per-file hashes still show an outdated copy in a target repo.

## Remove

1. Remove the handlers first, for example the verify gate. They do nothing without the runtime.
2. Delete `.agents/harness/hook-runtime/`, the `hook-runtime` entry in `.agents/harness/lock.json` and the `hook-runtime` key in `.agents/harness.json`.
3. Delete the hook entries in `.claude/settings.json` whose command is `node "$CLAUDE_PROJECT_DIR/.agents/harness/hook-runtime/claude.mjs"`, and `./.agents/harness/hook-runtime/opencode` from `plugins` in `opencode.json`.
4. Delete the `check` step from CI.
5. Optionally, delete `<git dir>/agent-harness/`.

Before starting an agent in a clone you do not trust, read its `.claude/settings.json`, `opencode.json`, `.agents/harness.json` and `.agents/harness/`, and the scripts the `verify-gate.command` in `.agents/harness.json` runs: these hooks run code on every tool call, and that command runs on the first edit and at every turn end.
