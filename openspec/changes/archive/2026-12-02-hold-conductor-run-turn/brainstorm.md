## Design Summary

Input: task [#38](https://github.com/raidenyn/agentic-development-skills/issues/38) (`unattended-task-runs/m2-unattended-task/1`), from the accepted RFC "Run the tasks of a project board unattended" as superseded in part by "Own the Superspec schema in a fork". The task file is this change's design approval; the calls below are the ones it leaves open, decided by `openspec/decision-policy.md`.

A conductor-started task thread must not end its turn in the middle of a phase. The thread marks its worktree as a conductor run, and a new hooked-rules stop predicate, `conductor-phase-open`, blocks the main agent's turn end while that mark has no hand-off. A session started by hand writes no mark, so it is never held.

Reconciled against `main` at `540099dc`: every starting point exists as the task names it. `STOP_PREDICATES` lives in `src/hooked-rules/lib/stops-config.mts`; the turn-end path is `stop()` and `stopWrite()` in `src/hooked-rules/handler.mts` and handles only `superspec-finalize-pending`; the session file (`src/hooked-rules/lib/session.mts`) holds the stop records; the conductor's start and apply texts are in `skills/project-conductor/references/run-github.md` › Instructions; `reviewRounds` and `model.review` are parsed into `settings.json` there; and the fork schema's brainstorm step already says a task file is the design approval. No contract or assumption needs to change.

Parts:

1. **Run mark** (`task-run` writes it). `<git dir>/agent-harness/conductor-run.json`, where `<git dir>` is `git rev-parse --git-dir` of the task's worktree. Fields `issue`, `launchKey`, `attempt`, `conductorThread`, `phase`, `reviewModel`, `reviewRounds`, `handoff`, `question`, as the task's contract defines them. Written with one `jq -n … > tmp && mv tmp mark` line after the worktree check of either instruction; hand-offs rewrite only `handoff` the same way.
2. **Predicate** (`src/hooked-rules/lib/run-mark.mts`, new). Reads the mark of the event's own checkout only — the per-worktree git directory found from `.git` on disk, never by running git. No mark, or `handoff` not `null`: pass. `handoff: null`: the phase `(launchKey, phase)` is open.
3. **Turn end** (`handler.mts`). One turn-end path evaluates every switched-on predicate that some rule lists, under the one session lock: finalize as today (armed sessions only), and `conductor-phase-open` for an open phase with no stop record. Each contributes its own stop line plus its rules' texts; the texts are joined, in predicate name order, into the handler's one `block`, and one `release` removes every record that block wrote.
4. **`task-run` trimmed to the handshake**, with the run mark, the review lines and "a task file is design approval".
5. **Conductor instructions** gain `Review model: <cell>` and `Review rounds: <n>` after `Conductor thread:`.
6. **Docs, specs, release.**

## Alternatives Considered

### Alternative A: Stop records for runs inside the existing `stops` list
- **Approach**: write a run's phase as a `StopRecord` with `change` set to the launch key and dummy `iteration`/`verify`.
- **Pros**: no session-shape change.
- **Cons**: overloads a field the finalize path compares; a launch key is not a valid change name, so `readStop` and later readers must special-case it; easy to confuse a run with a change.
- **Why not chosen**: a separate list is clearer at the same cost.

### Alternative B: Session file version 2 with a typed record union
- **Approach**: bump `version` to 2 and give every record a `predicate` field.
- **Pros**: one uniform list.
- **Cons**: an older installed handler (another worktree on an older release) reads version 2 as corrupt and resets the file, losing the apply flag and the finalize records.
- **Why not chosen**: breaks compatibility for no gain.

### Alternative C: Record the reminder in the run mark itself
- **Approach**: the handler writes `blockedAt` into `conductor-run.json`.
- **Pros**: the once-per-phase state sits next to the phase.
- **Cons**: the contract says only `task-run` writes the mark; the handler would need a second lock domain.
- **Why not chosen**: violates the Run mark contract.

## Agreed Approach

A separate optional key `runStops` in the version-1 session file: `[{launchKey, phase, id}]`, the 40 newest kept, written only when the list is not empty. A file without the key reads as an empty list, so the existing state shape is unchanged for every session that never meets a run. An older handler ignores the key and drops it on each write it makes; each drop can cost one repeated block per open phase, never a missed one. The finalize records, the apply flag and the change set keep their exact shape. This keeps the once-per-phase and release behavior identical to the finalize predicate's (spec "Once-per-phase block", "Undelivered block is not recorded", "Release window") with the least new surface.

## Key Decisions

- **Mark location and reading.** Only the event's checkout is read (its own `<git dir>`, the `gitdir:` target of a linked worktree's `.git` file, or `.git/` of a main checkout), so a hand-started session in a sibling worktree is never held. Read non-blocking, regular file only, at most 65,536 bytes, valid UTF-8 JSON — the same rules as a receipt.
- **A bad mark fails open with the notice.** A mark that is not a JSON object, or whose `launchKey` is not a non-empty string, `phase` not `plan`/`implement`, or `handoff` not one of the four values, is a `StopError`: the turn end is not blocked and the runtime shows the handler's failure notice. Unknown extra fields are ignored (the contract lets fields be added).
- **Phase identity** is `launchKey` + `phase`; `attempt` is already part of the launch key.
- **No arming.** The conductor predicate does not need the apply flag; the mark is its arming. Finalize keeps its arming.
- **Both predicates in one block.** When both have something open, the block text is the conductor line and rules, a blank line, then the finalize line and rules (predicate name order). Each part keeps its own 9000-byte cap. At most one finalize change and one run phase per turn end.
- **Existing helpers stay.** `stopText(rules, change)` keeps its signature; both parts render through a new `blockText(rules, line)`.
- **Stop line**: "Conductor run `<launchKey>` is in phase `<phase>` and has not handed it off. Go on by the schema's steps (`openspec instructions <step> --change <name>`) and `openspec/decision-policy.md`. If the phase is done, record the hand-off in the run mark as `task-run` says; if you are waiting for the owner, say so and end the turn. The next stop in this phase is not blocked."
- **`task-run` hand-offs.** `plan-reported` right after the phase report is sent; `pr-armed` once the ship flow marked the PR ready and armed auto-merge, or reported auto-merge cannot be armed; the apply instruction rewrites the mark with `phase: implement`, `handoff: null`. `task-run` does not write `waiting` in this change: the value is defined and honored by the predicate, and its writer comes with asking the owner (task `…/2`). Until then a thread waiting for the owner is blocked once per phase and released.
- **Implement through the schema's ship flow.** The apply turn follows the schema up to the armed pull request; `task-run`'s old "ready for review, never merge" step is replaced, since `pr-armed` is defined by the ship flow arming auto-merge. Care after arming stays M3.
- **Missing review model.** When the board's `model.review` line is missing, the wake writes `Review model: none` and `task-run` stores `reviewModel: null`. `reviewRounds` is always a positive integer when an instruction is sent, since an invalid value is a settings gap that stops the wake.
- **Example rule** `repo-conductor-run.md` lives only in `skills/agent-harness-hooked-rules/SKILL.md`; nothing is installed or switched on here.

## Decided without you

- `runStops` as a separate optional session key (Alternative A–C above) — open design choice, no dependency.
- A malformed run mark fails the turn end open with the failure notice rather than passing silently — matches the finalize predicate's unreadable-receipt rule.
- `Review model: none` when the settings block has no `model.review` line — additive extension of a contract (decision policy: decide, list in the PR).
- `task-run` keeps its "Stop for the owner in this thread" rule, which the issue's keep-list does not name, until task `…/2` replaces it; it gains one sentence: while waiting, record no hand-off and end the turn. Dropping it would leave the thread with no rule for stopping before `…/2` lands.
- The hooked-rules version bump the issue requires changes the `0.5.0` pins in `tests/integrations/hooked-rules/cli.test.mts` to `0.6.0`, as the previous bump did. These pins assert the released version, not behavior. The issue's two rules conflict here: bump the version, and never change existing tests to make them pass; any bump must change these literals, as #114 did, and no behavior check is weakened. The PR lists it under "Anything that differs from this task".
- The conductor's apply text keeps "implement it by the repository's own process": the conductor serves any repository, and in this one that process is the schema.
- `task-run`'s apply step "ready for review … Never merge it" is replaced by the schema's ship flow up to the armed pull request, and the `task-run-thread` Purpose loses "never merges". Source: the issue defines `pr-armed` as "once the ship flow has marked the PR ready and armed auto-merge".
- The stop line points a waiting thread to say so and end the turn, not to record a hand-off, since this change has no `waiting` writer; task `…/2` can widen it.
- Block text order is predicate name order (`conductor-phase-open` before `superspec-finalize-pending`).
- The capability for the new predicate is a new spec `conductor-phase-stop`; `openspec-stop-reminder` is modified only where it says finalize is the only known predicate and where it describes the turn-end block.

## Open Questions

None.
