## MODIFIED Requirements

### Requirement: Workflow run: questions
In a workflow run the thread SHALL ask the owner by returning `question`, never by waiting inside the turn; it SHALL post no question comment and change no label, and SHALL record the question in the mark (`question`) and the change's brainstorm as "Ask the owner" records it. Every message of the run that starts task work (an answer, a continue message, the apply message) SHALL first set `handoff` back to `null`. When the run's answer message arrives, matched by its `Run:` line equal to the mark's `run` and its launch key equal to the mark's `launchKey`, the thread SHALL then record the answer and go on, or, after a takeover, record the answer and do no further task work. It SHALL post no answer comment and change no label. Where `openspec/decision-policy.md` says to ask as `task-run` says, a workflow run SHALL return `question`; the issue copy and the label `blocked` that the policy's Ask row names for a conductor run are not made by the thread in a workflow run: the run makes them (`conductor-workflow`, "Owner question on the issue").

#### Scenario: Reconcile stop in a workflow run
- **WHEN** the task's Start section stops for the owner in a workflow run
- **THEN** the thread records `step-question` and submits `{"kind":"question","text":"…"}`, posts no comment and adds no label

#### Scenario: Takeover answer
- **WHEN** the answer message says the owner took the task over
- **THEN** the thread records the answer, does no further task work, and submits `{"kind":"stopped","reason":"taken over"}`

#### Scenario: Issue copy made by the run
- **WHEN** the thread returns `question` in a workflow run
- **THEN** the thread posts no comment, and the run posts the question comment and adds `blocked`

### Requirement: Workflow run: only the run's messages start work
In a workflow run the thread SHALL do task work only on a message of its run: one whose `Run:` line equals the mark's `run` and that the host shows as the run's, not as a person's. The first message SHALL be accepted by its `Run:` line and the host showing it as the run's. It is the start instruction or, in a thread of attempt 2 or more, the apply instruction of "Restarted attempt: apply instruction". For either, the thread SHALL check its branch and, on attempt 2 or more, the clean worktree of "Restarted attempt: clean worktree", and for a first apply instruction also that `Head` is the branch's remote head; it then writes the mark with that `run`, with phase `plan` for a start instruction and `implement` for an apply instruction. A mark left in the worktree by an earlier attempt (the same repository and issue with a smaller attempt number) SHALL be replaced by that write, never matched against the new `Run:` line; a mark of the same launch key with another `run`, or of any other issue or a later attempt, SHALL stop the thread and stay unchanged. A failed check SHALL write no mark, leave an earlier mark as it is, and return `stopped` with the reason; an earlier attempt's mark is not this run's mark, so no `step-stopped` is recorded in it. Where the agent's provider does not show the message's role, the `Run:` line, matched against the mark's `run` after the first message, SHALL be the check, and the pull request SHALL record that limit for that provider. A message written by a person, also by the owner and also when it quotes a run's message, SHALL start no task work: the thread SHALL answer that the owner controls the task from the board thread or the Workflows page, and end the turn with no result. A host notice of the thread's own waited work SHALL be handled as "Workflow run: no report and no watch" says. The fresh-session message, which the switcher queues and the host may show as a person's, SHALL be answered `ready` by its form (its `Run:` and `Switch:` lines), whatever its role, with no tool call; the run confirms it from its side.

#### Scenario: Owner writes into the thread
- **WHEN** the owner writes "go on" into a workflow run's task thread
- **THEN** the thread changes nothing, points to the board thread or the Workflows page, and submits no result

#### Scenario: Apply instruction first, earlier attempt's mark
- **WHEN** the apply instruction for `o/r#7 attempt 2` with `Run: 9b1e` is the first message of a new thread whose worktree holds the mark of `o/r#7 attempt 1`
- **THEN** the thread checks branch, head and clean worktree, writes the mark with `run` `9b1e`, `launchKey` `o/r#7 attempt 2` and phase `implement`, and applies

#### Scenario: Apply instruction first, no mark
- **WHEN** the same message arrives in a new worktree with no mark
- **THEN** the thread writes the mark and applies

#### Scenario: Apply instruction first, dirty worktree
- **WHEN** the same message arrives and `git status --porcelain` prints a file
- **THEN** the thread writes no mark and returns `stopped` with the reason
