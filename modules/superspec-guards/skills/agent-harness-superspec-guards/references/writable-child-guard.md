# Writable-child guard

The handler denies a second writable child while one is still running in the same session, so two
agents never edit one checkout at once. It needs no rule file and no config key. It runs on Claude Code and
OpenCode, not on Codex CLI, whose subagents it does not guard, with or without a conductor run mark. It needs hook runtime 0.8.0 or newer, which adds the event
fields it reads (`launch`, `backgroundIds`, `finishedIds`, `waitingIds`); update the runtime first, then
the tools.

## What starts a child

- The in-session subagent tool: Claude Code `Agent` or `Task`, OpenCode `subagent` or `task`. A Claude
  Code call with `isolation: "worktree"` or `"remote"` is not a child start.
- A shell segment whose program is `claude` with `-p` or `--print`, or `opencode` with `run`. The
  program is found at a command position, so `grep -r "claude -p" docs` is not a start. Segments inside
  `(…)`, `$(…)`, backticks and a heredoc fed to `bash` or `sh` count. A lone `&` marks the segment
  before it as backgrounded; `>&`, `<&`, `&>` and `&>>` do not.
- A continuation: Claude Code `SendMessage` (target `to`) or an OpenCode subagent call with `sessionID`,
  when the target is a child the session recorded and has no open entry. It is checked like a new start
  with the recorded role.

## Roles

| Role     | Which starts                                                                                                                                                                                                                                                                                                                                                                                                             | Denied                                                                                                                                                 |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `search` | Claude Code `Explore`, `Plan`, `claude-code-guide`, `web-fetch`; an agent file (`<repo>/.claude/agents/<type>.md`, else `~/.claude/agents/<type>.md`) whose `tools` names none of `Edit`, `Write`, `MultiEdit`, `NotebookEdit`, or whose `disallowedTools` names all four; OpenCode `explore`, or an agent whose definition denies edits (`permission.edit: "deny"`, or `tools` turning `edit`, `write` and `patch` off) | never by this guard, never recorded (in a conductor run the foreground check of the conductor guards, when installed, denies a background start first) |
| `review` | `claude -p … --permission-mode plan`; `opencode run --agent <a>` where `OPENCODE_CONFIG_CONTENT` in the same segment sets `agent.<a>.permission.edit` to `"deny"`; a subagent call marked `<!-- superspec:child-role=reviewer-docs -->` or `<!-- superspec:child-role=reviewer-implementation -->`                                                                                                                       | while a `writer` is open                                                                                                                               |
| `writer` | every other start: a fork, a plugin type, an unknown type, an unreadable definition, `claude -p` without plan mode; a subagent call marked `<!-- superspec:child-role=writer -->`                                                                                                                                                                                                                                        | while a `writer` or `review` is open                                                                                                                   |

A marker is the first non-whitespace line of an in-session subagent call's `prompt`, exact (trailing
whitespace aside). It wins over the in-session agent rules of the `search` and `writer` rows, never over
a shell call's role; a continued child keeps its recorded role.

A shell call with several child segments takes the strongest role. From the root, every open entry of
the session counts. From a subagent, only the entries that subagent started count, so a writer's own
helper is allowed.

## Deny texts

```text
superspec-guards: <role> <tool> started <hh:mm:ss> (<age> ago) is still running in this session; wait until it finishes before starting another <writable child|review>.
```

It names the oldest counting entry (a `writer`, for a denied review) and `<tool>` is `Agent`,
`subagent`, `Bash` or `bash`. The time is local; the age is `4m12s`, or `1h05m` from one hour. A denied
writer adds `A search (an Explore agent) may still start.`

A child started with a trailing `&` is always denied, because the host cannot report when it ends:

```text
superspec-guards: a child started with a trailing & cannot be tracked; run it in the foreground or with the host's background option (run_in_background on Claude Code).
```

A denied shell call does not reach the command gates. A recorded shell start that a gate then denies is
removed before the deny is returned.

## When an entry closes

Each allowed `writer` or `review` start is an entry in the rule-engine session file (at most 32, with
`known` and `ended` lists of 32 each). An entry closes by the first of these:

1. Its own `tool.after` without `launch.background`, whatever the outcome. A background launch records
   the id and keeps the entry open.
2. A host report for its id: a `finishedIds` on a root event (a Claude Code `<task-notification>`; on
   OpenCode the child's `<background-result>` once it has settled), or the result of `TaskStop` for
   that id. Continuations are matched by id only.
3. A root `turn.end` whose `backgroundIds` does not list it (an entry without an id: an empty list). An
   entry the root started that never recorded `background` closes at any root `turn.end`. Only entries
   started before the runtime received that turn end close. A root `turn.end` without `backgroundIds`
   closes nothing by the list rule.
4. A subagent's `turn.end`: a background entry that subagent started closes at the turn end of the
   context with the entry's id; every shell entry and every id-less entry the subagent started closes
   at the subagent's own turn end. A root-started entry never closes at its child's own turn end,
   because a hook may block that turn end and the child then continues.
5. The cascade: when an entry with id X closes by rule 1, 2 or 3, every entry started by X closes too.
6. The maximum age of 3 hours, or a Claude Code root `session.start` that is not after a compaction.

A Claude Code agent that reports `is waiting on its own background work` arrives as `waitingIds`. Its
entry is marked waiting and stays open past root turn ends; it closes by `finishedIds`, `TaskStop`, the
cascade, the maximum age or a session start. There is no task-output tool on Claude Code, so a running
child cannot be read; stop it with `TaskStop` or wait for its notice.

## Fails open

When the guard cannot decide (no call id, a lost session lock, a failed read), the call is allowed
and its `tool.after` carries `superspec-guards: the writable-child guard could not run (<reason>); start one
writable child at a time by hand.` A search, a denied call and a failure while applying `finishedIds`
add no notice. On a missing call id this guard does not deny, while the foreground check may deny
first whatever the call id. A `tool.after` with no `launch` key (an older runtime) keeps the entry open
and adds the notice.

## Known limits

- A read-only subagent that keeps `Bash` may start a `claude -p` writer while the root's writer runs,
  because a subagent counts only its own entries.
- A foreground `Bash` that the host moves to the background on its timeout closes at its `tool.after`
  while it still runs.
- A child started by another tool is not seen: T3 `delegate_task`, a script.
- A start refused by a permission rule or another handler, or denied by a gate through the fail-closed
  path, has no `tool.after`. Its entry closes only at a turn end (the root's, or its starter's) and
  denies its own retry until then.
- A subagent's background shell child closes at that subagent's turn end though it keeps running.
- Rule 4 and the cascade close a subagent's children at a subagent turn end a hook may still block;
  the blocked context then continues with its helpers no longer counted.
- OpenCode: a blocked child resumed after the root's next turn end stays listed while it settles and
  closes only at a later root event. A headless run may exit first and leave the entry in a session
  file no later run reads.
- A waiting Claude Code agent whose final notice never comes stays open until the 3-hour maximum age.
- A background child with no id closes only at a root turn end that lists no background task, or at the
  maximum age.
- A child inside a masked string is not seen: `bash -c '…'`, `sh -c '…'`, `eval '…'`, a `case` arm. A
  heredoc fed to `bash` or `sh` is handled.
- OpenCode `explore` is trusted as a search though it can write.
- A role marker is trusted: a writable agent started with a reviewer marker counts as `review`.
- Two custom read-only agents without a `tools` list count as writers and may deny each other.
- A failed OpenCode call drops the fail-open notice, since a failed start ran nothing.
