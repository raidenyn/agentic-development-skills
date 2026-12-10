## 1. Foreground subagent deny

- [x] 1.1 Add `src/hooked-rules/lib/foreground.mts` with `foregroundDeny` and its unit tests (deny, explicit `false`, no mark, predicate off, owned elsewhere, subagent caller, isolation, OpenCode, damaged mark)
- [x] 1.2 Call it first in `toolBefore` of `src/hooked-rules/handler.mts`, applying completion ids on a deny; handler tests (no entry recorded, finished ids applied, retry passes, background `Explore` denied) and an integration test through the installed Claude Code entry in a linked worktree
- [x] 1.3 Document the deny in `skills/agent-harness-hooked-rules/SKILL.md` and qualify the search sentence there and in `references/writable-child-guard.md`; qualify the background-subagent note in `skills/agent-harness-hook-runtime/SKILL.md`; bump `src/hooked-rules/tool.json` and run `pnpm run harness:update`

## 2. Texts

- [ ] 2.1 Rewrite the Waiting rule in `skills/task-run/SKILL.md` (foreground subagents on Claude Code; the waits that end the turn: a subagent still running after its call, a background command on Claude Code, a watched pull request), staying at most 85 lines
- [ ] 2.2 Rewrite `.agents/hooked-rules/repo-conductor-run.md` and its example copy in `skills/agent-harness-hooked-rules/SKILL.md`
- [ ] 2.3 Update the pinning test in `tests/integrations/hooked-rules/delivery.test.mts`

- [ ] 2.4 Record the manual acceptance check under "Decided without you" in `brainstorm.md`, which finalize copies into the pull request: the first Claude Code conductor run using this change's hooked-rules 0.11.0 and task-run text shows an implementer's work in T3 before its `Agent` call returns (not a CI check)

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
