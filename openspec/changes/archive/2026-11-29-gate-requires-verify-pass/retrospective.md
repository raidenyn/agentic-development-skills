# Retrospective — gate-requires-verify-pass

## Wins

- Fail-closed holds across every path that has one: in-process throw/reject/invalid,
  deadline, worker loss, crash, signal, delegation and OpenCode dispose. Each has a test.
- The proof gate is pure and cheap to reason about: `requiredRules`/`requiresDenial` decide
  before the ledger, and the handler wrapper changes no early return inside `deliver`.
- The Claude Code end-to-end check worked on the first try: the changed-tree push was denied
  in 394 ms with the rule text and the verify failure; dry-run passed; the post-verify push ran.
- Opus task reviews caught the cross-task issues that scoped reviews can miss, and the final
  review's one fix wave was small and verifiable.

## Misses

- The orphaned `type CreateWorker` comment slipped through Task 1 and four task reviews; the
  final review caught it against the plan's binding type-comment constraint.
- The push gate's shell-form misses (`if`/`elif`/`while`/`until`, quoted assignments) were not
  documented until the final fix wave. The rule is a reminder, not a boundary, but the docs
  must name its gaps.
- A few diagnostics are still noisy or silent: the held-proof ledger failure is swallowed
  without a trace, and the signal-path deny says "unknown error".

## Plan deviations

- Task 1 added an orphaned-handler close in `main()`'s catch so a new in-process test does not
  leave an idle worker alive; the plan did not name it.
- Task 3 rewrote the old handler load-error test as a load-only test because `requires` now
  parses; Task 4 restored handler-level coverage.
- Task 4 moved the `p.md`-unrecorded assertion to the held-proof test because the earlier
  failure cases legitimately record the requires rule.
- The final fix wave documented the gate's shell-form misses instead of widening the regex,
  keeping the rule file, its test and the plan's pinned pattern unchanged.

## Skill/workflow compliance

- One fresh implementer per plan task, TDD red/green evidence in every report, a task review
  after each task, and one fix wave plus one scoped re-review at the end.
- All reviews used Claude Opus 5.5 at the user's request. The final whole-branch review was
  dispatched on the same model.
- The controller reran the full gate independently after the fix wave.

## Surprises

- The post-verify push needed an 80 s verify run; the proof itself was fast (394 ms) because
  the deny path resolves the failure, not a full content key.
- The `PreToolUse` timeout and host-deadline derivation were the subtlest part: a stale
  settings file, a missing entry and a delegated worktree each need a different fallback.

## Promote candidates

- Add a task-review check for erasable-syntax orphaned comments above types; this class of
  defect ships into built assets and is easy to miss.
- When a rule's docs list "paths that open", review the regex's misses explicitly instead of
  only the positive cases.
- Consider a `ctx.trace` on the held-proof ledger failure so a silent pass is diagnosable.
