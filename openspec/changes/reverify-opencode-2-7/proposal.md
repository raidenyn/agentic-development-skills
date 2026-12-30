## Why

The OpenCode adapter was last verified on 2.4.1. OpenCode 2.7.0 removed the `webfetch` tool in favour of Code Mode, added the `opencode_api` permission, and lets subagents wait for their background work before they report. Live runs on 2.7.0 show that the hooks, tool kinds and compaction still work, but that a waiting child is missing from `backgroundIds`: the writable-child guard then treats it as finished and allows a second writer while the first is still to resume.

## What Changes

- The adapter declares 2.7.0 as its verified version.
- **Waiting children on OpenCode**
  - From: an idle child whose turn end finished counts as done, even while the host waits for its background work.
  - To: it stays in `backgroundIds`, and its id stays out of `finishedIds`, until the host's subagent job ends.
  - Reason: the host runs the child again when that work ends.
  - Impact: non-breaking. The event's fields are unchanged, and a host that sends no job event behaves as before.
- **Continued children on OpenCode**: a launch result that continues a finished child says `background: true`, because the host's job is running again.
- The adapter notes say how Code Mode calls reach handlers: one `execute` call of kind `other` with the script's source, no event for a single `fetch()` or `opencode:///api` request, and the host permissions `webfetch` and `opencode_api` as the guard of those.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `agent-hook-runtime`: waiting children count as active in the OpenCode child bookkeeping, and the handling of Code Mode calls is stated.

## Impact

- Code: `modules/hook-runtime/src/hook-runtime/lib/` (`opencode-children.mts`, `opencode-dispatch.mts`, `opencode-hooks.mts`, `opencode-state.mts`, `opencode.types.mts`, `opencode-adapter.mts`, `opencode-event.mts`), `tool.json` version.
- Tests: the unit tests of the child bookkeeping and the tool event mapping, the OpenCode adapter integration test, the `capabilities` test, two recorded job events as fixtures.
- Docs: `modules/hook-runtime/skills/agent-harness-hook-runtime/SKILL.md` and the comment of `backgroundIds` in `api/lib/handler.types.mts`.
- Consumers: `superspec-guards` reads the same fields and needs no change.
