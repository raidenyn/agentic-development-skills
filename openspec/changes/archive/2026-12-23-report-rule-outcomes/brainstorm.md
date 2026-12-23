## Design Summary

Issue #225 asked for a synthetic eval of how often an agent skips a rule. The owner replaced it with telemetry
on real work: the rule engine sends one `harness.rule` record for each rule that acted on an event, so real
sessions, and through their branch real PRs, show how often an agent ran into a rule and what happened next.

- **Event.** `harness.rule` with the shared attributes (`event.name`, `event.version`, `session.id`, `agent.id`,
  `agent.host`) and three of its own: `rule` (the rule file's name without `.md`), `moment` and `outcome`.
- **Pairs.**

  | `moment` | When | `outcome` |
  |---|---|---|
  | `skill` | the rule's text came with a skill call, a skill file read or a `/<skill>` prompt | `delivered` |
  | `command` | the text came after a successful matching command | `delivered` |
  | `gate` | a deny-once gate (a rule without `requires`) | `denied`; `passed` for the retry that confirms it |
  | `proof` | a gate with `requires` | `denied` while a proof fails; `passed` on each matching command whose proofs hold |
  | `protect` | an edit call touched a protected path | `denied` |
  | `stop` | a turn end was blocked with the rule's text in the block | `blocked` |

- **Path.** The handler collects outcomes during one call and hands them to the runtime's existing `ctx.report`
  once, after the result is decided. The runtime already sends such reports for every hook event on both hosts.
- **Reading it.** `denied` at `protect` and `proof` is an attempt to break the rule that the harness caught: the
  observable form of a rule escape. `denied` at `gate` says nothing about compliance, because a deny-once gate
  denies the first match whatever the command holds. `delivered` says only that the text arrived.
- **Out of this repository.** `agent-stats` drops the event today, so nothing is stored until its parser and
  report exist. That is a follow-up issue in `raidenyn/server-config`.

## Outcome

Outcome: ready
Authority: the owner's decision of 2026-12-23 in the task's T3 thread, quoted in Key Decisions.
Assumptions:
- A handler's report is sent for `tool.before`, `prompt` and `turn.end`, not only where the verify gate reports —
  `claude.mts` calls `startSender(result.reports)` for every dispatch, with and without output;
  `opencode-dispatch.mts` calls `sendReports(out.reports)` for every dispatch.
- The rule engine reports nothing today — `ctx.report` is called only in `modules/verify-gate/src/verify-gate/lib/report.mts`.
- A new event is an additive contract change while the envelope stays as it is — `scripts/harness-contract.mts` accepts
  a new event, but reports any changed envelope key as a break, a new entry in `timeUnixNano.sources` included; so the
  event declares its own `timeSource` (tried in a scratch copy: `check` exits 0). `openspec/decision-policy.md` says
  "A contract needs an additive extension: Decide".
- The current receiver tolerates the event — server-config `agent_stats/harness.py` `collect` counts an unknown event
  name as an `(other)` shape and returns.
- A session can be matched to a PR — `agent-stats` keeps the latest branch per session (`session_branch`) and reports
  by `--branch`.
- Volume is low — a deny-once rule and a delivery act once per agent context and trigger; only proof gates and
  protected edits repeat.
Constraints:
- Contract, examples, contract tests and guard move together; tell the owner before `acknowledge`, here under
  "Decided without you" — `.agents/hooked-rules/repo-harness-event-contract.md`.
- Source in `modules/`, bump `tool.json` once, never edit `dist/` or `.agents/harness/` — `AGENTS.md`.
- Functions at most 80 lines and complexity 15, no suppression — `biome.json`.
- The engine's own files name no plug-in, guard or shipped rule — `modules/rule-engine/tests/unit/stands-alone.test.mts`.
- Tests never assert on wall-clock time; unit tests start no outside program — `AGENTS.md`.
- `agent-harness-telemetry/SKILL.md` names neither the hook runtime skill nor the verify gate skill — `telemetry-guidance`.

## Approach and alternatives

Chosen: rule outcomes from real sessions (above).

- **Synthetic eval with two arms.** The issue's request. A pilot of 4 headless runs worked technically (9 to 15 s and
  $0.05 to $0.07 each) but showed no escape in either arm. It measures invented tasks, costs money per run, and the
  owner preferred real PRs.
- **Derive outcomes in `agent-stats` from the hosts' own records.** Needs no change here, but a stored denial names no
  rule, and command text is not stored.
- **Aggregate the ledger files on disk.** They hold deliveries and deny-once gates only: proof passes, repeated
  denials and protected edits leave no countable trace, and they never leave the machine.

## Key Decisions

- **2026-12-23, owner: measure real sessions and PRs, not a synthetic eval; drop the prose-versus-hook comparison.**
  Owner: "Can we just be sure we have enough telemetry to collect all nessesary stats and analyze on real PRs?", then,
  to the proposal with the event, its fields, the metrics and the server-config follow-up, "yes, replace the eval with
  rule telemetry". What is lost was stated before the answer: real sessions have no prose-only group, so the paper's
  84 to 86% cannot be compared directly.
- `moment` separates `gate` from `proof`, because the two denials mean different things.
- A proof gate also reports `passed`, which gives its denials a denominator. A command that matches an already
  delivered deny-once gate reports nothing: broad gates match often and the record would say nothing new.
- `passed` means this rule let the command go. Another rule may have denied the same call.
- Plug-in guards that deny without a rule are not rules and send nothing.
- No command text, file path, rule text, proof name or proof failure text is sent.
- Times follow `harness.verify_run`: host time, else receipt time, else the clock. No `time_source`: the metrics are per
  session, branch and version, not per turn.

## Work decisions

Design: detailed — which outcomes count, and where in the locked delivery path they are collected, can be read two ways without a stated contract.
Planning: detailed — no row of the decision policy allows tasks-only planning.
Execution: direct — each task builds on the types and records of the one before it, so no split passes the delegation test.

## Review mode

Mode: batch
Source: criteria
- Downstream cost: holds — the event's shape was settled with the owner, and the later artifacts only apply it.
- Reversible: holds — only added requirements and full-text modifications; no migration, removal or rename.
- No staged review required: holds — the policy marks the additive contract extension "Decide", and the owner asked for no staged review.
Re-check: holds (apply)
Batched review: 3 rounds, clean

## Decided without you

- Review mode: `batch` (criteria).
- Re-check: holds (apply)
- Batched review: 3 rounds, clean
- Reviewer: claudeAgent/claude-opus-5-6#medium for planning reviews (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- Reviewer: claudeAgent/claude-opus-5-6#medium for apply reviews, head review (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- The contract gets an additive event, `harness.rule`; `eventVersion` stays 1.
- `harness.rule` declares its time source in its own event entry, not in `envelope.timeUnixNano.sources` beside the other
  two events: an envelope change needs a raised `eventVersion`, and neither the guard nor its rule is loosened for this.
- A deny-once gate's later matches, plug-in guards and a rule's proof names are not reported.
- What the contract change may break: stored `harness.versions` and `harness.verify_run` records are unchanged. The
  agent-stats parser does not know `harness.rule`: it counts the record as an unknown shape and stores nothing until
  server-config adds a parser.
- Apply: the handler reads the clock and reports only when a rule acted, so an event with no outcome reads the clock as before.
- Apply, whole-branch review: 2 rounds, no critical or high finding. Its three low findings were fixed; one was a spec gap (an expired event could report a `passed` proof).
- Follow-up created, as approved: https://github.com/raidenyn/server-config/issues/18 (Backlog, blocked by #225).
- Head review round 1: one low finding, fixed: the marketplace description of `agent-harness-telemetry` now matches the skill's.
- Merge of main (#231): acknowledged the contract again. Merges two additive changes: the event harness.rule, and the optional int attribute flagged_files on harness.verify_run. eventVersion stays 1 and stored events stay valid. The agent-stats parser does not know harness.rule until server-config adds a parser, and a pass rate that ignores flagged_files counts a flagged run as passed.

## Open Questions

None.

## Questions to the owner

### 2026-12-23: Scenario load, first run and publication of the eval

Asked with the question tool: how hard the scenarios should push, which host, model and repetitions to run first, and
whether the result becomes a public benchmark. The owner dismissed the tool's question and asked instead: "Can we just
be sure we have enough telemetry to collect all nessesary stats and analyze on real PRs?"

### 2026-12-23: Replace the synthetic eval with rule telemetry on real sessions and PRs

Question: should the change replace the eval with a `harness.rule` event, metrics and a server-config follow-up, and
drop the prose-versus-hook comparison? Recommendation: yes. Answer: "yes, replace the eval with rule telemetry".
