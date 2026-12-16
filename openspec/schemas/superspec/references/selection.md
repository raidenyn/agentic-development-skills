# Reviewer selection

Read this reference for value and cell parsing and the model and effort form each session host's in-session subagent tool takes. The reviewer rule (`reviewer.md`) owns the order and cap.

## The owner's value

A value is a cell only when it has all three parts. Otherwise it is a model id, alias or family name with an optional effort. A two-part value splits at its first `/` into instance and model id, routed as a cell at the session's effort.

The model and effort are passed in the form the session host's in-session subagent tool takes. On Claude Code only the family aliases `opus`, `sonnet`, `haiku` and `fable` with an optional effort work, so a Claude model id (starting with `claude-`) runs under its family's alias and another model cannot be started; a family or alias is passed as that alias ("Opus" is `opus`). On OpenCode a model id goes as `<provider>/<model>#<variant>`, the cell's instance being the provider when the model id has no `/`, and a family or alias must resolve to a model the host lists. An effort given is passed as is; without one the child runs at the session's effort where the host exposes it, else without an effort flag.

## OpenCode variants

The host's in-session subagent tool accepts `#<variant>`. A call it rejects for a missing variant is rerun at once on the same model without `#<effort>`; that rerun is not the round's retry. List it once per review as `Reviewer for <step>: <model> has no variant <effort>; ran without it`; later rounds and that review's retry start without `#<effort>`.
