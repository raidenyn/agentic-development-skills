## Context

The hooked-rules handler blocks a turn end today for one predicate, `superspec-finalize-pending` (`src/hooked-rules/handler.mts` `stop()`/`stopWrite()`). It runs only in the main agent context with `background` 0, only in a session armed by the apply skill, keeps one stop record per phase in the session file under the Git-common session directory, and hands back a `release` that removes that record if the runtime drops the block. Predicates must be listed in `STOP_PREDICATES` and switched on in `.agents/harness.json`; a rule naming one that is not switched on is a load error.

`task-run` (`skills/task-run/SKILL.md`) today restates planning steps and keeps "every owner stop". The fork schema already says a task file is the design approval and hands off to "`task-run`'s phase report". The conductor's instruction texts live in `skills/project-conductor/references/run-github.md` › Instructions; the settings it parses already hold `reviewRounds` (always a positive integer once the wake passes preflight) and `model.review` (a cell, or null when the line is missing).

The handler may not spawn a process: every git layout fact is read from disk (`stops.mts` `checkoutRoot`, `commonDir`, `readLayout`).

## Goals / Non-Goals

**Goals:**
- A conductor run's turn cannot end mid-phase without a reminder; a checkout with no run mark is untouched.
- The predicate behaves like the finalize one: main context only, no background work, once per phase, released when undelivered, joined with other turn-end blocks.
- `task-run` holds only the handshake; the schema and decision policy carry the steps.
- The review settings reach the task thread as written.

**Non-Goals:**
- Asking the owner, the `blocked` label and slots (task `…/2`); the review step (`…/3`); switching the predicate on here (`…/4`); PR care (M3).
- Any settings key or phase report change.

## Decisions

### D1. The mark is read from the event checkout's own git directory
`run-mark.mts` finds the checkout with the existing `checkoutRoot` walk, then its per-worktree git directory: `.git` itself when it is a directory, else the `gitdir:` target of the `.git` file resolved against the checkout (not the `commondir`). The mark is `<that dir>/agent-harness/conductor-run.json`, matching `git rev-parse --git-dir` in that worktree. Only this one checkout is read, unlike the finalize predicate's multi-checkout search: the mark belongs to exactly one worktree, and a session in a sibling worktree must not be held by it. `checkoutRoot` and `readLayout` are exported from `stops.mts` for this (no behavior change).

*Alternative:* search all worktrees like finalize — rejected, it would hold a hand-started session in the main checkout while a run is going in a linked one.

### D2. Mark parsing
Read with the receipt rules: non-blocking open, regular file, at most 65,536 bytes, fatal UTF-8 decode, then `JSON.parse`. Absent (ENOENT/ENOTDIR) is no mark. Required for the predicate: an object, `launchKey` a non-empty string, `phase` `plan` or `implement`, `handoff` `null` or one of `plan-reported`, `waiting`, `pr-armed`. Anything else, or any read failure, is a `StopError`: the turn end fails open with the handler's failure notice. Other fields are not checked by the handler (only `task-run` reads them; fields may be added).

*Alternative:* pass silently on a bad mark — rejected; a broken handshake should be visible, as an unreadable receipt is.

### D3. Once-per-phase record in a new session key
`SessionState` gains an optional `runStops?: RunStopRecord[]` (`{launchKey, phase, id}`), 40 newest kept. The key is written only when the list is not empty, and `empty()` is unchanged, so every existing state comparison holds. `parseSession` reads a missing key as no records and validates entries when present (a bad entry, or a non-array value, makes the file corrupt, as for `stops`). `version` stays 1, so an older handler still reads the file; it ignores `runStops` and drops it on each write it makes, which can cost one repeated block per open phase each time, never a missed one. The phase key is `launchKey` + NUL + `phase`.

*Alternatives:* reuse `stops` with a launch key in `change` (overloads a validated change-name field); version 2 (older handlers reset the file and lose arming and finalize records). See brainstorm.

### D4. One turn-end path for every predicate
`stop()` keeps its guards (root context, `background` 0, at least one switched-on predicate). It loads rules once and splits them by predicate. Unlocked peeks decide whether a lock is needed: finalize needs a rule and an armed session; the conductor needs a rule and a mark with `handoff: null` (the mark is read outside the lock — only `task-run` writes it, and the record decision is made under the lock). Under the session lock, `stopWrite` computes each part:
- conductor part: the open phase when its key has no `runStops` record;
- finalize part: as today.

Parts are ordered by predicate name, each rendered as its stop line plus its rules' texts under its own 9000-byte cap, and joined with one blank line. Every record the block wrote is added in the same write; the one `release` removes exactly those ids from both lists. No part → no block, no write. To stay inside the lint limits (complexity 15, 80 lines), each part gets its own small function (`conductorPart`, `finalizePart`) returning a `StopPart` `{text, add(state), ids}`, declared in `handler.types.mts`.

### D5. Stop line
`CONDUCTOR_LINE(launchKey, phase)` in `deliver.mts`: "Conductor run `<launchKey>` is in phase `<phase>` and has not handed it off. Go on by the schema's steps (`openspec instructions <step> --change <name>`) and `openspec/decision-policy.md`. If the phase is done, record the hand-off in the run mark as `task-run` says; if you are waiting for the owner, say so and end the turn. The next stop in this phase is not blocked." `stopText(rules, change)` keeps its signature and tests; it and the conductor part both call a new `blockText(rules, line)`.

### D6. `task-run` writes the mark with `jq`
`jq` is already required by the conductor's procedures. Start and apply write the whole mark after the worktree check:

```bash
mark="$(git rev-parse --git-dir)/agent-harness/conductor-run.json"; mkdir -p "$(dirname "$mark")"
jq -n --arg issue … --argjson rounds <n> '{issue: $issue, launchKey: …, attempt: (… // error("launch key has no attempt")), conductorThread: …, phase: "plan", reviewModel: (if $model == "none" then null else $model end), reviewRounds: $rounds, handoff: null, question: null}' > "$mark.tmp" && mv "$mark.tmp" "$mark"
```

A launch key without `attempt <n>` makes jq fail, so `&& mv` never replaces the mark with an empty file.

A hand-off rewrites `handoff` with `jq '.handoff = "<value>"' "$mark" > "$mark.tmp" && mv "$mark.tmp" "$mark"`. The apply instruction has no `Attempt:` line: the attempt is the number after `attempt` in `Launch key`.

### D7. Instruction lines
Both texts gain, right after `Conductor thread: <conductor id>`:
```
Review model: <model.review cell, or none>
Review rounds: <reviewRounds>
```
The wake copies `settings.json` values; it resolves nothing.

## Risks / Trade-offs

- [An older handler release in another worktree drops `runStops` on its writes] → a repeated block per open phase after each such write; never a missed block or a corrupt reset.
- [`task-run` writes no `waiting` yet (task `…/2`)] → a thread waiting for the owner is blocked once per phase, then released; the predicate is off in this repository until `…/4`.
- [A malformed run mark fails the whole turn end open] → in a repository with both predicates on, the finalize block is also skipped on every turn end until the mark is fixed or deleted; the failure notice shows each time, and `task-run` writes the mark atomically with a guarded `jq`.
- [A mark left behind after a run (worktree reused by hand)] → it only blocks while `handoff` is `null`, once per phase; `task-run` sets a hand-off at the end of each phase, and deleting the file ends it. Documented in the skill.
- [A hand-started session in the run's checkout reads the same mark] → it is blocked once per open phase, like the run's thread; the block tells it to hand off or say it is waiting. Only a checkout with no mark is untouched, and a later task can name the run's own thread.
- [Two parts make a block up to ~18 KB] → each part is capped as today; both are rare at once.
- [The thread forgets to record a hand-off] → the block reminds once per phase, then releases; the conductor's own checks still apply.

## Migration Plan

Release by bumping `src/hooked-rules/tool.json` and `pnpm run harness:update`. Nothing switches on until a repository lists `conductor-phase-open` under `stops`. Rollback: revert; a session file with `runStops` is read fine by the older handler.

## Open Questions

None.
