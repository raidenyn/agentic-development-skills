## Why

In #126's run of #108 the task thread would not end its turn while a subagent ran: it spent about 3.3
hours in 76 `sleep` calls polling subagents with `git log` and CI with `gh pr checks`, which also led to
#145 and #148. Nothing a task thread reads says that ending the turn is how a conductor run waits; the
conductor rule only says "hand off the phase before you stop", which reads as "never stop".

## What Changes

**Waiting in a task thread (`skills/task-run/SKILL.md`)**
- From: no guidance on waiting for a subagent or for the pull request's checks.
- To: a Waiting rule. End the turn to wait for work whose end the host reports to the thread: a
  subagent, a background command on Claude Code, or a pull request T3's `watch_pull_request` watches;
  run other work in the foreground with the host's longest timeout. The stop hook does not hold a turn
  while host subagents run; for other waits the phase's one conductor stop may come, and the thread ends
  the turn again. To wait on checks, call `watch_pull_request` once with `until: "checks"`, else run
  `gh pr checks --watch --required` in the foreground once the Ready gate's required checks are reported; only required checks are waited for. Never
  poll with `sleep`, `git log` or repeated status calls; the Ready gate's own waits are not polling, and while it waits for the required checks to be reported a foreground `sleep 60` between reads is allowed.
- The schema's Ready gate (`openspec/schemas/superspec/schema.yaml`) gates on required checks only: it reads `gh pr checks <n> --required`, reads no checks when none is required (no two-minute wait), and does not wait for checks that are not required.
- Impact: non-breaking; text only.

**Conductor rule text (`.agents/hooked-rules/repo-conductor-run.md`)**
- From: "finish the phase by the schema, or record the hand-off in the run mark as `task-run` says".
- To: the same, plus: ending the turn is the correct way to wait for work whose end the host reports
  (a subagent, a background command on Claude Code, a pull request T3 watches); the stop hook does not
  hold a turn while host subagents run, and for other waits the stop comes once per phase; do not poll in
  a loop.
- Impact: non-breaking; the rule's front matter and delivery are unchanged. The example copy in
  `skills/agent-harness-hooked-rules/SKILL.md` is updated to match.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `task-run-thread`: adds requirements that a task thread waits for subagents and the pull request by ending its turn, never by polling.
- `hooked-rules-delivery`: adds a requirement that the conductor rule's text also says that ending the turn is how a run waits for work whose end the host reports (a subagent, a background command on Claude Code, a pull request T3 watches), and that the stop hook does not hold a turn while host subagents run.

## Impact

- `skills/task-run/SKILL.md` (stays at most 85 lines).
- `.agents/hooked-rules/repo-conductor-run.md` and its copy in `skills/agent-harness-hooked-rules/SKILL.md`.
- A test that pins the new rule text in `tests/integrations/hooked-rules/delivery.test.mts`.
- No code, contract, run mark or hook behaviour change.
