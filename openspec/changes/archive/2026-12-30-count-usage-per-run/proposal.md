## Why

The conductor runs whole tasks unattended, with reviewers and subagents inside the task's thread, and nothing says what a run used. The harness events carry versions, verify runs and rule outcomes, each labelled with `session.id` and `agent.id`, but no usage. Both hosts already record tokens per model response, so the figures exist and only have to be collected without counting a response twice. With them the owner can see what a task cost, in which phase and on which model, and how much its reviewers and subagents took (issue #248).

## What Changes

- **New event `harness.usage`** (additive, `eventVersion` stays 1): per model, the four disjoint buckets fresh input, cache read, cache write and output, the number of responses, the source, and the cost where the host logs it per response. `agent.id` names the subagent, `session.id` its root session.
- **The hook runtime takes usage at every turn end** from the host's own record: the transcripts on Claude Code, the step events on OpenCode. Repeated lines, repeated reads and forked copies count once.
- **A local usage ledger** in the git common dir keeps one line per response, whether or not a telemetry receiver is set. It holds counts, ids, model names, times and paths, and no text of a session. Folders unused for 90 days are deleted.
- **The conductor prints a roll-up when it settles a task**: tokens per task, phase, model and host, the subagent share, and the native cost where a host logged one. A missing ledger is reported and never stops the settling.
- **The run mark gets `phaseStartedAt`**, so the roll-up can split plan from implement.
- The telemetry skill, the hook-runtime skill and the board-thread reference describe the event, the ledger and the roll-up.

## Capabilities

### New Capabilities

None. The behavior extends capabilities that exist.

### Modified Capabilities

- `harness-event-contract`: the contract also covers `harness.usage`, with its bucket and difference rules.
- `agent-hook-runtime`: usage capture on both hosts, the ledger, and sending the event.
- `conductor-tick`: Settle prints the usage roll-up.
- `task-run-thread`: the run mark holds the time its phase started.
- `telemetry-guidance`: the event reference lists four events, and the metrics reference says how to read usage.

## Impact

- Code: `modules/hook-runtime` (new `api/lib/usage.mts`, the two adapters, `tool.json` version), `modules/execution` (Settle, `Deps`, the `task-run` skill), `contracts/harness-events`, `modules/telemetry` skill references.
- Consumers: the agent-stats parser in `raidenyn/server-config` ignores the event until a parser is added there. Stored events stay valid.
- A repository gets the figures once its pinned harness has the new hook runtime; until then the roll-up says that no usage was recorded.
- No new dependency.
