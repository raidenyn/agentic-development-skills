## ADDED Requirements

### Requirement: Instruction command character
The start and apply instructions SHALL begin with `<c>`, the command character of the host the receiving turn runs on. `<c>` MUST be taken from the provider instance of the model that turn runs on: the plan model's instance for the start instruction, the implement model's instance for the apply instruction. `claudeAgent` SHALL map to `/` and `opencode` to `$`; any other instance SHALL map to `/`, and the wake report MUST name that instance and the `/` it used.

#### Scenario: Plan on Claude Code, implement on OpenCode
- **WHEN** the settings block holds `model.plan: claudeAgent/claude-opus-5-5#medium` and `model.implement: opencode/ollama-cloud/deepseek-v4.1-flash:1017#high`
- **THEN** the start instruction's first line starts with `/openspec-ff-change` and the apply instruction's first line starts with `$openspec-apply-change`

#### Scenario: Unknown provider instance
- **WHEN** the plan model's instance is `antigravity`
- **THEN** the start instruction's first line starts with `/openspec-ff-change`, and the wake report names `antigravity` and the `/`

### Requirement: Instructions load task-run first
The body of the start and of the apply instruction SHALL each hold the sentence "Load the task-run skill before the first write: it checks the worktree and writes the run mark." The apply instruction's body MUST say to implement the change folder with the skill on its first line through to its pull request.

#### Scenario: Body sentence
- **WHEN** a start or apply instruction is sent
- **THEN** its body holds "Load the task-run skill before the first write: it checks the worktree and writes the run mark."

### Requirement: Wake report: command character
The wake report SHALL list each instruction sent to a provider instance other than `claudeAgent` and `opencode`, as "Instance `<id>` has no known command character: sent `/`.".

#### Scenario: Instance with no known character
- **WHEN** a claim launches a thread on a plan model of instance `antigravity`
- **THEN** the wake report holds "Instance `antigravity` has no known command character: sent `/`."

### Requirement: Apply instruction: leading command
The apply instruction's first line SHALL be `<c>openspec-apply-change <change> within <c>task-run`, with `<change>` the name of the change folder found at the reported head. Its `Launch key:` and `Head:` lines MUST keep the exact form that Switch looks up.

#### Scenario: Apply instruction's first line
- **WHEN** the change folder at the reported head is `openspec/changes/add-widget/` and the implement model's instance is `opencode`
- **THEN** the apply instruction's first line is `$openspec-apply-change add-widget within $task-run`, and Switch's half-done check still finds it by its `Launch key:` and `Head:` lines

## MODIFIED Requirements

### Requirement: Start instruction
The start instruction SHALL name:
- on its first line, `<c>openspec-ff-change within <c>task-run: plan the task of the issue below; follow its Start section; its task file is the design approval.`;
- the issue URL, the launch key, the attempt and the branch;
- the board URL, on a line `Board:`;
- the conductor thread id;
- the exact phase report line to send, with `head` left for the thread to fill, followed by the new wake sentence.

#### Scenario: Thread receives the start instruction
- **WHEN** a thread is launched by a claim
- **THEN** its first message starts with `<c>openspec-ff-change within <c>task-run`, and names the issue, the launch key, the branch, the board, the conductor thread id, the review model, the review rounds and the report line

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

