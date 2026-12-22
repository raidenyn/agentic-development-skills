## MODIFIED Requirements

### Requirement: Skill exists
The repository SHALL contain the skill `task-run` at `modules/execution/skills/task-run/`, created with the skill scaffolder (today `node scripts/skills.mts new task-run "<description>" --module execution`), with a marketplace entry and a row in the README's Skills table. Its description MUST start with "Use when" and name as its trigger a message that invokes `openspec-ff-change`, `openspec-apply-change` or any other skill "within task-run": the conductor's start instruction, its apply instruction after the model switch, or its item instruction, which runs a board item by the skill the item names. It MUST also name, for a thread whose context was compacted, any later message or pull request wake in a thread whose worktree has the run mark.

#### Scenario: Validators accept the skill
- **WHEN** `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` run
- **THEN** all pass with `task-run` present

### Requirement: Run mark
The thread SHALL write the run mark, `$(git rev-parse --git-dir)/agent-harness/conductor-run.json` in its worktree, when a start, apply or item instruction arrives, right after the worktree check passes; for an item instruction, after the skills check too, as "Item run" says. Only `task-run` SHALL write the mark. Fields MAY be added, never renamed. A failed worktree check MUST write no mark.

#### Scenario: Wrong branch
- **WHEN** `git branch --show-current` does not print the instruction's `Branch`
- **THEN** the thread says so and writes no mark

#### Scenario: Planning instruction writes the mark
- **WHEN** the item instruction for `o/r#47 attempt 1` arrives and the branch and skills checks pass
- **THEN** the mark holds `phase` `plan`, `launchKey` `o/r#47 attempt 1` and `handoff` null

#### Scenario: Close instruction writes the mark
- **WHEN** the item instruction for the plan item `o/r#30 attempt 1` arrives and the branch and skills checks pass
- **THEN** the mark holds `phase` `plan`, `launchKey` `o/r#30 attempt 1` and `handoff` null

### Requirement: Run mark: fields
The mark SHALL be a JSON object with:
- `issue`: the issue URL;
- `launchKey`, `attempt` and `run`: as in the instruction, the attempt being the number after `attempt` in the launch key and `run` the value of `Run:`;
- `phase`: `plan` for the start and the item instruction, `implement` for the apply instruction;
- `reviewModel`: the `Review model` cell of the instruction, as written, `null` for `none`;
- `reviewRounds`: the `Review rounds` number;

#### Scenario: Start writes the mark
- **WHEN** the start instruction for `o/r#38 attempt 1` arrives with `Review model: a/b#high` and `Review rounds: 5`, and the worktree check passes
- **THEN** the mark holds `phase` `plan`, `launchKey` `o/r#38 attempt 1`, `attempt` 1, `reviewModel` `a/b#high`, `reviewRounds` 5 and `handoff` null

#### Scenario: Workflow start writes `run`
- **WHEN** the start instruction holds `Run: 8a0d`
- **THEN** the mark holds `run` `8a0d`

### Requirement: A conductor run is told by its run mark
A conductor run is a visible T3 thread the `project-conductor` opened for one board item. It has one agent for the whole task; no workflow drives its turns. Its worktree holds the run mark, and in this spec "a conductor run" means a worktree with such a mark.

- The first instruction (start, item or, on attempt 2 or more, apply) SHALL be accepted when it holds a `Launch key:` and a `Run:` line, `git branch --show-current` prints its `Branch`, and for a first apply instruction `Head` is the branch's remote head. On attempt 2 or more `git status --porcelain` MUST print nothing too. A failed check SHALL write no mark: the thread says which check failed and ends the turn.
- An apply instruction that follows in the same thread SHALL be accepted when its launch key is the mark's, `git branch --show-current` prints its `Branch` and `git merge-base --is-ancestor <Head> HEAD` succeeds, so the thread implements the plan the switch checked. When only the last check fails and the worktree is clean, the thread SHALL fetch and fast-forward the branch first; when it still fails, it SHALL leave the mark unchanged and ask the owner.
- A mark of the same repository and issue with a smaller attempt SHALL be replaced. A mark of another issue or of a later attempt SHALL stop the thread and stay unchanged.
- A session in a worktree without a run mark, which got no instruction, SHALL follow none of this spec's conductor-run rules: it writes no mark and no `## Conductor run` section.

The thread SHALL give no step result, signal no workflow and report to no other thread.

#### Scenario: Wrong branch
- **WHEN** the start instruction arrives and the checked out branch is another one
- **THEN** the thread writes no mark, names both branches and ends the turn

#### Scenario: Apply instruction after the switch
- **WHEN** the apply instruction for `o/r#7 attempt 1` arrives in the thread that planned it
- **THEN** the thread rewrites the mark with phase `implement` and applies

#### Scenario: Checkout behind the switched plan
- **WHEN** the apply instruction names a `Head` that the clean worktree does not hold yet
- **THEN** the thread fast-forwards to the remote branch and applies the plan of that `Head`; when it cannot, it changes no code and asks

#### Scenario: Hand-started session
- **WHEN** a person starts `openspec-apply-change` in a worktree without a run mark and its ship flow arms auto-merge
- **THEN** no mark and no `## Conductor run` section is written

### Requirement: Work that does not fit becomes a follow-up task: placement and links
This requirement holds for a task; an item run creates only what its skill's "Unattended mode" section names.
- **Placement:** the current task's milestone. It is added to the board named on the instruction's `Board:` line, with Status Backlog. Phase and Area are copied only when the board has that field and the current item holds a value in it.
- **Links:**
  - it MUST be blocked by the current task;
  - every issue the current task blocks, the milestone's plan issue included, MUST also be blocked by the follow-up;
  - each link MUST be read back.

#### Scenario: Follow-up links
- **WHEN** the follow-up issue is created
- **THEN** it is blocked by the current task, every issue the current task blocks is also blocked by it, and each link is read back

### Requirement: Work that does not fit becomes a follow-up task: key check and pull request
- **Key check:** after creating the issue, the thread MUST read the repository's keys again. When another issue holds the same key, it MUST renumber the new issue's first line once, to the next free number. A second collision MUST stop the task, and the thread asks by "Ask the owner in the task thread".
- **The pull request:** it MUST name the follow-up under "Work discovered", and MUST mark the unmet criteria "moved to #<follow-up>".

#### Scenario: Key collision
- **WHEN** another issue of the repository holds the follow-up's new key
- **THEN** the thread renumbers the new issue's first line once, to the next free number

### Requirement: Park a criterion that needs a device or account
This requirement holds for a task, and for an item run unless its skill's "Unattended mode" section says that the run never parks. In a conductor run, when a criterion needs a real device or account, the thread SHALL first try to prove it on the owner's home devices with the `homepc` skill, under any plugin prefix, where the host has that skill. It SHALL park the task only when the device or account cannot be reached or does not exist there. On a host without the skill it SHALL park at once, with a reason that says so. Parking SHALL be "Ask the owner in the task thread" with a first line `Parked: <what is missing>.`; the task keeps its slot and the thread goes on when the owner answers. A criterion that runs on the device and fails because of the work MUST NOT park the task.

#### Scenario: Proved on a home device
- **WHEN** a criterion needs an Android phone and the `homepc` skill reaches one on which the criterion is proved
- **THEN** the thread records the evidence and goes on, with no question

#### Scenario: Home devices fail
- **WHEN** a criterion needs the watch, the host has the `homepc` skill, and the watch cannot be reached
- **THEN** the thread has tried it before asking, and then parks the task

#### Scenario: No homepc skill
- **WHEN** a criterion needs a device and the host has no `homepc` skill
- **THEN** the thread parks the task at once, and the reason says that the host has no `homepc` skill

#### Scenario: The work fails on the device
- **WHEN** the criterion runs on a home device and fails because of a defect in the work
- **THEN** the thread fixes the defect and does not park the task

### Requirement: Hand-offs for the stop hook
The mark serves only the stop hook inside the thread's own session; the conductor SHALL NOT read it. The thread SHALL set `handoff` just before it ends a turn, to one of:
- `plan-reported`: the switch was requested, or its command failed and the tick makes it;
- `waiting`: it waits for the owner after a plain-text question or a plain stop, or for background work whose end the host reports;
- `pr-armed`: the pull request is ready and watched;
- `item-closed`: an item run ended.

It SHALL write no other value. A turn that goes on with task work after `waiting` SHALL set `handoff` and `question` back to `null` first. A question asked with the question tool ends no turn and records nothing. Without a mark it SHALL record nothing.

#### Scenario: Question tool
- **WHEN** the thread asks with the provider's question tool
- **THEN** the turn stays open, no hand-off is written, and the answer resumes the same turn

#### Scenario: Plain question
- **WHEN** the host has no question tool and the policy says ask
- **THEN** the thread writes the question as its last message, records `waiting`, and ends the turn

#### Scenario: Answer to a plain question
- **WHEN** the owner answers a plain-text question
- **THEN** `handoff` and `question` are set back to `null` before the work goes on

#### Scenario: Plan item closed
- **WHEN** an item run has closed its item as completed
- **THEN** the mark's `handoff` reads `item-closed`, and the turn ends

### Requirement: Skill holds only the conductor protocol
`task-run`'s `SKILL.md` MUST hold only the conductor protocol and SHALL stay under about 80 lines. The run mark's fields and commands SHALL live in `references/run-mark.md`, the record of a question and Park in `references/ask-owner-github.md`, the follow-up steps in `references/follow-up-github.md`, the care steps in `references/care-github.md`, and the item run in `references/item-run.md`; no other reference describes an item run. None of these files SHALL name or link a skill that runs a board item, or one of its steps, and none SHALL link into another skill's folder. None SHALL name a step result, a workflow signal, a care message or a conductor thread as something the thread uses.

#### Scenario: Skill length
- **WHEN** `wc -l modules/execution/skills/task-run/SKILL.md` runs
- **THEN** it prints at most 85 lines

#### Scenario: No planning skill is named
- **WHEN** the files of `task-run` and `project-conductor` are searched for the names of the skills of the module `planning`
- **THEN** nothing is found

#### Scenario: Step results are gone
- **WHEN** the files of `task-run` are searched for `t3_submit_output`, `workflow signal` and `step-` hand-offs
- **THEN** nothing is found

### Requirement: Board writes of the thread
The thread SHALL NOT edit the board, the issue's fields, its labels or its assignees. There are two exceptions: the writes of "Work that does not fit becomes a follow-up task", whose commands are in `task-run`'s `references/follow-up-github.md`, and, in an item run, the writes that the "Unattended mode" sections of the skills it runs name, the close of its own item included. A question SHALL be copied to no issue and SHALL set no label. The claim, "Run phase" and the link of the pull request to the issue are the conductor's writes; the `Closes` line in the thread's own pull request is the thread's.

#### Scenario: Normal run
- **WHEN** a task fits its size and the thread asks nothing
- **THEN** the thread makes no board, label or assignee write

#### Scenario: Ask writes nothing on the board
- **WHEN** the thread asks the owner and gets the answer
- **THEN** it writes no comment, no label, no board field and no assignee

#### Scenario: Item run publishes
- **WHEN** an item run publishes tasks and closes its item, and its skill's section names both
- **THEN** it makes no other board or issue write

#### Scenario: Close run closes
- **WHEN** the run of a plan item closes its item after the owner's yes
- **THEN** its only board and issue writes are those the section of its skill names for a close

### Requirement: Item run
A thread that receives the item instruction SHALL run its item as an item run, by `task-run`'s `references/item-run.md`, in this order: check that `Branch` is checked out; check that the skill the instruction names can be loaded, also behind a plugin prefix, that it holds a section `## Unattended mode`, and the same for every skill that section's `Needs:` line names; write the run mark with phase `plan` and read the issue; fast-forward the worktree to the default branch's remote head; run the skill in unattended mode by that section. A skill that is missing or has no such section SHALL be a plain stop before the mark that names the skill to install or update. After the mark, every stop or question for the person MUST be asked by "Ask the owner in the task thread", never a plain stop, except where the section makes a failed write a plain stop. An approval the section asks for SHALL be given only by the owner's own answer in this thread. The run MUST NOT commit or push, and MUST NOT open a pull request, so "One task, one issue, one pull request" does not apply to it. The instruction's review sentence is the owner's reviewer instruction for the reviews the skill runs.

#### Scenario: Item run starts
- **WHEN** the item instruction for `o/r#47 attempt 1` arrives on the branch it names and the skills check passes
- **THEN** the thread writes the mark with phase `plan`, reads the issue and runs the named skill by its "Unattended mode" section

#### Scenario: Missing breakdown skill
- **WHEN** the named skill's `Needs:` line names a skill that cannot be loaded
- **THEN** the thread writes no mark and stops, naming that skill

#### Scenario: Old copy of a skill
- **WHEN** the named skill can be loaded and has no section `## Unattended mode`
- **THEN** the thread writes no mark and stops, naming the skill to update

### Requirement: Item run: trusted restored items
The text an item run may use as written SHALL be that of an account the runner trusts: the agent account (`gh api user --jq .login`) or the owner of the item's repository, as the author and as every editor of the body, with a complete edit history. `references/item-run.md` SHALL state this rule in full, since a skill in unattended mode asks its runner which accounts' text it trusts. An item that fails it MUST be asked about and MUST NOT be used as written.

#### Scenario: Keyed issue by a stranger
- **WHEN** an open issue that the item run restores from the tracker was opened by an account that is neither the agent nor the owner
- **THEN** the item run asks the owner about it and uses none of its text

### Requirement: Item run: questions
An item run SHALL ask by "Ask the owner in the task thread", as a task does. Having no change folder, it MUST record the question and the answer in the file the skill's "Unattended mode" section names, in place of a brainstorm file. That file is the run's own record and is published nowhere. A question asked before the file's folder exists SHALL be written there once it does.

#### Scenario: Question before the folder exists
- **WHEN** the item run asks a question before the skill's folder exists
- **THEN** the thread asks in the thread, and writes the question and the answer to the named file once the folder exists

#### Scenario: Blocking question in a breakdown
- **WHEN** the skill finds a gap whose answer changes what it would publish
- **THEN** the item run asks in the thread, and the question and its answer are written to the file the skill's section names

### Requirement: Item run: end
The item run SHALL read its item's state before its first tracker write and after the skill closed it. A failed read before a tracker write SHALL be retried once and then asked by Ask the owner, with no tracker write and no end of the run. When it finds its item closed after its own close, it SHALL record `item-closed` and end the turn, saying in the thread when the close reason is not the skill's. When it finds the item closed before its own close, whatever the reason, it MUST make no further tracker write, SHALL say in the thread that the item was closed before the run finished, SHALL record `item-closed` and SHALL end the turn. A failed read after its own close, or an item still open, MUST NOT end the run: the thread continues the skill at the first step not yet true and asks the owner when the close fails again.

#### Scenario: State unreadable before a publish
- **WHEN** the read of the item's state before the first tracker write fails twice
- **THEN** the run writes nothing to the tracker and asks the owner

#### Scenario: Close did not take
- **WHEN** the read after the close shows the item still open
- **THEN** the run does not end, continues the skill from its first step not yet true, and asks the owner if the item is still open after that

#### Scenario: Owner closed the item mid-run
- **WHEN** the item run finds its item closed as not planned before its own first write
- **THEN** it writes nothing more, says the owner closed the item, and ends with `item-closed`

## REMOVED Requirements

### Requirement: Item run: tasks folder and restart
**Reason**: How a breakdown keeps its files belongs to the planning skills.

**Migration**: See `unattended-breakdown-runs`, "Tasks folder and restart".

### Requirement: Outline run
**Reason**: What an outline run does belongs to the planning skills.

**Migration**: See "Item run" and `unattended-breakdown-runs`, "Outline run".

### Requirement: Close run
**Reason**: What a close run does belongs to the planning skills.

**Migration**: See "Item run" and `unattended-breakdown-runs`, "Close run".

### Requirement: Breakdown owner points in a conductor run
**Reason**: What the planning skills do without a person belongs to the module that owns them.

**Migration**: See `unattended-breakdown-runs`, "Breakdown owner points in unattended mode".

### Requirement: Close run: the question
**Reason**: What the planning skills do without a person belongs to the module that owns them.

**Migration**: See `unattended-breakdown-runs`, "Close run: the question".

### Requirement: Close run: answers
**Reason**: What the planning skills do without a person belongs to the module that owns them.

**Migration**: See `unattended-breakdown-runs`, "Close run: answers".

### Requirement: Close run: the close and its end
**Reason**: What the planning skills do without a person belongs to the module that owns them.

**Migration**: See `unattended-breakdown-runs`, "Close run: the close and its end".

### Requirement: Close run: restart
**Reason**: What the planning skills do without a person belongs to the module that owns them.

**Migration**: See `unattended-breakdown-runs`, "Close run: restart".

### Requirement: Breakdown owner points of a close in a conductor run
**Reason**: What the planning skills do without a person belongs to the module that owns them.

**Migration**: See `unattended-breakdown-runs`, "Owner points of a close in unattended mode".
