## 1. Edit tracking

- [x] 1.1 Add `src/verify-gate/lib/edits.mts` (fingerprint over HEAD, `git status` and `lstat`, pending `.fp` lookup, `edited` marker read/write, session-wide marker lookup) with unit tests in `edits.test.mts` for the fingerprint and marker helpers
- [x] 1.2 Wire it into `src/verify-gate/handler.mts`: fingerprint at shell `tool.before` for an unmarked agent, compare and mark at shell `tool.after`, mark on edit-kind `tool.after` with files (before the edit-run logic); with integration tests in `verify-handler.test.mts` for the "Edits of an agent" and "Shell call fingerprint" scenarios; then bump `src/verify-gate/tool.json` to `0.6.0` and run `pnpm run harness:update`

## 2. Turn-end outcome

- [x] 2.1 In `turnEnd`, settle the agent's own pending shell fingerprints, skip the charge for an agent that does not edit (subagent: own marker; root: any marker in the session folder) and return the "edited no files" notice, keeping the background notice first; add handler tests for every scenario of "Every turn end runs the gate", "Turn-end block only for an editing agent", "Interrupted shell call", the modified "Stale text of a failing turn end" and "Block ledger shared across worktrees", and the verify-run-events "Agent with no edits" record; mark the agent in every existing test that expects a block

## 3. Docs and release

- [ ] 3.1 Update the Turn end section and Limits of `skills/agent-harness-verify-gate/SKILL.md` (read-only notice and its delivery, what counts as an edit, and the limits in design.md Risks: concurrent writer, other tool kinds, background writer, ignored files, same-bytes rewrite of a modified file, failed edit call, no call id, pending fingerprint settled late or never, agents running at install)
- [ ] 3.2 Run `pnpm run harness:update` and confirm `.agents/harness` has no uncommitted change
- [ ] 3.3 Run `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check`

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
