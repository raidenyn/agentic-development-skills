## Context

`conductor-phase-open` is a hooked-rules stop predicate (`src/hooked-rules/handler.mts` › `stop`, `conductorPart`). At a main-context `turn.end` with `background` 0, it reads the run mark of the event's own checkout (`readRunMark` in `src/hooked-rules/lib/run-mark.mts`). It blocks once per `launchKey`+`phase` while `handoff` is `null`, recording the phase in the session file's `runStops`.

The task thread is not the only main context in that checkout. The Superspec schema's reviewers (`claude -p … --permission-mode plan`) and its writable fixer (`opencode run --agent build`) run there as sessions of their own, so they are held too (issue #129). Their hook events reach the same handler with their own `ctx.sessionId`. The Claude adapter drops a payload without `session_id`, and OpenCode always sets one, so `ctx.sessionId` and `ctx.host` (`HostName`: `claude-code` or `opencode`) are present on `tool.after` and `turn.end` on both hosts.

Constraints:
- The handler must not spawn a process, and it reads the git layout from disk (`checkoutRoot`, `checkoutGitDir`).
- The run mark's contract says only `task-run` writes it. The handler must not write into it.
- On OpenCode, `opencode run` without `--standalone` runs its session inside the shared service, so the handler sees the service's environment, not the child CLI's.
- `src/hooked-rules/tool.json` declares tools `["shell", "skill"]`, so the handler receives `tool.after` for shell calls on both hosts. `ok` is true for a Claude `PostToolUse` and for an OpenCode shell call with exit code 0.
- `task-run` rewrites the whole mark with `… > "$mark.tmp" && mv "$mark.tmp" "$mark"` at every phase start, hand-off and resume. Each write is a single shell call of the task thread, and each `mv` gives the mark a new inode.

## Goals / Non-Goals

**Goals:**
- Hold only the session that owns the run. Reviewer and fixer sessions in the same checkout end their turn normally and record nothing.
- Work on Claude Code and OpenCode without changing how nested sessions are started. INTEGRATION.md's recipes stay unchanged, and starting a reviewer outside the worktree is no longer needed.
- Keep the run mark, the session file shape and every existing scenario of `conductor-phase-stop` for the owner.

**Non-Goals:**
- Changing the finalize predicate, the hook runtime, or INTEGRATION.md.
- The OpenCode fixer escaping to the shared service (#130).

## Decisions

### D1. Owner record next to the mark, bound to the mark's file identity

`<git dir>/agent-harness/conductor-run.owner.json`, where `<git dir>` is the directory `readRunMark` uses (`checkoutGitDir`):

```json
{ "launchKey": "o/r#129 attempt 1", "phase": "plan",
  "mark": { "ino": 1234567, "mtimeMs": 1796300000000.5, "size": 241 },
  "host": "claude-code", "sessionId": "…" }
```

Only the hooked-rules handler writes the record. It is valid when it is a JSON object with non-empty strings `launchKey`, `host` and `sessionId`, a `phase` of `plan` or `implement`, and `mark` an object of three finite numbers. It is read with the mark's reading rules: non-blocking, a regular file, at most 65,536 bytes, fatal UTF-8 decoding, a JSON object. Factor the open-fstat-read loop of `readMark` into one helper that both readers use, and have it also return the `fstat` result. `readRunMark` keeps its signature. A new `readRunMarkWithId` (or an extra field on an internal result) returns the mark together with its identity `{ino, mtimeMs, size}` from that `fstat`.

The record **matches** the current mark when its `launchKey`, `phase` and all three `mark` numbers equal the mark's. A record that does not match is stale.

*Why a separate file:* writing into the mark would break its "only `task-run` writes it" contract (the earlier change rejected writing `blockedAt` into the mark for that reason). The session file is per session, but every session in the checkout must see the owner.

*Why the file identity:* `task-run` rewrites the mark at the start of every phase, at every hand-off and on resume after Ask the owner, each time with a new inode. Binding the owner to the identity means each rewrite is claimed again, by the session that wrote it. So a task thread whose session restarted or resumed under a new id becomes the owner again at its next mark write. The `launchKey` and `phase` fields stay in the record for readability and as an extra check.

### D2. Claim on a successful main-context shell `tool.after`

In `handleEvent`, `case 'tool.after'`: after the `event.ok !== true` check, call `claimRun(env, event, ctx, options)`, then return `deliver(…)` as today. `claimRun` acts only when all of these hold:

- `isRoot(ctx)`, `event.tool?.kind === 'shell'`, and `ctx.sessionId` is a non-empty string;
- `options.stops` includes `conductor-phase-open` and at least one loaded rule lists it (the same `loadChecked(env.load, ctx, options)` that `stop` uses);
- the mark exists and is valid (any `handoff`);
- the owner record is absent, unreadable, invalid, or does not match the mark.

When it acts, it checks `expired(ctx)` once more. It then writes `{launchKey, phase, mark: identity, host: ctx.host, sessionId: ctx.sessionId}` to `conductor-run.owner.json.<pid>-<random>.tmp` in the same directory and renames it over the owner file. It never replaces a matching record, so a reviewer's shell calls cannot take a run the task thread owns.

The whole claim, the rule load and the mark read included, runs inside one `try` that drops every error. A damaged mark is reported at turn end, and a rules-folder error is reported by `deliver`. The `tool.after` result is always `deliver`'s.

*Why it binds the right session:* every mark write is one shell command of the task thread, and that command's own `tool.after` is the first event to see the new identity. A reviewer or fixer runs only inside a later foreground shell call of the task thread, after the claim.

*Why shell only:* the mark is only ever written by a shell command, and limiting the claim keeps the extra read off skill events.

### D3. Owner check at turn end

`stop` reads the mark with its identity, and, when `handoff` is `null`, reads the owner record, both outside the lock. An unreadable or invalid owner file is no owner; it is not a `StopError`. A new helper decides `ownedElsewhere`: the record matches the mark, and its `host`+`sessionId` differ from `ctx.host`+`ctx.sessionId`.

- `conductorPeek` becomes `mark !== null && mark.handoff === null && !ownedElsewhere`. A session that does not own the run therefore takes no session lock for the conductor, and its finalize peek and part are unchanged.
- When the conductor part is skipped this way, nothing is recorded in `runStops`.
- In every other case (the record matches and names this session, or there is no matching record), the predicate behaves exactly as today.

To stay within the function-size limits, pass the conductor inputs to `stopWrite` and `conductorPart` as one object (for example `{ mark, rules }` with the owner decision applied before), rather than adding parameters.

### D4. Docs

- `skills/agent-harness-hooked-rules/SKILL.md` › Conductor phase stop: replace "any main-context session in a checkout whose mark has an open phase is held once per phase" with the owner rule, and add a bullet on the owner record and the claim.
- `skills/task-run/SKILL.md` › Run mark: say that the session that writes the mark owns the run, that reviewers and fixers it starts in the worktree are not held, and that each mark write is its own foreground shell call, never run alongside another call or while a background reviewer runs.

### Alternatives

An environment variable for child sessions does not reach the OpenCode shared service. A first-turn-end claim binds the reviewer, whose turn ends first. A session id written by `task-run` cannot be learned by the agent on both hosts. A claim keyed only by `launchKey`+`phase` would leave a restarted task thread unheld for the rest of the phase. See `brainstorm.md`.

## Risks / Trade-offs

- [The claim misses a mark write (the event expires, or a write fails)] → the owner record does not match the new mark. The turn end holds as today, and the task thread's next shell call claims. The narrow risk is a reviewer started by the very first shell call after the failed claim: its own shell calls could then claim the phase until the task thread rewrites the mark. `task-run` runs several shell commands between writing the mark and starting a reviewer, so this needs several claims in a row to fail.
- [The task thread's session gets a new id in the middle of a phase without writing the mark (a crash and resume, `/clear`, a provider restart)] → today the new session is held once, because `runStops` is per session. With this change the matching owner record names the old session, so the new one is owned elsewhere and is not held until its next mark write (the next hand-off or phase). The handler cannot tell a restarted owner from a reviewer, so this is an accepted limit. The model switch before implement is not affected, because apply step 3 rewrites the mark.
- [A mark write run in parallel with another call] → on Claude Code a thread can run several Bash calls at once or start a reviewer in the background. A reviewer's shell call could then finish first and claim. `task-run`'s Run mark section therefore says to write the mark in its own foreground shell call, never alongside another call or while a background reviewer runs.
- [OpenCode treats a subagent as a root when its parent chain cannot be walked] → such a subagent could claim, but only when no record matches the mark. It cannot replace a matching record, and the next mark rewrite claims again.
- [Two sessions claim the same new mark at the same instant] → the last rename wins. Only the task thread writes the mark, and it is blocked in its own shell call while a nested session runs, so this needs a nested session to make a shell call during the mark write itself.
- [Filesystems with coarse mtime, or reused inodes] → identity is the triple, and `mv` of a fresh temp file changes the inode on every local filesystem in use. In the worst case two writes look identical and the second is not re-claimed, which is today's behavior for that phase.
- [An extra file read on each shell `tool.after`] → only where `conductor-phase-open` is switched on and listed. The mark and the record are small files. Checkouts without the predicate pay nothing.
- [Owner file left behind after a run] → harmless: it matches no later mark.

## Migration Plan

Bump `src/hooked-rules/tool.json` from `0.7.0` to `0.7.1` (a fix) and run `pnpm run harness:update`. The handler runs from the checkout's own `.agents/harness/`, so a conductor run uses one handler version from its first mark write to its pull request. A run's worktree branched after the merge claims from its first mark write. A worktree updated in the middle of a run has no owner file until its next shell call. If that call starts a nested session that runs a shell command, the nested session can claim the phase until the task thread's next mark write. Do not update a running task's worktree between phases. Rollback: reinstall the previous version, which ignores the owner file.

## Open Questions

None.
