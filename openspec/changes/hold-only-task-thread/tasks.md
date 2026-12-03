## 1. Owner record in run-mark

- [x] 1.1 Factor the open, fstat, read and decode steps of `readMark` in `src/hooked-rules/lib/run-mark.mts` into one helper that also returns the file's `fstat` identity (`ino`, `mtimeMs`, `size`). Add `readRunMarkWithId(repoRoot)`, which returns `{ mark, id, gitDir }` or null and throws `StopError` exactly where `readRunMark` does. `readRunMark` keeps its behavior and signature.
- [x] 1.2 Add `readRunOwner(gitDir)`, which returns a valid owner record or null (absent, unreadable, invalid: it never throws), and `ownerMatches(owner, read)`, where `read` is the `{ mark, id, gitDir }` from 1.1. Add the types `MarkId` and `RunOwner` to `run-mark.types.mts`.
- [x] 1.3 Add `writeRunOwner(gitDir, record)`, which writes `conductor-run.owner.json.<pid>-<random>.tmp` in `<git dir>/agent-harness/`, renames it over the record, and removes the temp file on failure.
- [x] 1.4 Unit tests in `src/hooked-rules/lib/run-mark.test.mts`:
  - the identity changes when the mark is rewritten through a temp file and `renameSync`;
  - the owner record is read when valid, and is null when it is missing, not JSON, oversized, missing a field, has a bad `phase`, has a `mark` that is not an object, or has a non-finite `mark` number;
  - `ownerMatches` is true only when `launchKey`, `phase` and all three identity numbers are equal;
  - the write leaves no temp file and never changes the mark's bytes.

## 2. Claim on tool.after

- [x] 2.1 Extend the test harness in `src/hooked-rules/conductor-stop.test.mts` before the new tests:
  - `ContextOptions` and `context()` take `sessionId`, `host`, `deadline` and `repoRoot`, and `sessionDirOf`, `sessionPath`, `stored` and `seed` take the session (details in plan.md Task 2 Step 1);
  - a `toolAfter` builder makes `{ type: 'tool.after', ok: true, tool: { kind: 'shell', … } }`;
  - a `rewriteMark` helper writes a temp file and `renameSync`s it over the mark, as `task-run`'s `mv` does;
  - tests that need a matching owner record get it from a real shell `tool.after` claim, or build it from `statSync` of the mark.
- [x] 2.2 Add `claimRun(env, event, ctx, options)` in `src/hooked-rules/handler.mts`, following design D2. Put the eligibility checks (main context, shell tool, a non-empty `sessionId`, the predicate switched on and listed) in a separate small predicate such as `claimable`, to stay within the Biome limits. `claimRun` then reads the mark and the owner, skips a matching owner, checks `expired(ctx)`, and writes, all inside one `try` that drops every error. Call it in `case 'tool.after'` after the `ok` check, then return `deliver(…)` unchanged.
- [x] 2.3 Tests for the spec's "Run owner record" and "Run owner claim" scenarios:
  - the task thread claims;
  - a linked-worktree claim puts the record at `…/worktrees/t1/agent-harness/conductor-run.owner.json`, and the mark's bytes are unchanged;
  - a matching record is not replaced by another session's shell `tool.after`;
  - a mark rewritten with `rewriteMark` is claimed by a new session;
  - no claim for `ok` false, a subagent, a non-shell tool, an unlisted predicate, or an expired event;
  - a damaged mark, and a `loadRules` that reports a rules-folder error, each leave no record, and the `tool.after` result equals the result without the claim.

## 3. Owner check at turn end

- [x] 3.1 In `stop`, use `readRunMarkWithId`, and for `handoff: null` read the owner record from the returned `gitDir`. Compute owned elsewhere: the record matches, and its `host` or `sessionId` differs from the event's. When the run is owned elsewhere, leave the conductor out of the peek and the part. Pass the conductor inputs to `stopWrite` and `conductorPart` as one object, to stay within the Biome limits.
- [x] 3.2 Tests for these spec scenarios:
  - "Open phase blocks", with an owner record for this session;
  - "Implement phase blocks again": rewrite the mark with `phase` `implement`, claim it with a shell `tool.after`, then expect a block;
  - "Nested reviewer in the run's checkout is not held": a second session gets no block and no `runStops` record, and the session lock is not taken;
  - "No owner record holds as before", for a missing record, one that is not JSON, another phase, and another identity: the result is the normal block and does not reject;
  - "Finalize still applies to a non-owner": the second session's state is seeded with the apply flag and a pending change.

  Keep the existing conductor tests passing, giving them an owner record where the scenario now names one.

## 4. Docs, specs and release

- [x] 4.1 `skills/agent-harness-hooked-rules/SKILL.md` › Conductor phase stop: replace the "any main-context session … is held once per phase" sentence with the owner rule, and add a bullet on the owner record, its claim on a shell `tool.after`, and the fallback when no record matches.
- [x] 4.2 `skills/task-run/SKILL.md` › Run mark: say that the session that writes the mark owns the run, that reviewers and fixers it starts in the worktree are not held, and that each mark write is its own foreground shell call, never alongside another call or while a background reviewer runs.
- [x] 4.3 Bump `src/hooked-rules/tool.json` from `0.7.0` to `0.7.1` and run `pnpm run harness:update`.
- [x] 4.4 Run `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check`, and fix what fails.
- [x] 4.5 At archive, update the Purpose of `openspec/specs/conductor-phase-stop/spec.md` by hand to say that only the run's owner session is held, since a delta cannot change Purpose.

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
