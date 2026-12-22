## Why

`.agents/harness/` is an installed release and may change only through a pin or a tool's `install` or `update`. An agent that edits it by hand is noticed only afterwards, by `check` on the next verify run or by `harness-pin --check` in CI, when the work built on the edit is already done. The hook runtime can deny a tool call before it runs, but a hooked rule can gate only shell commands.

## What Changes

- A hooked rule file may list `protects`: repository paths no edit call may touch. An edit, write or patch call that touches one is denied before it runs, on every call, with the rule's text.
- The shipped rule `harness-read-only` protects `.agents/harness/`, and its text names the ways the folder may change.
- On OpenCode, the hook runtime reads a `patch` call's paths from its patch text before the call runs.
- This repository enables `harness-read-only`. The gate becomes active here when a release with this change is pinned.
- Shell writes are not gated: `install`, `update` and `harness-pin` keep working, and the later checks still report a hand-made shell write.

**OpenCode `patch` at `tool.before`**
- From: `files` is empty, and the paths are known only at `tool.after`.
- To: `files` lists every path the patch adds, updates, deletes or moves to.
- Reason: without the paths a patch cannot be denied.
- Impact: non-breaking; no shipped handler reads `files` at `tool.before` today.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `hooked-rules-delivery`: rule files accept `protects`; an edit of a protected path is denied; `harness-read-only` protects `.agents/harness/`, and this repository enables it.
- `agent-hook-runtime`: an OpenCode `patch` call carries its paths at `tool.before`; the scenarios that quote the hooked-rules tool kinds include `edit`.

## Impact

- `modules/hooked-rules/`: rule parser, denial text, handler, `tool.json` (declares `edit`), the shipped rule, the skill text and `module.json`.
- `modules/hook-runtime/`: the OpenCode event mapping, `tool.json` and the skill text.
- This repository: `.agents/harness.json`, `AGENTS.md` (pointer block and module map), `.claude-plugin/marketplace.json` (skill description).
- A repository that does not enable `harness-read-only` and writes no `protects` sees no change. No dependency is added.
