# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `ship-a-change-in-scratch`
**Iteration**: `1`
**Applied at**: `2026-11-30 16:20`
**Executor**: session agent (OpenCode, `ollama-cloud/deepseek-v4.1-flash:1017`); direct, not `subagent-driven-development`

---

## Workspace

- **Worktree**: `/home/dev/.t3/worktrees/agentic-development-skills/t3-d6707548-bddc720e4e7f8cf0` (the session checkout is its own worktree; no second one was created)
- **Branch**: `feat/execute-issue-88`

---

## Commits

- **Range**: `ea612bd..8e38f1b`
- **Count**: `2` (`fix(superspec-setup): make the policy ask reachable`, `docs(openspec): record the scratch ship run`)

---

## Tasks

- **Completed**: `17 of 19` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `5.2` (write `apply.md` and `verify.md`; this receipt is its first half), `5.3` (archive, finalize receipt, pull request)

---

## What was different from the plan

- The plan assumed one recorded run; seven were needed to isolate the policy, the reminder and the
  brief, and two of them (E and F) carried the flow to merge. The record keeps all of them and marks the
  draft-comment criterion not met, with the reason the owner gave: a real review can be days after
  creation, so no agent-paced draft window is human-sized.
- The scratch change is truecolor statuses rather than the banner, because the banner's libraries were
  additive and the policy did not treat them as a duplicate.
- The required check gained a PR-number changelog entry and a settle step; CODEOWNERS routes the review
  request to `raidenyn`.
- The `superspec-setup` fixes are textual: the policy template's row precedence and dependency wording,
  and the reminder's "read the policy" sentence and `openspec instructions` delivery. The integration
  test pins both; no new tool is shipped.

## Next step

`Run openspec-verify-change (openspec instructions verify --change ship-a-change-in-scratch) and write verify.md.`
