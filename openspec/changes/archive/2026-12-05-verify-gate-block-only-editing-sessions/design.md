## Context

`src/verify-gate/handler.mts` `turnEnd` runs a full check at every turn end. A failure is charged in
the session's block ledger and returned as a `block`. The only exception is a root turn end with
running subagents (`background > 0`), which gets an uncharged notice. The gate does not know whether
the agent ending its turn changed anything. In #108 a read-only re-reviewer was blocked on another
task's half-written files (issue #149). #148 removes that usual trigger, since it denies a second
writable subagent, but a root reviewer such as `claude -p` with no edits is still blocked.

The hook runtime already gives the handler a per-agent state folder:
`<git dir>/agent-harness/verify-gate/sessions/<host>-<session>/<agent>/` (`ctx.stateDir`). On both
hosts a subagent shares the root's session id and has its own agent id. The handler already acts on
`tool.before` and `tool.after` for the `shell` and `edit` kinds, and writes a before-image of the
task files per shell or edit call.

## Goals / Non-Goals

**Goals:**
- Block a failing turn end only for an agent that edited files in this worktree; for the root, when
  any agent of the session did.
- Notice the edits a shell command makes, not only those of edit tools.
- Keep every current block for agents that edit, and fail toward blocking when unsure.

**Non-Goals:**
- Telling which agent caused a given failure. A marked agent answers for the whole tree, as today.
- Denying parallel writers (#148).
- Changing the block ledger, failure identity, the background notice or the run record fields.

## Decisions

**D1. Per-agent `edited` marker.** The first edit an agent makes writes an empty file `edited` into
its `ctx.stateDir`. The marker is never removed during the session. A resumed session with the same
id keeps it, and old session folders are left to the existing state cleanup.
Alternative: a list of agents in one session-level JSON file. Rejected: it needs a lock for
concurrent writers, while separate files need none.

**D2. Edit sources.**
- Edit kind: a `tool.after` with `kind === 'edit'` and a non-empty `event.files` marks the agent. Files
  outside `editFiles` count too: `editFiles` picks which edit runs happen, not who answers for the
  tree. This happens before the edit-run logic, so `edit-skipped` and contended runs still mark.
- Shell kind: at `tool.before`, an agent without a marker records a worktree fingerprint for the call,
  in `calls/<callId>.fp`, next to the existing before-image. At `tool.after`, including after a failed
  call, it recomputes the fingerprint. A difference, or an error either time, marks the agent. The
  `.fp` file is deleted at `tool.after` and pruned by the existing `pruneCalls` age rule.
- A marked agent skips the fingerprint entirely.

**D3. Fingerprint.** `git rev-parse -q --verify HEAD` (empty on an unborn branch, so its exit code is not an error), then
`git status --porcelain=v1 -z --untracked-files=all --no-renames`, both on the real
index with `GIT_OPTIONAL_LOCKS=0`, through `ctx.spawn` (or `localSpawn` in process). Then a sha256
over the HEAD id and the status output. HEAD is needed because a merge, reset or checkout on a clean tree leaves the status output empty before and after. The hash also covers `path, size, mtimeMs, ctimeMs` from `lstat` of each listed path (`missing` when
the path is gone). The output alone misses a second write to an already-modified file; the `lstat`
data catches it. The fingerprint is taken without the gate lock: it only reads, and `GIT_OPTIONAL_LOCKS=0`
keeps git from refreshing the real index.
Alternatives: the content key (`tree.mts`). It needs the gate lock and a private index, so it would
wait behind a running check. A command-text allowlist is unreliable. Counting every shell call as an
edit does not fix the reviewer case. See `brainstorm.md`.

**D4. Who the turn end checks.** A subagent (`agentId !== 'main'`) checks `<stateDir>/edited`. The root
checks `<session folder>/*/edited` (`toolDirOf`'s session folder is `dirname(ctx.stateDir)`). Root
orchestrators answer for their subagents' edits, which is today's behaviour for them. At an agent's own turn end, before the run, every `.fp` still in its `calls/` folder comes from a shell call that never reached `tool.after`: an interrupt, a dead worker, or a call that another hook or a permission prompt denied. The gate compares each with a fresh fingerprint, marks the agent on a difference or an error, and deletes the file either way. A denied call that changed nothing therefore does not mark. Only the ending agent's own files are settled, never another running agent's; a subagent's leftovers are settled at its own turn end, before the root's.

**D5. Turn-end outcome.** The order of the checks:
1. A root with `background > 0` gets the background notice, as today. It is uncharged.
2. Otherwise, without a marker, `charging` is false. A failure returns
   `{ context: "verify: <cmd> fails, but this agent edited no files, so this turn end is not blocked. <body>" }`
   with no `stale`, no ledger charge and so no `block_n` or `block_limit` in the run record. The text
   says "agent" for both roots and subagents. For a root it means the root's whole session.
3. Otherwise the turn end is charged and blocked as today.
The run itself is unchanged: it still writes the pass record on a pass and deletes it on a failure,
and the marker check happens before `runGate`, so `onFailure` is not passed for an unmarked agent.

**D6. Module split.** The fingerprint and marker helpers go into `src/verify-gate/lib/edits.mts`, with
`edits.test.mts`. Biome's limits on function size and complexity keep `handler.mts` changes to a few
calls.

**D7. Versioning and docs.** Bump `src/verify-gate/tool.json` to `0.6.0`, a minor bump for a behaviour
change, in the first task that changes `handler.mts`, and run `pnpm run harness:update` after each code task so the installed copy matches. Update the Turn end section of
`skills/agent-harness-verify-gate/SKILL.md` with the read-only notice (on Claude Code a root notice is a `systemMessage` the user sees, as for the background notice), the edit rule and the limits listed below.

## Risks / Trade-offs

- [Another agent writes during a read-only agent's shell call] → The read-only agent is marked and
  blocked later, as it is today. This errs toward a block, never toward a missed one. Documented as a
  limit.
- [Writes by a tool that is neither the edit nor the shell kind, such as an MCP tool that writes files] → They do not mark the agent. The verify gate declares only the `shell` and `edit` kinds. Documented as a limit.
- [A parallel writer, the case of #108] → This change alone does not cover it: the reviewer's own test runs overlap the writes. #148, which denies a second writable subagent, covers it. This change covers read-only agents whose shell calls see no other writer, such as root reviewers (`claude -p`) and reviewers run after the writer finished.
- [Edits made outside any tool call, such as a user's editor, or a background process started earlier
  that writes after its shell call returned] → They do not mark the agent. That is the point: the agent
  did not make them. A background writer the agent started is a gap, documented as a limit.
- [Writes to ignored files, such as `node_modules` from `pnpm install`] → `git status` does not list them, so they do not mark the agent, though they can break the check. Documented as a limit.
- [A reviewer's own command rewrites an already-modified file with the same bytes, as a build or `pnpm run check` may] → The mtime changes and the reviewer is marked. Fails toward a block. Documented as a limit.
- [A failed edit call (`ok: false`) that reports a repo path] → It marks the agent, although perhaps nothing was written. Fails toward a block. Documented as a limit.
- [A pending `.fp` settled late] → It is compared at the agent's turn end, so any write between the unfinished call and that turn end, by another agent or the user's editor, marks the agent. Fails toward a block. Documented as a limit.
- [A pending `.fp` never settled] → A subagent that dies before its turn end, or a `.fp` older than an hour that `pruneCalls` removes first, leaves a write of that one unfinished call unseen. Fails open, rare. Documented as a limit.
- [A shell event without a `callId`] → No fingerprint can be paired, so the missing before-file marks the agent (fail closed). Both hosts send a call id today. Documented as a limit.
- [Extra latency per shell call] → Two `git status` calls, only until the first edit. Read-only agents
  pay it on every shell call. On this repository it is tens of milliseconds, inside the 5 s
  `tool.before` budget. A timeout marks the agent, which fails closed.
- [The root no longer blocked when only a dead subagent folder exists] → Not possible: a marker is
  never removed during the session.

## Migration Plan

None. Existing session folders have no marker, so an agent in a session that is running when the new
version installs counts as read-only until its next edit. That edit is marked, and a turn end after
it blocks as before. Rollback means reinstalling the previous tool version. The leftover `edited`
files are ignored by it.

## Open Questions

None.
