# Retrospective: restart-dead-or-stuck-thread

## Wins

- The dead and stuck restarts share the existing Restart writes, so only the trigger, reason and resume phase changed.
- The fences are executable and tested; 65 spec scenarios are backed by table-driven integration cases plus prose checks.
- The whole-branch review found four real recovery edge cases that the task reviews did not, before any PR was opened.

## Misses

- The first apply review rounds missed stale-snapshot and archived-thread paths; the whole-branch review caught them.
- One low test finding (`doc-fence` language escaping) remains deferred.

## Plan deviations

- Task 4 used the plan's Settle wording "Repair handles an open item for it" over tasks.md's "stops", because Repair now restarts when attempts remain.
- Task 3 also fixed the existing-worktree lookup for a non-reusable replacement thread, which the Task 2 review surfaced.
- Final whole-branch fixes added the live-thread predicate at every restart step, the stop-path Stuck recheck, and care entry for an already armed pull request.

## Skill/workflow compliance

- Each task used TDD or the plan's checks, a task review, and a scoped re-review after fixes.
- `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .` pass on the final head; the only warning is the pre-existing `skills/harness-audit/SKILL.md` length warning.

## Surprises

- The most dangerous failures were not in the new decision fences but at the seams: stale rereads, archived replacement threads, and a lost care watch.

## Promote candidates

- Move the `harness-audit` detail into `references/` in a separate change.
- Consider a shared attempt-normalization helper if another consumer needs `1.0`-safe attempt lookups.
