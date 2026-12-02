## MODIFIED Requirements

### Requirement: Start instruction
The start instruction SHALL name:
- the skill `task-run`;
- the issue URL, the launch key, the attempt and the branch;
- the board URL, on a line `Board:`;
- the conductor thread id;
- right after the `Conductor thread:` line, `Review model: <cell>` with the settings block's `model.review` cell as written, or `none` when the block has no such line, and `Review rounds: <n>` with the settings' `reviewRounds`;
- the exact phase report line to send, with `head` left for the thread to fill, followed by the new wake sentence.

The wake MUST NOT resolve the review model.

#### Scenario: Thread receives the start instruction
- **WHEN** a thread is launched by a claim
- **THEN** its first message names `task-run`, the issue, the launch key, the branch, the board, the conductor thread id, the review model, the review rounds and the report line

#### Scenario: Review lines as written
- **WHEN** the settings block holds `model.review: opencode/openai/gpt-6.2-sol#medium` and no `reviewRounds` line
- **THEN** the start instruction holds `Review model: opencode/openai/gpt-6.2-sol#medium` and `Review rounds: 5` after `Conductor thread:`

### Requirement: Apply instruction
The apply instruction SHALL name:
- the skill `task-run` and the phase implement;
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
