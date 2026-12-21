## MODIFIED Requirements

### Requirement: Message templates
The message templates SHALL be files in the `project-conductor` skill's `templates/`: the instructions, the messages of a run, the briefs of the helper, switch and smoke turns (`smoke.md`, `smoke-again.md`), the question comment, the answer comment, the takeover comment and the restart comments, with `board-notice.md` covering every notice reason. The run SHALL send `care.md` for a care turn, `planning.md`, `close.md` and `outline.md` as the first message of an item run, with `restart-planning.md`, `restart-close.md` or `restart-outline.md` as its restart paragraph, as conductor-rules' "Run kind table" pairs them, and the tick SHALL send `refresh.md`. The answer message SHALL hold the line `Answered on the Workflows page: yes` when the engine recorded an `answeredBySession` with the answer, and `Answered on the Workflows page: no` otherwise. Rendering SHALL fill every `{{name}}` the template names, or fail when one has no value. It SHALL replace all placeholders in one pass, so text from GitHub or a person is put in once and never scanned for placeholders. The restart comments SHALL have the form of conductor-rules' "Restart a task: write order" and "Restart a task: thread launch", which its "once per attempt", "resume" and "finish" read.

#### Scenario: Missing value
- **WHEN** a template names `{{head}}` and no value is given
- **THEN** rendering fails naming `head`

#### Scenario: Answer with braces
- **WHEN** the owner's answer is `use {{runId}} here`
- **THEN** the message holds that text unchanged

#### Scenario: Question text with a placeholder
- **WHEN** a thread's question holds `{{boardThread}}`
- **THEN** the question comment and the notice hold that text unchanged

#### Scenario: Answer without a session
- **WHEN** an ordinary question is answered with `t3 workflow signal`
- **THEN** the answer message holds `Answered on the Workflows page: no`

