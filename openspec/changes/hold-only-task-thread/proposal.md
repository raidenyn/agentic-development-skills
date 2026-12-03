## Why

The `conductor-phase-open` stop predicate holds every main-context session in a checkout that has an open run mark, not only the task thread that owns the run. The reviewers and the writable fixer that the Superspec schema starts in the same worktree are main contexts of their own, so each is blocked at its first turn end. In #108, Claude reviewers returned a reply to the stop text instead of their findings, and an OpenCode fixer was restarted by the stop and wrote artifacts nobody asked for (issue #129). Every conductor run with reviews hits this.

## What Changes

**Who the conductor predicate holds**
- From: any main-context `turn.end` in the checkout whose run mark has `handoff: null` and whose phase has no run stop record.
- To: the same, except when the run's owner record matches the current mark and names another session. In that case the turn end passes and records nothing. With no matching owner record, the predicate holds as before.
- Reason: nested reviewer and fixer sessions must return their own last message.
- Impact: non-breaking. The run mark's contract and `task-run`'s commands are unchanged.

**Owner claim**
- New: `<git dir>/agent-harness/conductor-run.owner.json` records the owner as `{launchKey, phase, mark: {ino, mtimeMs, size}, host, sessionId}`. Only the hooked-rules handler writes it.
- The handler claims on a successful (`ok`) shell `tool.after` in the main context (`agentId` absent or `main`), with a non-empty `sessionId`, when `conductor-phase-open` is switched on and some rule lists it, and the checkout has a valid mark. It writes the record when the record is missing, unreadable, invalid, or does not match the mark's `launchKey`, `phase` and file identity. It never replaces a matching record.
- `task-run` rewrites the mark with one shell command at every phase start, hand-off and resume. The first shell call that sees a new mark is therefore the task thread's own write, before any reviewer starts, and a task thread whose session restarted owns the run again at its next mark write.
- The claim is best effort: any error, a damaged mark included, is dropped and never changes the `tool.after` result. At turn end an unreadable or invalid owner record counts as no owner, so the thread is held as before and no failure notice is shown.

**Not changed**
- INTEGRATION.md's reviewer and fixer recipes stay as they are. The issue's environment-variable idea is not used, because `opencode run` without `--standalone` runs inside the shared service, whose environment the handler sees. Starting a reviewer outside the worktree is no longer needed.

**Docs and release**
- `skills/agent-harness-hooked-rules/SKILL.md` and the `task-run` run mark section describe the owner. The hooked-rules tool goes from `0.7.0` to `0.7.1`, and the installed copy is refreshed.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `conductor-phase-stop`: a non-owner session in the run's checkout is not held. A new requirement defines the owner record and its claim on `tool.after`.

## Impact

- `src/hooked-rules/lib/run-mark.mts` and `run-mark.types.mts` (the mark's file identity, and reading and writing the owner record), `src/hooked-rules/handler.mts` (the claim on `tool.after`, and the owner check in `stop`), and the tests in `src/hooked-rules/lib/run-mark.test.mts` and `src/hooked-rules/conductor-stop.test.mts`.
- `src/hooked-rules/tool.json`, the built `skills/agent-harness-hooked-rules/assets/`, and `.agents/harness/`, through `pnpm run harness:update`.
- `skills/agent-harness-hooked-rules/SKILL.md`, `skills/task-run/SKILL.md`.
- No new dependency, and no change to the hook runtime, the session file shape or the run mark's fields.
- Known limits: (1) when a claim fails and the task thread's very next shell call starts a reviewer, that reviewer can claim the phase until the task thread's next mark write; (2) if the task thread's session gets a new id in the middle of a phase without writing the mark, it is not held until its next mark write. Before this change it was held once.
- `task-run` gains one rule: each mark write is its own foreground shell call.
