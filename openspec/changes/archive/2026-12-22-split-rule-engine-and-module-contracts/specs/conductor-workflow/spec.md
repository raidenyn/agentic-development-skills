## MODIFIED Requirements

### Requirement: Look before claiming
Before its first write, the run SHALL re-read the issue, its board item with the Status value's `updatedAt`, and the readme. It SHALL write nothing unless every check of conductor-rules' "Look before claiming" passes, the issue's repository has exactly one T3 project, a default branch and the agent's push permission, and also:
- the item is not archived;
- Status is Ready with the key's ready stamp;
- the project folder's `origin` names `github.com/<repo>`;
- the plan and implement models resolve;
- the claimed branch exists neither locally nor in a worktree of the project ("Open a task thread");
- no thread of the project is titled exactly with the launch key;
- an item run names its skill (conductor-rules, "The skill an item names").

The `origin` comparison SHALL ignore case. A failed read or search SHALL count as not passing.

On success, the run SHALL use these claim facts for its writes:
- the item and issue ids;
- the canonical repository name;
- the agent and the default branch;
- the branch name;
- the issue revision;
- every claim field's value before the claim;
- the kind of item run by conductor-rules' "Run kind table", `planning` for Phase Planning, `outline` for Phase Outline and `close` for a plan item; none for an ordinary task, and facts without a kind are an ordinary task's;
- for an item run, the skill the item names, which the first instruction starts.

#### Scenario: Untrusted edit
- **WHEN** the issue body was edited by an account that is neither the agent nor the repository's owner
- **THEN** the run makes no write and ends stopped, naming the editor

#### Scenario: Thread with the launch key exists
- **WHEN** the project already has a thread titled `o/r#7 attempt 1`
- **THEN** the run makes no write and ends stopped as taken

#### Scenario: Planning item
- **WHEN** the Ready item has Phase Planning and a run line, and every other check passes
- **THEN** the run claims it like a task, on a `chore/` branch, and its facts hold the kind `planning` and the skill of the run line

#### Scenario: Outline
- **WHEN** the Ready item has Phase Outline and a run line, and every other check passes
- **THEN** the run claims it like a task, on a `chore/` branch, and its facts hold the kind `outline` and the skill of the run line

#### Scenario: Switch model missing
- **WHEN** the settings block has no `model.switch` and every other check passes
- **THEN** the run claims the item

#### Scenario: Implement model missing
- **WHEN** the settings block has no `model.implement`
- **THEN** the run makes no write and ends stopped with the gap, before any thread is opened

#### Scenario: Item without a run line
- **WHEN** the Ready item has Phase Planning and its body has no run line
- **THEN** the run makes no write and ends stopped, naming the missing line

### Requirement: Message templates render in one pass
The message templates SHALL be files in the `project-conductor` skill's `templates/`: the three instructions (start, item, apply) with their restart paragraphs, as conductor-rules' "Run kind table" pairs them; the "continue" message; the message of a failed plan check; the briefs of the helper and smoke turns; the restart comment; and `board-notice.md`, which covers every notice reason. Rendering SHALL fill every `{{name}}` the template names, or fail when one has no value. It SHALL replace all placeholders in one pass, so text from GitHub or a person is put in once and never scanned for placeholders.

The "continue" and plan-check messages SHALL say in their first line that they come from the conductor, and the apply instruction, whose first line is its command, directly below that line; each SHALL say there that it answers no question. The "continue" message SHALL name the launch key and what the thread should look at, and SHALL say to change nothing when the owner told the thread to stop or took the task over.

#### Scenario: Missing value
- **WHEN** a template names `{{head}}` and no value is given
- **THEN** rendering fails naming `head`

#### Scenario: Text with a placeholder
- **WHEN** a check's name or an issue title holds `{{boardThread}}`
- **THEN** the message holds that text unchanged

#### Scenario: Continue message
- **WHEN** the tick continues a thread for a failed required check
- **THEN** the message names the check and says to change nothing when the owner told the thread to stop
