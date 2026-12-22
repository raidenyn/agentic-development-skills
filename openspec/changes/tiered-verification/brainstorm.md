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

## Open Questions

None.
