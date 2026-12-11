## ADDED Requirements

### Requirement: Planning items are started as item runs
A Ready planning item (an open keyed issue with Phase Planning) SHALL be started like a task: the same Ready
conditions, the same start guards (overflow, taken, trust), the same slot count and claim order, on the plan model,
with the launch key `<repo>#<issue> attempt <n>`. Its thread is an item run: "Run phase" MUST stay `plan` for the
whole run, the conductor MUST NOT switch it to the implement model, and it MUST receive the planning instruction in
place of the start instruction, from Claim and from Restart. An outline and a plan item MUST NOT be started.

#### Scenario: Ready filter on a mixed board
- **WHEN** the board holds a Ready, trusted, untaken keyed issue with Phase Planning, a Ready keyed issue with Phase Outline, a Ready plan item and a Ready planning item whose body was edited by an account that is neither the agent nor the owner
- **THEN** the Ready filter prints `start` for the first, `skip outline`, `skip plan-item` and `skip untrusted` for the others

#### Scenario: Claimed planning item
- **WHEN** a Ready planning item `o/r#47` titled "Run a Ready planning item" is claimed
- **THEN** its writes are those of a task, its linked branch is `chore/47-run-a-ready-planning-item`, and its thread runs on `model.plan` with the planning instruction

### Requirement: Planning instruction
The planning instruction SHALL begin with `<c>rfc-breakdown within <c>task-run: run the planning item of the issue below by its Steps, in a conductor run; the item's Ready status is the confirmation of its conditions.`, followed by the start instruction's review sentence when the board has a review cell. Its field lines MUST be exactly the start instruction's, in the same order: `Issue:`, `Launch key:`, `Attempt:`, `Branch:`, `Board:`, `Conductor thread:`, `Review model:`, `Review rounds:`. Its body MUST hold the sentence "Load the task-run skill before the first write: it checks the worktree and writes the run mark." and the paragraph "This worktree is on the branch <branch>. Work only on it. This run sends no phase report: it ends when it has closed its planning item as completed, and records that in the run mark as task-run says." It MUST hold no phase report line. For attempt 2 or more it SHALL hold, before the load sentence, the paragraph "This is attempt <attempt>; the worktree's tasks folder and the tracker hold the earlier attempts' work. Continue from the folder when it is there, restore it only when it is gone, and continue: task-publishing continues at the first step not yet true." `<c>` SHALL be the plan model's command character, as for the start instruction, and an unknown plan instance SHALL be reported as for the start instruction.

#### Scenario: Field lines match the start instruction
- **WHEN** the planning instruction and the start instruction are filled for the same item, attempt, board and settings
- **THEN** their field lines are identical, the planning instruction's first line starts with `/rfc-breakdown within /task-run` for a `claudeAgent` plan model, and for attempt 1 it holds no restart paragraph

#### Scenario: Review sentence
- **WHEN** the settings block holds `model.review: a/b#high`, and then another board has no `model.review` line
- **THEN** the first planning instruction's first line ends `confirmation of its conditions. Use a/b#high for review.`, and the second's ends `confirmation of its conditions.`

#### Scenario: Restarted item run
- **WHEN** an item run is restarted as attempt 2
- **THEN** its planning instruction holds `Attempt: 2` and the restart paragraph, and no `phase-done` line

### Requirement: Item run reports are reported only
A thread report (`phase-done …`) for an item whose Phase is Planning SHALL be routed `report-only item-run` by the Judge, before the claim, blocked, sender, attempt and phase checks. It MUST NOT be answered `act`, `care`, `finish-switch` or `stop`, and nothing SHALL be written for it. This holds also when the report is from an earlier attempt or the item is labelled `blocked`: "Drop reports from an earlier attempt" and "Blocked items are not advanced" do not apply to it.

#### Scenario: Stray report from an item run
- **WHEN** the run thread of a claimed planning item in "Run phase" plan sends `phase-done o/r#47 attempt=1 phase=plan seq=1 head=<sha>`
- **THEN** the Judge routes it `report-only item-run`, no model is switched and no apply instruction is sent

#### Scenario: Earlier attempt's report from an item run
- **WHEN** a planning item is at "Attempt" 2 and the attempt-1 thread's `phase-done … attempt=1 …` line is judged
- **THEN** it is routed `report-only item-run`, not `earlier-attempt`, and nothing is written

### Requirement: Settle a closed item run
When Settle finds no merged pull request for an item whose Phase is Planning, it SHALL read the issue again: a closed issue, for any close reason, MUST settle the item's thread (or count as already settled), with the close reason in the detail; an open issue, or an item whose Phase is not Planning, SHALL stay `none`. A failed read MUST be unknown. Settle MUST NOT delete the item run's branch.

#### Scenario: Item closed as completed
- **WHEN** a later wake finds the planning item closed as completed, its thread not settled, and no pull request for its branch
- **THEN** Settle settles the thread and reports "item run closed without a pull request (COMPLETED)"

#### Scenario: Item closed as not planned
- **WHEN** a later wake finds the planning item closed as not planned and no pull request for its branch
- **THEN** Settle settles the thread and reports "item run closed without a pull request (NOT_PLANNED)"

#### Scenario: Issue read fails
- **WHEN** Settle's re-read of a closed planning item fails
- **THEN** the item is unknown and nothing is settled

#### Scenario: Task closed without a pull request
- **WHEN** a Phase Feature item is closed and no merged pull request is found
- **THEN** Settle writes `none` and settles nothing

### Requirement: Restart an item run
A restart of a planning item SHALL resume only in "Run phase" `plan` (an empty "Run phase" counts as `plan`), on the plan model with the planning instruction. Any other "Run phase" MUST stop the restart before any write with the reason "an item run resumes only in plan, not <phase>". The Ready filter's verdict for a claimed planning item MUST NOT stop the restart as not a task. Automatic restart from Repair and Stuck SHALL follow the same rule.

#### Scenario: Stuck item run
- **WHEN** an item run in "Run phase" plan is judged stuck and the gate starts its restart to attempt 2
- **THEN** the new thread is launched on the plan model with the planning instruction for attempt 2

#### Scenario: Item run in implement
- **WHEN** a planning item's "Run phase" reads implement and the owner writes `restart o/r#47 attempt 2`
- **THEN** nothing is written and the report says an item run resumes only in plan

## MODIFIED Requirements

### Requirement: Ready rule
An item SHALL be Ready when, and only when, all three of these hold:
- it is a task in the monitored project: an open issue of any repository, on the conductor's board, whose whole first line is a task key `<!-- task: <rfc-slug>/<milestone-slug>/<number> -->` and whose Phase is not Outline (a Phase Planning item counts, as a planning item);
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

### Requirement: Items that are not tasks
These SHALL be reported as not handled and MUST be left alone:
- plan items (`<!-- plan: … -->`);
- items with Phase Outline;
- keyless issues;
- pull requests;
- draft items.

A Ready item whose repository has no T3 project SHALL be reported as `no-project:<repo>` and MUST NOT be started. A repository with several T3 projects SHALL be a gap for that repository, naming the project ids, and its items MUST NOT be started.

#### Scenario: Planning item
- **WHEN** a keyed issue with Status "Ready" has Phase "Planning", no open blocker, and passes the start guards
- **THEN** it is started as an item run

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
5. create and link the branch `<type>/<n>-<slug>` with `gh issue develop`. `<type>` is `feat` for Feature, Foundation, Migration or an empty Phase, `refactor` for Refactor, `fix` for Hardening and `chore` for Spike or Planning;

#### Scenario: Claimed issue on the board
- **WHEN** a Ready issue that passes both guards is claimed
- **THEN** it shows the agent as assignee, Status "In progress", "Run phase" plan, "Attempt" 1, the thread id and a linked branch. The thread's title is the launch key, and its project is the repository's T3 project

#### Scenario: Branch types
- **WHEN** the branch rule runs on items with Phase Planning, Spike and Feature
- **THEN** it gives `chore/<n>-<slug>`, `chore/<n>-<slug>` and `feat/<n>-<slug>`

### Requirement: Claim order: thread launch and failures
The conductor SHALL write the claim in this order, reading each write back:
6. launch one worktree thread on that branch, in the T3 project of the issue's repository. The thread is titled with the launch key, uses the launch key as `clientRequestId`, runs on the plan role's model and effort, and gets the start instruction, or the planning instruction when the item's Phase is Planning;
7. write the thread id to "Run thread".

A failed step MUST stop that item's claim and be reported. Completed writes stay.

#### Scenario: Failed claim step
- **WHEN** a step of a claim fails
- **THEN** that item's claim stops and the failure is reported

#### Scenario: Planning item launch
- **WHEN** a Ready planning item is claimed
- **THEN** its thread's first message is the planning instruction, not the start instruction

### Requirement: Other mismatches and report only
A report from the recorded thread for the current attempt whose `seq` or head does not match, or whose phase is later than "Run phase", SHALL stop the task as above. A malformed report, a report for an issue that is not a task on this board or whose claim is incomplete, and a matching report for a phase after implement SHALL be reported only, as not handled in M1. A report for an item whose Phase is Planning SHALL be reported only, with the reason `item-run`.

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
- **WHEN** the recorded thread of a planning item sends a plan report
- **THEN** it is reported only, with the reason `item-run`, and nothing is written

### Requirement: Stuck threads: reports come first
The Stuck step SHALL NOT run in a wake in which Advance did not run. It MUST skip an item whose reports could not be read in this wake, and one with a judged report whose route is not `recorded`, `superseded`, `earlier-attempt`, `handled` or `report-only item-run`.

#### Scenario: Report not answered yet
- **WHEN** a planned thread is idle for 2 hours and its matching plan report was answered in this wake with a failed model switch
- **THEN** the item is skipped by the Stuck step, and the report is judged again at the next wake

#### Scenario: Implement model does not resolve
- **WHEN** the implement model does not resolve, so Advance does not run
- **THEN** no thread is judged stuck, and the report says why

#### Scenario: Stray report from an item run
- **WHEN** an item run sent a `phase-done` line that the Judge routes `report-only item-run`, and its thread has been idle for longer than twice `reconcileMinutes`
- **THEN** the Stuck step judges the item and does not skip it for that report

### Requirement: Restart a task: resume phase
Every restart, the owner's command and the wake's alike, SHALL resume in the item's "Run phase". A thread it launches SHALL get:
- `plan` or empty: the plan model and the start instruction for attempt `<n>`, or the planning instruction for a Phase Planning item;
- `implement` or `care`: the implement model and the apply instruction, with `Launch key:` for attempt `<n>`, `Head:` the remote head of the claimed branch, and the branch's one change folder.

In `implement` and `care` the restart MUST stop before any write when the item has no claimed branch, the branch has no remote head, it has pull requests of the same repository and none is open, or "Run phase" is care and it has none. Any other "Run phase" MUST stop it too. A Phase Planning item SHALL resume only in `plan`, as "Restart an item run" says. These conditions SHALL NOT be checked on a finish, or when a resume at `<n>` reuses its replacement thread.

#### Scenario: Restart in plan
- **WHEN** an item in "Run phase" plan is restarted as attempt 2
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

### Requirement: Start instruction
The start instruction SHALL name:
- on its first line, `<c>openspec-ff-change within <c>task-run: plan the task of the issue below; follow its Start section; its task file is the design approval.`;
- the issue URL, the launch key `<repo>#<issue> attempt <attempt>`, the attempt and the branch;
- the board URL, on a line `Board:`;
- the conductor thread id;
- the exact phase report line to send, with `attempt=<attempt>` and `head` left for the thread to fill, followed by the new wake sentence.

#### Scenario: Thread receives the start instruction
- **WHEN** a thread is launched by a claim of a task (an item whose Phase is not Planning)
- **THEN** its first message starts with `<c>openspec-ff-change within <c>task-run`, and names the issue, the launch key, the branch, the board, the conductor thread id, the review model, the review rounds and the report line, all with attempt 1, and holds no attempt paragraph

#### Scenario: Restarted thread receives the start instruction
- **WHEN** a thread is launched by `restart o/r#108 attempt 2` for an item in "Run phase" plan
- **THEN** its launch key is `o/r#108 attempt 2`, it holds `Attempt: 2`, the attempt paragraph, and the report line `phase-done o/r#108 attempt=2 phase=plan seq=1 head=<sha of your pushed commit>`

### Requirement: Instructions load task-run first
The body of the start, of the planning and of the apply instruction SHALL each hold the sentence "Load the task-run skill before the first write: it checks the worktree and writes the run mark." The apply instruction's body MUST say to implement the change folder with the skill on its first line through to its pull request.

#### Scenario: Body sentence
- **WHEN** a start, planning or apply instruction is sent
- **THEN** its body holds "Load the task-run skill before the first write: it checks the worktree and writes the run mark."

### Requirement: Instruction command character
The start, planning and apply instructions SHALL begin with `<c>`, the command character of the host the receiving turn runs on. `<c>` MUST be taken from the provider instance of the model that turn runs on: the plan model's instance for the start and the planning instruction, the implement model's instance for the apply instruction. `claudeAgent` SHALL map to `/` and `opencode` to `$`; any other instance SHALL map to `/`, and the wake report MUST name that instance and the `/` it used.

#### Scenario: Plan on Claude Code, implement on OpenCode
- **WHEN** the settings block holds `model.plan: claudeAgent/claude-opus-5-5#medium` and `model.implement: opencode/ollama-cloud/deepseek-v4.1-flash:1017#high`
- **THEN** the start instruction's first line starts with `/openspec-ff-change` and the apply instruction's first line starts with `$openspec-apply-change`

#### Scenario: Unknown provider instance
- **WHEN** the plan model's instance is `antigravity`
- **THEN** the start instruction's first line starts with `/openspec-ff-change`, and the wake report names `antigravity` and the `/`
