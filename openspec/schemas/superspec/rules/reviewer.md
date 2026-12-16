# Reviewer and cap

Choose the reviewer and cap before every review; the round, fix and check procedures own what follows.

## Reviewer

The reviewer is the first of these that applies.

1. **The owner's instruction.** A reviewer model the owner named for reviews in the task thread (outside a conductor run, the session), read by the [selection mechanics](../references/selection.md). It holds for every later review of the change until the owner changes it, unless the owner limited it. List it once as `Reviewer: <used> for <scope> (owner instruction: "<words>")`, `<used>` the cell, model id or host alias that ran; `<scope>` is `all reviews` or the reviews it was limited to (`planning reviews`, `apply reviews`, `head review`, an artifact id, or `this review`). A changed instruction adds a new line. A withdrawal ("go back to the default") is listed as `Reviewer: default for <scope> (owner instruction: "<words>")` and leaves no instruction for that scope. A message naming no model or family ("use a strong model") is not used: list it once as `Reviewer instruction not used: "<words>"`. Without a visible thread (a resumed or compacted session, a new session for apply), the newest such line whose scope covers the current review is the owner's instruction; a `this review` line covers no later review.
2. **The run mark's cell.** When `<git dir>/agent-harness/conductor-run.json` exists, read it and never write it. `<git dir>` is `git -C <Session checkout> rev-parse --git-dir` once the change's `apply.md` records a `Session checkout`, else `git rev-parse --git-dir`. The reviewer runs on its `reviewModel` cell: split it at the first `/` and the last `#` into instance, model id and effort, then read it by the selection mechanics. With no mark, the next item applies; nothing is listed.
3. **A separate child agent on the session's own model.**

Host routing files and agent definitions (`AGENTS.md`, `CLAUDE.md`, a host's reviewer agent, a skill's model advice such as Superpowers' Model Selection) are not the owner's instruction and never change the reviewer.

A cell applies on every session host; never treat it as not applying. The session host's in-session subagent tool starts the child; the [selection mechanics](../references/selection.md), [Claude Code](../references/claude-code.md), [OpenCode](../references/opencode.md) and [failed round mechanics](../references/failure.md) references give the model, effort, missing-variant rerun and failure forms. The reviewer is trusted: use the tool as it is even where it cannot pin a model id or restrict writes. When the tool cannot start a child on the chosen model and effort, the round has failed with reason `cannot start`; the cell has not failed to apply.

## Cap

The cap is the run mark's `reviewRounds`, else 5. The owner's instruction does not change it; the apply phase's task reviews keep the executor's fix loop and cap (Apply reviews). An existing mark with a missing or invalid field, or a cell without three non-empty parts, takes its default — the next reviewer in this order, or 5 — and is listed under "Decided without you".
