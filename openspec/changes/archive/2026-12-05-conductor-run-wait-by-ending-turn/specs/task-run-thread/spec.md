## ADDED Requirements

### Requirement: Wait by ending the turn
`skills/task-run/SKILL.md` SHALL say that a task thread ends its turn to wait for work whose end the host reports to the thread: a subagent, a background command on Claude Code, or a pull request T3's `watch_pull_request` watches. Other work, such as a reviewer command on OpenCode, SHALL run in the foreground with the host's longest timeout.

#### Scenario: Subagent still running
- **WHEN** the thread has started a reviewer or implementer subagent and has nothing else to do until it returns
- **THEN** the thread ends its turn without `sleep` or polling, and goes on when the subagent's result wakes it

#### Scenario: Reviewer command on OpenCode
- **WHEN** the thread on OpenCode must run an `opencode run` reviewer command
- **THEN** it runs the command in the foreground with the host's longest timeout and does not end the turn to wait for it

#### Scenario: Skill text
- **WHEN** `skills/task-run/SKILL.md` is read
- **THEN** it says to end the turn while a subagent runs, says that the stop hook does not hold a turn while host subagents run, forbids polling with `sleep`, and `wc -l` prints at most 85 lines

### Requirement: Wait by ending the turn: no polling
The thread MUST NOT wait by polling: no `sleep` loop and no repeated `git log`, `gh pr checks` or status calls. The Ready gate's own waits SHALL NOT count as polling; only while the thread waits for the required checks to be reported MAY it run a foreground `sleep 60` between reads, and it SHALL NOT read them more often. The Waiting rule is part of the conductor protocol, not a phase step.

#### Scenario: No sleep loop
- **WHEN** the thread has nothing to do until a subagent, a command or the pull request's checks finish
- **THEN** it runs no `sleep` and no repeated `git log` or `gh pr checks` call while it waits

### Requirement: Wait by ending the turn: the conductor stop
`skills/task-run/SKILL.md` SHALL say that the stop hook does not hold a turn while host subagents run, and that for other waits (a background command, a watched pull request) the phase's one conductor stop may come, after which the thread SHALL end the turn again.

#### Scenario: Background reviewer command on Claude Code
- **WHEN** the thread on Claude Code has started a `claude -p` reviewer as a background command, ends its turn, and the phase's conductor stop blocks it once
- **THEN** the thread says it waits for the reviewer and ends the turn again, without polling

### Requirement: Wait by ending the turn: pull request
To wait on the pull request's checks, the thread SHALL call T3's `watch_pull_request` once per wait with `until: "checks"` and end the turn where that tool exists. `skills/task-run/SKILL.md` SHALL name it.

#### Scenario: Waiting on checks with T3
- **WHEN** the thread must wait for the pull request's checks and T3's `watch_pull_request` tool exists
- **THEN** it calls `watch_pull_request` once for the pull request and ends its turn

### Requirement: Wait by ending the turn: pull request without the watch
Where `watch_pull_request` does not exist, after a wake that leaves a check unfinished, or when no check is required, the thread SHALL run `gh pr checks --watch` in the foreground with the host's longest timeout once the Ready gate's required checks are reported for the head, or, when no check is required, two minutes after the last push. `skills/task-run/SKILL.md` SHALL name it.

#### Scenario: Waiting on checks without T3
- **WHEN** the thread must wait for the pull request's checks, `watch_pull_request` does not exist, and the required checks are reported for the head
- **THEN** it runs `gh pr checks --watch` in the foreground, not a loop of `gh pr checks` calls

#### Scenario: Wake with a check still unfinished
- **WHEN** the watch wakes the thread on the required checks while a check that is not required is still running
- **THEN** the thread runs `gh pr checks --watch` in the foreground, and does not poll

#### Scenario: Checks not reported yet
- **WHEN** the thread has just pushed and the required checks are not yet reported for the head
- **THEN** it waits as the schema's Ready gate says before running `gh pr checks --watch`, and that wait is not polling

#### Scenario: No check required
- **WHEN** the thread has just pushed, `watch_pull_request` does not exist, and the base branch requires no check
- **THEN** it runs one foreground `sleep 120`, then `gh pr checks --watch` in the foreground, and does not poll
