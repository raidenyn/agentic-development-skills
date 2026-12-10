## Context

A conductor task thread runs the Superspec schema; its apply step uses Superpowers'
subagent-driven-development, which starts an implementer, a reviewer and fixers per task through
Claude Code's `Agent` tool. That tool runs a subagent in the background unless the call passes
`run_in_background: false`, and T3 shows a background subagent's work only when it ends. In
hand-started sessions T3's own guidance asks for `Agent` with `run_in_background: false`, so the owner
sees the work there.

#154 (`conductor-run-wait-by-ending-turn`) fixed a thread that polled background subagents with
`sleep` for 3.3 hours. It told the thread to end its turn while a subagent runs. That only works for a
background subagent, so the text now steers threads to the background. A foreground subagent removes
the polling just as well: the turn waits on the call.

The hooked-rules handler already sees every `tool.before` of the `Agent` tool with its `input`
(`src/hooked-rules/lib/children.mts`, `isChildTool`), runs the writable-child guard there, and reads
the conductor run mark and owner record for the turn-end stop (`src/hooked-rules/lib/run-mark.mts`).

## Goals / Non-Goals

**Goals:**
- Conductor task threads start host subagents in the foreground, so T3 shows their work.
- The text and a hook agree, so the tool's background default cannot win.
- No polling comes back.

**Non-Goals:**
- `claude -p` reviewer commands: they are processes, not subagents, and stay background commands.
- Hand-started sessions, OpenCode (its subagent wait path stays in the texts), `delegate_task` child threads.
- A live T3 check in CI: T3's display cannot be driven from the test suite. After merge, the next conductor run is the acceptance check (listed in the pull request).
- Any change to the harness event contract.

## Decisions

**D1. Text: foreground subagents on Claude Code.** The task-run Waiting rule and
`repo-conductor-run.md` (with its example copy) add "on Claude Code, start host subagents in the
foreground (`Agent` with `run_in_background: false`)". The waits that end the turn become: a subagent still
running after its call (an OpenCode child, which may report completion later, spec `agent-hook-runtime`;
a Claude Code child continued with `SendMessage`, which restarts asynchronously, spec
`writable-child-guard` "Continuing a child"; a Claude Code child started in the background before the
update), a background command on Claude Code, a pull request T3 watches. `SendMessage` is not denied:
it continues a child rather than starting one, and the deny is about starts. The sentence "the
stop hook does not hold a turn while host subagents run" stays for OpenCode. Other mentions of a
subagent's completion notice (Review refresh, "Messages told apart", the care scenarios) stay valid for
OpenCode and for a Claude Code subagent started before the update, so they are not changed.

**D2. Hook: a deny in the handler's `tool.before`, before the writable-child guard records.** A new
module `src/hooked-rules/lib/foreground.mts` exports `foregroundDeny(event, ctx, stops)`, a pure check
plus one mark and owner read, returning a deny or null. `toolBefore` in `handler.mts` calls it first;
on a deny it awaits the guard's exported `applyFinished(env, event, ctx)` (best effort: it closes
the entries `finishedIds` names and marks those `waitingIds` names waiting, and silently skips when the
session file cannot be read or locked) and returns the deny either way. On Claude Code the runtime
carries these ids on prompts rather than on `PreToolUse`, so on that host the path is mostly idle; it
keeps the guard's contract for every host and event.
The call never reaches `childBefore`, so no start is recorded and nothing needs undoing; without a deny
`childBefore` runs as today and applies the ids itself, so they are applied once either way. Alternatives: a rule file with a
new trigger kind (rejected: rule files match skills and shell commands, not tool inputs, and a new
trigger kind is a larger contract change); a Claude Code `PreToolUse` hook outside the harness
(rejected: the harness is how this repository and others ship hooks).

**D3. Arming: the conductor predicate and the run mark.** The check runs only when the config's
`stops` lists `conductor-phase-open` (`stopsConfig(ctx.config)`, already read once per event) and the
checkout has a run mark. A repository without the predicate never reads the mark at `tool.before`.
No rule needs to list the predicate: the deny is a fixed text, like the writable-child guard's
ampersand deny, so every repository on the updated tool gets it.

**D4. Scope: the main agent, every phase.** The deny covers plan and implement, any hand-off, because
planning reviewers are subagents too. It skips a subagent's own calls (`ctx.agentId` not `main`),
OpenCode, `isolation` `worktree` or `remote` (not in-session), and a run owned by another session.
"Owned by another session" reads the owner record and the mark identity directly (`readRunOwner`,
`ownerMatches`), whatever the hand-off. `readRunOwner` returns null for a missing, unreadable or
invalid record; that is no owner, as for the conductor stop, and the call is checked as the run's own.
The owner record is written by the claim at the task thread's first shell call after a mark write, and
only when a rule lists `conductor-phase-open` (this repository's `repo-conductor-run.md` does). So
while no owner record matches, any main agent in the checkout, a `claude -p` reviewer included, is
denied a background subagent; the foreground retry gets no deny from this check, so the cost is one retry. Alternatives: a
reader that tells a damaged record from a missing one and passes on damage (rejected: it would let a
damaged record switch the deny off for the task thread, and the stop already treats both as no owner);
requiring a positive owner match (rejected: the task thread's first `Agent` call can come before its
claim lands, and that call is the one the deny exists for).

Known gaps, accepted: the claim (`claimRun`) gives the record to the first main-context shell call in
the checkout that completes after a mark write and never replaces a matching record. (a) Another
session's shell call can complete first; `task-run` writes each mark in its own foreground shell call,
never while a reviewer runs (`skills/task-run/references/run-mark.md`), which makes this rare. (b) A
task thread resumed under a new session id keeps the old session's matching record. In both cases the
task thread is not denied (the old behaviour, though the texts still ask for the foreground). The claim
is a read, check and rename without a lock, so concurrent eligible hooks can race and completion order
does not decide the winner: ownership is best effort. The deny resumes as soon as no valid owner record
matching the current mark names another session: a mark rewrite gives a new identity, and a stale,
invalid or unreadable record left on disk does not stop it. The reader cannot tell these cases from a real non-owner, and
changing the claim is out of scope.

**D5. A missing `run_in_background` is background.** Claude Code's default is background, so only the
boolean `false` passes. Search agents and forks are covered as well; they show in T3 only in the
foreground too. The writable-child guard still never denies or records a search; its spec, its SKILL
sentence and `references/writable-child-guard.md` say the foreground check may deny a background one
first. The guard's missing-call-id allowance and its "finished ids applied before any check" wording
are scoped the same way (delta `writable-child-guard`).

**D6. Fail open on the mark.** `readRunMarkWithId` throws a `StopError` on a damaged mark; the check
catches every error and returns no deny, as the writable-child guard fails open; the existing handling then decides the call. The deny itself needs no
lock and no session file. Besides unit and handler tests, an integration test installs the built
hook runtime and hooked-rules into a temp repository (as `tests/integrations/build/smoke.test.mts`
does), switches the predicate on with no rule file, writes the mark in a linked worktree's git dir, and
feeds the main checkout's installed `claude.mjs` (with `CLAUDE_PROJECT_DIR` the main checkout, so the runtime delegates to the worktree's copy) raw `PreToolUse` `Agent` payloads whose `cwd` is the worktree: the background one gets
`permissionDecision` `deny` with the deny text, the `run_in_background: false` one does not.

**D6b. Runtime guide.** `skills/agent-harness-hook-runtime/SKILL.md` says "Subagents run in the
background on both hosts"; it is qualified: the turn-end behaviour applies to background subagents,
and a Claude Code foreground `Agent` returns its result in the current turn. No runtime contract change.

**D7. Release.** `src/hooked-rules/tool.json` gets a minor version bump; `pnpm run harness:update`
rebuilds `skills/agent-harness-hooked-rules/assets/` and this repository's `.agents/harness/`.
`skills/agent-harness-hooked-rules/SKILL.md` documents the deny under the conductor section.

## Risks / Trade-offs

- [A long implementer blocks the thread's turn, and T3's stuck check sees an active run] → the
  conductor's Judge treats an active run as `ok`; no change there.
- [Claude Code renames `run_in_background` or changes the default] → the deny text names the field;
  a rename would deny every call until the tool is updated. Mitigation: the deny is armed only in
  conductor runs, and the text tells the agent exactly what to pass, so a mismatch shows at once.
- [A thread in the middle of a run when the update lands has a background subagent running] → only
  new calls are checked; the running one ends as before.
- [Foreground subagents in OpenCode-style hosts] → out of scope; the check is Claude Code only.

## Migration Plan

None beyond the tool update. Rollback: revert the commit and run `pnpm run harness:update`.

## Open Questions

None.
