# Retrospective: hold-only-task-thread

Evidence: commits `780fb11d..a74baa2e`; `openspec validate --all --json` 27/27 valid; `pnpm run check`
848/848 integration and 682 unit tests; `conductor-stop.test.mts` 35/35; `run-mark.test.mts` 15/15.
Every task and both whole-branch passes were reviewed by Claude Opus 5.5.

## Wins

- The owner is bound to the mark's file identity (`ino`, `mtimeMs`, `size`), so every `task-run` mark
  rewrite is claimed again. The design review added this; without it a restarted task thread would
  have stayed unheld for the rest of the phase.
- The claim is best effort and the turn-end check fails safe: a damaged mark still fails open, a
  damaged owner record counts as no owner, and a non-owner takes no session lock. The held-lock test
  proves the lock claim, not just the missing session file.
- Per-task reviews caught the one Important issue (a type declared in the runtime module) and the
  cheap coverage gaps before the whole-branch pass. The final wave added the missing "rule lists the
  predicate", host-half and empty-session-id coverage.

## Misses

- Task 1 first declared `SmallFile` in `run-mark.mts`, against the repo rule that type-only
  declarations live in `*.types.mts`; the generated `.mjs` also kept an orphaned comment. Fixed in
  `18fcfc05`.
- Task 2's first tests did not cover two conditions the spec names: that a rule must list the
  predicate, and that a claim needs a non-empty session id. Fixed in `e7b12fae`.
- Task 3 did not cover the host half of `ownedElsewhere`. Fixed in `e7b12fae`.

## Plan deviations

- Each task's commit includes the generated skill asset and the installed `.agents/harness` copy and
  lock. The repo's vendored byte-for-byte integration test enforces them; they were written only by
  `build` and the hooked-rules updater.
- Task 4 changed four hardcoded `0.7.0` expectations in `tests/integrations/hooked-rules/cli.test.mts`
  to `0.7.1`, as every earlier bump did.
- Task 4.5 moved from archive into apply (`8bda0a18`). The superspec finalize gate requires every
  `tasks.md` box ticked before archive, so an archive-only task could never satisfy it. The Purpose
  wording is the intended end state.
- The final review's four Minor findings were fixed in one wave (`e7b12fae`) rather than deferred.

## Skill/workflow compliance

- `subagent-driven-development` with a fresh implementer per task and a task review for each, then one
  whole-branch review and one scoped fix-wave re-review.
- `test-driven-development` in every task: RED/GREEN evidence is in the task reports.
- `openspec-verify-change`: all five checks recorded in `verify.md`; Overall Decision PASS.

## Surprises

- The session's commit interceptor rejected a few `git commit -m` messages even when
  `scripts/skills.mts check-commit-msg` accepted them; `git commit -F` was the reliable form.
- The finalize gate's "every task ticked" rule and a task worded "At archive" cannot both hold; moving
  the Purpose update into apply was the smallest resolution.

## Promote candidates

- Make `tests/integrations/hooked-rules/cli.test.mts` read the version from `src/hooked-rules/tool.json`
  instead of repeating `0.7.x` four times.
- Keep the owner bullet's accepted limits next to the claim rule, so an operator who sees a resumed
  thread not held does not read it as a bug.
