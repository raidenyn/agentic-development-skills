## Why

The harness runs on Claude Code and OpenCode only. A repository whose team also uses Codex CLI gets no verify gate, no hook-delivered rules and no guards there. Codex hooks are now stable, on by default and close in shape to Claude Code's, so one more adapter can bring the installed tools to Codex without changing any handler.

## What Changes

- A Codex adapter and entry, `codex.mjs`, in the `hook-runtime` tool: `PreToolUse`, `PostToolUse`, `UserPromptSubmit`, `Stop`, `SubagentStop`, `PreCompact` and `SessionStart` become the existing six events, with the same handlers, workers, deadlines and fail-closed behaviour.
- The host-independent part of the Claude Code entry moves to a shared module. Claude Code behaviour does not change.
- `install` and `update` also write `.codex/hooks.json` and say that new or changed entries must be trusted in `/hooks`. `check` also covers the timeouts there. `capabilities` lists the third adapter.
- The harness event contract allows `codex` as `agent.host` in the three events the runtime and its handlers send from any host.
- The skills explain trust: when Codex asks for it again, what it does not cover, how untrusted projects and worktrees behave, and when an unattended run may use `--dangerously-bypass-hook-trust`.

**Host config merge**
- From: `install` writes `.claude/settings.json` and `opencode.json`.
- To: it also writes `.codex/hooks.json`.
- Reason: Codex reads project hooks from there.
- Impact: non-breaking. The next `update` adds one file; Codex runs nothing from it until the user trusts it.

## Capabilities

### New Capabilities

- `codex-hook-adapter`: how Codex hook events reach the handlers, how results return, which requirements the host meets, how its events are named on the wire, and what the docs say about trust.

### Modified Capabilities

- `agent-hook-runtime`: the capabilities report covers three adapters; `ok` may be absent for a Codex shell call; `harness.versions` allows the host `codex`; `background` is always 0 on Codex; re-delivery after compaction covers only the root agent there; usage is recorded on Claude Code and OpenCode only.
- `harness-tool-install`: the host config merge, the timeout check and the untrusted-checkout warning include `.codex/hooks.json`.

## Impact

- Code: `modules/hook-runtime/src/hook-runtime/` (new `codex.mts`, `lib/codex-adapter.mts`, `lib/codex-transcript.mts`, `lib/hook-entry.mts`, `lib/hook-output.mts`, `lib/checkout.mts`, `lib/patch-paths.mts`; smaller `claude.mts` and `lib/claude-adapter.mts`; changed `cli.mts`, `lib/skill-path.mts` and `lib/opencode-event.mts`), `modules/hook-runtime/api/lib/install.mts` and `handler.types.mts`.
- Contract: `contracts/harness-events/contract.json`, one example per event for the new value, their test, the README and the acknowledgement.
- Versions: `hook-runtime` gets a minor bump; the seven other tools that bundle `install.mts` get a patch bump.
- Skills: `harness-setup`, `agent-harness-hook-runtime`, `agent-harness-verify-gate`, `agent-harness-telemetry`; the untrusted-checkout warning in `agent-harness-rule-engine`, `agent-harness-hooked-rules`, `agent-harness-conductor-guards` and `agent-harness-superspec-guards`; module descriptions and `README.md`.
- No new dependency.
