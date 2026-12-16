# OpenCode

The [selection mechanics](selection.md) give the value and cell forms and own the [OpenCode variant rerun and listing](selection.md#opencode-variants); this reference gives the OpenCode in-session subagent tool's model form and failure semantics. The [failed round mechanics](failure.md) own the failure reasons and retry.

## Model and effort

The session host's in-session subagent tool takes a model id as `<provider>/<model>#<variant>`. When the model id has no `/`, the cell's instance is the provider, so `opencode/big-pickle#low` and `ollama-cloud/<model>#low` name the provider in the cell. The provider and model part is pinned.

A model the tool cannot start makes the round fail with reason `cannot start`.

## Reviewer and fix

The reviewer is trusted: use the in-session subagent tool as it is, even where it cannot restrict writes. Tell the reviewer not to edit files, commit or change the repository. Run it in the foreground where the tool can and wait for its final message. The fix after the cap uses the same tool, allowed to edit.
