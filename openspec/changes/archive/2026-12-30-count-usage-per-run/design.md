## Context

`brainstorm.md` holds the evidence, the alternatives and the decisions. This file fixes what two implementers could do differently: the ledger, the identity rules, the order of work and the module split.

Today the hook runtime (`modules/hook-runtime`) receives every turn end of root agents and subagents on both hosts and can send records after the hook's output. The conductor (`modules/execution/src/conductor`) settles a merged task in `lib/settle.mts` and prints its notes in the tick's result.

## Goals / Non-Goals

**Goals:**

- Each model response is counted once, with the agent and root session it belongs to.
- The figures come from the host's own record, and the output names the host and source.
- Recording and reporting never change a hook's result and never stop a settle.

**Non-Goals:**

- No price table and no estimated cost.
- No report in `agent-stats`; that parser lives in `raidenyn/server-config`.
- No other host than Claude Code and OpenCode.
- No roll-up of a session of its own that ran in another worktree.
- Calls a Claude Code transcript does not show (such as its internal compaction agent) are not counted as tokens. They are part of the native cost.

## Decisions

### D1. Shared module `modules/hook-runtime/api/lib/usage.mts`

It holds the format both sides use and everything that knows a Claude Code transcript. Every function in it is pure: it takes text and returns values. It and `usage.types.mts` are listed in `offers.api`, and `usage.mts` is in the `copy` lists of the tools `hook-runtime` and `conductor`. The functions that touch files stay in the hook runtime (`src/hook-runtime/lib/usage-ledger.mts`), so the conductor bundles no git or lock code.

```ts
interface UsageEntry {
  v: 1; id: string; at: number; host: string; session: string; agent: string; model: string;
  input: number; cacheRead: number; cacheWrite: number; output: number; costMicroUsd?: number;
}
interface UsageSession { v: 1; host: string; session: string; worktree: string; transcript?: string }
```

### D2. Ledger layout

```text
<git common dir>/agent-harness/usage/<host>-<root session>/
  session.json        UsageSession, created once with an exclusive create
  <agent>.jsonl       one UsageEntry per line; <agent> is `main` or the subagent id
```

- Host, session and agent names are cleaned by the rule `state.mts` uses for session folders. `usage-ledger.mts` has its own copy of that one-line rule: `state.mts` is copied into the other harness tools, and an export there would change all of them.
- `session.json` is written at the first recording of the root agent. The content of an existing file is never changed, so the session belongs to the worktree of that first recording. `worktree` is the real path of the checkout's git top level, also when the session's project folder is a subfolder. `transcript` is the root transcript's path, on Claude Code only.
- One file per agent means that two hooks never append to one file in normal work. An append is one write of whole lines. A reader skips a line that does not parse or validate.
- At a root session start that does not follow a compaction, folders whose newest file is older than 90 days are deleted, except the starting session's own: a session resumed after a long time would otherwise record and send its whole history again. The start also sets the time of that session's `session.json` to now, when it exists, so a start of another session does not delete the folder before the next turn end. Only folders directly below `usage/` are looked at, and links are not followed.

### D3. What a response is

| | Claude Code | OpenCode |
|---|---|---|
| Source value | `transcript` | `events` |
| Record | transcript line with `type` `assistant` and `message.usage` | `session.step.ended`, or `session.step.failed` that has `tokens`; for calls without a step (titles, compaction), what `session.usage.updated`, the session's running total, holds beyond the steps |
| `id` | `message.id` | `assistantMessageID`; the event id for a part of the running total |
| `at` | `timestamp` | the event's `created` |
| `model` | `message.model` | `<providerID>/<id>` from `session.step.started` of the same message |
| Fresh input | `input_tokens` | `tokens.input` |
| Cache read, write | `cache_read_input_tokens`, `cache_creation_input_tokens` | `tokens.cache.read`, `tokens.cache.write` |
| Output | `output_tokens` | `tokens.output` + `tokens.reasoning` |
| Cost | none per response | `cost` in USD, times 1 000 000, rounded |

OpenCode 2.7.0 streams no usage of its own for a title to a plugin: the live proof showed only the running total move. So the adapter keeps the total the usage seen so far adds up to, and records what a new total holds beyond it. A session whose first durable event (sequence 1) was seen starts at zero; any other takes its first total as the base, so a resumed session's history is never counted again. An imported session starts at sequence 0 with its totals already set, so only sequence 1 starts at zero. A `session.moved` drops the total, so the next one is a new base and usage counted in the other worktree is not repeated.

An unknown model is `unknown`. A missing cache or reasoning count is 0. A response whose input or output is no safe integer of at least 0 is left out. On Claude Code a line with `forkedFrom` or the model `<synthetic>` is left out.

### D4. Claude Code: when and what is read

`main()` returns a function `usage` beside `reports` for a mapped `turn.end`. The script calls it after the hook's output was written and the handler reports were handed to their sender, and before the process exits. So the output never waits for a transcript, and a hook that was signalled records nothing. A delegated checkout returns the same function to the delegating entry.

- `SubagentStop`: the file at `agent_transcript_path`, for the payload's `agent_id`.
- `Stop`: the file at `transcript_path` for `main`, then each `agent-<id>.jsonl` in `<transcript path without .jsonl>/subagents/` whose agent is not in the payload's running background tasks. This picks up a subagent that was stopped without a `SubagentStop`. A subagent file that is not newer than its ledger file is skipped.

The whole transcript is read and compared with the ids the agent's ledger file already holds. There is no stored offset that could go wrong, and a line that was flushed late is picked up at the next turn end. Lines without `"type":"assistant"` are dropped before parsing.

### D5. OpenCode: when and what is kept

`onEvent` keeps the model by message id at `session.step.started` and appends an entry to a per-session list at the events of D3, synchronously. Sessions already known as foreign are not kept.

The list is taken out and recorded, with the session's resolved identity, in the turn-end dispatch after the handlers ran, after `session.execution.failed` and `session.execution.interrupted`, and at a `session.usage.updated` that added usage while the session's lifecycle state is not `running`. The last case is a title that arrives after the only turn end. When ownership says the session is foreign or stays undecided, the list is dropped. A child session is recorded under its root session with its own id as the agent, as every other event is.

### D6. From entries to the event

`recordUsage` appends the entries whose id is new and returns exactly those. If the append fails it returns none, so nothing is sent. `usageRecords` groups the appended entries by model, sorted, into one `harness.usage` record each:

Besides the five attributes every event has (`event.name`, `event.version`, `session.id`, `agent.id`, `agent.host`):

| Attribute | Type | Presence | Meaning |
|---|---|---|---|
| `model` | string | always | the model as the host names it, or `unknown` |
| `source` | string | always | `transcript`, `events` |
| `responses` | int | always | model responses in this record |
| `input_tokens` | int | always | input neither read from nor written to a cache |
| `cache_read_tokens` | int | always | input read from a cache |
| `cache_write_tokens` | int | always | input written to a cache |
| `output_tokens` | int | always | output, thinking included |
| `cost_microusd` | int | optional | sum of the logged cost; absent unless every response in the record has one |

The record time is the newest `at` of its entries (`timeSource` `record`). Records go out through the existing senders with a report deadline of `sendBudgetMs(env, SEND_TIMEOUT_MS)`, so 900 ms unless the test send budget is set, apart from handler reports.

### D7. Phase start in the run mark

The command in `run-mark.md` that writes the whole mark adds `phaseStartedAt: (now | todate)`. Hand-off commands keep it. The mark's readers ignore unknown fields, so older code keeps working.

### D8. Roll-up at settle

`modules/execution/src/conductor/lib/usage-notes.mts` reads and formats. It is not named `usage.mts`, because the build writes the copied module of D1 to `lib/usage.mjs` in the same folder. `Deps` gets `readDir(path)`, which lists names.

1. `settleItem` runs one recorded step after its fresh check passed and before the helper turn. An already settled thread, a busy one and a thread that is not there read nothing.
2. The step asks git in the thread's worktree for the common dir, the top level and the git dir, lists `usage/`, reads each `session.json`, and keeps the sessions whose `worktree` is that top level.
3. It reads their `.jsonl` files and keeps one entry per host and `id`, taking session folders and files in name order.
4. Phase: with a run mark of the task's launch key, every entry is `plan` in phase `plan`. In phase `implement` with `phaseStartedAt`, entries from that time on are `implement` and earlier ones `plan`, or `before implement` when the attempt is 2 or more. Otherwise the phase is `not recorded`.
5. Native cost: on OpenCode the sum of the entries' cost. On Claude Code the last `cost-state` line of each session's own transcript, summed. It is `partial` when a session has no such line or its transcript cannot be read, when it says that a model's cost is unknown, or when a response of the root agent follows it. On OpenCode it is `partial` when only some entries have a cost. Hosts are listed by name; a host without any cost reads `none logged`, for example `native cost: claude-code none logged; opencode $0.0043`. When no host has one, the line is `native cost: none logged`.

The lines join the tick's notes, and only when the item ends `done` or `cancelled`, so a retried settle prints them once:

```text
usage o/r#7: 1234567 tokens = fresh input 1200 + cache read 1100000 + cache write 120000 + output 13367; subagents 300000 (24%)
usage o/r#7 by phase: plan 400000; implement 834567
usage o/r#7 by model: claude-opus-5-6 1000000; claude-sonnet-5-6 234567
usage o/r#7 by host: claude-code 1234567 (transcript)
usage o/r#7 native cost: claude-code $1.23 (partial)
```

With no entry the one line is `usage o/r#7: none recorded`. A failed read gives `usage o/r#7: not read: <reason>`. Neither changes the settle's outcome.

## Risks / Trade-offs

- [A host changes its transcript or event format] → fields are validated, a bad line is left out, and the skill names the versions the formats were seen on. The roll-up then shows less or `none recorded`, never a guess.
- [The user interrupts a root turn on Claude Code and never goes on] → no `Stop` runs, so that turn is missing until the next turn end. The skill says so.
- [OpenCode exits before a turn end] → the steps kept in memory are lost. Accepted: its event stream is the only source without opening its database.
- [`Stop` and `SubagentStop` of one agent overlap] → both could append the same line. The roll-up keeps one per id; the event could count it twice. Rare and accepted.
- [Large transcripts at every turn end] → 0.35 s for 48 MB, after the output was written.
- [A last `cost-state` is written only after the turn] → the cost is marked `partial` instead of being presented as complete.

- [OpenCode: the first call of a session the plugin did not see from its start has no step, such as a compaction] → it becomes the base and is not counted. Accepted: counting it could count the whole history twice.

## Migration Plan

Additive. Repositories get the capture when they pin the release; the conductor needs a new `cli.mjs install` on the server. Rollback is pinning the earlier release; ledger folders may be deleted at any time; a session still in use then records and sends its history once more.
