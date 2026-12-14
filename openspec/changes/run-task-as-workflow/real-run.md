# Real run of `project-conductor-task`

The first real run of one task as a T3 workflow, on the scratch board and repository (tasks.md 8.1 to 8.3).

## Setup (8.1, 2026-12-14)

- **Board:** https://github.com/users/raidenyn-shadow/projects/6, fields Status (Backlog, Ready, In progress, Done), Phase, Run phase (plan, implement, closeout, care), Attempt, Run thread.
- **Repository:** https://github.com/raidenyn-shadow/conductor-workflow-scratch, a T3 project on this server, folder `/home/dev/repos/conductor-workflow-scratch`.
- **Settings block:** the `conductor` cell names this server. `model.plan` `claudeAgent/claude-sonnet-5-5#medium`; `model.implement` `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high` (efforts low, high, max); `model.switch` `claudeAgent/claude-haiku-5-5#low`; `model.review` `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high`; `reviewRounds` 1; `maxAttempts` 2. `parseSettings` reports no gap and each cell resolves.
- **Review CLI start:** `opencode run` with the review model first failed on the provider's weekly usage limit; after the limit reset (owner: "Try again. Limits reset.") it answered.
- **Runtime mode:** neither the server settings nor the project override it; the scratch project's threads run `full-access`.
- **Installed version:** branch `feat/run-task-as-workflow` at `3898a230fd824b33a377ec78e326a6ee003eb958`, workflow `project-conductor-task` version 1, installed with `node skills/project-conductor/assets/conductor/cli.mjs install` (36 files; `check` reports nothing). T3 Workflows is on.
- **Registration:** read in the server's trace, `~/.t3/userdata/logs/server.trace.ndjson`: `Workflows registered` with `project-conductor-task@1` three seconds after the install, and no `A workflow definitions file was not loaded` line.

### Skills and harness

- **task-run:** one global copy, `~/.agents/skills/task-run`, replaced with this branch's `skills/task-run/` (the old copy is kept in `~/.agents/task-run.backup-2026-12-14`); `diff -r` against the branch shows no difference. The Claude Code plugin `task-run@agentic-development-skills` is uninstalled. The OpenCode skills URL line is removed from `~/.config/opencode/opencode.jsonc`; before that, every cached skill matched its global copy except `superspec-setup` (3 lines of its decision policy, accepted), and the cached `task-run` matched the backup.
- **Provider check** (before and after the Superspec onboarding): `claudeAgent` loads `~/.claude/skills/task-run/SKILL.md` (a link to the global copy) and `opencode` loads `~/.agents/skills/task-run/SKILL.md`; neither loads from `~/.cache/opencode/skills/`; both files name `references/workflow-run.md`; both list `openspec-ff-change`, `openspec-apply-change` and `subagent-driven-development`; `openspec --version` is 2.3.0 and `openspec schemas` lists `superspec`. No OpenCode restart was needed.
- **Harness on the scratch `main`:** hook runtime 0.8.0 and hooked-rules 0.13.0, stops `conductor-phase-open` and `superspec-finalize-pending`, the conductor-run rule and the Superspec reminder with their pointers.
- **Stop hook proof** (before and after the onboarding): a workflow-form mark (`run` set, no `conductorThread`) blocks the turn end on both providers with the conductor-run message; the mark was deleted afterwards. The first try ran both providers at once in the same folder, so they shared one mark; it was run again one provider at a time.
- **Superspec:** the scratch repository is onboarded with `superspec-setup` (fork commit `80a310b4`), and its `AGENTS.md` Process section names the Superspec flow.

### Tasks

- **Run task:** issue #1 "Add a greet function", keyed, its plan turn told to run `sleep 120 && echo done` as a background command directly before `plan.md` (the `waiting` turn).
- **Idle-run task:** issue #4 "Add a farewell function", keyed, Status Backlog.
- **Leftover thread:** the spike's thread titled `raidenyn-shadow/conductor-workflow-scratch#1 attempt 1` is archived; the project lists no active thread.
