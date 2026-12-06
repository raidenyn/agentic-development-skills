## ADDED Requirements

### Requirement: Conductor rule text: waiting
The text of `repo-conductor-run.md` SHALL say that ending the turn is the correct way to wait for work whose end the host reports to the thread (a subagent, a background command on Claude Code, a pull request T3 watches), that the stop hook does not hold a turn while host subagents run, that for other waits this stop comes once per phase and the agent ends the turn again, and that the agent MUST NOT poll in a loop. Its front matter SHALL stay as "Conductor rule text" requires.

#### Scenario: Waiting is a correct turn end
- **WHEN** a conductor stop block carries `repo-conductor-run.md`
- **THEN** its text says that ending the turn is the correct way to wait for work whose end the host reports to the thread, that the stop hook does not hold a turn while host subagents run, that for other waits this stop comes once per phase and the agent ends the turn again, and that the agent must not poll with `sleep`, `git log` or `gh pr checks`

#### Scenario: Example copy matches
- **WHEN** `skills/agent-harness-hooked-rules/SKILL.md` shows the example `.agents/hooked-rules/repo-conductor-run.md`
- **THEN** the example's front matter and text equal this repository's file
