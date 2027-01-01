## Context

The hook runtime maps the events of Claude Code, OpenCode and Codex CLI to `tool.before`, `tool.after`, `turn.end` and `session.start`. On Claude Code and Codex every hook event is its own process (`lib/hook-entry.mts`); on OpenCode one plugin lives in the server process (`lib/opencode-hooks.mts`, `lib/opencode-dispatch.mts`). Nothing of a started call outlives the host today. `brainstorm.md` holds the probes: a killed host sends no result event, a resumed session keeps its id, and Claude Code already tells the model about the root agent's unknown calls.

Constraints: see the Outcome section of `brainstorm.md`.

## Goals / Non-Goals

**Goals:**
- After a crash or stop, the resumed root agent knows which calls have an unknown outcome, once per call and without claims the runtime cannot back.
- Each recovered call is counted once in telemetry.
- No cost in a hook's result: a failure to record or to read changes nothing else.

**Non-Goals:**
- Work a finished call left behind: a background shell command or subagent whose launch result arrived is not reported.
- A forked session, which gets a new id, and a machine that lost power before the file reached the disk.
- Finding out what happened to a call, or blocking its repetition.
- Correcting the host's own text in the conversation.

## Decisions

### D1. One file per started call

`<git common dir>/agent-harness/calls/<host>-<root session>/<name>.json`, where `<name>` is the first 32 hex digits of `sha256(agent + "\0" + call id)`. The common dir is used because a session may move between worktrees, as for the usage ledger. The folder name follows the ledger's rule; that rule and the cached lookup of the common dir move from `usage-ledger.mts` to `lib/session-folder.mts`, which both use. The usage ledger keeps its paths.

```json
{"v":1,"id":"toolu_01","agent":"main","tool":"Bash","kind":"shell","input":"gh workflow run deploy.yml","at":1798778079287}
```

- `input` is one line of at most 200 characters (code points, whitespace runs collapsed, `…` at the end when cut): the command of a shell call, the event's `files` joined by `, ` for an edit (`a file outside the repository` when there are none), the JSON of the input for anything else.
- `at` is the time the runtime received the event.
- `owner` is only set on OpenCode (D5).
- The file is created with mode `0600`. Parallel hooks never write the same file, so no lock is needed. A file that does not parse or lacks a field is ignored.
- A call is kept when its kind is `shell`, `edit` or `other` and its call id is a non-empty string.

`lib/started-calls.mts` owns the folder. None of its functions throws.

### D2. When a file is written and removed

| Event | Action | Moment |
|---|---|---|
| `tool.before` | write | after the handlers answered, when the answer is no deny, before it goes to the host |
| `tool.after` | remove | on receipt, before the handlers run |
| `turn.end` | remove the agent's files with `at` before the turn end's receipt time and the same `owner` | on receipt, before the handlers run |
| root `session.start`; on Claude Code and Codex not after a compaction | read, report, remove | D3 |

- Writing before the answer leaves no gap in which the call runs unrecorded. Writing after the handlers keeps a denied call out.
- Removing first matters because a `tool.after` or `turn.end` handler may run a verify command for minutes, and a crash then must not make a finished call unknown.
- On Claude Code and Codex the removal is the first thing the entry does, before it looks for the event's checkout, and it goes through the session's own checkout (`CLAUDE_PROJECT_DIR`; on Codex the process's working directory). A command may have moved the session to another repository, whose events are skipped, or to a worktree without the runtime. The common dir is the same for every worktree, so a copy the event is delegated to finds nothing left to remove.
- A call that no copy handles (its folder is in another repository or outside any checkout, or in a worktree without the runtime) still runs, so the entry records it in the session's own checkout before it gives the empty answer.
- On OpenCode the same `owner` (D5) keeps a turn end from deleting calls of an earlier server process that were not handed over yet. On the command hosts no process can be told apart, see Risks.
- On an OpenCode turn end the receipt time is the time the completion arrived, since the dispatch is queued and a call of the next round may already have started.
- On Claude Code and Codex a session start after a compaction reads nothing: calls of background subagents may be running in the same process. On OpenCode `owner` leaves such calls out, and the first start of a new server process can carry the compaction mark of the earlier one, so it recovers either way.
- On Claude Code the write also happens on the path that skips handlers; that path still loads none.
- When a dispatch of `tool.before` fails open, the call runs, so it is kept; when it fails closed, it is not. A hook that the host kills, or that crashes outside the dispatch, writes nothing.

### D3. Recovery at a root session start

1. Read the session's files. No file means nothing to do.
2. Put the notice (D4) in front of the handlers' context, so a host that cuts long context keeps it. On Claude Code and Codex a dispatch that throws still answers with the notice, beside the failure notice.
3. When the notice was handed over, remove the files and send one record per file this process removed (D6). Two processes that start at once therefore count a call once.
4. Delete folders of other sessions whose modification time is older than 90 days. Adding and removing a file updates it, so a folder in use is never old.

"Handed over" is, on Claude Code and Codex, the write of the hook's output, and on OpenCode the `context` hook that took the queued text. A crash before that leaves the files for the next start. When every call is left out of the notice, step 3 runs all the same.

For the command hosts step 3 is added to the function that `MainResult.usage` already returns for work after the output. The field keeps its name, because the entry of another release may call it.

### D4. The notice

```text
hook-runtime: 2 tool calls of this session had started when it was interrupted, and no result was recorded. Their outcome is unknown: each may have finished, failed, or still be running as a local process or a remote job.
- Bash: gh workflow run deploy.yml (started 2027-01-01T04:34:39Z)
- mcp__mail__send: {"to":"team"} (started 2027-01-01T04:35:02Z, subagent a1)
Before you repeat one of them, check the state: running processes, changed files, job status, the pull request and its checks. If the conversation shows such a call as aborted, rejected or failed, that is not known either.
```

It lists calls by start time and at most the 10 newest, then `- and <n> earlier calls`. The singular form is used for one call. `lib/unknown-calls.mts` builds the text and the records as pure functions.

**Left out** is a call the host reports itself. `HookHost` gets the optional `reportsUnknownCall(call, env)`; only Claude Code has it. It is true when the call's agent is `main` and the version in `AI_AGENT` (`claude-code_<major>-<minor>-<patch>_...`) is at least 2.1.332, or at least 2.1.354 when `CLAUDE_CODE_REMOTE` is `true`. Without a readable version the notice is given: a repeated hint does less harm than a missing one.

*Alternative:* follow the issue and leave it out only in cloud sessions from 2.1.354. Every local resume on current versions would then tell the model the same thing twice.

### D5. OpenCode

- The file is written at the end of the `execute.before` hook, when the merged result is no deny and the session is not foreign. The plugin remembers the call's owner by session and call id, so `execute.after` removes the right file even when the identity was corrected in between, and also after the plugin was disposed. Without that memory it uses the identity of the gate.
- Removal in `execute.after` comes before the `disposed` check: a plugin that is being reloaded still sees the results of its running calls.
- `owner` is a random token kept under `Symbol.for('agent-harness.calls-owner')` on `globalThis`. It is the same for every plugin instance of one server process. Recovery skips files with the own token: after a plugin reload those calls are still running. A process id would not do, since a server in a container often has the same one after a restart.
- Recovery runs in `sessionStart` where `isSettledRoot` holds. The notice is queued before the handlers' context; the `context` hook that flushes the queue finishes step 3 of D3.

### D6. The event

`harness.unknown_call`, one record per recovered call, `timeSource` `record` (the time of the recovery):

| Attribute | Type | Presence | Values |
|---|---|---|---|
| `event.name`, `event.version`, `session.id`, `agent.id` | as in the other events | always | `agent.id` is the agent that made the call |
| `agent.host` | string | always | `claude-code`, `opencode`, `codex` |
| `tool` | string | always | free: the tool's name as the host gives it |
| `kind` | string | always | `shell`, `edit`, `other` |
| `age_ms` | int | always | milliseconds from the start of the call to the recovery, at least 0 |
| `reported_by` | string | always | `runtime` when the notice covers the call, `host` when it was left out |

A call beyond the 10 listed ones counts as `runtime`. No attribute carries the input. Records go out in reports of at most 32, on Claude Code and Codex by the detached sender and on OpenCode from the plugin, with the deadline of a usage report (`usageDeadline`), so the test send budget applies.

## Risks / Trade-offs

- [A call that ended without a result event is reported as unknown when the host dies in the same turn, for example a declined permission on Claude Code or a failed `apply_patch` on Codex] → the notice claims only that no result was recorded, and the agent's next turn end closes such calls. Without one the call is counted even after a normal quit, for example when the user declines a permission on Claude Code and then leaves.
- [A subagent that was stopped or failed on OpenCode sends no turn end, and only the same agent's turn end closes a call] → a call of it without a result can be named after a later restart; the notice names the subagent and the start time.
- [On Claude Code and Codex a `session.start` hook that the host kills hands nothing over, and the next turn end then closes the calls unreported] → handlers are bounded well below the host's timeout, and a dispatch that throws still gives the notice. The same loss happens when a session is resumed in a worktree whose runtime is missing or older: that copy gives no notice, as for every other event there.
- [On OpenCode the notice is in one model request only, as every startup text, while the host's `aborted` stays in the conversation] → it is there when the model makes its first decision after the restart; the skill names the limit.
- [Another live process works on the same session] → its running calls would be named; the notice says they may still be running.
- [On OpenCode a session whose root identity is not settled at its start recovers nothing] → a lookup miss is rare; the calls stay, and the next start of the server reports them.
- [A command may hold a secret] → the file stays in the local git folder with mode `0600`, holds at most 200 characters and is removed with the result; the notice shows the model only what it wrote itself.
- [The Claude Code rule goes by version, and a later release could drop its text] → the version the adapter is verified on is bumped after a check, and the skill names the rule.
- [Two more file operations and a `git rev-parse` per tool call on Claude Code] → a few milliseconds beside the start of a Node process.

## Migration Plan

Additive. A repository gets it with the next `hook-runtime` release; going back leaves files that nothing reads and that may be deleted.

## Open Questions

None.
