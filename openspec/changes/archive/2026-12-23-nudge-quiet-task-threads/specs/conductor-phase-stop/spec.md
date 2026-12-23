## MODIFIED Requirements

### Requirement: Conductor stop text
The conductor part of a block SHALL be the line "Conductor run `<launchKey>` is in phase `<phase>` and has not handed it off. Go on by the schema's steps (`openspec instructions <step> --change <name>`) and `openspec/decision-policy.md`. If the phase is done, record the hand-off in the run mark as `task-run` says; if you are waiting for the owner, say so, record `waiting` there and end the turn. The next stop in this phase is not blocked."

#### Scenario: Conductor line of the block
- **WHEN** a turn end is blocked for an open phase
- **THEN** the conductor part of the block starts with the line that begins "Conductor run `<launchKey>` is in phase `<phase>` and has not handed it off." and ends "The next stop in this phase is not blocked."

### Requirement: Conductor rule text: waiting
The text of `conductor-run.md` SHALL say that on Claude Code a conductor run starts host subagents in the foreground (`Agent` with `run_in_background: false`), so that the turn waits on the call; that ending the turn is the correct way to wait for work whose end the host reports to the thread and that does not block the turn (a subagent still running after its call, a background command on Claude Code); that the stop hook does not hold a turn while host subagents run; that for other waits this stop comes once per phase, and the agent says what it waits for, records the hand-off `waiting` as `task-run` says and ends the turn again; and that the agent MUST NOT poll in a loop. Its front matter SHALL stay as "Conductor rule text" requires.

#### Scenario: Waiting is a correct turn end
- **WHEN** a conductor stop block carries `conductor-run.md`
- **THEN** its text says to start host subagents on Claude Code with `run_in_background: false`, that ending the turn is the correct way to wait for work whose end the host reports to the thread, names a subagent still running after its call and a background command on Claude Code, names no pull request watch, says that the stop hook does not hold a turn while host subagents run, that for other waits this stop comes once per phase and the agent records `waiting` and ends the turn again, and that the agent must not poll with `sleep`, `git log` or `gh pr checks`

#### Scenario: Example copy matches
- **WHEN** the `agent-harness-conductor-guards` skill's `SKILL.md` shows the example of the shipped rule `conductor-run`
- **THEN** the example's front matter and text equal `modules/execution/rules/conductor-run.md`
