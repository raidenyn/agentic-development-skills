## Why

The conductor builds `modelSelection.options` as an array of `{id, value}`. `t3_thread_launch` now
rejects that with `modelSelection.options: Expected object`. A wake that follows the procedure stops
Claim at its launch and leaves a half-made claim: the issue is assigned, Status is "In progress" and
the branch exists, but there is no thread. The #110 run on 2026-12-06 got past it only because the
agent guessed the right form. `t3_thread_configure` declares the same schema, so the switch to the
implement model is exposed in the same way.

## What Changes

**Models › Build (`skills/project-conductor/references/run-github.md`)**
- From: `"options": [{"id": "<option id>", "value": "<effort>"}]`, and the three example cells in that form.
- To: `"options": {"<option id>": "<effort>"}`, the form both `t3_thread_launch` and `t3_thread_configure` accept, with the example cells to match. A note says that a `t3_thread_configure` read returns `options` as an array of `{id, value}`.
- Reason: the host rejects the array form.
- Impact: non-breaking. Launches and switches succeed on the first call.

**Switch › Act, step 2 "Switch the model", read-back**
- From: the read-back `modelSelection` "has the `instanceId`, `model` and `options` of `<implement model>`", which compares the forms literally.
- To: `instanceId` and `model` are equal, and the read's `options` hold the option id with the effort as value, as an array entry `{id, value}` or as an object key. Other entries are ignored.
- Reason: the read form differs from the written form, so a literal comparison would always fail.
- Impact: non-breaking.

**Release**
- No skill `version` field exists to bump. The `fix(project-conductor): …` commit drives the release version.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `conductor-wake`: adds two requirements next to "Models are resolved, never substituted", which stays unchanged: the `modelSelection` options as an object, and a switch read-back that accepts the array and the object form.

## Impact

- `skills/project-conductor/references/run-github.md`: Models (Build, example table, a note on the
  two forms) and Switch › Act step 2 (read-back).
- `openspec/specs/conductor-wake/spec.md`, through the delta spec.
- No code, tools, dependencies or harness assets change.
