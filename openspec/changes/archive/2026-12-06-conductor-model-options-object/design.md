## Context

`run-github.md` › Models resolves a board's `model.<role>` cell into a `modelSelection` that two
T3 tools use:

- `t3_thread_launch`: Claim's write 6 and the Restart's step 11, both with `<plan model>`;
- `t3_thread_configure`: Switch › 5. Act, step 2 (the Advance step), which switches the thread to `<implement model>` and reads
  the result back with `t3_thread_configure` called with only `threadId`.

Observed on 2026-12-06:

| Where | `options` form |
|---|---|
| `t3_thread_launch` input schema | object |
| `t3_thread_configure` input schema | object |
| `t3_thread_configure` read result | array of `{id, value}` (e.g. `[{"id": "fastMode", "value": false}]`) |

The procedure documents the array form for input. The host rejects it.

## Goals / Non-Goals

**Goals:**
- A launch from a cell such as `claudeAgent/claude-opus-5-5#medium` succeeds on the first call.
- The switch to the implement model succeeds on the first call, and its read-back passes when the
  switch worked.
- The procedure says which tool takes which form.

**Non-Goals:**
- Supporting the array form as input (no host takes it).
- Changing how the effort option is picked (step 4) or the model-gap report lines.
- Any change to `task-run` or the onboarding procedure. Neither builds a `modelSelection`.

## Decisions

1. **Written form is an object keyed by option id.**
   `{"instanceId": "<providerInstanceId>", "model": "<model id>", "options": {"<option id>": "<effort>"}}`.
   Both input schemas declare it. The alternative, array first with an object fallback, wastes a call
   on every launch and adds a branch on error types (brainstorm, Alternative B).
2. **Read-back accepts both forms.** Switch › Act, step 2 checks that `instanceId` and `model` are equal
   and that `options` holds the option id with the effort as value: an entry
   `{"id": "<option id>", "value": "<effort>"}` in the array form, or the key `<option id>` with the
   value `<effort>` in the object form. Entries the host adds, such as `fastMode`, are ignored. A
   literal comparison of object to array always fails (Alternative C). At planning the array form had been
   seen only on a thread that had not been switched, so the check takes both forms rather than
   trusting one. The live check at apply then saw the array form after a switch too.
3. **One place states the forms.** Models carries a short note: both tools take the object form, and a
   `t3_thread_configure` read lists options as `{id, value}` entries. Claim and Restart keep their JSON
   templates, which use `<plan model>`, and the variable table at the top keeps
   `{instanceId, model, options}`.
4. **Spec.** `conductor-wake` adds two requirements, "Model selection options as an object" and
   "Model switch read-back accepts both forms". "Models are resolved, never substituted" stays
   unchanged: folding the new rules into it made the requirement too long for the validator.

## Risks / Trade-offs

- [T3 changes the form again] → The note in Models names the observed schema. A future change is
  one edit there plus the example table.
- [The configure read after a switch returns another form, or leaves out the effort] → The read-back
  takes both forms. A missing effort counts as a failed read-back, which stops visibly rather than
  passing silently. Task 3.2 observed the array form after a real switch on 2026-12-06, with the
  effort present.

## Migration Plan

None. A doc-only skill change. Boards and run fields are untouched. Rollback is a revert.
