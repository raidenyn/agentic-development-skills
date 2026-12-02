# Retrospective

## Wins

- The real migrate run on this repository worked end to end in two attempts: attempt 1 stopped before `apply` on a
  finding (F1), attempt 2 ran prepare to commit with no `stop:` (`run/findings.md`).
- The exact-match search named `e1c8f41` and the plan matched list V file for file (`run/plan.txt`).
- After the migration, both rules fired at `openspec-verify-change` with their new pointer texts, a live check of
  B-finalize-continuation's delivery.

## Misses

- Fifteen review rounds of the plan before apply each found something; most findings were the run's own findings
  found early, and the plan grew to more than the procedure it ran. The run settled them faster.

## Plan deviations

- The four questions were asked before `apply` instead of the reminder check at Task 3 Step 6, so the F1 fix needed
  only `rm -rf "$work"`, not record and undo.
- `run/pr-report.md` was added to the evidence for the PR body.

## Skill/workflow compliance

- Executor `executing-plans` in the session instead of subagent-driven-development (owner answered live; listed under
  "Decided without you").
- The skill ran from this worktree, never via the Skill tool (`run/findings.md`).

## Surprises

- `~/.claude/skills/superspec-setup` links to the main checkout, so a branch's skill fix is not what the Skill tool
  loads.
- The reminder template shipped in M1 carried a "what" line (F1).

## Promote candidates

- F2: make the hooked-rules stop line point to `openspec instructions apply` instead of restating the step.
