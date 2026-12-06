## 1. Conductor rule text

- [x] 1.1 Extend the test "this repository's rules load and its harness command matches build and update" in `tests/integrations/hooked-rules/delivery.test.mts` to assert the rule body says ending the turn is the correct way to wait for work whose end the host reports (a subagent, a background command on Claude Code, a pull request T3 watches), that for other waits this stop comes once per phase, that the stop hook does not hold a turn while host subagents run, and names `sleep`, `git log` and `gh pr checks` as polling not to do; and that the example rule in `skills/agent-harness-hooked-rules/SKILL.md` equals the file. Run it and see it fail.
- [x] 1.2 Add the waiting sentences to `.agents/hooked-rules/repo-conductor-run.md` and the same text to its example copy in `skills/agent-harness-hooked-rules/SKILL.md`; the test of 1.1 passes.

## 2. task-run

- [x] 2.1 Add one **Waiting.** bullet under Rules in `skills/task-run/SKILL.md` (exact text in plan.md Task 2): end the turn to wait for work whose end the host reports (a subagent, a background command on Claude Code, a pull request T3's `watch_pull_request` watches), else run in the foreground with the host's longest timeout; the stop hook does not hold a turn while host subagents run, and for other waits the phase's one stop may come, so end the turn again; wait on checks with `watch_pull_request` once with `until: "checks"`, else `gh pr checks --watch --required` once the Ready gate's required checks are reported, not waiting for checks that are not required, nor at all when none is required (owner's decision at the head review); never poll, the Ready gate's own waits excepted. `wc -l skills/task-run/SKILL.md` prints at most 85.

## 3. Checks

- [x] 3.1 `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` pass.

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
