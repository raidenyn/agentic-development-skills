## ADDED Requirements

### Requirement: Instruction reviewer sentence
The start instruction's first line SHALL end, after one space, with the reviewer sentence `Use <cell> for review.` when the board has a review cell. The review cell is the settings block's `model.review` value as written. A block with no `model.review` line, or with the value `none`, has no review cell, and the sentence MUST then be left out. The wake MUST NOT resolve the cell.

#### Scenario: Start instruction names the reviewer
- **WHEN** the settings block holds `model.review: opencode/openai/gpt-6.2-sol#medium`
- **THEN** the start instruction's first line ends with `its task file is the design approval. Use opencode/openai/gpt-6.2-sol#medium for review.`, and its `Review model:` line holds the same cell

#### Scenario: No review cell
- **WHEN** the settings block has no `model.review` line, or holds `model.review: none`
- **THEN** the start instruction's first line ends with `its task file is the design approval.` with no reviewer sentence, and it holds `Review model: none`

## MODIFIED Requirements

### Requirement: Apply instruction: leading command
The apply instruction's first line SHALL be `<c>openspec-apply-change <change> within <c>task-run`, with `<change>` the name of the change folder found at the reported head, followed by `. Use <cell> for review.` when the board has a review cell as "Instruction reviewer sentence" defines it, and by nothing when it has none. Its `Launch key:` and `Head:` lines MUST keep the exact form that Switch looks up.

#### Scenario: Apply instruction's first line
- **WHEN** the change folder at the reported head is `openspec/changes/add-widget/`, the implement model's instance is `opencode`, and the settings block has no `model.review` line or it is `none`
- **THEN** the apply instruction's first line is `$openspec-apply-change add-widget within $task-run`, and Switch's half-done check still finds it by its `Launch key:` and `Head:` lines

#### Scenario: Apply instruction names the reviewer
- **WHEN** the change folder at the reported head is `openspec/changes/add-widget/`, the implement model's instance is `opencode`, and the settings block holds `model.review: opencode/openai/gpt-6.2-sol#medium`
- **THEN** the apply instruction's first line is `$openspec-apply-change add-widget within $task-run. Use opencode/openai/gpt-6.2-sol#medium for review.`, and Switch's half-done check still finds it by its `Launch key:` and `Head:` lines
