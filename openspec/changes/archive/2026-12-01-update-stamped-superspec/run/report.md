# Superspec update 2026-12-01

- Source: https://github.com/raidenyn/superspec
- Base: e1c8f417ee3601208416d988ba3b37d83ddb63f2 (install stamp)
- Fork commit: 1469308f193bc406487da8403900051df0960652
- Consistency check: 4 files read, 1 finding

| Source file | Change | Kind | Destination file | Owner's answer |
|---|---|---|---|---|
| INTEGRATION.md | Rewritten for version 6: touch points, DAG, borrowed logic and related documents | taken from the fork | INTEGRATION.md | - |
| README.md | Rewritten for version 6: purpose, workflow, skills, usage and fork notes | taken from the fork | README.md | - |
| schema.yaml | Rewritten for version 6: question boundary, design required by tasks, executors, verify rules, finalize ship flow, no onboarding comment | taken from the fork | schema.yaml | - |
| templates/brainstorm.md | Added the "Decided without you" section | taken from the fork | templates/brainstorm.md | - |
| templates/tasks.md | Added the closing line that points at the `apply:` block | taken from the fork | templates/tasks.md | - |
| templates/apply.md | Worktree bullet adds "(the session checkout is never used)" | contradiction | templates/apply.md | Take the fork's line. |
| templates/apply.md | Added the Session checkout and Session branch bullets | taken from the fork | templates/apply.md | - |
| templates/apply.md | Next step names `openspec instructions verify` | taken from the fork | templates/apply.md | - |
| templates/finalize.md | Top note rewritten for the ship flow and the archived receipt update | taken from the fork | templates/finalize.md | - |
| templates/finalize.md | Final state, PR URL and Archive bullets updated for pending and non-PR outcomes | taken from the fork | templates/finalize.md | - |
| templates/finalize.md | Workspace: Worktree bullet reworded | taken from the fork | templates/finalize.md | - |
| templates/finalize.md | Cleanup bullet removed | taken from the fork | templates/finalize.md | - |
| templates/finalize.md | PR comment section replaced by Orientation | taken from the fork | templates/finalize.md | - |
| templates/finalize.md | Next step bullets rewritten for the ship flow | taken from the fork | templates/finalize.md | - |
| templates/finalize.md | Code-reviewer comment line referred to the removed PR comment section and comment subroutine | contradiction | templates/finalize.md | Delete the local line. |
| templates/verify.md | Top note says the file is the verify artifact | taken from the fork | templates/verify.md | - |
| templates/verify.md | Implementation Signal exempts this change's apply.md, verify.md and tasks.md | taken from the fork | templates/verify.md | - |
| templates/verify.md | The pushed-commits bullet is removed | taken from the fork | templates/verify.md | - |
| templates/verify.md | Overall Decision criteria rewritten for PASS, PASS_WITH_WARNINGS and FAIL | taken from the fork | templates/verify.md | - |
| templates/verify.md | Convergence loop reminder rewritten for the finalize artifact and the new FAIL paths | taken from the fork | templates/verify.md | - |
| templates/verify.md | Commit range line adds "(run `git log --oneline` to fill it)" | taken from ours | templates/verify.md | - |
| templates/proposal.md | What Changes comment adds the one-page and issue-number rule | taken from ours | templates/proposal.md | - |
| .superspec-source.yaml | Stamp commit changed to 1469308f193bc406487da8403900051df0960652; installed was already 2026-12-01 (today) and is unchanged | taken from ours | .superspec-source.yaml | - |
