## ADDED Requirements

### Requirement: Foreground subagents in a conductor run
At `tool.before`, the hooked-rules handler SHALL deny a call when all of these hold: the host is Claude Code; the call is its in-session subagent tool (`Agent` or `Task`, with no `isolation` of `worktree` or `remote`), whatever the subagent type, search agents such as `Explore` included; the call is made by the main agent, not by a subagent; its input does not have `run_in_background` set to the boolean `false`, a missing field counting as background; the config's `stops` lists `conductor-phase-open`; and the event checkout has a run mark at `<git dir>/agent-harness/conductor-run.json` that is not owned by another session. No rule needs to list the predicate for this check.

#### Scenario: Background subagent in a conductor run
- **WHEN** the main agent of the session that owns the run calls `Agent` without `run_in_background`, with it `true`, or with the string `"false"`
- **THEN** the call is denied with the deny text and no child entry is recorded

#### Scenario: Any hand-off
- **WHEN** the run mark's `handoff` is `plan-reported`, `waiting` or `pr-armed` and the owner calls `Agent` in the background
- **THEN** the call is denied

#### Scenario: Retry in the foreground
- **WHEN** the same agent then makes the same call with `run_in_background: false`
- **THEN** the foreground check returns no deny and the existing handling (the writable-child guard, the command gates) decides the call; another open writer can still deny it

#### Scenario: Search agent
- **WHEN** the owner's main agent calls `Agent` with `subagent_type` `Explore` in the background while a writer entry is open
- **THEN** the call is denied; for its foreground retry the foreground check returns no deny and the existing handling (the writable-child guard, the command gates) decides the call, which allows a search and records nothing

#### Scenario: Not a conductor run
- **WHEN** the checkout has no run mark, or the config's `stops` does not list `conductor-phase-open`
- **THEN** for a background `Agent` call the foreground check returns no deny and the existing handling (the writable-child guard, the command gates) decides the call

#### Scenario: Other callers and hosts
- **WHEN** a subagent calls `Agent` in the background, a call has `isolation` `worktree`, the call is `SendMessage`, or the host is OpenCode
- **THEN** the foreground check returns no deny and the existing handling (the writable-child guard, the command gates) decides the call; for example a `SendMessage` that revives a known writer while a review is open is still denied by the guard

### Requirement: Foreground subagents in a conductor run: ownership
A run SHALL be owned by another session when its owner record (`<git dir>/agent-harness/conductor-run.owner.json`) matches the current mark (launch key, phase and file identity) and names another host or session id; then the foreground check returns no deny. A missing, unreadable or invalid owner record, or one for another mark identity, SHALL be no owner, as for the conductor stop: the call is checked as the run's own. So while no owner record matches the mark, every main agent in the checkout is denied a background subagent call, a `claude -p` reviewer session included; its foreground retry passes this check, so the deny costs one retry. Two gaps are accepted: another session's main-context shell call can complete first after a mark write and claim the run (`task-run` writes each mark in its own foreground shell call while no reviewer runs, which makes this rare); and a task thread resumed under a new session id keeps the old session's matching record. The claim is best effort (it is not locked, so concurrent claims can race), so in these cases the task thread gets no deny until no valid owner record matching the current mark names another session (a mark rewrite gives a new identity; a stale, invalid or unreadable record left on disk does not stop the deny); the texts still ask it for the foreground.

#### Scenario: Run owned by another session
- **WHEN** a `claude -p` reviewer session in the run's worktree calls `Agent` in the background while the owner record names the task thread's session for the current mark
- **THEN** the foreground check returns no deny and the existing handling (the writable-child guard, the command gates) decides the call

#### Scenario: Owned elsewhere after a hand-off
- **WHEN** the mark's `handoff` is `pr-armed` and a valid owner record matching the mark names another session
- **THEN** the foreground check returns no deny for that session's background call (unlike the turn-end stop, ownership is checked whatever the hand-off)

#### Scenario: Owner record names this session
- **WHEN** the owner record matches the mark and names this session
- **THEN** a background call is denied

#### Scenario: Ownership unknown
- **WHEN** the owner record is missing, not valid JSON, or holds an older mark identity
- **THEN** a background call from any session's main agent in the checkout is denied

### Requirement: Foreground subagents in a conductor run: order and failure
Before it returns this deny, the handler SHALL make the writable-child guard's existing best-effort update for the event's `finishedIds` (closing those entries) and `waitingIds` (marking those entries waiting). An update that cannot read or lock the session file is skipped silently, as today, and the deny is still returned. A denied call SHALL record no child start. On any failure reading the run mark (an unreadable path, a damaged file, an invalid mark) the foreground check SHALL return no deny; the existing handling still decides the call.

#### Scenario: Deny with a completion notice
- **WHEN** the root has an open writer entry `a1`, and a background `Agent` call carrying `finishedIds: ["a1"]` is denied
- **THEN** the deny is returned and no entry is recorded; when the best-effort update succeeds, entry `a1` is closed and the foreground retry is not denied as a second writer unless another entry blocks it (a synthetic handler event: Claude Code carries these ids on root prompts, not on `PreToolUse`)

#### Scenario: Session update fails
- **WHEN** a background `Agent` call carrying `finishedIds` is denied and the session update fails with an error that settles before the hook's deadline (the file cannot be read, locked or written)
- **THEN** the deny is still returned and the session state is unchanged

#### Scenario: Damaged mark
- **WHEN** the run mark is not valid JSON
- **THEN** for a background `Agent` call the foreground check returns no deny and the existing handling (the writable-child guard, the command gates) decides the call

### Requirement: Foreground subagents in a conductor run: deny text
The deny text SHALL be exactly: `hooked-rules: a conductor run starts subagents in the foreground so the owner sees their work in T3. Make the same call again with run_in_background: false.`

#### Scenario: Deny text
- **WHEN** a background `Agent` call is denied in a conductor run
- **THEN** the deny text is the text above

## MODIFIED Requirements

### Requirement: Conductor rule text: waiting
The text of `repo-conductor-run.md` SHALL say that on Claude Code a conductor run starts host subagents in the foreground (`Agent` with `run_in_background: false`), so that the turn waits on the call; that ending the turn is the correct way to wait for work whose end the host reports to the thread and that does not block the turn (a subagent still running after its call, a background command on Claude Code, a pull request T3 watches); that the stop hook does not hold a turn while host subagents run; that for other waits this stop comes once per phase and the agent ends the turn again; and that the agent MUST NOT poll in a loop. Its front matter SHALL stay as "Conductor rule text" requires.

#### Scenario: Waiting is a correct turn end
- **WHEN** a conductor stop block carries `repo-conductor-run.md`
- **THEN** its text says to start host subagents on Claude Code with `run_in_background: false`, that ending the turn is the correct way to wait for work whose end the host reports to the thread, names a subagent still running after its call, a background command on Claude Code and a pull request T3 watches, says that the stop hook does not hold a turn while host subagents run, that for other waits this stop comes once per phase and the agent ends the turn again, and that the agent must not poll with `sleep`, `git log` or `gh pr checks`

#### Scenario: Example copy matches
- **WHEN** `skills/agent-harness-hooked-rules/SKILL.md` shows the example `.agents/hooked-rules/repo-conductor-run.md`
- **THEN** the example's front matter and text equal this repository's file
