# Convergence loop

- PASS or PASS_WITH_WARNINGS → `finalize`.
- FAIL code-fixable → fix the code in the apply worktree (directly, or as new tasks placed in `tasks.md`), commit, write the next receipt, verify again; do not re-run the whole plan.
- FAIL artifact-level (e.g. spec drift) → fix the artifact (specs, design, tasks or plan), then remaining code in the apply worktree, write the next receipt and verify again.
- FAIL checked tree changed → find and commit or revert what changed it in the apply worktree, write the next receipt, verify again.
- Iteration > 5 → stop the loop and report to the user instead of continuing automatically.
