## Design Summary

Input: https://github.com/raidenyn/agentic-development-skills/issues/248 (its text is the design approval of this conductor run).

A settled task run reports the tokens it used, in four disjoint buckets, with subagent and reviewer usage attributed to the session that asked for it.

1. **Capture.** At every turn end the hook runtime takes the usage the host itself recorded. On Claude Code it reads the transcripts the hook payload names. On OpenCode it takes the `session.step.*` events its plugin already receives. Nothing is estimated.
2. **Ledger.** Each model response becomes one line in a local, host-neutral file per session and agent in the git common dir. The message id makes a line unique, so streaming lines, repeated reads and forked copies are counted once.
3. **Event.** The lines added at a turn end are summed per model and sent as the new, additive event `harness.usage`. `session.id` is the root session, `agent.id` names the subagent.
4. **Roll-up.** When the conductor settles a task it reads the ledger of the task's worktree and prints tokens per task, phase, model and host, the subagent share, and the native cost where the host logged one.

## Outcome

Outcome: ready
Authority: issue #248, trusted by the conductor's start instruction ("its task file is the design approval"). What it leaves open ("To decide first") is decided by the rows "An open design choice that adds no dependency" and "A contract needs an additive extension" of `openspec/decision-policy.md`.
Assumptions (all probed on 2026-12-30; Claude Code 2.1.358, OpenCode 2.6.7):
- The turn-end payload of Claude Code holds no billing usage — probe hook on `Stop` and `SubagentStop`: it has `transcript_path`, `agent_transcript_path` and `context_window`, no per-model token totals.
- The transcript already holds the last message when the hook runs — the probe copied the files inside the hook: both `Stop` copies and the `SubagentStop` copy held the final response. One run with three hooks, so a late flush stays possible; the next turn end picks it up.
- Claude Code buckets are disjoint and lines repeat per content block — in about 40 sampled transcripts of this repository every line that repeats a `message.id` within one file had the same usage; `input_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens` and `output_tokens` are separate fields, and `output_tokens` includes thinking.
- Forks copy old responses — over 1549 transcripts, 7345 repeats of an id in another file; 7327 carry `forkedFrom`. The other 18 are caught in the roll-up by message id.
- Claude Code logs a native cost — the transcript line `cost-state` holds `totalCostUSD` and `modelUsage.<model>.costUSD`, cumulative for the session with its subagents (session 1cb82ed0: main plus subagents 678 448 output tokens, `cost-state` 698 997, the rest being calls no transcript shows). A fork starts at zero. It is written after the turn, so no `Stop` hook sees the last one.
- An OpenCode plugin receives usage for root and child sessions — probe plugin: `session.step.started` has `assistantMessageID` and `model`, `session.step.ended` has `cost` and `tokens {input, output, reasoning, cache {read, write}}`, for the child session too, before `session.execution.succeeded`.
- OpenCode buckets are disjoint and `reasoning` is not in `output` — a stored message has `total` = input + output + reasoning + cache; 25 of 7989 recent messages have more reasoning than output.
- Reading a whole transcript is affordable — the largest on this machine, 48 MB, parses in 0.35 s, the next, 38 MB, in 0.45 s.
Constraints:
- An event change is additive, acknowledged with a note under "Decided without you" (`.agents/hooked-rules/repo-harness-event-contract.md`, `openspec/specs/harness-event-contract`).
- Contract attributes are `string` or `int` only (`scripts/harness-contract.mts`).
- Reporting never fails or blocks a hook; nothing is sent without a usable endpoint (`openspec/specs/agent-hook-runtime`).
- Settle makes no write but its helper turn; every read is a recorded step that returns failures as values (`openspec/specs/conductor-tick`).
- Modules import only what `offers.api` lists; `execution` may use `hook-runtime`, not the reverse (`modules/*/module.json`).
- Bump `modules/hook-runtime/src/hook-runtime/tool.json` once; the conductor has no `tool.json`. Never edit `dist/` or `.agents/harness/`. Complexity at most 15, functions at most 80 lines, no wall-clock assertions in tests (`AGENTS.md`).

## Approach and alternatives

**Chosen: the hook runtime takes usage from the host's own record at turn end and keeps a ledger; the conductor reads the ledger.**

- *The conductor reads every host's log at settle, as tokburn does.* It needs no hooks, but it gives no event, puts host formats into the conductor, and has to open OpenCode's database (3.4 GB here). Rejected.
- *The conductor asks the telemetry receiver.* Sends are best effort and the receiver has no query contract, so a total could be short without a sign. Rejected.
- *`t3 usage tokens`.* It reports per day and model for the whole machine, not per thread. Rejected.

## Key Decisions

- **Read the log or ask the host:** each host's own record, whichever it offers: the transcript on Claude Code, the event stream on OpenCode. `source` on the event says which.
- **Buckets:** `input_tokens` (fresh), `cache_read_tokens`, `cache_write_tokens`, `output_tokens`. They sum to the total, so no total is sent. OpenCode's `reasoning` is added to `output_tokens`, as Claude Code already does.
- **Each event is a difference**, not a running total: a reader sums. A lost send makes the receiver's sum short, never the ledger's.
- **Only appended lines are sent.** When the ledger cannot be written nothing is sent, else every later turn end would send the same usage again.
- **The ledger is in the git common dir, one folder per session.** A session that moves between worktrees would otherwise be recorded in full in each. A session belongs to the worktree where its root agent first ended a turn, so a subagent that works in another checkout still counts for the run that started it.
- **Cost:** OpenCode logs it per response, so it is on the event and in the ledger. Claude Code logs it per session after the turn, so only the roll-up reads it, and says "partial" when responses follow the last `cost-state`.
- **Phase:** the run mark gets `phaseStartedAt`. The roll-up splits by it, so the hook runtime needs no knowledge of the conductor.
- **What a run covers:** every session that belongs to the task's worktree: the thread, its subagents, and reviewers started there as sessions of their own. A session of its own in another worktree is not covered, and the skill says so.

## Work decisions

Design: detailed — the ledger format, identity rules and ordering are shared by two modules and two hosts, so two implementers could differ.
Planning: detailed — the policy has no tasks-only row.
Execution: direct — the tasks build on each other's interfaces in one order, so no split has a concrete gain from concurrency.

## Review mode

Mode: batch
Source: criteria
- Downstream cost: holds — the risky assumptions were tested before the design; no later decision rests on an untested one.
- Reversible: holds — every contract, mark and spec change is an addition; ledger files are local and may be deleted.
- No staged review required: holds — no Ask or Stop row covers the planned work, and the owner asked for no staged review.
Re-check: holds (apply)
Batched review: 3 rounds, clean

## Decided without you

- Usage is taken from the host's own record at turn end and kept in a local ledger that the conductor reads at settle (see Approach).
- Review mode: `batch`, by criteria.
- Re-check: holds (apply)
- Batched review: 3 rounds, clean
- Reviewer: claudeAgent/claude-opus-5-6#medium for planning reviews (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- Contract note: adds the event `harness.usage`. `eventVersion` stays 1 and stored events stay valid. The agent-stats parser in `raidenyn/server-config` does not know the event until a parser is added there, and a reader must sum the records, since each holds only the usage since the one before.
- Reviewer: claudeAgent/claude-opus-5-6#medium for apply reviews, head review (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- OpenCode 2.7.0 gives a plugin no usage event for a session title, so the adapter records what the session's running total holds beyond the steps. A session not seen from its start, imported or moved takes its first total as the base.
- Whole-branch review: round 1 found 0 critical, 2 high, 4 low; the highs (an imported or moved OpenCode session counted twice) are fixed; round 2 of 5 is clean.
- Deferred low findings: the OpenCode running total depends on event order; a subagent transcript line flushed between the read and the ledger append is skipped; a response in two subagent transcripts is sent twice in `harness.usage` (the roll-up keeps one); a missing comma in `contracts/harness-events/README.md`.
- A session's ledger is claimed only when its root transcript is a file, so a turn with nothing to read leaves no folder.
- Head review, round 1: 0 critical, 1 high, 1 low, both fixed. A slow scan of many subagent transcripts could drop the root's usage record, and more than 32 records were cut from one send: the report deadline now starts after the reading, the records are sent in batches, and the ledger folder is looked up once.
- Head review, round 2: clean.

## Open Questions

None.
