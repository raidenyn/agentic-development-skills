## ADDED Requirements

### Requirement: A merge waits for the owner only with a source
In a conductor run, a pull request SHALL wait for the owner before its merge only when one of these requires it: the task's text, the owner's own message, the base branch, or a written rule of the repository, the decision policy and the schema included. The change's planning files and what another task required SHALL NOT count as a source. A plan SHALL hold a gate on the merge only with its source quoted.

Before it arms auto-merge or leaves it on, the thread SHALL look for such a gate in the plan, the task and the owner's messages:
- **Without a source:** it is ignored. The thread lists the point in the pull request and arms auto-merge by the schema's rule.
- **Required only by the base branch:** the thread arms auto-merge, which waits for it, and asks nothing.
- **With any other source, also when the base branch requires an approval too:** auto-merge is off. Once the ready gate holds and the head is covered, the thread asks the owner in the thread, naming the source, and arms auto-merge after a yes. It asks as its last message, also when the host has a question tool: it watches the pull request, records `waiting` with the question and ends the turn, so that an answer in the thread and an approving review on the pull request both wake it. The question names both ways, or only the answer in the thread when an organization owns the repository. A wake that brings no yes, a "continue" message included, SHALL run the care items, leave auto-merge off, record `waiting` with the same question and end the turn, without asking anew. It SHALL NOT record `pr-armed` while it waits for that answer.

An approving review on the pull request by the account that owns the repository SHALL count as the yes to a gate that asks for the owner's approval. The thread SHALL look for it before it asks and on every wake while the question is open. When an organization owns the repository, no review counts and the owner answers in the thread. A yes SHALL hold for later heads, and is not asked for again, unless what it approved has changed.

#### Scenario: Gate copied from another task
- **WHEN** a task says that a clarification is proposed, its plan keeps auto-merge off until the owner's approving review "as for" another task, and the base branch requires no approval
- **THEN** the thread lists the clarification in the pull request, arms auto-merge for the covered head, and does not wait for the owner

#### Scenario: Approval in an acceptance criterion
- **WHEN** an acceptance criterion of the task says that the owner approves an entry before the merge
- **THEN** the thread asks for that approval in the thread, quoting the criterion, with auto-merge off, and arms it after the yes

#### Scenario: Approval required by the branch
- **WHEN** the base branch requires an approving review and nothing else requires the owner
- **THEN** the thread arms auto-merge, records `pr-armed` and asks no question

#### Scenario: Required by the task and by the branch
- **WHEN** an acceptance criterion asks for the owner's approval and the base branch requires an approving review
- **THEN** the thread asks the owner with auto-merge off, and arms it only after the yes

#### Scenario: Owner approved on the pull request
- **WHEN** a criterion asks for the owner's approval and the owner's approving review is on the pull request
- **THEN** the thread asks nothing and arms auto-merge

#### Scenario: Owner approves on the pull request while the question is open
- **WHEN** the thread asked, ended its turn with `waiting`, and the owner then approves the pull request on GitHub
- **THEN** the watch wakes the thread, and it arms auto-merge without another answer

#### Scenario: Branch updated after the yes
- **WHEN** the owner said yes, and the branch is then updated from its base without a change to what was approved
- **THEN** the thread arms auto-merge for the new covered head without asking again

#### Scenario: Planning a task without a gate
- **WHEN** the planning session finds nothing that requires the owner's approval before the merge
- **THEN** the planning files hold no gate on the merge

## MODIFIED Requirements

### Requirement: Stops that wait for the owner ask the owner
In a conductor run, a stop that waits for the owner's decision, from the Reconcile steps of the task's Start section or from a gate in the plan, SHALL go through "Ask the owner in the task thread". A gate in the plan that holds only the merge is one of these stops only when it has a source other than the base branch ("A merge waits for the owner only with a source"). A failed branch check, a dirty worktree on a later attempt, a missing skill and a failed follow-up write SHALL be plain stops: the thread names the reason as its last message, records `waiting` when a mark exists, writes nothing more and ends the turn.

#### Scenario: Reconcile stop asks the owner
- **WHEN** the reconcile finds that the task's Ready-to-start condition is not met and the task says to stop for the owner
- **THEN** the thread asks the owner in the thread, with options and a recommendation

#### Scenario: Plan gate asks the owner
- **WHEN** the implement phase reaches a gate in the plan that waits for the owner's decision
- **THEN** the thread asks by "Ask the owner in the task thread"

### Requirement: Ask the owner in the task thread
When the decision policy says to ask in a conductor run, or a stop waits for the owner, the thread SHALL ask in its own thread: with the host's question tool (`AskUserQuestion` on Claude Code, `question` on OpenCode) when it has one, else as a plain message, then the hand-off `waiting` and the end of the turn. One question is always a plain message: the one about a gate on the merge ("A merge waits for the owner only with a source"). The question SHALL hold the options with their consequences and a recommendation. A text too long for the question tool SHALL be written in the thread first and the tool SHALL ask about it. The thread SHALL post no comment and change no label.

`task-run`'s `SKILL.md` SHALL say in one place what the policy's "ask in the task's T3 thread as `task-run` says" means: this procedure.

#### Scenario: New dependency during planning
- **WHEN** a conductor run in phase `plan` meets a new dependency the task does not name, and the policy says ask
- **THEN** the owner sees a question with options and a recommendation in the thread, and T3 shows the thread as waiting

#### Scenario: Question comment cannot be posted
- **WHEN** the thread asks and the agent cannot write to the issue
- **THEN** nothing changes, since a question is never copied to the issue

#### Scenario: Owner answers in words
- **WHEN** the owner answers a question with a message instead of an option
- **THEN** the thread acts on the message
