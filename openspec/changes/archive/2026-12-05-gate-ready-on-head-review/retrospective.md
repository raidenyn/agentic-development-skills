# Retrospective: gate-ready-on-head-review

## Wins
- Planning reviews caught real defects before code: the fetch moving `origin/<base>` (fixed with `--refmap=`), stdin-based ref cleanup that the supervisor cannot feed, and `gh -R … pr merge` slipping past the gate.
- Task reviews (opus) passed tasks 1–7 on round 1; the whole-branch review needed one low-only fix wave.

## Misses
- Several planning edit scripts failed midway and left files unchanged while a review round ran on the old text; all-or-nothing edit scripts fixed that.
- The plan said `scripts/verify.mts` does not compare the installed copy; in practice the turn-end verify needed `harness:update` after every task.

## Plan deviations
- The 0.9.0 bump and `harness:update` moved from task 8 to task 1 (ruling in `brainstorm.md`).
- The stale-ref sweep runs first, not after the repository check (design D0); a sweep failure fails the check (design D11 said ignored). Recorded as verify drift warnings.

## Skill/workflow compliance
- Per-artifact planning reviews ran to the cap of 5 on proposal, design and plan; Fable reviewed all artifacts together (owner instruction); apply reviews ran on opus through the CLI, never the in-session subagent tool.

## Surprises
- Timing tests (`gate pattern has no backtracking blow-up`, `a long command masks quickly`, a supervisor deadline test) fail under load averages of 15–19 and pass on rerun.

## Promote candidates
- Timing-bound tests could scale their limits with load, or retry once, so parallel sessions do not trip them.
