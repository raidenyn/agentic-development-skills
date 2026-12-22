## Design Summary

Extend verify-gate with cumulative turn-end and task-end checks. Reuse each command's last stable
success independently. Repositories map pending paths to related tests and configure dependencies.

## Outcome

Outcome: ready
Authority: Key Decisions below, approving docs/superpowers/specs/2026-12-22-tiered-verification-design.md at 2bbc9c0a.
Assumptions:
- Shared execution is feasible: modules/verify-gate/src/verify-gate/lib/gate.mts already takes injected spawn and lock for CLI and hooks; lib/tree.mts provides a private index and stat map.
- A second local proof fits hook-runtime/api/lib/handler.types.mts (named proofs); the proof lacks PR arguments, so remote head checks stay with the agent.
- Target-owned test selection works: scripts/affected.mts follows reverse dependencies and scripts/verify.mts reads gate lists. Target speed must be measured during setup.

Constraints: root AGENTS.md requires pnpm, strict erasable TypeScript, unit isolation, injected clocks, Node 24.0.0 tool tests, complexity ≤15 and functions ≤80 lines, one version bump and no hand edits to dist or installed harness. modules/{verify-gate,onboarding}/AGENTS.md assign runner and setup separately. Preserve legacy verify-gate-triggers and verify-run-events semantics and harness-setup-skill boundaries. Decision policy allows additive extensions; no dependency or automatic migration.

## Approach and alternatives

A keeps CLI, hooks and proofs together. B would ship another runner and compatibility boundary.
C would leave every repository maintaining its own scheduler and cache.

## Key Decisions

- 2026-12-22, cumulative checks and independent records: “Yes, looks good”
- 2026-12-22, extend the gate: “Yes, A is good”
- 2026-12-22, approval and scope: “Yes, fast forward for openspec artifacts to plans. Use Fable for review. Max 3 times.”

## Work decisions

Design: detailed — Concurrent failures, proof binding and incremental fallback need explicit invariants.
Planning: detailed — The policy has no tasks-only opt-in and publication order determines proof safety.
Execution: direct — Tasks share the evolving runner types, handler, proof and ledger code; sequential integration keeps each intermediate state testable.

## Review mode

Mode: batch
Source: criteria
- Downstream cost: holds — The owner-approved detailed design already fixes the command, caching, enforcement and compatibility boundaries; remaining choices are local.
- Reversible: holds — Opt-in config, separate state, no migration or removal.
- No staged review required: holds — Additive mode only; no reserved policy choice or staged review request.
Re-check: holds (apply)
Batched review: 3 rounds, clean

## Decided without you

Mode: batch (criteria)
Re-check: holds (apply)
Batched review: 3 rounds, clean
Reviewer: claude-fable-5-2 for all reviews (owner instruction: "Use Fable for review.")
Reviewer: claude-opus-5-6, effort medium, for all reviews (owner instruction: "use Opus medium for review"); replaces the line above from apply on
Review cap: 3 for all reviews (owner instruction: "Max 3 times.")
Additive contracts: opt-in gates, pending list and local task-end proof. Legacy clients keep existing semantics.
Apply, ruling: 1.1: scripts/verify.test.mts pins which tests reach run.mts, so each new unit test file is added there (outside the plan's file lists) — cost if wrong: none, test expectation only
Apply, ruling: 1.2: a changed path that is not UTF-8 is refused like a newline path — the spec says "unrepresentable paths" — cost if wrong: such a repo must rename the file
Apply, ruling: 1.3: after SIGKILL localSpawn also drops the output streams, so a helper that left the process group cannot hold a manual run — bounded cleanup needs it — cost if wrong: such a helper's late output is lost
Apply, ruling: 1.3: plan step I runs the verify-gate module's integration files per task; the repo-wide integration suite runs in 3.1 — other modules do not import the new code — cost if wrong: a cross-module break shows at 3.1 instead
Apply, ruling: 2.1: a run with nothing pending skips the second capture — no command ran, so its evidence is about the captured content; proofs re-read everything — cost if wrong: none beyond what the proof recheck catches
Apply, ruling: 2.1: "inputs unavailable" is followed by ": <reason>" — the bare reason names no remedy — cost if wrong: a consumer matching the exact text must match a prefix
Apply, ruling: 2.1: the exported REQUIRED_KEYS is empty, since either command or gates suffices — cost if wrong: only a test reads it
Apply, ruling: 2.1: git failures other than base and path count as cause "state" — cost if wrong: diagnostic wording
Apply, ruling: 2.2: chargeFailures also returns the charged keys — counts alone cannot tell a third charge from an exhausted key — cost if wrong: none, additive
Apply, ruling: 2.2: a deadline is traced as "timeout" and unusable input as "input" — the spec names only the other three traces — cost if wrong: local trace names
Apply, whole-branch review: deferred low: SKILL.md "Two levels" table implies turn-end commands run before task-end ones; independent commands of both levels start together
Apply, whole-branch review: deferred low: SKILL.md intro says everything outside "Two levels" holds for both forms, but pass.json, its comparison and the argv failure identity are single-command only
Apply, whole-branch review: deferred low: setup reference step 6 "A limit that passes is a failure, not a pass" is unclear; "A run that reaches its limit has failed"
Apply, whole-branch review: deferred low: handler.mts:3 header comment is overlong
Head review: round 1/3, 0 critical, 0 high, 2 low, both fixed: the remedy for an unlistable path the base has, and the missing proof tests for a later edit, a later commit and a moved merge base
Specs: delta specs synced and the change archived in this pull request

## Open Questions

None.
