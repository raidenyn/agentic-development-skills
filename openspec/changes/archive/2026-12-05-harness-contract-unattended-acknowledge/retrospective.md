# Retrospective

## Wins
- The fix was one condition in `scripts/affected.mts` plus rule text; no fingerprinted file changed, so no self-acknowledgement.
- Fable's batched planning review caught that ticked tasks also run the guard (H1) before any code was written.

## Misses
- A helper script (`mkprompt.py`) written into the git-ignored SDD workspace still tripped `scripts/verify.test.mts` ("no Python toolchain"), because the planner sees untracked `.py` files. Helpers belong in the scratchpad.
- Task 2's first draft said "or" where the spec said "and"; the task review caught it.

## Plan deviations
- Task 3 (checks) was run by the controller, not an implementer (ledger ruling).
- Whole-branch round 1 added a MODIFIED delta for "Agents are told the duty" so the main spec reads coherently after archive.

## Skill/workflow compliance
- Planning: batched review on fable, 2 rounds, clean. Apply: SDD with task and whole-branch reviews on opus through the nested CLI, as the Apply reviews section says.

## Surprises
- Timing-sensitive integration tests (`verify-handler`, `telemetry`, `supervisor`, `delivery`) fail under machine load on `main` too; `pnpm run check` rarely passed end to end during this session.

## Promote candidates
- Widen or de-flake the wall-clock budgets in the verify-gate and hooked-rules integration tests (a local stash "widen timing slack" suggests this is known).
