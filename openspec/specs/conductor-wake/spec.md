# conductor-wake Specification

## Purpose
The "Run one wake" procedure of the `project-conductor` skill moves an onboarded board forward without a person. One wake reads the whole board once and runs Repair, Settle, Advance and Start in order: Repair releases half-made claims and records a matching thread; Settle settles the thread of a merged pull request, including one that leaves its issue open; Advance answers phase reports by switching a matching thread once to the implement model; Start claims Ready tasks into free slots and launches one worktree thread per task on the plan model. It then runs the automatic trigger check when a delivery was missed, disables the triggers at the end of the board, and ends with a report. Every write is read back, nothing is started or switched twice.

## Requirements

### Requirement: Wake procedure exists
The skill `project-conductor` SHALL hold a procedure "Run one wake" with one section per step, in this order: Repair, Settle, Advance, Stuck, Start, Parked.
- The commands MUST be in `skills/project-conductor/references/run-github.md`.
- The skill's description MUST name the wake triggers: the webhook, the timer, a phase report and a manual wake.

#### Scenario: Validators accept the skill
- **WHEN** `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` run
- **THEN** all pass, and `SKILL.md` has the sections Repair, Settle, Advance, Stuck, Start and Parked in that order

### Requirement: Wake message
A wake SHALL be a message to the conductor thread that ends with the sentence "Run one wake of the project-conductor skill for this board." The message MAY start with one of:
- one `Trigger: webhook.` or `Trigger: timer.` line;
- one phase report line.

The board MUST come from the conductor thread's launch line, the first line of its first message, `<c>project-conductor <board URL>` where `<c>` is the host's command character (as in board-onboarding), never from the wake message.

#### Scenario: Manual wake
- **WHEN** the owner sends only the wake sentence to the conductor thread
- **THEN** the conductor runs one wake and ends with its report

### Requirement: Wake message: old sentence
The old sentence "Run one wake of the project-conductor skill for this repository." MUST be accepted the same way.

#### Scenario: Old sentence from a thread in flight
- **WHEN** a task thread started before this change sends its report followed by "…for this repository."
- **THEN** the report is judged like one followed by the new sentence

### Requirement: Settings and board preflight
Before the steps, every wake SHALL read:
- its own title and its first message;
- the board's fields;
- the settings block from the board readme;
- for each repository of the board, its default branch and the agent's permission.

Field and option names MUST match exactly, case included: Status with "Ready" and "In progress", "Phase", "Run phase" with plan and implement, "Attempt" and "Run thread".

#### Scenario: Board without a Ready option
- **WHEN** the board's Status field has no option named exactly "Ready"
- **THEN** no issue is claimed, no thread is started, and the report names the missing option

### Requirement: Settings and board preflight: invalid settings block
The block is defined in `board-onboarding`'s "Settings block in the board readme". The block is invalid when any of these holds:
- a key is unknown;
- a key is repeated;
- a number is not a positive integer;
- `reconcileMinutes` is outside 1 to 1440;
- `conductor` is missing;
- the fenced block is missing;
- the marker appears twice.

The parser MUST still yield `conductor` when that key appears exactly once in a block with other gaps, so that the identity check, Repair and Settle can run.

#### Scenario: Conductor key in a block with gaps
- **WHEN** a block holds `conductor` exactly once and repeats another key
- **THEN** the parser still yields `conductor`

### Requirement: Settings and board preflight: gaps
When a field or the block is missing or invalid, Advance and Start MUST write nothing, and the report MUST name the gap with the owner's step. A missing number MUST take its default.

#### Scenario: Repeated key in the block
- **WHEN** the readme block holds `maxParallel` twice
- **THEN** Advance and Start write nothing, and the report names the block as invalid

### Requirement: Stop label exists
The conductor SHALL create the label `blocked` in a repository of the board the first time a stop in that repository needs it. When the label cannot be created, that stop MUST be reported instead of written.

#### Scenario: Label missing
- **WHEN** a Repair stop is needed in a repository that has no label `blocked`
- **THEN** the label is created before the stop is written

### Requirement: Models are resolved, never substituted
The conductor SHALL resolve only the roles a step uses: plan for Start, implement for Advance, and for a restart that may launch a thread the model of its resume phase.
- A model line MUST be `<providerInstanceId>/<model id>#<effort>`, split at the first `/` and at the last `#`. All three parts MUST be non-empty.
- It MUST match one model of that provider exactly in `orchestrator_capabilities`, searched by the model id.

A bare name, no match, or an effort that no option of that model offers MUST stop that step and be reported; for a restart in a wake it MUST stop only that item. A model MUST NOT be substituted.

#### Scenario: Provider-qualified implement model
- **WHEN** `model.implement` is `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high`
- **THEN** the switch uses instance `opencode`, model `ollama-cloud/deepseek-v4.1-flash:1017`, and the option whose values include `high`

#### Scenario: Bare model name
- **WHEN** `model.plan` is `Opus-5.5`
- **THEN** no thread is started, and the report names the line and asks for `<provider>/<model>#<effort>`

### Requirement: Model selection options as an object
A resolved model SHALL be passed to `t3_thread_launch` and `t3_thread_configure` as `{"instanceId": "<providerInstanceId>", "model": "<model id>", "options": {"<option id>": "<effort>"}}`. `options` MUST be an object keyed by the id of the one option whose values include the effort, with nothing else in it.

#### Scenario: Options built as an object
- **WHEN** `model.plan` is `claudeAgent/claude-opus-5-5#medium` and the model's option `effort` offers `medium`
- **THEN** the launch passes `{"instanceId": "claudeAgent", "model": "claude-opus-5-5", "options": {"effort": "medium"}}` and succeeds on the first call

### Requirement: Model switch read-back accepts both forms
The read-back of a model switch SHALL accept `options` in either form: the array of `{id, value}` entries that a `t3_thread_configure` read returns, or an object keyed by option id. It MUST pass only when `instanceId` and `model` are equal and `options` holds the option id with the effort as its value. Other entries MUST be ignored.

#### Scenario: Switch read-back in array form
- **WHEN** the switch to `opencode/openai/gpt-6.2-sol#medium` succeeds and the read returns `"options": [{"id": "variant", "value": "medium"}, {"id": "fastMode", "value": false}]`
- **THEN** the read-back passes

#### Scenario: Switch read-back in object form
- **WHEN** the switch to `opencode/openai/gpt-6.2-sol#medium` succeeds and the read returns `"options": {"variant": "medium"}`
- **THEN** the read-back passes

#### Scenario: Switch read-back without the effort
- **WHEN** the read after a switch to `opencode/openai/gpt-6.2-sol#medium` returns `options` that do not hold `variant` with the value `medium`
- **THEN** the read-back fails

### Requirement: Board read in one query
Every wake SHALL read every page of the board in one paginated query that returns the project's readme and, per item:
- the repository;
- Status, Phase and the three run fields;
- assignees and labels;
- the milestone with its state;
- the issue state and its `closedAt`;
- blockers, with state and state reason;
- linked branches;
- closing pull requests, with head repository, author and `mergedAt`;
- the body and the body edit history.

#### Scenario: Board larger than one page
- **WHEN** the board holds more items than one page returns
- **THEN** every page is read before any claim, and items on later pages are judged like the first

### Requirement: Board read in one query: truncated lists
When any nested list holds more entries than it returned, the item MUST NOT be started and MUST be reported.

#### Scenario: Nested list not complete
- **WHEN** a nested list of an item holds more entries than the query returned
- **THEN** the item is not started and is reported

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

### Requirement: Waiting for Ready is reported
An item in Backlog whose body has a "Ready to start when" condition SHALL be reported as waiting for a person to set Ready. The "Ready to start when" text MUST be used only for this report wording.

#### Scenario: Open start condition
- **WHEN** an issue's body names a "Ready to start when" condition and its Status is Backlog
- **THEN** it is not started, and the report says it is waiting for a person to set Ready

### Requirement: Trusted issues only
As a start guard, not part of Ready, the conductor SHALL start a Ready issue only when its author and every editor of its body are the agent account or the owner of that issue's repository. The issue MUST NOT be started, and MUST be reported as untrusted, when the edit history:
- cannot be read completely;
- has more pages;
- holds a deleted edit;
- holds an editor that cannot be identified.

#### Scenario: Body edited by a second account
- **WHEN** a Ready keyed issue's body was edited by an account that is neither the agent nor the repository owner
- **THEN** it is not started, and the report names it as untrusted

### Requirement: Taken items are left alone
As a start guard, not part of Ready, an item SHALL count as taken when it has any of these:
- an assignee;
- a non-empty "Run thread", "Attempt" or "Run phase";
- a linked branch;
- a closing pull request that is not cross-repository, or whose author association is `OWNER`, `MEMBER` or `COLLABORATOR`;
- a T3 thread in its repository's T3 project whose title is exactly its launch key `<owner>/<repo>#<n> attempt <n>`.

A taken item MUST NOT be started and MUST be reported.

#### Scenario: Linked branch present
- **WHEN** a Ready keyed issue already has a linked branch
- **THEN** it is not started, and the report names the branch

### Requirement: Taken items are left alone: fork pull requests
A pull request from a fork by an account without write access MUST NOT make an item taken.

#### Scenario: Pull request from a fork
- **WHEN** an item's only closing pull request is from a fork by an account without write access
- **THEN** that pull request does not make the item taken

### Requirement: Parallel limit
The conductor SHALL count as in use every open board issue that is assigned to the agent account or has a non-empty "Run thread", whatever its Status and repository, except an issue labelled `blocked` whoever added it; an issue whose labels overflow their page stays in use. An item whose restart reached its first write in this wake SHALL count as in use for the rest of the wake, whatever its labels, assignees and "Run thread".

#### Scenario: A waiting run frees its slot
- **WHEN** `maxParallel` is 2, two issues are assigned to the agent account with a "Run thread", one of them labelled `blocked`, and one Ready candidate passes both guards
- **THEN** in use is 1, one slot is free, and the candidate is claimed

#### Scenario: Labels overflow
- **WHEN** an issue assigned to the agent account has more labels than the board read returned
- **THEN** it counts as in use

#### Scenario: Restarted item keeps its slot
- **WHEN** `maxParallel` is 1, a wake's restart of `o/r#7` failed part-way and left it `blocked` and unassigned, and `o/r#9` is Ready
- **THEN** `o/r#7` counts as in use and `o/r#9` stays Ready in that wake

### Requirement: Parallel limit: start order
It SHALL start Ready items that pass both start guards only while in use is below `maxParallel`. Items are taken in ascending order of repository `nameWithOwner`, compared without case, then issue number. The items not started MUST stay Ready and be reported.

#### Scenario: Three Ready tasks, limit two
- **WHEN** three Ready issues pass both guards, none is in use, and `maxParallel` is 2
- **THEN** one wake starts exactly two threads, and the third issue stays Ready and is reported

#### Scenario: Two repositories
- **WHEN** `b/y#1` and `a/x#7` are Ready, and one slot is free
- **THEN** `a/x#7` is started and `b/y#1` stays Ready

### Requirement: Look before claiming
Just before the first claim write, the conductor SHALL read the item again (Status, assignees, run fields, blockers, linked branches and pull requests, task key, body edit history), run the Ready filter on it, and search for a thread titled exactly with its launch key. Labels are not re-read, because they do not decide readiness. It MUST skip and report the item when anything changed, the filter does not print `start`, or such a thread exists, so a new untrusted edit still blocks the claim.

#### Scenario: Status changed during the wake
- **WHEN** an item's Status moves from Ready to Backlog between the board read and the claim
- **THEN** it is not claimed, and the report names it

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

### Requirement: Start instruction: review lines
The start instruction SHALL name:
- right after the `Conductor thread:` line, `Review model: <cell>` with the settings block's `model.review` cell as written, or `none` when the block has no such line, and `Review rounds: <n>` with the settings' `reviewRounds`;

The wake MUST NOT resolve the review model.

#### Scenario: Review lines as written
- **WHEN** the settings block holds `model.review: opencode/openai/gpt-6.2-sol#medium` and no `reviewRounds` line
- **THEN** the start instruction holds `Review model: opencode/openai/gpt-6.2-sol#medium` and `Review rounds: 5` after `Conductor thread:`

### Requirement: Instructions load task-run first
The body of the start, of the planning, of the close and of the apply instruction SHALL each hold the sentence "Load the task-run skill before the first write: it checks the worktree and writes the run mark." The apply instruction's body MUST say to implement the change folder with the skill on its first line through to its pull request.

#### Scenario: Body sentence
- **WHEN** a start, planning, close or apply instruction is sent
- **THEN** its body holds "Load the task-run skill before the first write: it checks the worktree and writes the run mark."

### Requirement: Which reports are judged
Advance SHALL treat as reports only incoming messages from another thread, with the sender id from host metadata, holding a line `phase-done <owner>/<repo>#<n> attempt=<n> phase=<phase> seq=<n> head=<sha>`.

#### Scenario: Report from another thread
- **WHEN** an incoming message from another thread holds a line `phase-done <owner>/<repo>#<n> attempt=<n> phase=<phase> seq=<n> head=<sha>`
- **THEN** Advance treats it as a report

### Requirement: Which reports are judged: collection
It SHALL collect the triggering message and the reports since the claim of every open item with a "Run thread", drop those whose stop an agent comment already records (message id, line, sender), answer `earlier-attempt` to those whose attempt is lower than the item's "Attempt", keep per item only the newest from the recorded thread for the current attempt, and judge the rest one at a time.

#### Scenario: Superseded report
- **WHEN** the recorded thread sent two plan reports for attempt 1, with different heads
- **THEN** only the newer one is judged, and the older one is reported as superseded and does not stop the task

#### Scenario: Report older than a restart
- **WHEN** a task was restarted to attempt 2, and attempt 1's plan report was sent before the restart's `assigned` event
- **THEN** the report is not collected

### Requirement: Blocked items are not advanced
Advance SHALL NOT act on a report for an item labelled `blocked`. It MUST report the item as waiting for the owner, and act on a kept matching report at the first wake after the label is gone. A report from an earlier attempt is the exception: it is answered `earlier-attempt` and not kept.

#### Scenario: Owner removes the label
- **WHEN** a stopped item's `blocked` label is removed and its newest report matches the record
- **THEN** the next wake acts on that report

### Requirement: Answer order
Advance SHALL answer each judged report with the first that applies, in this order: finish a half-done switch; stop for a foreign sender or a later attempt; already handled; act; care; not idle yet; stop for another mismatch; report only. Before every other answer, a report of an item that Repair found dead in this wake is answered `report-only`, "its thread is gone", and nothing is written or sent for it. Otherwise, before this order applies, a report of an item whose `finish-switch` write of implement or `care` write failed earlier in the wake (Act's write excluded) is answered `phase-unknown`, and otherwise a report from an earlier attempt is answered `earlier-attempt`; `phase-unknown` wins when both apply.

#### Scenario: Half-done switch
- **WHEN** the recorded thread's report for the current attempt is judged, the thread holds the apply message for this launch key and head (for an implement report: this launch key and a `Phase: implement` line, with any head), and "Run phase" is plan
- **THEN** "Run phase" is set to implement, and nothing is sent or switched

#### Scenario: Care before report only
- **WHEN** the recorded thread's implement report for the current attempt matches on an item in "Run phase" implement
- **THEN** it is answered `care`, not `report-only`

#### Scenario: Report of a dead thread
- **WHEN** Repair found `o/r#7` dead, could only report it because the plan model does not resolve, and a matching plan report of its archived "Run thread" is kept
- **THEN** the report is answered `report-only`, and the archived thread gets no model switch and no message

### Requirement: Stop for a foreign sender or a wrong attempt
A report for a complete claim whose attempt is not lower than "Attempt" SHALL stop the task, whatever its phase, when its sender is not "Run thread" or its attempt is higher than "Attempt": the label `blocked` and an agent comment quoting the message id, the line and the sender, with the reason and the phase to resume in.

#### Scenario: Report from another thread
- **WHEN** R2's "Run phase" is implement and a `phase=plan` report for R2's current attempt comes from a thread other than its "Run thread"
- **THEN** R2 gets `blocked` and the agent comment, and a later wake does not stop it again for the same message

#### Scenario: Wrong attempt
- **WHEN** R1's "Run phase" is implement and "Attempt" is 1, and R1's recorded thread sends a `phase=plan attempt=2` report
- **THEN** R1 is stopped and reported

### Requirement: Already handled
A report from the recorded thread for the current attempt whose phase is earlier than "Run phase" SHALL be acknowledged as a line in the wake's report. Nothing MUST be written or sent to the task thread.

#### Scenario: Repeated report
- **WHEN** R1's plan report arrives again from its recorded thread after "Run phase" became implement
- **THEN** the wake's report acknowledges it, and nothing is written or sent

#### Scenario: Repeated care report
- **WHEN** R1's implement report arrives again from its recorded thread after "Run phase" became care
- **THEN** it is answered `handled`, and nothing is written or sent

### Requirement: Act on a matching plan report
When a report has phase plan, "Run phase" is plan, the sender is "Run thread", the attempt is "Attempt", `seq` is 1, `head` equals the remote head of the claimed branch (the linked branch, or the head branch of the issue's own closing pull request), and the thread is idle within a wait of 5 minutes, the conductor SHALL find the one change folder the branch adds at `head`, switch the thread to the implement model. No change folder, or several, MUST stop the task before any switch.

#### Scenario: Branch without one change folder
- **WHEN** a matching plan report arrives and the branch adds no change folder at `head`, or several
- **THEN** the task stops before any switch

### Requirement: Act on a matching plan report: switch and apply
When a report has phase plan, "Run phase" is plan, the sender is "Run thread", the attempt is "Attempt", `seq` is 1, `head` equals the remote head of the claimed branch (the linked branch, or the head branch of the issue's own closing pull request), and the thread is idle within a wait of 5 minutes, the conductor SHALL switch the thread to the implement model, send the apply instruction in queue mode with a fresh context, and write "Run phase" implement, in that order.

#### Scenario: Matching report on an idle thread
- **WHEN** the recorded thread sends a plan report for attempt 1 with seq 1 and the branch's head, and then ends its turn
- **THEN** the thread is switched to the implement model, receives the apply instruction with a fresh context, and "Run phase" reads implement

### Requirement: Not idle yet
A report that meets every condition of Act except idleness SHALL get "not idle yet" when the thread still runs after 5 minutes or the switch is refused. Nothing MUST be written, and the report is judged again at the next wake.

#### Scenario: Report while the thread is busy
- **WHEN** R2's thread sends its matching plan report and keeps its turn running for 6 more minutes
- **THEN** nothing is written, and a manual wake after the turn ends acts on the kept report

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

### Requirement: Apply instruction: leading command
The apply instruction's first line SHALL be `<c>openspec-apply-change <change> within <c>task-run`, with `<change>` the name of the change folder found at the reported head, followed by `. Use <cell> for review.` when the board has a review cell as "Instruction reviewer sentence" defines it, and by nothing when it has none. Its `Launch key:`, `Phase:` and `Head:` lines MUST keep the exact form that Switch looks up: `Launch key:` and `Head:` for a plan report, `Launch key:` and `Phase: implement` for an implement report.

#### Scenario: Apply instruction's first line
- **WHEN** the change folder at the reported head is `openspec/changes/add-widget/`, the implement model's instance is `opencode`, and the settings block has no `model.review` line or it is `none`
- **THEN** the apply instruction's first line is `$openspec-apply-change add-widget within $task-run`, and Switch's half-done check still finds it by its `Launch key:` and `Head:` lines

#### Scenario: Apply instruction names the reviewer
- **WHEN** the change folder at the reported head is `openspec/changes/add-widget/`, the implement model's instance is `opencode`, and the settings block holds `model.review: opencode/openai/gpt-6.2-sol#medium`
- **THEN** the apply instruction's first line is `$openspec-apply-change add-widget within $task-run. Use opencode/openai/gpt-6.2-sol#medium for review.`, and Switch's half-done check still finds it by its `Launch key:` and `Head:` lines

#### Scenario: Apply instruction found for an implement report
- **WHEN** a care report arrives while "Run phase" reads plan after a failed write, and the thread holds the apply message
- **THEN** Switch's half-done check finds it by its `Launch key:` and `Phase: implement` lines, with any `Head:`

### Requirement: Apply instruction
The apply instruction SHALL name:
- the leading command of "Apply instruction: leading command", and the phase implement;
- the issue URL, the launch key, the branch and the head sha;
- the board URL, on a line `Board:`;
- the conductor thread id;
- right after the `Conductor thread:` line, `Review model: <cell>` and `Review rounds: <n>`, as in the start instruction;
- the change folder found at that head.

It MUST be sent with a fresh context.

#### Scenario: Fresh coding session
- **WHEN** the coding turn after the switch is asked for a codeword given only in the planning turns and written to no file
- **THEN** it cannot give the codeword, and it reads the named change folder

#### Scenario: Review lines in the apply instruction
- **WHEN** the conductor sends the apply instruction
- **THEN** it holds `Review model:` and `Review rounds:` lines right after `Conductor thread:`, with the same values the start instruction would carry

### Requirement: Wake report
Every wake SHALL end with a report that lists:
- the trigger;
- the items repaired, with each action;
- the threads settled, and every issue labelled for a merge that left it open;
- the items restarted, each with its attempt, its reason (`dead`, `stuck` or `error`) with the detail, the phase it resumed in, and its old and new threads;
- the result of the Stuck step for each item it judged, or why the step did not run;
- the result of the Refresh step for each item it looked at, or why the step did not run;
- the items started, with their thread ids;
- the items not started, each with its reason;
- the answer given to each report, `earlier-attempt`, `care` and `phase-unknown` included, both answers when a report gets `finish-switch` and then `care`;
- half-made claims;
- the state of the triggers when this wake changed them or checked them;
- gaps with their owner steps.

#### Scenario: Wake with nothing to do
- **WHEN** nothing needs repair or settling, no item is startable, no report is pending, and no refresh message and no parked message is sent
- **THEN** the report says so and lists every skipped item with its reason

#### Scenario: Earlier-attempt answer listed
- **WHEN** a wake answers a report `earlier-attempt`
- **THEN** the Report answers list holds the issue, the message id, the sender and `earlier-attempt`

#### Scenario: Care answer listed
- **WHEN** a wake answers a report `care`
- **THEN** the Report answers list holds the issue, the message id, the sender, `care` and the thread id

#### Scenario: Restart listed
- **WHEN** a wake restarted `o/r#7` as attempt 2 because its thread was missing
- **THEN** the Restarted list holds `o/r#7`, attempt 2, `dead`, "Run thread <id> is missing", the phase, the old thread and the new thread

#### Scenario: Refresh listed
- **WHEN** a wake sent the new review cell `c/d#low` to the planning run of `o/r#7`, which was told `a/b#high` last
- **THEN** the Review model refreshed list holds `o/r#7`, `sent`, both cells and the thread id

### Requirement: Wake report: command character
The wake report SHALL list each instruction sent to a provider instance other than `claudeAgent` and `opencode`, as "Instance `<id>` has no known command character: sent `/`.".

#### Scenario: Instance with no known character
- **WHEN** a claim launches a thread on a plan model of instance `antigravity`
- **THEN** the wake report holds "Instance `antigravity` has no known command character: sent `/`."

### Requirement: The wake checks its own identity
Every wake SHALL write nothing, and SHALL report the fix, when either of these fails:
- the first line of its own first message is a launch line, `<c>project-conductor <board URL>`, where `<c>` is any one non-space character, such as `/` or `$`;
- the settings block's `conductor` equals its own thread id.

In that case Repair and Settle MUST NOT run either.

A title other than `<board title> Conductor` SHALL be reported as a gap with the rename as the owner step, and the wake SHALL go on.

#### Scenario: Thread renamed by hand
- **WHEN** the conductor thread's title is changed to "my conductor"
- **THEN** the next wake runs as usual, and its report lists the gap "Rename this thread to `<board title> Conductor`"

#### Scenario: Thread without a launch line
- **WHEN** a thread whose first message is "please conduct my board" holds the wake sentence and is named in the block's `conductor`
- **THEN** the wake writes nothing, and the report asks to archive this thread, delete its two triggers and onboard the board in a new thread that starts with `/project-conductor <board URL>` (or the host's command character, such as `$project-conductor` in OpenCode), then register every webhook again

#### Scenario: OpenCode conductor
- **WHEN** the conductor thread's first message is `$project-conductor <board URL>` and the block's `conductor` is this thread
- **THEN** the identity check passes and the wake goes on

#### Scenario: Block names another thread
- **WHEN** the settings block's `conductor` holds another thread's id
- **THEN** the wake writes nothing and names that thread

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

### Requirement: Repair half-made claims: how a claim is decided
The launch key is `<repo>#<n> attempt <Attempt, or 1 when empty>`.
- **When "Run thread" is set,** `t3_thread_read` on that id MUST decide.
- **When it is empty,** the issue MUST be decided by `t3_thread_search` in the repository's T3 project with the launch key and limit 50, with titles compared exactly.

#### Scenario: Planning thread that has not pushed
- **WHEN** "Run thread" holds the id of a live thread whose branch has no commits yet
- **THEN** Repair leaves the claim alone

### Requirement: Repair half-made claims: results
Results:
- A read error, a search error or 50 matches MUST be treated as unknown: skip and report.
- Only an explicit "not found" counts as missing.
- **"Run thread" set:** a thread that exists, is not archived and has the launch key as its title needs nothing. A different title MUST stop the item, archived or not. A missing thread, or an archived one with the launch key as its title, is dead: it goes through "Automatic restart: gate" with the reason `dead`.
- **"Run thread" empty, one exact match:** MUST be recorded in "Run thread" and read back.

#### Scenario: Thread launched, Run thread empty
- **WHEN** a thread titled with the launch key exists and "Run thread" is empty
- **THEN** the wake writes that thread's id to "Run thread", and no second thread is started

#### Scenario: Run thread missing, attempts left
- **WHEN** "Run thread" names a thread T3 answers `thread_not_found` for, "Attempt" is 1 and `maxAttempts` is 2
- **THEN** the wake restarts the item as attempt 2, and the restart comment holds `Reason: dead`

#### Scenario: Run thread missing, attempts used up
- **WHEN** "Run thread" is missing, "Attempt" is 2 and `maxAttempts` is 2
- **THEN** the item gets the label `blocked` and a comment with `Step: Repair.` whose reason names the missing thread and "attempts used up: 2 of 2", and no thread is launched

#### Scenario: Run thread with another title
- **WHEN** "Run thread" names a thread whose title is not the launch key
- **THEN** the item is stopped as before and is not restarted

### Requirement: Repair half-made claims: release and reports
- **"Run thread" empty, no match:** the claim MUST be released only when there is no claimed branch, or the claimed branch has no commits beyond its base and no pull request. A branch with work, or with no linked branch a closing pull request that is not cross-repository, is dead, "work without a thread": it goes through "Automatic restart: gate" with the reason `dead`.
- **More than one match, or more than one linked branch,** MUST stop the item.
- **No T3 project, or several, for the issue's repository:** the item MUST be reported only. It MUST NOT be searched without a `projectId`, released or stopped.

#### Scenario: Issue assigned by hand with no thread
- **WHEN** a keyed issue is assigned to the agent with an empty "Run thread", no thread has its launch key, and it has no branch
- **THEN** the wake releases the claim and does not launch a second thread for it in Repair

#### Scenario: Repository without a T3 project
- **WHEN** a claimed issue's repository has no T3 project
- **THEN** Repair reports it and makes no write

#### Scenario: Branch with commits and no thread
- **WHEN** "Run thread" is empty, no thread has the launch key, the linked branch has commits, "Attempt" is 1 and `maxAttempts` is 2
- **THEN** the wake restarts the item as attempt 2 with `Previous thread: none` and `Reason: dead`

### Requirement: Repair half-made claims: stops
A stop MUST write the label `blocked` and the agent comment:

```
Run stopped by the conductor.
Step: Repair.
Reason: <reason>.
```

A failed write MUST stop that item, not the wake.

#### Scenario: Repair stops an item
- **WHEN** Repair stops an item
- **THEN** it writes the label `blocked` and the agent comment with `Step: Repair.`

### Requirement: Release order
A release SHALL write in this order, reading each write back:
1. delete the empty claimed branch;
2. clear "Run phase";
3. clear "Attempt";
4. set Status to "Ready" when it is "In progress";
5. clear "Run thread";
6. remove the agent from the assignees.

#### Scenario: Wake dies during a release
- **WHEN** a wake stops after clearing "Attempt"
- **THEN** the issue is still assigned to the agent, and the next wake's Repair finishes the release

### Requirement: Settle merged work
Settle SHALL run after Repair, under the same identity check, even when the settings block has a gap. It covers each board item with a non-empty "Run thread" that is open, or that was closed in the last 7 days.
1. The branch MUST be the thread's `branch` from `t3_thread_read`. A thread with no branch MUST be skipped and reported.

#### Scenario: Thread without a branch
- **WHEN** the thread of an item that Settle covers has no branch
- **THEN** Settle skips the item and reports it

### Requirement: Settle merged work: merged pull request
2. A merged pull request MUST be looked for with `gh api "repos/<repo>/pulls?state=closed&head=<owner>:<branch>"` and in the thread's `pullRequests`. It counts only when it merged, its head ref equals that branch and its head repository is `<repo>` itself, and its author is the agent or has the association `OWNER`, `MEMBER` or `COLLABORATOR`. A lookup error MUST be unknown: skip the item.

#### Scenario: Lookup error
- **WHEN** the lookup of a merged pull request fails
- **THEN** the item is unknown and Settle skips it

### Requirement: Settle merged work: issue read again
3. With such a pull request, the issue MUST be read again:
   - **Closed:** settle the thread.
   - **Open, merged less than 5 minutes ago:** leave the item to the next wake.
   - **Open, merged earlier:** unless the issue already has `blocked`, write the label and the agent comment with `Step: Settle.` and the reason "merged without closing its issue", and do this before settling the thread.
4. An already settled thread MUST NOT be settled again, but step 3 MUST still run.

#### Scenario: Normal merge
- **WHEN** a task's pull request merges with `Closes`, and its issue is closed
- **THEN** the next wake settles the task thread

#### Scenario: Merge that leaves the issue open
- **WHEN** a test pull request from the claimed branch merges without closing its issue, and 5 minutes have passed
- **THEN** the issue gets `blocked` with the agent comment, and the thread is settled

### Requirement: Board read again after Repair and Settle
When Repair or Settle wrote anything, the wake SHALL read the board again and run the Ready filter again before Advance and Start.

#### Scenario: Released item is Ready
- **WHEN** Repair releases a claim whose Status becomes "Ready"
- **THEN** Start judges it on the new read in the same wake

### Requirement: Wake order
A wake SHALL run in this order:
1. preflight;
2. the identity check;
3. Repair, with the restarts of dead threads;
4. Settle;
5. the board read again;
6. the end-of-board check;
7. Advance;
8. Stuck, with the restarts of stuck threads, skipped when Advance did not run;
9. Refresh, skipped when Stuck did not run;
10. Start, skipped at the end of the board;
11. Parked, which lists the parked items also when Start was skipped;
12. the automatic trigger check when its condition holds;
13. the parked message, when it is due;
14. the wake report.

#### Scenario: End found in a wake
- **WHEN** the end-of-board check holds
- **THEN** Start does not run, Advance does, and the triggers are disabled after Advance

#### Scenario: Plan report kept through an outage
- **WHEN** the conductor was down for 3 hours and the next wake finds a planned thread idle since then, with its matching plan report kept
- **THEN** Advance answers the report `act` first, and the thread is not restarted

### Requirement: Instruction reviewer sentence
The start instruction's first line SHALL end, after one space, with the reviewer sentence `Use <cell> for review.` when the board has a review cell. The review cell is the settings block's `model.review` value as written. A block with no `model.review` line, or with the value `none`, has no review cell, and the sentence MUST then be left out. The wake MUST NOT resolve the cell.

#### Scenario: Start instruction names the reviewer
- **WHEN** the settings block holds `model.review: opencode/openai/gpt-6.2-sol#medium`
- **THEN** the start instruction's first line ends with `its task file is the design approval. Use opencode/openai/gpt-6.2-sol#medium for review.`, and its `Review model:` line holds the same cell

#### Scenario: No review cell
- **WHEN** the settings block has no `model.review` line, or holds `model.review: none`
- **THEN** the start instruction's first line ends with `its task file is the design approval.` with no reviewer sentence, and it holds `Review model: none`

### Requirement: Restart a task
The conductor SHALL restart a claimed task as attempt `<n>` when the owner writes `restart <repo>#<issue> attempt <n>` in the conductor thread, and by itself in a wake as "Automatic restart: gate" says. Both SHALL use the same writes. It MUST first run the wake's identity, board, settings block and repositories checks; an identity failure or a wake-wide gap MUST stop the restart before any write, with the gap's owner step.

#### Scenario: Procedure is documented
- **WHEN** `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` run
- **THEN** all pass, `skills/project-conductor/SKILL.md` has a section "Restart a task" and names the command in its description, and `skills/project-conductor/references/run-github.md` has a section `## Restart` with its commands

#### Scenario: Owner restarts a stopped task
- **WHEN** `o/r#108` is labelled `blocked`, assigned to the agent, with "Attempt" 1, "Run phase" plan and a "Run thread", and the owner writes `restart o/r#108 attempt 2`
- **THEN** the item ends with "Attempt" 2, "Run phase" plan, Status "In progress", the agent assigned by a new `assigned` event, a new thread titled `o/r#108 attempt 2` in "Run thread", no `blocked` label, and the `## Restart` report names both threads

#### Scenario: Settings block gap
- **WHEN** the board readme block has an unknown key and the owner writes a restart command
- **THEN** nothing is written and the report names the gap with its owner step

### Requirement: Restart a task: report
The owner's restart command SHALL end with a `## Restart` report in the conductor thread naming the item, the attempt, its reason, the phase it resumes in, the old and new thread ids, the branch, the writes made, and any stop with the command that resumes it. A restart in a wake SHALL be listed in the wake report instead.

#### Scenario: Stop reported with its resume command
- **WHEN** a restart to attempt 2 of `o/r#108` stops at a failed write
- **THEN** the report names the completed writes, the failed write with its error, and `restart o/r#108 attempt 2`

### Requirement: Restart a task: preconditions
`<n>` MUST be an integer of 2 or more and at most `maxAttempts`. The item MUST be an open issue on the board that the Ready filter counts as a task, in a repository with exactly one T3 project, a default branch and the agent's push permission. A restart that may launch a thread MUST also pass the launch-only checks of "Restart a task: replacement thread". A fresh restart SHALL require "Attempt" `<n>` − 1 and the agent assigned; "Run thread" MAY be empty. Any other state MUST stop the restart before any write, with the facts.

#### Scenario: Above maxAttempts
- **WHEN** `maxAttempts` is 2 and the owner writes `restart o/r#108 attempt 3`
- **THEN** nothing is written and the report gives the owner step: raise `maxAttempts` in the board readme block

#### Scenario: Skipped attempt
- **WHEN** "Attempt" is 1, there is no restart comment, and the owner writes `restart o/r#108 attempt 3` with `maxAttempts` 3
- **THEN** nothing is written and the report says the item is not restartable, with "Attempt" 1

#### Scenario: Work without a thread
- **WHEN** Repair stopped `o/r#108` as "work without a thread", so "Run thread" is empty, "Attempt" is 1 and the agent is assigned, and the owner writes `restart o/r#108 attempt 2`
- **THEN** the restart runs as a fresh one with no old thread

### Requirement: Restart a task: branch
The restart SHALL use the claimed branch by the Judge's rule: the one linked branch, else the single head of the same-repository closing pull requests. Several linked branches, two such heads or an overflowing list MUST stop the restart before any write.

#### Scenario: Several linked branches
- **WHEN** the item has two linked branches and the owner writes a restart command
- **THEN** nothing is written and the report names both branches

#### Scenario: Open pull request, no linked branch
- **WHEN** the item has no linked branch because its open pull request from `fix/108-x` closes it, and a restart runs
- **THEN** `fix/108-x` is the branch, its worktree is reused, and no branch is created

### Requirement: Restart a task: resume preconditions
A resume SHALL require the agent's restart comment for `<n>`, no completion comment for `<n>`, and "Attempt" `<n>` − 1 or `<n>`. When the restart comment for `<n>` exists, the run SHALL be a resume, even if the fresh preconditions also hold. Except in the finish case, a completion comment for `<n>` MUST stop the restart before any write as already restarted.

#### Scenario: Comment written, claim untouched
- **WHEN** a restart to attempt 2 stopped right after its comment, so "Attempt" is 1, the agent is assigned and "Run thread" is set, and the owner runs the same command
- **THEN** the run is a resume and writes no second comment

#### Scenario: Restart already complete
- **WHEN** a restart to attempt 2 completed, a later stop labelled the item `blocked`, and the owner writes `restart o/r#108 attempt 2`
- **THEN** nothing is written and the report says attempt 2 was already restarted and names `restart o/r#108 attempt 3`

### Requirement: Restart a task: finish
With a completion comment for `<n>`, `blocked` set, "Attempt" `<n>`, "Run thread" equal to the comment's `Thread:`, no agent stop comment newer than it and no unanswered question newer than the claim time, the restart SHALL only remove `blocked`.

#### Scenario: Wrong attempt does not finish another restart
- **WHEN** a restart to attempt 2 completed, a restart to attempt 3 stopped part-way with `blocked`, and the owner writes `restart o/r#108 attempt 2`
- **THEN** nothing is written and the report says the item is not restartable, with "Attempt" and "Run thread"

#### Scenario: Label removal failed
- **WHEN** a restart to attempt 2 wrote its completion comment but failed to remove `blocked`, and the owner runs the same command
- **THEN** only `blocked` is removed, and the new thread is not touched

### Requirement: Restart a task: write order
The restart SHALL write in this order, reading each write back; a failure MUST stop it with `blocked` kept:
1. add the label `blocked`;
2. once per `<n>`, the agent comment `Run restarted by the conductor.`, `Attempt: <n>`, `Previous thread: <id or none>`, `Reason: <dead, stuck, error or owner>`;
3. find the branch's worktree (`t3_worktree_list`, else `git worktree list`), stop the old thread (`t3_thread_interrupt`), release its watch on each open pull request of the branch (`unwatch_pull_request`, a failure being reported only) and archive it, then check the worktree is clean and, in `implement` and `care`, holds the branch's remote head;
4. remove the agent from the assignees.

#### Scenario: Earlier stop taken over
- **WHEN** the item carries `blocked` and a stop comment of the conductor, and a fresh restart completes
- **THEN** the stop comment stays on the issue and the label `blocked` is gone

#### Scenario: Old thread stopped first
- **WHEN** a fresh restart of `o/r#108` runs while its attempt-1 thread is running
- **THEN** that thread is interrupted and archived before its worktree is checked and before the agent is removed from the assignees

#### Scenario: Dirty old worktree
- **WHEN** the old thread's worktree has uncommitted changes
- **THEN** the old thread is already stopped and archived, the restart stops at step 3 with `blocked` kept, "Attempt" and the assignees unchanged, and the report names the worktree path and the same restart command

#### Scenario: Worktree behind the remote branch
- **WHEN** a restart in `implement` finds a clean worktree whose `HEAD` does not contain the branch's remote head
- **THEN** it stops at step 3 with `blocked` kept, and the report gives the `git pull --ff-only` command for that worktree and the same restart command

#### Scenario: Reason of the owner's command
- **WHEN** the owner writes `restart o/r#108 attempt 2`
- **THEN** the restart comment's fourth line is `Reason: owner`

### Requirement: Restart a task: claim reset
After the old thread is stopped, the restart SHALL, reading each write back, and a failure MUST stop it with `blocked` kept:
5. clear "Run thread";
6. set "Attempt" to `<n>`;
7. keep "Run phase", and set it to plan only when it is empty;
8. set Status "In progress";
9. assign the agent.

#### Scenario: Claim time is reset
- **WHEN** a restart completes
- **THEN** the issue's latest `assigned` event by the agent for the agent is later than every phase report of the old attempt

#### Scenario: Run phase kept
- **WHEN** a restart of an item in "Run phase" care completes
- **THEN** "Run phase" still reads care

### Requirement: Restart a task: thread launch
After the claim writes, the restart SHALL, reading each write back, and a failure MUST stop it with `blocked` kept:
10. keep the branch, or link one as the claim does when there is none;
11. launch the thread titled `<repo>#<issue> attempt <n>` on the model and with the instruction of the resume phase, in the worktree step 3 found, else as the claim does;
12. write the thread id to "Run thread";
13. the agent comment `Run restart complete.`, `Attempt: <n>`, `Thread: <id>`;
14. remove the label `blocked`.

A resume at `<n>` that reuses its replacement thread SHALL skip step 10 and launch nothing at step 11.

#### Scenario: Old worktree reused
- **WHEN** the old thread's worktree still has the claimed branch checked out
- **THEN** the new thread is launched with `workspaceStrategy` `existing_worktree` on that worktree's path

#### Scenario: Launch fails
- **WHEN** the thread launch of step 11 fails
- **THEN** the item keeps `blocked`, "Attempt" `<n>` and the restart comment, and the report names the error and the same restart command to resume

#### Scenario: Launched in implement
- **WHEN** a restart to attempt 2 of `o/r#108` in "Run phase" implement launches its thread
- **THEN** the thread runs on the implement model, its first message is the apply instruction with `Launch key: o/r#108 attempt 2`, `Head:` the remote head and the branch's one change folder, and no second change folder or pull request is opened

### Requirement: Restart a task: lock kept for a question
Step 14 MUST keep `blocked` when the agent's newest comment starting with `Question from the task thread.` is newer than the claim time and has no newer `Answer from the task thread.` comment, and the report SHALL say that the new thread waits for the owner, with the owner step to run the same command or remove `blocked` after answering.

#### Scenario: New thread asks before the restart ends
- **WHEN** a resumed restart reaches step 14 and the new thread has posted a question on the issue after the restart comment
- **THEN** `blocked` stays and the report says the new thread waits for the owner

### Requirement: Restart a task: stops
A launch-key search that fails, returns a full page or finds several threads MUST stop the restart with `blocked` kept and launch nothing. So MUST a worktree that is the project's main checkout, and a kept branch with no remote ref, in `plan` only when no worktree holds it, each with its owner step.

#### Scenario: Several threads with the new launch key
- **WHEN** a resume's search finds two live threads titled `o/r#108 attempt 2`
- **THEN** the restart stops with `blocked` kept and launches nothing

### Requirement: Restart a task: resume
A resume SHALL skip each write whose state already holds, MUST NOT write a second restart comment, and SHALL reuse a live thread titled exactly with the new launch key. It MUST take the old thread only from the comment's `Previous thread:` line and MUST NOT stop or archive a thread titled with the new launch key.

#### Scenario: Resume after the thread was recorded
- **WHEN** a restart to attempt 2 stopped after writing the new thread to "Run thread", and the owner runs the same command
- **THEN** the new thread is neither interrupted nor archived, and `blocked` is removed

#### Scenario: Resume after the launch, before Run thread
- **WHEN** a restart to attempt 2 stopped after launching the new thread but before writing "Run thread", and the new thread has sent its plan report
- **THEN** the resume does not unassign or assign the agent, writes the new thread to "Run thread", and the report stays newer than the claim time

#### Scenario: Resume while the new thread has uncommitted files
- **WHEN** a restart to attempt 2 stopped after the launch, the new thread has uncommitted files in the reused worktree, and the owner runs the same command
- **THEN** no clean check runs, the new thread is not interrupted, and `blocked` is removed

#### Scenario: Resume after a failed launch
- **WHEN** a restart to attempt 2 stopped at the launch, and the owner writes `restart o/r#108 attempt 2` again
- **THEN** no second comment is written, "Attempt" stays 2, one thread titled `o/r#108 attempt 2` is launched, and `blocked` is removed last

### Requirement: Restart a task: resume by attempt
A resume SHALL decide by "Attempt", never by the thread search, whether the claim was already reset: at `<n>` − 1 it runs steps 3, 4, 5 and 9 as a fresh restart; at `<n>` it checks the worktree only right before a launch at step 11, skips step 4, skips step 5 when there is a replacement thread, and runs step 9 only when the agent is not assigned.

#### Scenario: Search misses the recorded new thread
- **WHEN** "Attempt" is 2, "Run thread" names the attempt-2 thread, the launch-key search does not return it, and the owner runs the same command
- **THEN** "Run thread" is not cleared, the agent is not unassigned, and no second thread is launched

#### Scenario: Search finds the replacement
- **WHEN** "Attempt" is 2, "Run thread" does not name the attempt-2 thread, and the launch-key search finds one live thread titled `o/r#108 attempt 2`
- **THEN** "Run thread" is not cleared, the agent is not unassigned, and is assigned only when it was not, and the search-found thread is written to "Run thread"

### Requirement: Restart a task: old thread already gone
An old thread that is already archived or gone SHALL count as stopped at step 3, and the branch's worktree MUST still be looked up, through git when T3 does not give it. A "Run thread" whose title is not a launch key of this issue MUST NOT be stopped or archived.

#### Scenario: Old thread already archived
- **WHEN** a resume's old thread was archived by the earlier run
- **THEN** step 3 counts as done, and the worktree of the branch is still found and reused

#### Scenario: Old thread missing
- **WHEN** "Run thread" names a thread that T3 answers `thread_not_found` for, and its worktree still has the branch checked out
- **THEN** the worktree is found with `git worktree list` and reused

### Requirement: Drop reports from an earlier attempt
A collected, well-formed report for a task with a complete claim whose attempt is lower than the item's "Attempt" SHALL be answered `earlier-attempt`, whatever its sender and whether or not the item is labelled `blocked`. The answer MUST write nothing and send nothing, and it MUST NOT stop the task; the wake report lists it.

#### Scenario: Old thread reports after a restart
- **WHEN** R1 has "Attempt" 2 and a new "Run thread", and R1's attempt-1 thread sends `phase-done o/r#1 attempt=1 phase=plan seq=1 head=<sha>` after the restart
- **THEN** the report is answered `earlier-attempt`, R1 gets no `blocked` label and no comment, and nothing is sent

#### Scenario: Documented judge script
- **WHEN** the `judge.jq` of `run-github.md` runs on fixtures with "Attempt" 2
- **THEN** it prints `earlier-attempt` for an attempt-1 report from any sender and `stop wrong-attempt` for an attempt-3 report

#### Scenario: Earlier attempt while blocked
- **WHEN** R1 is labelled `blocked`, has "Attempt" 2, and an attempt-1 report is collected
- **THEN** the report is answered `earlier-attempt`, not kept for a later wake

### Requirement: Start instruction: attempt
The `<attempt>` of the start instruction's launch key, `Attempt:` line and report line SHALL be 1 for a claim and `<n>` for a restart to attempt `<n>`.

#### Scenario: Claim sends attempt 1
- **WHEN** a claim launches a thread for `o/r#15`
- **THEN** its start instruction holds `Launch key: o/r#15 attempt 1`, `Attempt: 1` and `attempt=1` in the report line

### Requirement: Start instruction: restarted attempt
For attempt 2 or more, the start instruction SHALL hold, before the paragraph that loads the task-run skill, the paragraph: "This is attempt <attempt>; the branch keeps the earlier attempts' work. When it already adds a folder under openspec/changes/, continue in that folder and never add a second one. When it already has an open pull request for this issue, that is the task's pull request: update it and open no other." For attempt 1 it MUST NOT hold it.

#### Scenario: Attempt paragraph only on restart
- **WHEN** one thread is launched by a claim and another by `restart o/r#108 attempt 2` for an item in "Run phase" plan
- **THEN** only the second start instruction holds the attempt paragraph

### Requirement: Attempt printed as a whole number
The item facts of Repair, the Switch facts, the Claim read-back, the Restart facts and the launch key SHALL print the board's "Attempt" as a whole number, even when GitHub returns it as `1.0`. An unset "Attempt" MUST print as before: empty in the facts, `null` in the Claim read-back, and 1 in the launch key.

#### Scenario: Claim read-back after write 3
- **WHEN** claim write 3 set "Attempt" to 1 and the read-back returns the field as `1.0`
- **THEN** the read-back prints `attempt=1`, and write 3 passes

#### Scenario: Launch key from the item facts
- **WHEN** an item's "Attempt" is returned as `1.0`
- **THEN** the facts print `attempt=1` and `launch-key=<repo>#<issue> attempt 1`, never `attempt 1.0`

#### Scenario: Apply message launch key
- **WHEN** an item's "Attempt" is returned as `1.0` and Switch sends the apply message
- **THEN** its `Launch key:` line ends `attempt 1`

#### Scenario: Restart read-back after write 6
- **WHEN** restart write 6 set "Attempt" to 2 and the read-back returns the field as `2.0`
- **THEN** the Claim read-back prints `attempt=2`, and write 6 passes

#### Scenario: Restart facts
- **WHEN** the restart reads an item whose "Attempt" is returned as `2.0`
- **THEN** the Restart facts print `attempt=2`

#### Scenario: Unset Attempt
- **WHEN** an item has no "Attempt"
- **THEN** the facts print `attempt=` and the launch key ends `attempt 1`

#### Scenario: Release write 3 clears Attempt
- **WHEN** Release write 3 cleared "Attempt"
- **THEN** the Claim read-back prints `attempt=null`, and write 3 passes

### Requirement: Care on a matching implement report
When a report has phase implement, "Run phase" is implement, the sender is "Run thread", the attempt is "Attempt", `seq` is 2 and `head` equals the remote head of the claimed branch (the linked branch, or the head branch of the issue's own closing pull request), the conductor SHALL write "Run phase" `care` and read it back, and answer `care`. It MUST NOT wait for the thread to be idle, switch its model or send it anything. A failed write or read-back SHALL be reported and the report judged again at the next wake.

#### Scenario: Matching care report
- **WHEN** R1 is in "Run phase" implement and its recorded thread sends `phase=implement seq=2` for the current attempt with the claimed branch's remote head
- **THEN** "Run phase" reads care, the wake's report lists R1 as `care`, and the thread receives no message and no model switch

### Requirement: Switch decision fence
`skills/project-conductor/references/run-github.md` SHALL hold one documented `jq` decision fence for Switch steps 2 and 3, run twice in the existing order. Without a remote head it prints `stop` with the Stop reason for a later phase or a `seq` mismatch, else `read-head`; the remote head SHALL NOT be read before that. After a successful head read, with the head and the remote head, it prints `stop` for a head mismatch, `wait` for a plan report, `care` for an implement report, else `report-only` "not handled in M1". The integration tests SHALL run that fence. The half-done check's fence (with its `<phase>` argument), the `phase-unknown.txt` check and the Care write fence SHALL also be documented fences that the tests run.

#### Scenario: Fence routes an implement report
- **WHEN** the fence runs with phase implement, "Run phase" implement, `seq` 2 and a head equal to the remote head
- **THEN** it prints `care`

#### Scenario: Wrong seq stops before the head read
- **WHEN** the fence runs without a remote head for phase implement, "Run phase" implement and `seq` 3
- **THEN** it prints the `seq` stop, and no head is read

### Requirement: Half-done switch found for an implement report
When "Run phase" is plan and the "Run thread"'s report for the current "Attempt" has phase implement, Switch's half-done check SHALL match the apply message by its `Launch key:` and `Phase: implement` lines, with any `Head:`; for a plan report it SHALL match both the `Launch key:` and `Head:` lines. On a match the conductor SHALL answer `finish-switch` and write "Run phase" implement and read it back; for an implement report only, it SHALL then judge the same report in the same wake against "Run phase" implement, a stop there recording "Resume in phase: implement". Every stop written later in the same wake for that item SHALL record the "Run phase" last read back for it in the wake, not the board read's value; when a "Run phase" write of the wake for the item (the `finish-switch` write of implement or the `care` write) or its read-back fails, the item SHALL get no continuation and no later stop in that wake, whatever the later report's route (foreign sender and later attempt included), each such report being answered `phase-unknown`. A plan report's `finish-switch` SHALL end there, as today.

#### Scenario: Finish-switch read-back fails
- **WHEN** the half-done check matches an implement report, the write of "Run phase" implement succeeds but its read-back fails, and a later report in the same wake would stop the same item
- **THEN** the report is not judged again in that wake, the later report is answered `phase-unknown` and no stop is written for the item; the next wake judges its reports again

#### Scenario: Care report after a lost implement write
- **WHEN** the apply instruction was sent for head A, the "Run phase" write failed, and the thread's care report names head B, the remote head
- **THEN** the wake answers `finish-switch`, writes "Run phase" implement, then answers the report `care` and writes "Run phase" care

#### Scenario: Start message alone
- **WHEN** "Run phase" is plan, an implement report arrives, and the thread holds only the start instruction for the launch key
- **THEN** the half-done check does not match

#### Scenario: Plan report keeps the head match
- **WHEN** "Run phase" is plan and the thread holds an apply message for another head than the plan report's
- **THEN** the half-done check does not match

#### Scenario: Care write fails
- **WHEN** a matching care report gets `care` and the "Run phase" write or its read-back fails
- **THEN** the wake reports the answer `care` with the failed write, writes nothing more for the item, and the next wake judges the report again

#### Scenario: Later report after a failed care write
- **WHEN** the `care` read-back of an item fails and a later report of that item from a foreign sender is judged in the same wake
- **THEN** it is answered `phase-unknown`, no stop comment is written, and the Wake report lists `phase-unknown` for it

### Requirement: Restart a task: replacement thread
The replacement thread is a live thread titled exactly with the new launch key. A resume at "Attempt" `<n>` SHALL look for it before any launch-only check: the thread "Run thread" names, else the launch-key search. When there is exactly one, the restart MUST reuse it, record it in "Run thread" and run no launch-only check. A search that fails, returns a full page or finds several threads MUST stop this resume with `blocked` on the issue and nothing else written.

The launch-only checks are: the model of the resume phase resolves, the conditions of "Restart a task: resume phase" hold, and in `implement` and `care` the remote head and the change folder are read. A fresh restart, a resume at `<n>` − 1 and a resume at `<n>` without a replacement thread may launch a thread and MUST run them before any write. A fresh restart and a resume at `<n>` − 1 search only at step 11, and reuse the one live thread found there. A finish launches nothing and MUST NOT run them.

#### Scenario: Replacement found by the search
- **WHEN** a resume at "Attempt" 2 has no live "Run thread", the launch-key search finds one live thread titled `o/r#108 attempt 2`, and the model of the resume phase does not resolve
- **THEN** the restart reuses that thread, writes it to "Run thread", resolves no model, reads no head or change folder, and removes `blocked` last

#### Scenario: No replacement
- **WHEN** a resume at "Attempt" 2 has no live "Run thread", the search finds no thread, and the model of the resume phase does not resolve
- **THEN** the restart stops with the model's owner step, writes nothing and launches nothing

#### Scenario: Search fails before the checks
- **WHEN** a resume at "Attempt" 2 has no live "Run thread" and the launch-key search fails
- **THEN** the issue has `blocked`, nothing else is written, and no thread is launched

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

### Requirement: Restart a task: resume change folder
In `implement` and `care` the branch's change folder SHALL be the one folder directly under `openspec/changes/` or `openspec/changes/archive/` that the tree of the remote head holds and the tree of its merge base with the default branch does not. None or several MUST stop the restart with Switch's reasons. The apply instruction's `Change folder:` line SHALL name that folder, and its first line the change's name, without `archive/` and the date prefix. The folder MUST be read before any write, and again after the old thread stopped. Neither read is made on a finish, or when a resume at `<n>` reuses its replacement thread.

#### Scenario: Archived change
- **WHEN** the branch adds only `openspec/changes/archive/2026-12-06-add-widget/`
- **THEN** the first line names `add-widget`, and the instruction holds `Change folder: openspec/changes/archive/2026-12-06-add-widget/`

#### Scenario: Several change folders
- **WHEN** the branch adds `openspec/changes/add-widget/` and `openspec/changes/fix-judge/`
- **THEN** the restart stops and names both

### Requirement: Stuck threads
After Advance and before Start, a wake SHALL judge each live thread of an item that Repair left `ok` or `recorded`, in "Run phase" plan or implement. A thread is stuck when it is not running, has no pending request and no background work, and its newest activity is older than 2 × `reconcileMinutes`. A thread whose newest turn ended `failed` is stuck at once, with the reason `error`, unless it runs again or has a pending request. Its newest activity is the newest of its last activity item and its newest run's times; the thread's own `updatedAt` MUST NOT be used. A stuck thread's item goes through "Automatic restart: gate".

An item labelled `blocked`, one in `care`, and one whose pull request body says that the owner ended the current attempt's care MUST NOT be judged stuck.

#### Scenario: Running thread
- **WHEN** the thread has an active run that started 5 hours ago
- **THEN** it is not restarted

#### Scenario: Waiting on a pending request
- **WHEN** an idle thread unchanged for 5 hours has a pending request
- **THEN** it is not restarted

#### Scenario: In care
- **WHEN** an item is in "Run phase" care with an open pull request and its thread is unchanged for 5 hours
- **THEN** it is not restarted

#### Scenario: Idle for less than the stuck time
- **WHEN** `reconcileMinutes` is 30 and an idle thread in implement last changed 59 minutes ago
- **THEN** it is not restarted

#### Scenario: Idle for longer than the stuck time
- **WHEN** `reconcileMinutes` is 30 and an idle thread in implement with no pending request last changed 61 minutes ago
- **THEN** its item is restarted with the reason `stuck`

#### Scenario: Newest turn failed
- **WHEN** the newest turn of a thread in plan ended `failed` a minute ago
- **THEN** its item is restarted with the reason `error`

#### Scenario: Owner took the pull request over
- **WHEN** an item in implement has an open pull request whose body holds `Care: attempt 1; ended by the owner.`, "Attempt" is 1 and its thread is idle for 5 hours
- **THEN** the item is not restarted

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

### Requirement: Automatic restart: gate
For a dead or stuck item, a wake SHALL decide in this order:
1. a wake-wide gap, or a repository without exactly one T3 project, a default branch or push: report the item with the owner step, and write nothing;
2. a fact changed since the board read, or a read that failed: unknown, write nothing;
3. the owner ended care of the current attempt: leave a stuck item alone, and stop a dead one;
4. "Automatic restart: once per attempt" forbids it: stop;
5. "Attempt" + 1 is above `maxAttempts`: stop, with "attempts used up: <Attempt> of <maxAttempts>";
6. "Attempt" empty, the agent not assigned, or another precondition of "Restart a task" that does not hold: stop with that reason;
7. the model of the resume phase does not resolve: report the item with the owner step, and write nothing;
8. otherwise restart it as a fresh restart to "Attempt" + 1.

For a stuck item the thread MUST be read and judged again right before the first write. A stop SHALL write the label `blocked` and the comment of Repair's stops, with `Step: Repair.` for a dead item and `Step: Restart.` for a stuck one, its reason starting with what was found. A failed restart MUST keep `blocked` and be reported with its completed writes and the owner's command that resumes it, and it stops that item, never the wake.

#### Scenario: Settings block gap
- **WHEN** a "Run thread" is missing and the settings block has an unknown key
- **THEN** the item is reported with the gap's owner step, and nothing is written for it

#### Scenario: Thread works again
- **WHEN** a thread judged stuck starts a turn before the restart's first write
- **THEN** nothing is written, and the thread is not interrupted

#### Scenario: Stuck with the attempts used up
- **WHEN** an item's thread is stuck, "Attempt" is 2 and `maxAttempts` is 2
- **THEN** the item gets `blocked` and a comment with `Step: Restart.` and "attempts used up: 2 of 2", and its thread is neither interrupted nor archived

#### Scenario: No change folder in implement
- **WHEN** a dead item in implement has a branch that adds no change folder
- **THEN** the item is stopped with that reason, and no thread is launched

### Requirement: Automatic restart: once per attempt
A wake SHALL NOT start an attempt `<n>` for which the agent's restart comment exists, and SHALL NOT resume an unfinished restart. When such an item is dead or stuck and not `blocked`, it MUST be stopped with a reason that names the command `restart <repo>#<issue> attempt <n>`. The same holds when the restart to the current "Attempt" has no completion comment.

#### Scenario: Two wakes in a row
- **WHEN** a wake restarted an item as attempt 2 and the next wake runs
- **THEN** the second wake finds the new thread live and restarts nothing

#### Scenario: Restart comment present
- **WHEN** "Attempt" is 1, "Run thread" is archived, the agent's restart comment for attempt 2 exists and `blocked` was removed by hand
- **THEN** no thread is launched, and the item is stopped with a reason that names `restart o/r#7 attempt 2`

### Requirement: Restart decision fences
`skills/project-conductor/references/run-github.md` SHALL hold documented fences for the decision on a set "Run thread", the stuck decision, the skip of items with open reports, the resume phase, the change folder, the gate and the slot count. The integration tests SHALL run those fences on fixtures.

#### Scenario: Fences run by the tests
- **WHEN** `pnpm run test:integration` runs
- **THEN** it extracts each of these fences from `run-github.md` and runs it on fixtures of dead, stuck, waiting, running and exhausted items

### Requirement: Parked items
Every wake that read the board whole SHALL find the parked items. An item is parked when its issue is open, not archived on the board and labelled `blocked`, and the agent account's newest comment on it that is a question, an answer, a conductor stop or a started restart is a question whose fourth line is `Parked: <reason>.`, with or without the final full stop. The listed reason SHALL be the same in both cases. A line with no reason after `Parked:` MUST NOT count. Comments by other accounts MUST NOT count. Labels that overflow the board read SHALL be read whole first.

#### Scenario: Plain question
- **WHEN** a `blocked` issue's newest question comment has no `Parked:` line, or has one only further down in its text
- **THEN** the item is not parked

#### Scenario: Answered, stopped or restarted since
- **WHEN** a `blocked` issue has a parked question followed by an answer, a conductor stop or a started restart
- **THEN** the item is not parked

#### Scenario: Comment by another account
- **WHEN** another account posts a comment with the text of a parked question
- **THEN** the item is not parked

#### Scenario: Labels overflow
- **WHEN** an open issue has more labels than the board read returned, and the agent account's newest question on it is parked and unanswered
- **THEN** its labels are read whole, and the item is parked only when `blocked` is among them

#### Scenario: No final full stop
- **WHEN** a `blocked` issue's newest question comment has `Parked: no iPhone is reachable` as its fourth line
- **THEN** the item is parked, and its reason is listed as for `Parked: no iPhone is reachable.`

#### Scenario: No reason
- **WHEN** the fourth line of the question is `Parked: .` or `Parked: `
- **THEN** the item is not parked

### Requirement: Parked message
The conductor SHALL send the owner one message in the conductor thread, listing every parked item with its issue, its reason and the phase it resumes in, when the Start step ran, no item is Ready by the Ready rule, at least one item is parked, and the set of parked question comments differs from the set reported last. A wake in which Start did not run, an item is Ready but did not start, or the labels or comments of an item could not be read whole MUST NOT send it.

#### Scenario: Nothing else can run
- **WHEN** two items are parked and no item is Ready
- **THEN** the wake sends one message that lists both

#### Scenario: Same set
- **WHEN** the next wake finds the same two parked questions and no Ready item
- **THEN** it sends no message

#### Scenario: Set changed
- **WHEN** a third item is parked and no item is Ready
- **THEN** the wake sends one new message that lists all three

#### Scenario: Parked again
- **WHEN** a reported item was answered and is parked again with a new question, and no item is Ready
- **THEN** the wake sends one new message

#### Scenario: No free slot
- **WHEN** an item is parked and a Ready item cannot start for lack of a slot
- **THEN** the wake sends no message

#### Scenario: Ready but skipped
- **WHEN** an item is parked and a Ready item is skipped as untrusted
- **THEN** the wake sends no message

#### Scenario: Comments unreadable
- **WHEN** the comments of one `blocked` issue cannot be read to the end
- **THEN** the wake sends no message and lists that issue as unreadable, not as parked

### Requirement: Parked message: set reported last
A wake report SHALL carry the line `Parked reported: <ids>.` directly under its heading: the ids of the question comments in the last parked message, in ascending order, or `none`. A wake that sends the message SHALL write the new set; another wake SHALL copy the line of the newest wake report in the conductor thread that holds one. Only a complete set or `none` MUST be written; without one the line is left out. Only the conductor's own wake reports MUST count.

#### Scenario: Line copied
- **WHEN** the last report says `Parked reported: 101 102.` and this wake sends no message
- **THEN** this wake's report says `Parked reported: 101 102.`

#### Scenario: Line in another message
- **WHEN** a message from another thread holds a line `Parked reported: 7.`
- **THEN** it does not count

#### Scenario: Long line
- **WHEN** the text the read returned ends before the newest report's line is complete, also inside the words `Parked reported:`
- **THEN** the rest of that message is read, and no older report's line is used

#### Scenario: No line found
- **WHEN** the newest 5 pages of 20 messages of the conductor thread hold no such line
- **THEN** the set reported last is `none`, and no more pages are read

#### Scenario: Step skipped
- **WHEN** the board could not be read, so the Parked step did not run
- **THEN** the report leaves the line out, and the next wake finds the older one

#### Scenario: Line cannot be read
- **WHEN** the conductor thread cannot be read
- **THEN** no message is sent, and the report leaves the line out, so the next wake finds the older one

### Requirement: Parked message: delivery
The message SHALL be sent with T3's `send_to_user` right before the wake report. When the tool is missing or refuses it, the message SHALL stand in the report's Parked list instead, and nowhere else. The step MUST NOT write on GitHub.

#### Scenario: Tool missing
- **WHEN** the message is due and the host has no `send_to_user`
- **THEN** the wake report's Parked list opens with the message's first line, and the line `Parked reported:` holds the new set

### Requirement: Wake report: parked items
The wake report SHALL hold a list of the parked items, each with its issue, its reason and the phase it resumes in, and say whether the parked message was sent, and if not, why. The phase an item resumes in SHALL be its "Run phase", `plan` when it is empty. When the board or an issue's comments could not be read, the list SHALL say so.

#### Scenario: Parked items listed in every wake
- **WHEN** a wake finds `o/r#7` parked with the reason "no watch is reachable" in "Run phase" `implement`, and its set was already reported
- **THEN** the Parked list holds `o/r#7`, the reason and `implement`, and says that the set was already reported

#### Scenario: Settings gap
- **WHEN** the settings block has a gap, so Start does not run, and one item is parked
- **THEN** the report still lists the parked item, and no message is sent

### Requirement: Parked fences
`skills/project-conductor/references/run-github.md` SHALL hold documented fences that read the parked items, read the set reported last and decide whether to send the message, and the integration tests SHALL run them on fixtures.

#### Scenario: Parked fences run by the tests
- **WHEN** `pnpm run test:integration` runs
- **THEN** it extracts these fences from `run-github.md` and runs them on boards with nothing else to run, the same set, a changed set and a Ready item without a slot

### Requirement: Refresh the review model of a planning run
After Stuck and before Start, a wake SHALL compare, for each item that Stuck left `ok` with "Run phase" plan, the review cell the run was told last with the board's review cell. The board's review cell is the settings block's `model.review` value as written, or `none` when the block has no such line. The cell the run was told last is the `Review model:` line of the newest message in the "Run thread" that the conductor sent, with the exact line `Launch key: <repo>#<issue> attempt <Attempt>`. When the two differ and the thread is working, the wake SHALL send the refresh message once and read it back. The wake MUST NOT resolve the cell, MUST write nothing on the board or the issue for a refresh, and MUST NOT run this step when Stuck did not run.

#### Scenario: Review model changed during planning
- **WHEN** the start instruction of `o/r#7 attempt 1` said `Review model: a/b#high`, the board now has `model.review: c/d#low`, and the thread has an active run in "Run phase" plan
- **THEN** the wake sends the thread one refresh message with `c/d#low`

#### Scenario: Next wake
- **WHEN** the next wake finds the refresh message with `c/d#low` in the thread and the board still has `c/d#low`
- **THEN** it sends nothing to the thread

#### Scenario: Changed back
- **WHEN** the thread was told `a/b#high` and then `c/d#low`, and the board has `a/b#high` again
- **THEN** the wake sends a refresh message with `a/b#high`

#### Scenario: Review model removed
- **WHEN** the thread was told `a/b#high` and the settings block no longer has a `model.review` line, or holds `model.review: none`
- **THEN** the wake sends a refresh message with `Review model: none` and no reviewer sentence

#### Scenario: Run in implement
- **WHEN** the board's review cell changes while the item is in "Run phase" implement or care
- **THEN** the wake sends no refresh message to its thread

#### Scenario: Blocked item
- **WHEN** the board's review cell changes while the planning item is labelled `blocked`
- **THEN** the wake sends no refresh message, and a later wake that finds the label gone and the thread working sends it

### Requirement: Refresh only a working thread
A refresh message SHALL be sent only to a thread that has an active run or background work, has no pending request, is not archived and is titled with the launch key. When the newest conductor message with the launch key is an apply instruction, or no conductor message with the launch key and a `Review model:` line is found, the wake MUST send nothing and report why. A failed read, send or read-back SHALL end the step for that item only, with the error in the report.

#### Scenario: Plan reported, thread idle
- **WHEN** the board's review cell changed and the planning thread is idle with no background work
- **THEN** no refresh message is sent, and the apply instruction carries the new cell

#### Scenario: Reviewer in the background
- **WHEN** the thread has no active run but waits for a background reviewer, and the board's review cell changed
- **THEN** the refresh message is sent

#### Scenario: Apply message already sent
- **WHEN** an earlier wake sent the apply instruction and "Run phase" is still plan
- **THEN** no refresh message is sent

### Requirement: Refresh message
The refresh message SHALL be sent with `t3_thread_send` in mode `auto` without a fresh context. Its first line SHALL say that the board's review model changed while the run is in planning and name `task-run`'s section Review refresh, and SHALL end, after one space, with `Use <cell> for review.` when the board has a review cell. Its body SHALL hold the lines `Launch key: <launch key>`, `Phase: plan` and `Review model: <cell, or none>`. It MUST NOT start with a command, and MUST NOT hold a `Head:` line, a `Phase: implement` line or the text `phase-done`.

#### Scenario: Message with a cell
- **WHEN** the board's review cell is `c/d#low` and the launch key is `o/r#7 attempt 1`
- **THEN** the first line ends with `Use c/d#low for review.`, and the body holds `Launch key: o/r#7 attempt 1`, `Phase: plan` and `Review model: c/d#low`

#### Scenario: Not taken for the apply message
- **WHEN** a thread holds a refresh message and then its plan report is judged
- **THEN** the half-done switch check does not match the refresh message

### Requirement: Refresh fence
`skills/project-conductor/references/run-github.md` SHALL hold a documented fence that decides a refresh from the saved thread read and settings, and the integration tests SHALL run it on fixtures.

#### Scenario: Refresh fence run by the tests
- **WHEN** `pnpm run test:integration` runs
- **THEN** it extracts the fence from `run-github.md` and runs it on threads with the same cell, a changed cell, a removed cell, an idle thread, an apply message and no instruction

### Requirement: Planning items are started as item runs
A Ready planning item (an open keyed issue with Phase Planning) SHALL be started like a task: the same Ready conditions, the same start guards (overflow, taken, trust), the same slot count and claim order, on the plan model, with the launch key `<repo>#<issue> attempt <n>`. Its thread is an item run: "Run phase" MUST stay `plan` for the whole run, the conductor MUST NOT switch it to the implement model, and it MUST receive the planning instruction in place of the start instruction, from Claim and from Restart. An outline MUST NOT be started. A plan item is an item run too, started by "Plan items are started as close runs".

#### Scenario: Ready filter on a mixed board
- **WHEN** the board holds a Ready, trusted, untaken keyed issue with Phase Planning, a Ready keyed issue with Phase Outline, a Ready, trusted, untaken plan item and a Ready planning item whose body was edited by an account that is neither the agent nor the owner
- **THEN** the Ready filter prints `start` for the first, `skip outline` for the second, `start` for the plan item and `skip untrusted` for the last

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
