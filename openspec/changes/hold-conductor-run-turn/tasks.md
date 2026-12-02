## 1. Known predicate and run mark reader

Every task that changes `src/hooked-rules/` ends with `pnpm run harness:update` and commits the regenerated assets and installed copy.

- [x] 1.1 Add `conductor-phase-open` to `STOP_PREDICATES` (`src/hooked-rules/lib/stops-config.mts`, sorted); add unit tests in a new `src/hooked-rules/lib/stops-config.test.mts` and in `rules.test.mts`: both predicates switch on, a rule listing `conductor-phase-open` while only finalize is switched on is an error naming the switch (spec openspec-stop-reminder "Stop predicates switched on by config").
- [ ] 1.2 Export `checkoutRoot` and `readLayout` from `src/hooked-rules/lib/stops.mts` without behavior change.
- [ ] 1.3 Write failing tests, then `src/hooked-rules/lib/run-mark.mts` (+ `run-mark.types.mts`): `checkoutGitDir(repoRoot)` (main `.git` dir, linked-worktree `gitdir:` target absolute and relative, submodule `gitdir:` with no `commondir`, nested root; layouts written by hand, no git process) and `readRunMark(repoRoot)` returning `null` or `{launchKey, phase, handoff}`; absent → null; directory, >65,536 bytes, invalid UTF-8, invalid JSON, bad `launchKey`/`phase`/`handoff` → `StopError` (spec conductor-phase-stop "Run mark as the predicate reads it").

## 2. Session records

- [ ] 2.1 Add `RunStopRecord {launchKey, phase, id}` and an optional `runStops?` to `SessionState` (`session.types.mts`); `parseSession` reads a missing key as no records, rejects a non-array or a bad entry as corrupt, keeps `version` 1; `empty()` is unchanged and the key is written only when not empty. New unit tests in `session.test.mts`, including a version-1 file without the key; no existing test changes (spec "Run stop records and release" › Older session file).

## 3. Turn end with two predicates

- [ ] 3.1 In `deliver.mts`, add `CONDUCTOR_LINE(launchKey, phase)` with the spec text and `blockText(rules, line)`; `stopText(rules, change)` keeps its signature and calls `blockText`. `STOP_LINE`, `stopText` and their tests stay unchanged.
- [ ] 3.2 Write failing handler tests in a new `src/hooked-rules/conductor-stop.test.mts` for: lock held at turn end (not blocked, no record, rejects); open phase blocks; same phase released; implement phase blocks again; each hand-off value passes and records nothing; no mark passes; subagent and `background: 1` pass; mark in a sibling worktree only does not block; malformed mark rejects (failure notice); not switched on passes; unarmed session still blocks for the conductor; release re-arms; both predicates join into one block in name order and one release removes both records; the 40-record cap on `runStops`.
- [ ] 3.3 Refactor `stop()`/`stopWrite()` in `src/hooked-rules/handler.mts` per design D4: split rules by predicate, unlocked peeks (finalize needs armed session; conductor needs an open mark), small `conductorPart` and `finalizePart` functions, one joined block and one `release` that removes its ids from `stops` and `runStops`; `StopPart` declared in `handler.types.mts`. Keep every existing finalize test green and stay under the Biome complexity and length limits without overrides.
- [ ] 3.4 Add integration cases in `tests/integrations/hooked-rules/worktree.test.mts` (pattern: `createRuntime` + `linkedWorktree`): the mark written at `git rev-parse --git-dir` of a linked worktree blocks once with `handoff: null`, and `plan-reported` passes; the main checkout is not held by the worktree's open mark; a FIFO at the mark path fails open (skipped without `mkfifo`).

## 4. Skills and docs

- [ ] 4.1 `skills/project-conductor/references/run-github.md` › Instructions: add `Review model: <model.review cell, or none>` and `Review rounds: <reviewRounds>` after `Conductor thread:` in both texts, and say where the values come from (`<work>/settings.json`, as written, never resolved); check the Claim and Switch steps that send them pass the values.
- [ ] 4.2 Trim `skills/task-run/SKILL.md` to the handshake: fields table gains `Review model` and `Review rounds`; keep rules One branch, Trusted input, One task one pull request, Work that does not fit, Only the report line, and Stop for the owner (plus one sentence: while waiting, record no hand-off and end the turn; no `waiting` writer in this change); add a "Run mark" section with the `jq` write and hand-off one-liners (design D6); replace "with every owner stop" and the restated steps by "follow the schema's steps (`openspec instructions <step> --change <name>`) and `openspec/decision-policy.md`"; state the task file is brainstorming's design approval; set `plan-reported` after the report; replace apply step 5 ("ready for review … Never merge it") by the schema's ship flow up to the armed pull request, then set `pr-armed` and end the turn (care after that is M3); make the mark command fail on a launch key without `attempt <n>`.
- [ ] 4.3 `skills/agent-harness-hooked-rules/SKILL.md`: document `conductor-phase-open` (mark path and fields read, once-per-phase, joined block, release, failure on a bad mark), the config line with both predicates, and an example rule file `repo-conductor-run.md` (not installed here).
- [ ] 4.4 Check `README.md` and the `project-conductor` / `task-run` skill descriptions still match; update only if a statement is now wrong.

## 5. Release and checks

- [ ] 5.1 Bump `version` in `src/hooked-rules/tool.json` (minor, 0.6.0), update the `0.5.0` version pins in `tests/integrations/hooked-rules/cli.test.mts` to `0.6.0` as the previous bump did (#114), and run `pnpm run harness:update`; confirm `.agents/harness.json` still switches on only `superspec-finalize-pending` and no `repo-conductor-run.md` is installed.
- [ ] 5.2 During apply, rewrite the `## Purpose` of `openspec/specs/task-run-thread/spec.md` directly (sync leaves Purpose untouched): "…implements from the named change folder in a fresh session through the schema's ship flow until its pull request is ready with auto-merge armed, and does no pull request care after that…" in place of "up to a pull request ready for review, and never merges".
- [ ] 5.3 Run `pnpm run check`, `node scripts/skills.mts validate`, `claude plugin validate .` and `openspec validate hold-conductor-run-turn`; after committing, `pnpm run harness:update` leaves no diff.

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
