# Review round

Choose the reviewer and the cap by the [reviewer rule](../rules/reviewer.md) before the first round. The caller supplies the inputs, the question, `<step>`, the review's child role from the [child role marker](../references/child-role.md), the files the writable fix may change, the stop record, what follows the owner's `, cleared`, and where to list.

## A round

Before deciding that a round ran, apply the [failed round definition](fallback.md): a failed tool call, a last non-empty line that is not the verdict, or a child the tool cannot start has no findings. Start its prompt with that role's marker, give the reviewer the caller's inputs and ask the caller's question, and tell it not to edit files, commit or change the repository. It returns findings classed critical, high or low (Superpowers' code reviewer's Critical, Important and Minor), and is asked to end its final message with the plain-text line `Verdict: <n> critical, <n> high, <n> low`, numbers filled in. Use the session host's in-session subagent tool as it is; run the reviewer in the foreground where the host's tool can and wait for the child's final message.

When a round has failed, or its call was killed by the host's time limit, follow the [retry and fallback](fallback-retry.md).

## Findings

After every ordinary round with a finding, accepted or rejected, follow the [fix procedure](fix.md): fix the findings you accept and record why you reject any critical or high one; the next round judges the fixes and the rejections. This finding handoff does not apply to the check round: the check procedure says fix nothing after it. The caller owns the end-of-rounds decision and whether the check procedure runs.
