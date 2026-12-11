## ADDED Requirements

### Requirement: Plan items are started as close runs
A Ready plan item (an open issue whose whole first line is a plan marker `<!-- plan: <rfc-slug>/<milestone-slug> -->`) SHALL be started as an item run, like a planning item: the same Ready conditions, the same start guards (overflow, taken, trust), the same slot count and claim order, on the plan model, with the launch key `<repo>#<issue> attempt <n>` and a `chore/` branch. Its thread MUST receive the close instruction in place of the start instruction, from Claim and from Restart. "Run phase" MUST stay `plan` for the whole run, and the conductor MUST NOT switch it to the implement model. A plan item is recognised by its first line, whatever its Phase (a plan item has none); the first line is the body up to the first newline with one trailing carriage return removed, and an empty or missing body is not a plan marker. In the Ready filter alone, an item with Phase Outline still prints `skip outline`.

#### Scenario: Ready filter on plan items
- **WHEN** the board holds a Ready, trusted, untaken plan item, a Ready plan item whose body was edited by an account that is neither the agent nor the owner, a plan item in Backlog, a Ready plan item with an open child that blocks it, and a keyless issue
- **THEN** the Ready filter prints `start`, `skip untrusted`, `skip not-ready`, `skip blocker-open` and `skip not-task`

#### Scenario: Claimed plan item
- **WHEN** a Ready plan item `o/r#30` titled "Plan: M3 PR care and recovery", with no Phase, is claimed
- **THEN** its writes are those of a task, its linked branch is `chore/30-plan-m3-pr-care-and-recovery`, and its thread runs on `model.plan` with the close instruction

### Requirement: Close instruction
The close instruction SHALL begin with `<c>milestone-breakdown within <c>task-run: prepare the close of the milestone of the plan item below by its Close step, in a conductor run; close nothing before the owner's yes in this thread.` and MUST carry no reviewer sentence, whatever the board's review cell. Its field lines MUST be exactly the start instruction's, in the same order: `Issue:`, `Launch key:`, `Attempt:`, `Branch:`, `Board:`, `Conductor thread:`, `Review model:`, `Review rounds:`. Its body MUST hold the sentence "Load the task-run skill before the first write: it checks the worktree and writes the run mark." and the paragraph "This worktree is on the branch <branch>. Work only on it. This run sends no phase report: it ends when it has closed its plan item as completed after the owner's yes, and records that in the run mark as task-run says." It MUST hold no phase report line. For attempt 2 or more it SHALL hold, before the load sentence, the paragraph "This is attempt <attempt>; the worktree's tasks folder and the tracker hold the earlier attempts' work. Continue from the folder when it is there and restore it only when it is gone. A closing entry already in the plan item's body counts as the owner's yes only as task-run says." `<c>` SHALL be the plan model's command character, as for the start instruction.

#### Scenario: Field lines match the start instruction
- **WHEN** the close instruction and the start instruction are filled for the same item, attempt, board and settings
- **THEN** their field lines are identical, the close instruction's first line starts with `/milestone-breakdown within /task-run` for a `claudeAgent` plan model, and for attempt 1 it holds no restart paragraph

#### Scenario: No review sentence
- **WHEN** the settings block holds `model.review: a/b#high`
- **THEN** the close instruction's first line ends `close nothing before the owner's yes in this thread.`, and its `Review model:` line holds `a/b#high`

#### Scenario: Restarted close run
- **WHEN** a close run is restarted as attempt 2
- **THEN** its close instruction holds `Attempt: 2` and the restart paragraph, and no `phase-done` line

## MODIFIED Requirements

### Requirement: Ready rule
An item SHALL be Ready when, and only when, all three of these hold:
- it is a task in the monitored project: an open issue of any repository, on the conductor's board, whose whole first line is a task key `<!-- task: <rfc-slug>/<milestone-slug>/<number> -->` or a plan marker `<!-- plan: <rfc-slug>/<milestone-slug> -->`, and whose Phase is not Outline (a Phase Planning item counts, as a planning item; an issue with a plan marker counts, as a plan item);
- it has no blockers: no issue it is blocked by is open;
- its Status is "Ready".

Readiness MUST NOT depend on any other fact. Every file and verdict of the wake MUST be keyed by `<repo>#<n>`.

#### Scenario: Closed blocker
- **WHEN** a keyed task with Status "Ready" is blocked only by issues that are closed, whatever their close reason
- **THEN** it is Ready

#### Scenario: Open blocker
- **WHEN** a keyed task with Status "Ready" is blocked by an open issue
- **THEN** it is not Ready, and the report names the blocker

#### Scenario: Same number in two repositories
- **WHEN** the board holds `A#5` Ready and `B#5` in Backlog
- **THEN** `A#5` is judged Ready and `B#5` is not, each by its own facts

#### Scenario: Plan item whose children are closed
- **WHEN** a plan item with Status "Ready" is blocked only by its children, all closed as completed
- **THEN** it is Ready

### Requirement: Items that are not tasks
These SHALL be reported as not handled and MUST be left alone:
- items with Phase Outline;
- keyless issues (no task key and no plan marker);
- pull requests;
- draft items.

A Ready item whose repository has no T3 project SHALL be reported as `no-project:<repo>` and MUST NOT be started. A repository with several T3 projects SHALL be a gap for that repository, naming the project ids, and its items MUST NOT be started.

#### Scenario: Planning item
- **WHEN** a keyed issue with Status "Ready" has Phase "Planning", no open blocker, and passes the start guards
- **THEN** it is started as an item run

#### Scenario: Plan item
- **WHEN** an issue whose first line is `<!-- plan: scratch-rfc/m1-scratch -->` has Status "Ready", no open blocker, and passes the start guards
- **THEN** it is started as an item run with the close instruction

#### Scenario: Outline
- **WHEN** a keyed issue with Status "Ready" has Phase "Outline"
- **THEN** it is not started, and the report says an outline is never started

#### Scenario: Repository without a project
- **WHEN** a Ready task belongs to a repository that no T3 project has
- **THEN** it is not started, and the report names `no-project:<repo>`

### Requirement: Claim order
The conductor SHALL write the claim in this order, reading each write back:
1. assign the agent account;
2. set Status "In progress";
3. set "Attempt" to 1;
4. set "Run phase" to plan;
5. create and link the branch `<type>/<n>-<slug>` with `gh issue develop`. `<type>` is `chore` for a plan item whatever its Phase, and otherwise `feat` for Feature, Foundation, Migration or an empty Phase, `refactor` for Refactor, `fix` for Hardening and `chore` for Spike or Planning;

#### Scenario: Claimed issue on the board
- **WHEN** a Ready issue that passes both guards is claimed
- **THEN** it shows the agent as assignee, Status "In progress", "Run phase" plan, "Attempt" 1, the thread id and a linked branch. The thread's title is the launch key, and its project is the repository's T3 project

#### Scenario: Branch types
- **WHEN** the branch rule runs on items with Phase Planning, Spike and Feature, on a plan item with no Phase, and on an item with an empty body and Phase Feature
- **THEN** it gives `chore/<n>-<slug>`, `chore/<n>-<slug>`, `feat/<n>-<slug>`, `chore/<n>-<slug>` and `feat/<n>-<slug>`

### Requirement: Claim order: thread launch and failures
The conductor SHALL write the claim in this order, reading each write back:
6. launch one worktree thread on that branch, in the T3 project of the issue's repository. The thread is titled with the launch key, uses the launch key as `clientRequestId`, runs on the plan role's model and effort, and gets the start instruction, the planning instruction when the item's Phase is Planning, or the close instruction when the item is a plan item;
7. write the thread id to "Run thread".

A failed step MUST stop that item's claim and be reported. Completed writes stay.

#### Scenario: Failed claim step
- **WHEN** a step of a claim fails
- **THEN** that item's claim stops and the failure is reported

#### Scenario: Planning item launch
- **WHEN** a Ready planning item is claimed
- **THEN** its thread's first message is the planning instruction, not the start instruction

#### Scenario: Plan item launch
- **WHEN** a Ready plan item is claimed
- **THEN** its thread's first message is the close instruction

### Requirement: Instruction command character
The start, planning, close and apply instructions SHALL begin with `<c>`, the command character of the host the receiving turn runs on. `<c>` MUST be taken from the provider instance of the model that turn runs on: the plan model's instance for the start, the planning and the close instruction, the implement model's instance for the apply instruction. `claudeAgent` SHALL map to `/` and `opencode` to `$`; any other instance SHALL map to `/`, and the wake report MUST name that instance and the `/` it used.

#### Scenario: Plan on Claude Code, implement on OpenCode
- **WHEN** the settings block holds `model.plan: claudeAgent/claude-opus-5-5#medium` and `model.implement: opencode/ollama-cloud/deepseek-v4.1-flash:1017#high`
- **THEN** the start instruction's first line starts with `/openspec-ff-change` and the apply instruction's first line starts with `$openspec-apply-change`

#### Scenario: Unknown provider instance
- **WHEN** the plan model's instance is `antigravity`
- **THEN** the start instruction's first line starts with `/openspec-ff-change`, and the wake report names `antigravity` and the `/`

### Requirement: Instructions load task-run first
The body of the start, of the planning, of the close and of the apply instruction SHALL each hold the sentence "Load the task-run skill before the first write: it checks the worktree and writes the run mark." The apply instruction's body MUST say to implement the change folder with the skill on its first line through to its pull request.

#### Scenario: Body sentence
- **WHEN** a start, planning, close or apply instruction is sent
- **THEN** its body holds "Load the task-run skill before the first write: it checks the worktree and writes the run mark."

### Requirement: Other mismatches and report only
A report from the recorded thread for the current attempt whose `seq` or head does not match, or whose phase is later than "Run phase", SHALL stop the task as above. A malformed report, a report for an issue that is not a task on this board or whose claim is incomplete, and a matching report for a phase after implement SHALL be reported only, as not handled in M1. A report for an item whose Phase is Planning, or for a plan item, SHALL be reported only, with the reason `item-run`.

#### Scenario: Head moved
- **WHEN** the recorded thread's newest plan report names a head that is not the remote head of the claimed branch (the linked branch, or the head branch of the issue's own closing pull request)
- **THEN** the task is stopped and reported

#### Scenario: Implement report with a wrong seq
- **WHEN** the recorded thread sends `phase=implement seq=3` for the current attempt on an item in "Run phase" implement
- **THEN** the task is stopped with the reason "seq=3, but phase implement expects seq=2"

#### Scenario: Implement report with a moved head
- **WHEN** the recorded thread's implement report names a head that is not the remote head of the claimed branch
- **THEN** the task is stopped with the head reason, and "Run phase" stays implement

#### Scenario: Report from an item run
- **WHEN** the recorded thread of a planning item, or of a plan item, sends a plan report
- **THEN** it is reported only, with the reason `item-run`, and nothing is written

### Requirement: Repair half-made claims
Repair SHALL run first in every wake that passes the identity check, even when the settings block has a gap. It covers each open board issue that:
- has a task key or a plan marker as its whole first line;
- is assigned to the agent, or has a non-empty "Run thread";
- is not labelled `blocked`.

Labelled issues MUST be skipped and listed. An issue with neither a task key nor a plan marker MUST NOT be touched.

#### Scenario: Labelled issue skipped
- **WHEN** an open board issue assigned to the agent is labelled `blocked`
- **THEN** Repair skips it and lists it

#### Scenario: Claimed plan item
- **WHEN** an open plan item is assigned to the agent with a "Run thread", and another plan item of the board is assigned and labelled `blocked`
- **THEN** Repair's scope prints `repair` for the first and `skip blocked` for the second, and an assigned keyless issue is outside the scope

### Requirement: Restart a task: resume phase
Every restart, the owner's command and the wake's alike, SHALL resume in the item's "Run phase". A thread it launches SHALL get:
- `plan` or empty: the plan model and the start instruction for attempt `<n>`, the planning instruction for a Phase Planning item, or the close instruction for a plan item;
- `implement` or `care`: the implement model and the apply instruction, with `Launch key:` for attempt `<n>`, `Head:` the remote head of the claimed branch, and the branch's one change folder.

In `implement` and `care` the restart MUST stop before any write when the item has no claimed branch, the branch has no remote head, it has pull requests of the same repository and none is open, or "Run phase" is care and it has none. Any other "Run phase" MUST stop it too. A Phase Planning item and a plan item SHALL resume only in `plan`, as "Restart an item run" says. These conditions SHALL NOT be checked on a finish, or when a resume at `<n>` reuses its replacement thread.

#### Scenario: Restart in plan
- **WHEN** a task in "Run phase" plan is restarted as attempt 2
- **THEN** its thread runs on the plan model with the start instruction for attempt 2

#### Scenario: Restart in care
- **WHEN** an item in "Run phase" care with an open pull request and a missing thread is restarted as attempt 2
- **THEN** its thread runs on the implement model with the apply instruction, "Run phase" stays care, and the thread arms or watches that pull request again

#### Scenario: Pull request closed
- **WHEN** an item in "Run phase" implement has one pull request from its branch and it is closed without a merge
- **THEN** the restart writes none of its writes; the owner's command reports the reason, and a wake stops the item with it

#### Scenario: Owner restarts in implement
- **WHEN** the owner writes `restart o/r#108 attempt 2` for an item in "Run phase" implement
- **THEN** the thread is launched as a wake would launch it, and "Run phase" stays implement

#### Scenario: Restart a close run
- **WHEN** a plan item in "Run phase" plan is restarted as attempt 2
- **THEN** its thread runs on the plan model with the close instruction for attempt 2

### Requirement: Planning items are started as item runs
A Ready planning item (an open keyed issue with Phase Planning) SHALL be started like a task: the same Ready conditions, the same start guards (overflow, taken, trust), the same slot count and claim order, on the plan model, with the launch key `<repo>#<issue> attempt <n>`. Its thread is an item run: "Run phase" MUST stay `plan` for the whole run, the conductor MUST NOT switch it to the implement model, and it MUST receive the planning instruction in place of the start instruction, from Claim and from Restart. An outline MUST NOT be started. A plan item is an item run too, started by "Plan items are started as close runs".

#### Scenario: Ready filter on a mixed board
- **WHEN** the board holds a Ready, trusted, untaken keyed issue with Phase Planning, a Ready keyed issue with Phase Outline, a Ready, trusted, untaken plan item and a Ready planning item whose body was edited by an account that is neither the agent nor the owner
- **THEN** the Ready filter prints `start` for the first, `skip outline` for the second, `start` for the plan item and `skip untrusted` for the last

#### Scenario: Claimed planning item
- **WHEN** a Ready planning item `o/r#47` titled "Run a Ready planning item" is claimed
- **THEN** its writes are those of a task, its linked branch is `chore/47-run-a-ready-planning-item`, and its thread runs on `model.plan` with the planning instruction

### Requirement: Item run reports are reported only
A thread report (`phase-done …`) for an item whose Phase is Planning, or for a plan item, SHALL be routed `report-only item-run` by the Judge, before the claim, blocked, sender, attempt and phase checks. It MUST NOT be answered `act`, `care`, `finish-switch` or `stop`, and nothing SHALL be written for it. This holds also when the report is from an earlier attempt or the item is labelled `blocked`: "Drop reports from an earlier attempt" and "Blocked items are not advanced" do not apply to it. The Judge's not-a-task verdicts are `not-task`, `closed` and `outline`.

#### Scenario: Stray report from an item run
- **WHEN** the run thread of a claimed planning item in "Run phase" plan sends `phase-done o/r#47 attempt=1 phase=plan seq=1 head=<sha>`
- **THEN** the Judge routes it `report-only item-run`, no model is switched and no apply instruction is sent

#### Scenario: Earlier attempt's report from an item run
- **WHEN** a planning item is at "Attempt" 2 and the attempt-1 thread's `phase-done … attempt=1 …` line is judged
- **THEN** it is routed `report-only item-run`, not `earlier-attempt`, and nothing is written

#### Scenario: Stray report from a close run
- **WHEN** the run thread of a claimed plan item with no Phase sends `phase-done o/r#30 attempt=1 phase=plan seq=1 head=<sha>`
- **THEN** the Judge routes it `report-only item-run`, and nothing is written

### Requirement: Settle a closed item run
When Settle finds no merged pull request for an item whose Phase is Planning, or for a plan item, it SHALL read the issue again: a closed issue, for any close reason, MUST settle the item's thread (or count as already settled), with the close reason in the detail; an open issue, or an item that is neither, SHALL stay `none`. A failed read MUST be unknown. Settle MUST NOT delete the item run's branch. The kind is decided from the board read with no extra call: a plan item counts as Phase Planning there.

#### Scenario: Item closed as completed
- **WHEN** a later wake finds the planning item closed as completed, its thread not settled, and no pull request for its branch
- **THEN** Settle settles the thread and reports "item run closed without a pull request (COMPLETED)"

#### Scenario: Item closed as not planned
- **WHEN** a later wake finds the planning item closed as not planned and no pull request for its branch
- **THEN** Settle settles the thread and reports "item run closed without a pull request (NOT_PLANNED)"

#### Scenario: Plan item closed
- **WHEN** a later wake finds a plan item with no Phase closed as completed, its thread not settled, and no pull request for its branch
- **THEN** Settle settles the thread and reports "item run closed without a pull request (COMPLETED)"

#### Scenario: Issue read fails
- **WHEN** Settle's re-read of a closed planning item fails
- **THEN** the item is unknown and nothing is settled

#### Scenario: Task closed without a pull request
- **WHEN** a Phase Feature item is closed and no merged pull request is found
- **THEN** Settle writes `none` and settles nothing

### Requirement: Restart an item run
A restart of a planning item or a plan item SHALL resume only in "Run phase" `plan` (an empty "Run phase" counts as `plan`), on the plan model with the planning instruction, or the close instruction for a plan item. Any other "Run phase" MUST stop the restart before any write with the reason "an item run resumes only in plan, not <phase>". The Ready filter's verdict for a claimed planning or plan item MUST NOT stop the restart as not a task: the forbidden verdicts are `not-task`, `closed` and `outline`. Automatic restart from Repair and Stuck SHALL follow the same rule.

#### Scenario: Stuck item run
- **WHEN** a planning item's run in "Run phase" plan is judged stuck and the gate starts its restart to attempt 2
- **THEN** the new thread is launched on the plan model with the planning instruction for attempt 2

#### Scenario: Item run in implement
- **WHEN** a planning item's "Run phase" reads implement and the owner writes `restart o/r#47 attempt 2`
- **THEN** nothing is written and the report says an item run resumes only in plan

#### Scenario: Close run in implement
- **WHEN** a plan item's "Run phase" reads implement and a restart is started
- **THEN** nothing is written and the report says an item run resumes only in plan, not implement

### Requirement: Start instruction
The start instruction SHALL name:
- on its first line, `<c>openspec-ff-change within <c>task-run: plan the task of the issue below; follow its Start section; its task file is the design approval.`;
- the issue URL, the launch key `<repo>#<issue> attempt <attempt>`, the attempt and the branch;
- the board URL, on a line `Board:`;
- the conductor thread id;
- the exact phase report line to send, with `attempt=<attempt>` and `head` left for the thread to fill, followed by the new wake sentence.

#### Scenario: Thread receives the start instruction
- **WHEN** a thread is launched by a claim of a task (an item that is neither a planning item nor a plan item)
- **THEN** its first message starts with `<c>openspec-ff-change within <c>task-run`, and names the issue, the launch key, the branch, the board, the conductor thread id, the review model, the review rounds and the report line, all with attempt 1, and holds no attempt paragraph

#### Scenario: Restarted thread receives the start instruction
- **WHEN** a thread is launched by `restart o/r#108 attempt 2` for an item in "Run phase" plan
- **THEN** its launch key is `o/r#108 attempt 2`, it holds `Attempt: 2`, the attempt paragraph, and the report line `phase-done o/r#108 attempt=2 phase=plan seq=1 head=<sha of your pushed commit>`

