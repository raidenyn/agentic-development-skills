# Apply Receipt

**Change**: `send-versions-at-session-start`
**Iteration**: `1`
**Applied at**: `2026-12-01 04:14`
**Executor**: `subagent-driven-development` (fresh implementer per plan task; a reviewer per task, then a whole-branch review and one fix wave)

---

## Workspace

- **Worktree**: `/home/dev/.t3/worktrees/agentic-development-skills/t3-c28d4d9a-72ad67882113833a` (t3-owned; the session ran directly on the feature branch, so there is no separate worktree branch to merge)
- **Branch**: `feat/openspec-ff-issue-104`

---

## Commits

- **Range**: `39c119c..4193fb1`
- **Count**: `24`

Implementation commits (after the planning scaffold `9945444`):

- `c0548fd` test: run the suites with an isolated home
- `689919c` test: keep the XDG config home in test runs
- `33ec561` feat: add the shared harness telemetry library
- `d4f3f5a` fix: build the logs URL from the parsed endpoint
- `7eff827` fix: refuse endpoints that carry credentials
- `92e679a` feat: create the telemetry settings file at tool install
- `098768f` fix: report a settings path that is not a regular file
- `12f6f09` feat(hook-runtime): build the harness.versions fields
- `3e4bfcd` fix(hook-runtime): harden the versions fields
- `e4058f2` feat(hook-runtime): send harness versions at session start
- `2f1f40e` fix(hook-runtime): keep the OpenCode report off the hook path
- `dfbc565` docs(hook-runtime): describe the versions event and the settings file
- `4ddaa1c` docs(hook-runtime): tighten the telemetry wording
- `65fd852` fix: address the final branch review findings
- `4193fb1` fix: close the scoped re-review gaps

Plus the `docs(openspec)` planning/tick commits.

---

## Tasks

- **Completed**: `12 of 12` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Verification evidence

### Local checks

- `node scripts/skills.mts validate` → 11 skills, 0 errors, 0 warnings.
- `claude plugin validate .` → Validation passed.
- `pnpm run check` → build:check, typecheck and lint clean; unit and integration suites pass (final run: 704 tests, 0 failures).
- `openspec validate send-versions-at-session-start --strict` → valid; `openspec validate --all --json` → 20/20 passed.

### End-to-end evidence (integration, local OTLP receiver)

- Claude Code: one record for a startup session, `agent.host` `claude-code`, `harness.tools` from the lock, one from a linked worktree with that worktree's `harness.config`.
- OpenCode: one record from the built plugin, no second record on later prompts, none for a child, none after a compaction, none for a provisional (miss-derived) identity.
- Receivers: absent/empty/malformed settings, a silent receiver, a refused connection and HTTP 500 all leave the hook's result unchanged and add no notice; a FIFO at the settings path does not block either host.
- Install: both installers create `~/.config/agent-harness/telemetry.json` holding `{}`, never rewrite an existing file, create nothing on a refusal, and report (without failing) a path that cannot be created.

### Limitations recorded for the pull request

- The plan's live two-host check was skipped: neither a Claude Code nor an OpenCode session can be started from inside this agent session. The integration cases above are the evidence; the developer's real settings file was not edited.
- Parked review residuals (sub-millisecond deadline handoff; a miss→child test that seeds after startup; an exotic dangling-link chain; an unbounded await in one integration test) are listed in the SDD ledger and summarized in the PR.

---

## Next step

Run `openspec-verify-change`, then finalize (push the branch, open the PR, write `finalize.md`).
