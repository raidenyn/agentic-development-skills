## Why

When a host crashes or is stopped during a tool call, the resumed session is told too much: OpenCode says the call was `aborted` and Codex inserts `aborted`, while the deploy, the paid API call or the local process may have finished or may still run. arXiv 2612.46686 shows that such accounts make models repeat side-effecting calls, and that a notice which says "outcome unknown, check first" cuts primary repeats from 203/315 to 11/314. The hook runtime sees every call start and end on Claude Code, OpenCode and Codex, so it can keep the record the host drops.

## What Changes

- The hook runtime keeps a local record of every started tool call that can have an effect, and removes it when the result arrives or the agent's turn ends.
- When a root session starts again with such records, the `session.start` context names the calls, says their outcome is unknown and that a local process or a remote job may still be running, and asks to check the state before repeating one.
- The notice leaves out the calls the host itself already reports as unknown: the root agent's calls on Claude Code 2.1.332 and later, and on 2.1.354 and later in a cloud session.
- A new event `harness.unknown_call` counts the recovered calls. The contract change is additive and `event.version` stays 1.
- Records of sessions that are never resumed are deleted after 90 days.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `agent-hook-runtime`: records started calls, reports the unknown ones at a resumed session's start, and sends the event; the test send budget covers the new report.
- `harness-event-contract`: defines `harness.unknown_call`.
- `telemetry-guidance`: the event reference lists the new event.

## Impact

- `modules/hook-runtime/src/hook-runtime/`: two new modules for the record and the notice, `hook-entry.mts`, the Claude Code adapter, and the OpenCode hooks and dispatch. `tool.json` goes from 0.13.0 to 0.14.0.
- Every recorded tool call costs one small file write and one delete, and on Claude Code one `git rev-parse` in each of the two hooks.
- `contracts/harness-events/`, its examples and tests, and the `agent-harness-telemetry` and `agent-harness-hook-runtime` skills.
- The agent-stats parser in `raidenyn/server-config` ignores the event until it learns it.
- No new dependency. Repositories get the change with the next pinned release.
