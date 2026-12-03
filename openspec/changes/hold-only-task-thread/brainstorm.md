## Design Summary

Input: issue [#129](https://github.com/raidenyn/agentic-development-skills/issues/129), "Hold only the task thread at turn end, not reviewer sessions in its worktree", found by the run of #108.

The `conductor-phase-open` stop predicate (hooked-rules, spec `conductor-phase-stop`) holds every main-context session whose checkout has a run mark with `handoff: null`. A conductor task thread starts other agent sessions in the same worktree: the separate reviewers (`claude -p … --permission-mode plan`) and the writable fix after the round cap (`opencode run --agent build`) that the Superspec schema asks for. Each of them is a main context of its own, so each is blocked once at its first turn end. A Claude reviewer answers the stop text instead of returning its review, so its findings are lost. An OpenCode fixer is restarted by the synthetic stop message and goes on by the schema's steps, writing artifacts nobody asked for.

The fix: the run gets an **owner**, the session that wrote the mark. Only the owner is held; every other session in the checkout ends its turn normally and records nothing.

How the owner is found, as the code stands at `d8bd3df4`:

- The handler already runs on `tool.after` for every successful tool call (`handleEvent` → `deliver`), and on `turn.end` (`stop`), with `ctx.host`, `ctx.sessionId` and `ctx.agentId` set by the runtime on both hosts.
- `task-run` writes the mark with a single shell command (`jq -n … > "$mark.tmp" && mv "$mark.tmp" "$mark"`), in the task thread, before it starts any reviewer or fixer. So the first successful main-context shell `tool.after` that sees a new mark identity is the task thread's own write.
- The hook handler finds the run mark from disk (`readRunMark` in `src/hooked-rules/lib/run-mark.mts`) and must not spawn a process.

Parts:

1. **Owner record.** `<git dir>/agent-harness/conductor-run.owner.json`, next to the mark and in the same per-worktree git directory: `{launchKey, phase, mark: {ino, mtimeMs, size}, host, sessionId}`. The `mark` triple is the run mark's file identity when the owner was claimed. The hooked-rules handler writes it, and nothing else does. `task-run` never writes or reads it, and the mark keeps its contract ("only `task-run` writes it").
2. **Claim on `tool.after`.** On a successful main-context `tool.after` of a shell command, when `conductor-phase-open` is switched on and some rule lists it, the handler reads the mark. When the mark is valid and the owner record is missing, unreadable, invalid, or does not match the mark (another `launchKey`, `phase` or file identity), it writes this session as the owner (atomic temp file and rename). The claim is best effort: a failure never changes the `tool.after` result.
3. **Turn end.** When the owner record matches the mark and names another session (`host` and `sessionId`), the turn end passes and nothing is recorded. This is the nested reviewer and fixer case. When the record matches and names this session, or no record matches the mark (an older run, or a claim that never ran), the predicate holds as today, so a run whose claim did not happen keeps its hold.
4. **Specs and docs.** Update `conductor-phase-stop` with an owner requirement and the scenario "Nested reviewer in the run's checkout is not held". Update `skills/agent-harness-hooked-rules/SKILL.md` and the `task-run` run mark section (one line: the session that writes the mark owns the run). Bump the hooked-rules `tool.json` and run `pnpm run harness:update`.

## Alternatives Considered

### Alternative A: Environment variable for child sessions
- **Approach**: `task-run` and INTEGRATION.md start every nested reviewer or fixer with `AGENT_HARNESS_CONDUCTOR_CHILD=1`, and the predicate skips a session that carries it.
- **Pros**: tiny predicate change, explicit at the call site.
- **Cons**: the OpenCode writable fix (`opencode run --agent build`, no `--standalone`) attaches to the shared service, and the plugin runs in that service process with the service's environment, so the variable never reaches the handler. Claude Code hooks inherit the CLI's environment, so it would work there only. Every new recipe must remember the variable.
- **Why not chosen**: it fixes only half the issue, and the OpenCode half is the more harmful one (the fixer writes files).

### Alternative B: First turn end claims the run
- **Approach**: the first `turn.end` that sees a mark with no owner records its session as the owner (the issue's second idea).
- **Pros**: no new event path, since the claim happens where the predicate already runs.
- **Cons**: the task thread's turn spans the whole phase, and the reviewer is started inside it and ends its turn first. The reviewer would become the owner, and the task thread would never be held.
- **Why not chosen**: it binds the run to exactly the wrong session.

### Alternative C: `task-run` writes its own session id into the mark
- **Approach**: the mark gains `owner: <session id>`, and the predicate compares it with `ctx.sessionId`.
- **Pros**: simplest predicate, and the owner is part of the mark's own contract.
- **Cons**: the agent has no reliable way to learn its own session id on both hosts. Claude Code documents no environment variable for it, and OpenCode's id is visible only to the plugin.
- **Why not chosen**: not implementable from inside the agent on both hosts.

## Agreed Approach

The owner claims the run on its own mark write (the owner picked "Claim on mark write"). The hooked-rules handler records the owner from the first successful main-context shell `tool.after` that sees a new mark identity, and the turn-end predicate holds only that session. This works on both hosts without passing anything to child sessions. It keeps the run mark's contract unchanged, and it costs one small file read per successful shell call, only where the conductor predicate is switched on.

## Key Decisions

- **Owner identity** is `host` + `sessionId`. The once-per-phase identity stays `launchKey` + `phase`.
- **The claim follows every mark write.** The owner record keeps the mark's file identity (`ino`, `mtimeMs`, `size` from `fstat`). `task-run` rewrites the mark with `mv` at every phase start, hand-off and resume, so each rewrite is claimed again by the session that made it. A task thread whose session restarted or resumed under a new id therefore owns the run again at its next mark write. This came from the design review, which found that a claim keyed by `launchKey`+`phase` alone would leave a restarted task thread unheld for the rest of the phase.
- **Claim only from the main context** (`agentId` absent or `main`), only on a successful shell `tool.after`, and only when `ctx.sessionId` is a non-empty string. A subagent of the task thread shares its session and is already never held.
- **Re-claim** only when the owner record is missing, unreadable, invalid, or does not match the current mark. A matching record is never replaced, so a reviewer's shell calls cannot take the run.
- **No matching owner at turn end: hold as today.** This keeps runs started before the upgrade, and runs where the claim failed, held as before. The cost is that a nested session can still be held in those cases, which is the pre-fix behavior, not a new failure.
- **Owner file reading** follows the mark's rules: non-blocking, regular file, at most 65,536 bytes, UTF-8 JSON object. At turn end an unreadable or invalid owner file counts as no owner (hold as today), not as a failure, because the handler can repair it at the next claim.
- **Owner file writing** uses a temp file in the same directory, then rename. Concurrent claims are not locked: the only realistic writer of a fresh phase is the task thread itself.
- **Claim cost**: the mark is read on `tool.after` only when `conductor-phase-open` is switched on and a rule lists it, and only for shell tools.
- **Ending a run by hand** stays "delete the mark". A stale owner file without a mark is ignored.

## Decided without you

- The owner file's name and place (`<git dir>/agent-harness/conductor-run.owner.json`) and its fields: internal structure, decided by the policy's first row.
- With no owner record for the phase, the turn end holds as today instead of passing. This is a backward-compatible choice for marks written before the upgrade or when the claim failed.
- An unreadable or invalid owner file at turn end counts as no owner instead of failing the turn end open with the notice.

- Design review, round 1 (high): a restarted task thread in the same phase would stay unheld. Fixed by binding the owner record to the mark's file identity, so every mark rewrite is claimed again.
- Proposal and design review, round 2 (high): a task thread whose session gets a new id in the middle of a phase without writing the mark is no longer held for that phase (before, it was held once). Accepted and documented as a known limit, because the handler cannot tell a restarted owner from a reviewer.
- Proposal and design review, round 2 (high): the migration claim "its next shell call claims" was wrong for a worktree updated in the middle of a run. Fixed by stating that a run uses its checkout's handler throughout, and not to update a running task's worktree between phases.
- `task-run` gains the rule that each mark write is its own foreground shell call (from review round 2, low).
- The version bump is `0.7.0` → `0.7.1`, since this is a fix.
- Task 4.5's Purpose update was moved from archive into apply. The superspec finalize gate requires every task in `tasks.md` to be `- [x]` before it runs, so an archive-only task could never satisfy it. The Purpose wording and the end state are unchanged; the spec Purpose is already updated in the apply branch.

## Open Questions

None.
