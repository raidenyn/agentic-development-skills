# Evidence of the real run

These are raw records behind [`real-run.md`](../real-run.md), taken on 2026-12-14 after the runs ended. They are read-only extracts: no token or secret is in them.

| File | What it holds | Taken from |
|---|---|---|
| `run1.steps.json`, `run2.steps.json`, `idle-run.steps.json`, `claim-check.steps.json` | Each run's head (status, detail, result, subject, tags) and every step with its status, attempts, thread, times and result. Results are cut to 400 characters; turn briefs are left out. | `t3 workflow show <run> --json` |
| `run1.threads.json`, `run2.threads.json` | For the task thread and the switcher thread of each run: every thread run (ordinal, status, provider, model, times) and every message (role, time, creator, source, `senderThreadId`, text cut to 300 characters, T3 notices marked `[notice]`). | T3's state database `~/.t3/userdata/statev2.sqlite`, tables `orchestration_v2_projection_runs` and `orchestration_v2_projection_messages`, opened read-only |
| `pull-requests.json` | Scratch pull requests #5 and #6: state, merge time, who merged, head, merge commit, closed issues, the `Head review:` line, the ready and merge events. Also the repository's `allow_auto_merge`. | `gh pr view`, `gh api repos/…/issues/<n>/timeline`, `gh api repos/…` |
| `board-and-issues.json` | Issues #1, #4 and #7 and their board items after the runs, and the claim ledger listing. | `gh issue view`, `gh project item-list`, `t3 workflow store list project-conductor/claim/` |
| `restart-run1.log` | The detached restart of the first run: stop, board edit, start, server up, wake. | the restart script's own log |
| `driver-run2.log` | The driver of the second run: when it saw `turn-2`, the restart, the board edit and the two messages. | the driver's own log |
| `board-models.txt` | The board's `model.*` lines before and after each edit made while the server was down. | the restart scripts' reads of the board readme |
| `merge-commands.txt` | The `gh pr ready` and `gh pr merge` commands and notes of the two task agents, with times. | T3's state database, table `orchestration_v2_projection_turn_items`, read-only |
| `cost.txt` | Token totals per session. Claude Code: transcripts under `~/.claude/projects/`, tokens counted once per message id, tool calls over all lines. OpenCode: rows of `session_v2` in `~/.local/share/opencode/opencode.db` created during each run in the run's worktree. | session records on this machine |
