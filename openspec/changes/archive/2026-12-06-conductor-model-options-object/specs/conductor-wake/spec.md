## ADDED Requirements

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
