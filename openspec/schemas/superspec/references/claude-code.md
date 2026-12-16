# Claude Code

The [selection mechanics](selection.md) give the value and cell forms; this reference gives the Claude Code in-session subagent tool's model and effort form and failure semantics. The [failed round mechanics](failure.md) own the failure reasons and retry.

## Model and effort

The session host's in-session subagent tool takes only the family aliases `opus`, `sonnet`, `haiku` and `fable` with an optional effort. A Claude model id (one starting with `claude-`) runs under its family's alias; another model cannot be started, and the round fails with reason `cannot start`.

## Reviewer and fix

The reviewer is trusted: use the in-session subagent tool as it is, even where it cannot pin an exact model id or restrict writes. Tell the reviewer not to edit files, commit or change the repository. Run it in the foreground where the tool can and wait for its final message. The fix after the cap uses the same tool, allowed to edit.

## Failure

A failed tool call, a last non-empty output line that is not the verdict, or a model the tool cannot start is a failed round; a call killed by the host's time limit is rerun once as the retry.
