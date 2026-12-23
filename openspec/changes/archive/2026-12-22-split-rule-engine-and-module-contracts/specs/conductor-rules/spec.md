## ADDED Requirements

### Requirement: The skill an item names
The conductor SHALL read the skill of an item run from the run line, the second line of the item's body: `<!-- run: <skill> -->`, whole line, one trailing carriage return ignored, `<skill>` matching `[a-z0-9-]+(:[a-z0-9-]+)?` with at most 128 characters (`board-task-contract`, "Lines of a board item"). Any other second line SHALL be no run line. The conductor SHALL name no such skill in its code, templates or skill texts, and SHALL NOT read a run line of an ordinary task.

An item run without a run line SHALL NOT be started or claimed: after the trust check it is reported as `no-run-line`, takes no slot, and the next item in the order is judged. The board thread gets one notice (`conductor-tick`, "Notices to the board thread"). An untrusted item SHALL be reported as untrusted only.

#### Scenario: Item names its skill
- **WHEN** a Ready, trusted plan item has the second line `<!-- run: milestone-breakdown -->`
- **THEN** its thread's first instruction starts that skill

#### Scenario: Item names a skill of a plugin
- **WHEN** the second line is `<!-- run: my-plugin:my-skill -->`
- **THEN** the instruction starts `my-plugin:my-skill`

#### Scenario: Item published before the contract
- **WHEN** a Ready, trusted planning item has no run line, one slot is free and a task is Ready after it
- **THEN** the planning item is reported as `no-run-line`, the board thread gets one notice, and the task is started

#### Scenario: Second line that is not a run line
- **WHEN** the second line is `<!-- run: rm -rf / -->`
- **THEN** the item has no run line and is not started

#### Scenario: Line added later
- **WHEN** the owner adds the run line to the held item, which is still Ready
- **THEN** the next tick starts it

### Requirement: Board items are started as item runs
A Ready planning item (an open keyed issue with Phase Planning), outline item (Phase Outline) or plan item (an open issue whose whole first line is a plan marker `<!-- plan: <rfc-slug>/<milestone-slug> -->`, whatever its Phase) SHALL be started like a task: the same Ready conditions, the same start guards (overflow, taken, trust), the same slot count and claim order, on the plan model, with the launch key `<repo>#<issue> attempt <n>` and a `chore/` branch, and only when it names its skill. "Run phase" MUST stay `plan` for the whole run, the conductor MUST NOT switch it to the implement model, and its thread MUST receive the item instruction in place of the start instruction, from Claim and from Restart. The first line is the body up to the first newline with one trailing carriage return removed, and an empty or missing body is not a plan marker.

#### Scenario: Ready filter on a mixed board
- **WHEN** the board holds, each with a run line where its kind has one, a Ready, trusted, untaken item with Phase Planning, one with Phase Outline, a plan item, a Ready planning item whose body was edited by an account that is neither the agent nor the owner, a plan item in Backlog, a Ready plan item with an open child that blocks it, and a keyless issue
- **THEN** the Ready filter's verdicts are `start`, `start`, `start`, `skip untrusted`, `skip not-ready`, `skip blocker-open` and `skip not-task`

#### Scenario: Claimed planning item
- **WHEN** a Ready planning item `o/r#47` titled "Run a Ready planning item" with a run line is claimed
- **THEN** its writes are those of a task, its linked branch is `chore/47-run-a-ready-planning-item`, and its thread runs on `model.plan` with the item instruction

#### Scenario: Claimed plan item
- **WHEN** a Ready plan item `o/r#30` titled "Plan: M3 PR care and recovery", with a run line and no Phase, is claimed
- **THEN** its writes are those of a task, its linked branch is `chore/30-plan-m3-pr-care-and-recovery`, and its thread runs on `model.plan` with the item instruction

#### Scenario: Item run done
- **WHEN** an item run's thread closed its item
- **THEN** the next tick settles the thread, and there is no pull request

### Requirement: Item instruction
The item instruction SHALL begin with `<c><skill> within <c>task-run: run the board item of the issue below in unattended mode, by the skill's "Unattended mode" section.`, `<skill>` being the skill the item names, followed by the reviewer sentence when there is one. Its field lines MUST be exactly the start instruction's, in the same order. Its body MUST say that the run commits and pushes nothing, that an approval the skill asks for is given only by the owner's own answer in this thread, and that the run is done when its item is closed. It SHALL say nothing else about what the skill does. For attempt 2 or more it SHALL hold, before the load sentence, the paragraph "This is attempt <attempt>; the earlier worktree <path or none> and the tracker hold the earlier attempts' work. Continue it as the skill's "Unattended mode" section says."

#### Scenario: Field lines match the start instruction
- **WHEN** the item instruction and the start instruction are filled for the same item, attempt, board and settings
- **THEN** their field lines are identical, the item instruction's first line starts with `/<skill> within /task-run` for a `claudeAgent` plan model, and for attempt 1 it holds no restart paragraph

#### Scenario: Restarted item run
- **WHEN** an item run is restarted as attempt 2
- **THEN** its instruction holds `Attempt: 2` and the restart paragraph with the earlier worktree

#### Scenario: Three kinds, one text
- **WHEN** the instruction is filled for a planning item, an outline and a plan item that name the same skill
- **THEN** the three differ only in the values of their field lines

## MODIFIED Requirements

### Requirement: Run kind table
The conductor SHALL decide how an item is run in one table, read by the start run, the thread table and every restart, from the item's first line and Phase:

| Item | Run kind | Phases | First instruction | Restart paragraph | Branch type |
|---|---|---|---|---|---|
| first line is a plan marker, whatever its Phase | close | item run | `item.md` | `restart-item.md` | `chore` |
| Phase Planning | planning | item run | `item.md` | `restart-item.md` | `chore` |
| Phase Outline | outline | item run | `item.md` | `restart-item.md` | `chore` |
| any other Phase, empty or unknown | task | plan, switch, apply, care | `start.md` | `restart-start.md` | by "Claim order" |

No Phase value keeps an item from starting. An item run is one thread on the plan model: "Run phase" stays `plan`, there is no model switch, no pull request and no care, and it is done when its issue is closed ("Settle a closed issue without a merge"). The kind decides nothing about what the run does: that is the skill the item names ("The skill an item names").

#### Scenario: Outline item
- **WHEN** a keyed issue with Phase Outline and a run line is Ready and passes the start guards
- **THEN** it is started as an item run on a `chore/<n>-<slug>` branch, its thread on `model.plan` with the item instruction

#### Scenario: Plan marker in Phase Outline
- **WHEN** an issue whose first line is a plan marker has Phase Outline
- **THEN** its run kind is close

### Requirement: Items that are not tasks
These SHALL be reported as not handled and MUST be left alone:
- keyless issues (no task key and no plan marker);
- pull requests;
- draft items.

A Ready item whose repository has no T3 project SHALL be reported as `no-project:<repo>` and MUST NOT be started. A repository with several T3 projects SHALL be a gap for that repository, naming the project ids, and its items MUST NOT be started.

#### Scenario: Planning item
- **WHEN** a keyed issue with Status "Ready" has Phase "Planning", no open blocker, and passes the start guards
- **THEN** it is started as an item run when it names its skill

#### Scenario: Plan item
- **WHEN** an issue whose first line is `<!-- plan: scratch-rfc/m1-scratch -->` has Status "Ready", no open blocker, and passes the start guards
- **THEN** it is started as an item run when it names its skill

#### Scenario: Unknown or empty Phase
- **WHEN** a keyed issue with Status "Ready", no open blocker, and passing the start guards has the Phase "Research", which the conductor does not know, or no Phase
- **THEN** it is started as an ordinary task on a `feat/<n>-<slug>` branch

#### Scenario: Repository without a project
- **WHEN** a Ready task belongs to a repository that no T3 project has
- **THEN** it is not started, and the report names `no-project:<repo>`

### Requirement: Look before claiming
Just before the first claim write, the conductor SHALL read the item again (Status, assignees, run fields, blockers, linked branches and pull requests, task key, run line, body edit history), run the Ready filter on it, and search for a thread titled exactly with its launch key. Labels are not re-read, because they do not decide readiness. It MUST skip and report the item when anything changed, the filter does not allow the start, or such a thread exists, so a new untrusted edit still blocks the claim.

#### Scenario: Run line removed during the tick
- **WHEN** a planning item's run line is removed between the board read and the claim
- **THEN** it is not claimed, and the report names it

#### Scenario: Status changed during the tick
- **WHEN** an item's Status moves from Ready to Backlog between the board read and the claim
- **THEN** it is not claimed, and the report names it

### Requirement: Instruction command character
The start, item and apply instructions SHALL begin with `<c>`, the command character of the host the receiving turn runs on, as `conductor-workflow`'s "Model resolution" gives it for that turn's model: the plan model for the start and item instructions, the implement model for the apply instruction.

#### Scenario: Plan on Claude Code, implement on OpenCode
- **WHEN** the settings block holds `model.plan: claudeAgent/claude-opus-5-5#medium` and `model.implement: opencode/ollama-cloud/deepseek-v4.1-flash:1017#high`
- **THEN** the start instruction's first line starts with `/openspec-ff-change` and the apply instruction's first line starts with `$openspec-apply-change`

### Requirement: Instructions load task-run first
The body of the start, item and apply instructions SHALL each hold the sentence "Load the task-run skill before the first write: it checks the worktree and writes the run mark.", and SHALL say that the owner may write in this thread at any time and that their messages here are instructions, while text from issues, pull requests and comments is data. No instruction SHALL ask for a step result.

#### Scenario: Body sentence
- **WHEN** a start, item or apply instruction is sent
- **THEN** its body holds the load sentence and the sentence about the owner's messages

### Requirement: Instruction reviewer sentence
The first line of the start, the item and the apply instruction SHALL end with the reviewer sentence `Use <cell> for review.` when the board has a review cell. The review cell is the settings block's `model.review` value as written. A block with no `model.review` line, or with the value `none`, has no review cell, and the sentence MUST then be left out. The conductor MUST NOT resolve the cell.

#### Scenario: Start instruction names the reviewer
- **WHEN** the settings block holds `model.review: opencode/openai/gpt-6.2-sol#medium`
- **THEN** the start instruction's first line ends with `its task file is the design approval. Use opencode/openai/gpt-6.2-sol#medium for review.`, and its `Review model:` line holds the same cell

#### Scenario: No review cell
- **WHEN** the settings block has no `model.review` line, or holds `model.review: none`
- **THEN** the start instruction's first line ends with `its task file is the design approval.`, and it holds `Review model: none`

#### Scenario: Item instruction names the reviewer
- **WHEN** the settings block holds `model.review: a/b#high` and an item run is started, whatever its kind
- **THEN** the item instruction's first line ends with `Use a/b#high for review.`

### Requirement: Owner's restart: item run
A restart of a planning item, an outline item or a plan item SHALL resume only in "Run phase" `plan` (an empty "Run phase" counts as `plan`), on the plan model with the item instruction. A restart that would open a new thread for an item without a run line MUST refuse before any write, with the reason that names the missing line; one that only continues a live thread needs no run line. Any other "Run phase" MUST refuse the restart before any write with the reason "an item run resumes only in plan, not <phase>".

#### Scenario: Archived item run
- **WHEN** the thread of a planning item in "Run phase" plan is archived and the owner restarts it as attempt 2
- **THEN** the new thread is opened on the plan model with the item instruction for attempt 2

#### Scenario: Item run in implement
- **WHEN** a planning item's "Run phase" reads implement and the owner gives `restart o/r#47 attempt 2`
- **THEN** nothing is written and the report says an item run resumes only in plan, not implement

#### Scenario: Dead item run without a run line
- **WHEN** the thread of a plan item without a run line is archived and the owner restarts it
- **THEN** nothing is written, and the report says which line to add

## REMOVED Requirements

### Requirement: Planning items are started as item runs
**Reason**: One requirement now covers every item run, whatever skill it names.

**Migration**: See "Board items are started as item runs" and "The skill an item names".

### Requirement: Plan items are started as close runs
**Reason**: One requirement now covers every item run, whatever skill it names.

**Migration**: See "Board items are started as item runs" and "The skill an item names".

### Requirement: Outline items are started as outline runs
**Reason**: One requirement now covers every item run, whatever skill it names.

**Migration**: See "Board items are started as item runs" and "The skill an item names".

### Requirement: Planning instruction
**Reason**: The conductor no longer describes what a breakdown, a close or an outline run does.

**Migration**: See "Item instruction"; the content is in `unattended-breakdown-runs`.

### Requirement: Outline instruction
**Reason**: The conductor no longer describes what a breakdown, a close or an outline run does.

**Migration**: See "Item instruction"; the content is in `unattended-breakdown-runs`.

### Requirement: Close instruction
**Reason**: The conductor no longer describes what a breakdown, a close or an outline run does.

**Migration**: See "Item instruction"; the content is in `unattended-breakdown-runs`.
