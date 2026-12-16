## 1. Marker recognition

- [x] 1.1 Add failing tests to `src/hooked-rules/lib/children.test.mts` for every scenario of "Child roles: Superspec role marker", with `prompt` inputs for Claude Code `Agent` and OpenCode `subagent` calls, plus unmarked calls and the legacy CLI recipes staying as they are, and that a marker starts no child for a worktree or remote `Agent` or a `SendMessage` to an unknown target and changes no shell role
- [x] 1.2 Add `markedRole` to `src/hooked-rules/lib/children.mts` and use it in `classifyChild` before the host agent rules, as design.md says

## 2. Release and docs

- [x] 2.1 Set `version` to 0.15.0 in `src/hooked-rules/tool.json` and run `pnpm run harness:update`
- [x] 2.2 In `skills/agent-harness-hooked-rules/references/writable-child-guard.md`, name the markers in the `review` and `writer` rows of the Roles table, say that a marker wins over the `search` and `writer` rows, and add the trusted-marker known limit
- [x] 2.3 Run `pnpm run check`, `pnpm run test:integration` and `claude plugin validate .`; the pull request body says that the issue's release hold is met, since this branch ships the bridge together with the b75471c schema

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.

Note from the head review: the schema update was taken out of the pull request afterwards, so this change ships the bridge alone, ahead of #195. The paths under `openspec/schemas/superspec/` above are from that update.
