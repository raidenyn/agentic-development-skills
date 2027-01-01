# Retrospective

## Wins

- The planning probes on real hosts settled which Claude Code versions report an interrupted call themselves, and the apply run on 2.1.358 and OpenCode 2.6.7 confirmed it.
- Every task was test first; `pnpm run check` passed without changes after the last task.

## Misses

- The closing of records handled a session that moved to another repository, the recording did not. The whole-branch review found it (1 high); the spec's "recorded before the answer" had no scenario for that path.

## Plan deviations

- The record and close helpers went into `lib/entry-calls.mts`, not `hook-entry.mts`, because of the function size limit.

## Skill and workflow compliance

- Executor `executing-plans`, one whole-branch review with a second round for the fix.

## Surprises

- Claude Code's own "interrupted" text is not in the transcript when `SessionStart` runs, so the rule goes by version.

## Promote candidates

- When a spec covers a path for one half of a pair (close), write the scenario for the other half (record) too.
