## ADDED Requirements

### Requirement: The skill of an item run
The conductor SHALL read the skill of an item run from the board's settings block: `skill.Planning` for a planning item, `skill.Outline` for an outline item and `skill.Close` for a plan item. A value MUST match `[a-z0-9-]+(:[a-z0-9-]+)?` with at most 128 characters. Each line is optional. The conductor SHALL name no such skill in its code, templates or skill texts, and SHALL read no skill from an issue's body.

Two item runs SHALL NOT be started or claimed:
- an issue whose whole first line is a plan marker and whose Phase is not Close: reported as `phase-not-close`;
- an item whose kind has no skill in the settings: reported as `no-skill`.

The first that holds is the reason. Such an item is judged after the trust check, takes no slot, and the next item in the order is judged. The board thread gets one notice (`conductor-tick`, "Notices to the board thread"). An untrusted item SHALL be reported as untrusted only.

#### Scenario: Settings name the skill
- **WHEN** a Ready, trusted item has Phase Close and the settings hold `skill.Close: milestone-breakdown`
- **THEN** its thread's first instruction starts that skill

#### Scenario: Skill of a plugin
- **WHEN** the settings hold `skill.Planning: my-plugin:my-skill`
- **THEN** the instruction of a planning item starts `my-plugin:my-skill`

#### Scenario: Phase without a skill
- **WHEN** a Ready, trusted planning item is on a board without `skill.Planning`, one slot is free and a task is Ready after it
- **THEN** the planning item is reported as `no-skill`, the board thread gets one notice, and the task is started

#### Scenario: Plan item of an earlier publish
- **WHEN** a Ready, trusted issue has a plan marker on its first line and no Phase
- **THEN** it is reported as `phase-not-close` and is never started, neither as a close run nor as a task

#### Scenario: Value that is no skill name
- **WHEN** the settings hold `skill.Outline: rm -rf /`
- **THEN** the settings block has a gap, and Start and every restart write nothing

#### Scenario: Run line in the body
- **WHEN** a planning item's second line is `<!-- run: other-skill -->` and the settings hold `skill.Planning: my-skill`
- **THEN** the instruction starts `my-skill`

#### Scenario: Line added later
- **WHEN** the owner adds the settings line for a held item, which is still Ready
- **THEN** the next tick starts it

## MODIFIED Requirements

### Requirement: Ready rule
An item SHALL be Ready when, and only when, all three of these hold:
- it is a task in the monitored project: an open, unarchived issue of any repository, on the conductor's board, whatever its Phase and whatever its body says;
- it has no blockers: no issue it is blocked by, by GitHub's "Blocked by" relation, is open;
- its Status is "Ready".

Readiness MUST NOT depend on any other fact. Every file and verdict of the tick MUST be keyed by `<repo>#<n>`.

#### Scenario: Issue written by hand
- **WHEN** an open issue with the body "Fix the typo in the README." has Status "Ready" and no blocker
- **THEN** it is Ready

#### Scenario: Closed blocker
- **WHEN** a task with Status "Ready" is blocked only by issues that are closed, whatever their close reason
- **THEN** it is Ready

#### Scenario: Open blocker
- **WHEN** a task with Status "Ready" is blocked by an open issue
- **THEN** it is not Ready, and the report names the blocker

#### Scenario: Same number in two repositories
- **WHEN** the board holds `A#5` Ready and `B#5` in Backlog
- **THEN** `A#5` is judged Ready and `B#5` is not, each by its own facts

#### Scenario: Plan item whose children are closed
- **WHEN** a plan item with Status "Ready" is blocked only by its children, all closed as completed
- **THEN** it is Ready

### Requirement: Run kind table
The conductor SHALL decide how an item is run in one table, read by the start run, the thread table and every restart, from the item's Phase:

| Item | Run kind | Phases | First instruction | Restart paragraph | Branch type |
|---|---|---|---|---|---|
| Phase Close | close | item run | `item.md` | `restart-item.md` | `chore` |
| Phase Planning | planning | item run | `item.md` | `restart-item.md` | `chore` |
| Phase Outline | outline | item run | `item.md` | `restart-item.md` | `chore` |
| any other Phase, empty or unknown | task | plan, switch, apply, care | `start.md` | `restart-start.md` | by "Claim order" |

The option names are compared exactly. An issue whose whole first line is a plan marker `<!-- plan: <rfc-slug>/<milestone-slug> -->` SHALL also be of kind close, whatever its Phase (the first line is the body up to the first newline with one trailing carriage return removed), so that a plan item already running when its board had no option "Close" stays an item run; "The skill of an item run" says when such an item is held. No other text of the body SHALL decide the kind, and no other Phase value keeps an item from starting. An item run is one thread on the plan model: "Run phase" stays `plan`, there is no model switch, no pull request and no care, and it is done when its issue is closed ("Settle a closed issue without a merge"). The kind decides nothing about what the run does: that is the skill the settings name for its Phase ("The skill of an item run").

#### Scenario: Outline item
- **WHEN** an issue with Phase Outline is Ready, the settings name its skill, and it passes the start guards
- **THEN** it is started as an item run on a `chore/<n>-<slug>` branch, its thread on `model.plan` with the item instruction

#### Scenario: Phase Close without a marker
- **WHEN** an issue written by hand has Phase Close
- **THEN** its run kind is close

#### Scenario: Running plan item without the Phase
- **WHEN** a plan item with a plan marker and no Phase has a live thread when the new version is installed
- **THEN** its run kind is close: it is not switched to the implement model and gets no pull request upkeep

#### Scenario: Plan marker in Phase Outline
- **WHEN** an issue whose first line is a plan marker has Phase Outline
- **THEN** its run kind is close

### Requirement: Items that are not tasks
These SHALL be reported as not handled and MUST be left alone:
- pull requests;
- draft items.

A Ready item whose repository has no T3 project SHALL be reported as `no-project:<repo>` and MUST NOT be started. A repository with several T3 projects SHALL be a gap for that repository, naming the project ids, and its items MUST NOT be started.

#### Scenario: Planning item
- **WHEN** an issue with Status "Ready" has Phase "Planning", no open blocker, and passes the start guards
- **THEN** it is started as an item run when the settings name the skill of its Phase

#### Scenario: Plan item
- **WHEN** an issue with Phase "Close" has Status "Ready", no open blocker, and passes the start guards
- **THEN** it is started as an item run when the settings name the skill of its Phase

#### Scenario: Unknown or empty Phase
- **WHEN** an issue with Status "Ready", no open blocker, and passing the start guards has the Phase "Research", which the conductor does not know, or no Phase
- **THEN** it is started as an ordinary task on a `feat/<n>-<slug>` branch

#### Scenario: Repository without a project
- **WHEN** a Ready task belongs to a repository that no T3 project has
- **THEN** it is not started, and the report names `no-project:<repo>`

### Requirement: Trusted issues only
As a start guard, not part of Ready, the conductor SHALL start a Ready issue only when its author and every editor of its body are the agent account or the owner of that issue's repository. The issue MUST NOT be started, and MUST be reported as untrusted, when the edit history:
- cannot be read completely;
- has more pages;
- holds a deleted edit;
- holds an editor that cannot be identified.

#### Scenario: Body edited by a second account
- **WHEN** a Ready issue's body was edited by an account that is neither the agent nor the repository owner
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
- **WHEN** a Ready issue already has a linked branch
- **THEN** it is not started, and the report names the branch

### Requirement: Look before claiming
Just before the first claim write, the conductor SHALL read the item again (Status, assignees, run fields, blockers, linked branches and pull requests, Phase, body edit history) and the board's settings, run the Ready filter on it, and search for a thread titled exactly with its launch key. Labels are not re-read, because they do not decide readiness. It MUST skip and report the item when anything changed, the filter does not allow the start, or such a thread exists, so a new untrusted edit still blocks the claim.

#### Scenario: Run line removed during the tick
- **WHEN** the owner removes an old run line from a planning item's body before the look
- **THEN** that alone does not keep the item from being claimed

#### Scenario: Skill removed during the tick
- **WHEN** the settings line `skill.Planning` is removed between the board read and the claim of a planning item
- **THEN** the item is not claimed, and the report names it

#### Scenario: Status changed during the tick
- **WHEN** an item's Status moves from Ready to Backlog between the board read and the claim
- **THEN** it is not claimed, and the report names it

### Requirement: Claim order
The conductor SHALL write the claim in this order, reading each write back:
1. assign the agent account;
2. set "Attempt" to 1;
3. set Status "In progress";
4. set "Run phase" to plan;
5. create and link the branch `<type>/<n>-<slug>` with `gh issue develop`. `<type>` is `chore` for an item run ("Run kind table"), and otherwise `refactor` for Refactor, `fix` for Hardening, `chore` for Spike, and `feat` for every other Phase: Feature, Foundation, Migration, an empty Phase and a value the conductor does not know.

The thread launch, the instruction it gets and the write of "Run thread" come after these as `conductor-workflow`'s "Claim writes" says. A failed step MUST stop that item's claim and be reported; completed writes stay, and Repair decides about them. "Attempt" comes before Status, so that an item the conductor put "In progress" always shows it ("Half-made claims").

#### Scenario: Claimed issue on the board
- **WHEN** a Ready issue that passes both guards is claimed
- **THEN** it shows the agent as assignee, Status "In progress", "Run phase" plan, "Attempt" 1, the thread id and a linked branch. The thread's title is the launch key, and its project is the repository's T3 project

#### Scenario: Branch types
- **WHEN** the branch rule runs on items with Phase Planning, Spike and Feature, on an item with Phase Close, on an item with an empty body and Phase Feature, on an item with the unknown Phase "Research", and on an item with Phase Outline
- **THEN** it gives `chore/<n>-<slug>`, `chore/<n>-<slug>`, `feat/<n>-<slug>`, `chore/<n>-<slug>`, `feat/<n>-<slug>`, `feat/<n>-<slug>` and `chore/<n>-<slug>`

### Requirement: Half-made claims
Repair SHALL run first in every tick that finds the board naming this server, even when the settings block has a gap. It covers each open board issue that:
- is assigned to the agent;
- has an empty "Run thread", or one that names a missing or archived thread or a hidden workflow thread of an earlier version while Status is "In progress".

For the second kind only "Half-made claims: thread found" applies: it completes a restart that opened its thread and ended before it recorded it. Such an item MUST NOT be released.

An item shows a claim when "Attempt" or "Run phase" holds a value. An item with an empty "Run thread" that shows none is not a claim to repair, and no thread SHALL be searched for it:
- with Status "Ready", no linked branch and no closing pull request that is not cross-repository, the agent SHALL be removed from its assignees and nothing else written. A list of closing pull requests that is not complete counts as having one;
- otherwise it is only reported, with no write and no notice: people may work on an issue that is assigned to the agent's account.

Any other issue with a "Run thread" is judged by `conductor-tick`'s "Thread table" and MUST NOT be repaired.

#### Scenario: Claimed plan item
- **WHEN** an open plan item with "Attempt" 1 is assigned to the agent with an empty "Run thread"
- **THEN** Repair judges it like a task

#### Scenario: Issue a person works on
- **WHEN** an issue is "In progress", assigned to the agent's account and has a linked branch, and "Attempt", "Run phase" and "Run thread" are empty
- **THEN** the report names it, and its branch, Status and assignee stay

#### Scenario: Run died after its first write
- **WHEN** a start run assigned the agent and stopped before it wrote "Attempt"
- **THEN** the next tick removes the agent from the Ready issue, and it can start again

#### Scenario: Labelled issue
- **WHEN** a half-made claim carries the label `blocked`
- **THEN** Repair judges it like any other

### Requirement: Half-made claims: no thread
These hold for an item that shows a claim ("Half-made claims").
- **No match and no work:** the claim MUST be released, by "Release order", only when there is no claimed branch, or the claimed branch has no commits beyond its base, no pull request, and does not exist locally in the repository's T3 project.
- **No match, no work and a local branch:** a start opens a thread only when the branch is not there locally, so a thread was opened and may be live under a title the owner changed. Nothing MUST be released. It is one notice that names the branch and its worktree and says what to do: write the thread's id to "Run thread" or give it back its title, or, when there is no such thread, remove the worktree and the local branch.
- **No match and work:** a branch with commits or a pull request, or with no linked branch a closing pull request that is not cross-repository, MUST NOT be released. While Status is "In progress" it is one notice, "work without a thread", with the restart command for the next attempt.
- **No T3 project, or several, for the issue's repository:** the item MUST be reported only. It MUST NOT be searched without a project or released.

A failed write MUST stop that item, not the tick. Repair SHALL write no label and no comment.

#### Scenario: Issue assigned by hand with no thread
- **WHEN** an issue "In progress" without "Attempt" and "Run phase" is assigned to the agent by hand, with an empty "Run thread" and no branch
- **THEN** it is no claim: Repair reports it and writes nothing

#### Scenario: Claim without a thread and a branch
- **WHEN** an issue with "Attempt" 1 is assigned to the agent with an empty "Run thread", no thread has its launch key, and it has no branch
- **THEN** the tick releases the claim and opens no thread for it in Repair

#### Scenario: Thread renamed before it was recorded
- **WHEN** a start opened the thread and ended before "Run thread" was written, the owner renamed the thread, and nothing is pushed yet
- **THEN** the branch and the claim stay, and one notice names the worktree

#### Scenario: Repository without a T3 project
- **WHEN** a claimed issue's repository has no T3 project
- **THEN** Repair reports it and makes no write

#### Scenario: Branch with commits and no thread
- **WHEN** "Run thread" is empty, no thread has the launch key, the linked branch has commits and "Attempt" is 1
- **THEN** nothing is written on the issue, and one notice holds the restart command for attempt 2

### Requirement: Owner's restart: item run
A restart of a planning item, an outline item or a plan item SHALL resume only in "Run phase" `plan` (an empty "Run phase" counts as `plan`), on the plan model with the item instruction. A restart that would open a new thread for an item whose kind has no skill in the settings MUST refuse before any write, with the reason that names the missing settings line; one that only continues a live thread needs none. A plan item with a plan marker and another Phase than Close is restarted with the skill of `skill.Close`. Any other "Run phase" MUST refuse the restart before any write with the reason "an item run resumes only in plan, not <phase>".

#### Scenario: Archived item run
- **WHEN** the thread of a planning item in "Run phase" plan is archived and the owner restarts it as attempt 2
- **THEN** the new thread is opened on the plan model with the item instruction for attempt 2

#### Scenario: Item run in implement
- **WHEN** a planning item's "Run phase" reads implement and the owner gives `restart o/r#47 attempt 2`
- **THEN** nothing is written and the report says an item run resumes only in plan, not implement

#### Scenario: Dead item run without a run line
- **WHEN** the thread of a plan item without a run line is archived, the settings hold `skill.Close`, and the owner restarts it
- **THEN** the new thread's instruction starts that skill

#### Scenario: Dead item run without a skill
- **WHEN** the thread of a plan item is archived, the settings have no `skill.Close`, and the owner restarts it
- **THEN** nothing is written, and the report says which settings line to add

### Requirement: Release order
A release SHALL write in this order, reading each write back:
1. delete the empty claimed branch;
2. set Status to "Ready" when it is "In progress" or "In review";
3. clear "Run phase";
4. clear "Run thread";
5. clear "Attempt";
6. remove the agent from the assignees.

#### Scenario: Run dies during a release
- **WHEN** a tick stops after any write but the last of the release of an item "In progress"
- **THEN** the issue is still assigned to the agent and either still shows its claim or is "Ready", and the next tick's Repair finishes the release

#### Scenario: Release of an item the owner moved
- **WHEN** the owner moved the item to Backlog and the release stops after clearing "Attempt"
- **THEN** the report names the item, and Repair removes the agent once the owner sets it "Ready"

### Requirement: Settings and board preflight: invalid settings block
The block is defined in `conductor-workflow`'s "Board registration" and `board-onboarding`'s "Settings block in the board readme". The block is invalid when any of these holds:
- a key is unknown;
- a key is repeated;
- a number is not a positive integer;
- `reconcileMinutes` is outside 1 to 1440;
- `boardThread` is present and is not one token without spaces;
- a `skill.` line is empty or is not a skill name ("The skill of an item run");
- `conductor` is missing;
- the fenced block is missing;
- the marker appears twice.

The parser MUST still yield `conductor` when that key appears exactly once in a block with other gaps, so that the check that the board names this server, Repair and Settle can run.

#### Scenario: Conductor key in a block with gaps
- **WHEN** a block holds `conductor` exactly once and repeats another key
- **THEN** the parser still yields `conductor`

### Requirement: Board items are started as item runs
A Ready planning item (an open issue with Phase Planning), outline item (Phase Outline) or plan item (Phase Close) SHALL be started like a task: the same Ready conditions, the same start guards (overflow, taken, trust), the same slot count and claim order, on the plan model, with the launch key `<repo>#<issue> attempt <n>` and a `chore/` branch, and only when the settings name the skill of its Phase. "Run phase" MUST stay `plan` for the whole run, the conductor MUST NOT switch it to the implement model, and its thread MUST receive the item instruction in place of the start instruction, from Claim and from Restart.

#### Scenario: Ready filter on a mixed board
- **WHEN** the settings name the three skills and the board holds a Ready, trusted, untaken item with Phase Planning, one with Phase Outline, a plan item, a Ready planning item whose body was edited by an account that is neither the agent nor the owner, a plan item in Backlog, a Ready plan item with an open child that blocks it, and a Ready issue without any marker or Phase
- **THEN** the Ready filter's verdicts are `start`, `start`, `start`, `skip untrusted`, `skip not-ready`, `skip blocker-open` and `start`

#### Scenario: Claimed planning item
- **WHEN** a Ready planning item `o/r#47` titled "Run a Ready planning item" is claimed
- **THEN** its writes are those of a task, its linked branch is `chore/47-run-a-ready-planning-item`, and its thread runs on `model.plan` with the item instruction

#### Scenario: Claimed plan item
- **WHEN** a Ready plan item `o/r#30` titled "Plan: M3 PR care and recovery", with Phase Close, is claimed
- **THEN** its writes are those of a task, its linked branch is `chore/30-plan-m3-pr-care-and-recovery`, and its thread runs on `model.plan` with the item instruction

#### Scenario: Item run done
- **WHEN** an item run's thread closed its item
- **THEN** the next tick settles the thread, and there is no pull request

### Requirement: Item instruction
The item instruction SHALL begin with `<c><skill> within <c>task-run: run the board item of the issue below in unattended mode, by the skill's "Unattended mode" section.`, `<skill>` being the skill the settings name for the item's Phase, followed by the reviewer sentence when there is one. Its field lines MUST be exactly the start instruction's, in the same order. Its body MUST say that the run commits and pushes nothing, that an approval the skill asks for is given only by the owner's own answer in this thread, and that the run is done when its item is closed. It SHALL say nothing else about what the skill does. For attempt 2 or more it SHALL hold, before the load sentence, the paragraph "This is attempt <attempt>; the earlier worktree <path or none> and the tracker hold the earlier attempts' work. Continue it as the skill's "Unattended mode" section says."

#### Scenario: Field lines match the start instruction
- **WHEN** the item instruction and the start instruction are filled for the same item, attempt, board and settings
- **THEN** their field lines are identical, the item instruction's first line starts with `/<skill> within /task-run` for a `claudeAgent` plan model, and for attempt 1 it holds no restart paragraph

#### Scenario: Restarted item run
- **WHEN** an item run is restarted as attempt 2
- **THEN** its instruction holds `Attempt: 2` and the restart paragraph with the earlier worktree

#### Scenario: Three kinds, one text
- **WHEN** the instruction is filled for a planning item, an outline and a plan item whose settings lines name the same skill
- **THEN** the three differ only in the values of their field lines

## REMOVED Requirements

### Requirement: The skill an item names

**Reason**: the skill depends on the Phase, not on the item, so the board settings name it (ADDED "The skill of an item run").

**Migration**: onboarding writes `skill.Planning`, `skill.Outline` and `skill.Close` into the settings block; the `<!-- run: … -->` lines of open items can stay and are not read.
