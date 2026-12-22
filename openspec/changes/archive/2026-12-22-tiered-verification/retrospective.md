# Retrospective

## Wins

- Every task landed on the first commit with the whole module's tests green; the repository-wide suite had no failure at the end (1289 of 1289).
- The whole-branch review confirmed all five Review Focus items, four of them with its own experiments.

## Misses

- An incomplete run dropped the output of commands that had failed or hung (review round 1, high; fixed in d9a8ca05). The tests pinned the timeout sentence and not what the agent needs beside it.

## Plan deviations

- Listed as rulings in `brainstorm.md`; all are local or additive.

## Skill/workflow compliance

- Execution direct, tests first, review by Opus at medium effort: 2 of 3 rounds, clean.
- Per-task integration runs covered the verify-gate module only; the full suite ran once in 3.1 and again for verify.

## Surprises

- A process that ignores SIGTERM or leaves the process group could hold a manual run open; `localSpawn` now escalates and drops the streams.

## Promote candidates

- The full integration suite takes over four minutes on six cores; this repository is itself a candidate for the two levels once the release is pinned.
