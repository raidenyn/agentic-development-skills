# Apply Receipt

**Change**: `gate-requires-verify-pass`
**Iteration**: `1`
**Applied at**: `2026-11-28 20:03`
**Executor**: `subagent-driven-development` (fresh implementer per plan task; Opus 5.5 task reviews and final review; one final fix wave with a scoped Opus re-review)

---

## Workspace

- **Worktree**: `/home/dev/.t3/worktrees/agentic-development-skills/t3-303267e0-b1148d8e39e1604d`
- **Branch**: `feat/openspec-ff-issue-17-1`

---

## Commits

- **Range**: `2d7dbaf..6fb851b`
- **Count**: `6`

Implementation commits (after the planning scaffold):

- `b848395` feat: let a tool.before handler arm fail-closed in the hook runtime
- `f9ef8d2` feat: keep the runtime's Claude Code hook timeouts current and check them
- `b9026ea` feat: support requires and exempt in hooked rules
- `619c96e` feat: let a hooked-rules gate require a proof and fail closed
- `3878bda` feat: gate git push on verify-pass in this repository
- `6fb851b` fix: correct hook docs and the orphaned worker type comment

---

## Tasks

- **Completed**: `19 of 19` checkboxes in `tasks.md` flipped to `- [x]`
- **Remaining**: none for apply. Finalize (merge to the feature branch, push, PR) and archive remain owner-gated.

---

## Verification evidence

### Local checks (controller rerun after the fix wave)

- `pnpm run check` → 832 tests, 832 pass, 0 fail; build:check, typecheck and lint clean; exit 0.
- `python3 scripts/skills.py validate` → 0 errors; exit 0.
- `claude plugin validate .` → Validation passed; exit 0.
- `python3 -m unittest discover -s scripts -p 'test_*.py'` → 65 tests, OK; exit 0.
- `node .agents/harness/hook-runtime/cli.mjs check` → `hook-runtime: ok`; exit 0.
- hooked-rules `check`, verify-gate `check` and `hooked-rules pointers --check` → exit 0.
- `.claude/settings.json` `PreToolUse` timeout is 30; the lock lists hook-runtime 0.3.0, verify-gate 0.2.5 and hooked-rules 0.3.0.

### End-to-end check on Claude Code (Task 5.4)

Run in this worktree in a fresh headless `claude -p` session started after `harness:update`, against a scratch bare repository; nothing was pushed to `origin`.

- Edited a tracked file, then `git push <scratch>/bare.git HEAD:refs/heads/probe` → denied with the rule text (`Push only what verify passed…`) and `verify-pass: the content changed since the last pass`.
- **Denial wall time**: 394 ms from hook receipt; 519 ms including Node start (from the hook trace).
- `git push --dry-run <scratch>/bare.git HEAD:refs/heads/probe` → not denied; no proof resolved.
- Reverted the edit, ran `node .agents/harness/verify-gate/cli.mjs run` → exit 0 in 80,078 ms; the next push succeeded.

### Reviews

- Task 1–5 reviews: Claude Opus 5.5, all approved (spec ✅; no Critical/Important findings).
- Final whole-branch review: Claude Opus 5.5, "With fixes" (Minor findings only: undocumented gate-miss forms, an orphaned type comment, and two factual doc/comment lines).
- One fix wave (`6fb851b`), then a scoped Opus re-review: every finding ADDRESSED, no new Critical/Important breakage.

---

## Next step

Run `openspec-verify-change`, then finalize with the owner's go-ahead (merge the worktree into `feat/openspec-ff-issue-17-1`, push, and open or update the PR), then archive. No task of this change remains uncompleted.
