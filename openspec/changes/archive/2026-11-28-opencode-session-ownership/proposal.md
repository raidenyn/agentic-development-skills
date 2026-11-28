## Why

On one OpenCode server that hosts several projects, every loaded hook-runtime plugin instance receives every session's events (issue #74). An instance rooted in project B runs B's verify command at the turn end of a session in project A, blocks A with B's failure, and writes the block ledger under B's `.git` with A's session id. OpenCode also sets up one instance per session folder, so a checkout used from two folders runs verify twice per turn end. Developers cannot trust that a block belongs to their branch.

## What Changes

**OpenCode session dispatch**
- From: each plugin instance dispatches every session's turn ends, compactions and session starts to the handlers of the checkout it was loaded for (tool and prompt hooks are already routed per folder by OpenCode).
- To: an instance serves only sessions whose OpenCode folder (`location.directory`) is the folder OpenCode set it up for, as OpenCode already does for hooks. Other sessions get no handler run, state, trace, message or system text from it. A checkout used from several folders therefore runs each turn end once, in the instance of the session's folder. A record without a folder is served as before. When a session's record cannot be read, the instance serves it only if one of the session's hooks reached it (OpenCode sends hooks only to the session folder's instance); otherwise its turn ends and compactions are skipped and the record is read again at the next one. A slow lookup never skips a tool hook or its deny. Relative tool paths resolve against the session folder.
- Reason: the instance OpenCode set up for the session must be the only one that judges it.
- Impact: non-breaking. A single-folder server behaves as before and makes no extra host calls. `hook-runtime` 0.2.1 → 0.2.2. The fix is complete on a server only once every checkout it hosts runs 0.2.2.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `agent-hook-runtime`: adds requirements that the OpenCode plugin serves only its own folder's sessions, how it reads a session's folder, and how a failed lookup is handled, and that relative tool paths resolve against the session folder; modifies "OpenCode turn-end slot" and "Re-delivery after compaction" for sessions the instance does not serve; narrows "OpenCode entry" to sessions the instance serves; modifies "Skill file reads" so an OpenCode `read` resolves against the instance's folder.

## Impact

- `src/hook-runtime/lib/opencode-adapter.mts` (cached session record, folder ownership check, gated entry points) and the generated `skills/agent-harness-hook-runtime/assets/hook-runtime/` copy, `.agents/harness/` lock.
- `src/hook-runtime/tool.json` version.
- Tests: `tests/agent-harness/opencode-adapter.test.mjs`, `tests/agent-harness/verify-hosts.test.mjs`, `tests/agent-harness/helpers.mjs`.
- Docs: `skills/agent-harness-hook-runtime/SKILL.md`.
- Out of scope: T3's server topology, `findRepoRoot`, the verify gate.
