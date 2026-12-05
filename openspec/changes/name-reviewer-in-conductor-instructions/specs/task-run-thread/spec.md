## ADDED Requirements

### Requirement: Reviewer sentence is the owner's instruction
When the start or apply instruction's first line ends with `Use <cell> for review.`, the thread SHALL take that sentence as the owner's reviewer instruction of the Review rule (`openspec/schemas/superspec/rules/review.md`, step 1), limited to the reviews of the phase it starts: `planning reviews` for the start instruction, `apply reviews` and the `head review` for the apply instruction. The `Review model:` field MUST still be written to the run mark's `reviewModel`.

#### Scenario: Apply instruction names the reviewer
- **WHEN** the apply instruction's first line is `$openspec-apply-change add-widget within $task-run. Use opencode/openai/gpt-6.2-sol#medium for review.`
- **THEN** the thread's apply reviews and head review run on `opencode/openai/gpt-6.2-sol#medium`, listed as `Reviewer: opencode/openai/gpt-6.2-sol#medium for apply reviews, head review (owner instruction: "Use opencode/openai/gpt-6.2-sol#medium for review.")`, and the run mark's `reviewModel` holds the same cell

#### Scenario: Start instruction names the reviewer
- **WHEN** the start instruction's first line ends with `Use opencode/openai/gpt-6.2-sol#medium for review.`
- **THEN** the planning reviews run on that cell, listed as `Reviewer: opencode/openai/gpt-6.2-sol#medium for planning reviews (owner instruction: "Use opencode/openai/gpt-6.2-sol#medium for review.")`, so the line does not cover the apply reviews of a later session

### Requirement: Owner's words win over the reviewer sentence
A reviewer instruction the owner writes in the thread SHALL win over the conductor's reviewer sentence for the reviews it covers, whether written after the sentence or earlier and listed as a `Reviewer:` line that quotes no conductor sentence; the sentence is then listed only for the reviews no owner line covers. An instruction without the sentence MUST add no reviewer instruction; the Review rule's step 1 still applies to what the owner writes in the thread.

#### Scenario: The owner names a reviewer in the thread
- **WHEN** the apply instruction's first line ends with `Use opencode/openai/gpt-6.2-sol#medium for review.` and the owner later writes "Use Fable for review" in the thread
- **THEN** the reviews from then on run on Fable, listed as the owner's instruction

#### Scenario: The owner named a reviewer during planning
- **WHEN** "Decided without you" lists `Reviewer: fable for all reviews (owner instruction: "Use Fable for review")` and the apply instruction's first line ends with `Use opencode/openai/gpt-6.2-sol#medium for review.`
- **THEN** the apply reviews and head review run on Fable, and no `Reviewer:` line is added for the conductor's sentence

#### Scenario: No reviewer sentence
- **WHEN** the instruction's first line has no reviewer sentence and its `Review model:` is `none`
- **THEN** the thread lists no reviewer instruction for the phase, its reviews run on the session's own model unless the owner names a reviewer in the thread, and the run mark's `reviewModel` is null

### Requirement: A newer conductor sentence replaces an older one
A conductor reviewer sentence for a phase SHALL replace an earlier conductor sentence listed for the same phase. A `Reviewer:` line that quotes a conductor sentence MUST NOT be taken as the owner's own words.

#### Scenario: Apply instruction sent again with another cell
- **WHEN** "Decided without you" lists `Reviewer: a/b#high for apply reviews, head review (owner instruction: "Use a/b#high for review.")` and a newer apply instruction ends with `Use c/d#low for review.`
- **THEN** the apply reviews and head review run on `c/d#low`, listed with the newer sentence
