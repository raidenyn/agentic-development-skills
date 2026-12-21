# Retrospective: modularize-project

## Wins

- The boundary checker landed first, tested on fixture trees (tasks 1.1 to 1.8), so the move could be checked by it instead of by hand; the 27 crossings it recorded all fell inside the design's survey.
- The rebuilt assets matched `origin/main` except headers and comments (3.2 comparison script), so the move changed no shipped behavior.
- The whole-branch review found no critical or important issue; all five Review Focus cases had tests.

## Misses

- Seven tests the move had left stale (version literals after the 3.2 bump, a reference path, a link test, a seeded instruction-file test) surfaced only at 4.5, when `pnpm run check` first ran in full; the 2.4 and 3.2 outcomes ran narrower suites.
- Running Biome with `--write` on folders reformatted skill Markdown and fixture JSON (2.4) and had to be reverted file by file.

## Plan deviations

- Biome config changes were made in 3.1 instead of later; the 2.3 outcome was checked by resolved specifiers instead of a grep; seven stale tests were fixed in 4.5; the feature inventory gained three rows for the new module tooling. Each has a `Ruling:` line in the ledger.

## Skill/workflow compliance

- Every task ran through `task-start`/`task-done` with its evidence in `tasks.md`; the move stretch 2.2 to 4.4 ran without a stop; the contract was acknowledged under the owner's agreement asked before the move.

## Surprises

- The skill-name mention rule produced no false hits on the real tree once paths in skill text were updated.
- Links between skills of the same module count as crossings, because each skill installs as its own plugin.

## Promote candidates

- Run `pnpm run check` in full at the end of a move task, not only the task's narrow outcome check.
- Never run a formatter with `--write` on a folder that holds Markdown or fixtures; name the files.
