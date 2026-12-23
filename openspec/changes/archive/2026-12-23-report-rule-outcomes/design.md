## Context

The rule engine (`modules/rule-engine/src/rule-engine/handler.mts`) decides deliveries, denials and stop blocks. `lib/deliver.mts` holds the pure decision (`decide`), and the handler runs it once unlocked and again under the ledger lock. The hook runtime gives every handler `ctx.report(records)`, accepts it only while the call is open, and sends the records after the host has its answer: a detached sender on Claude Code, the plugin process on OpenCode. Only the verify gate uses it today.

The owner's decision, the evidence for the assumptions and the constraints are in `brainstorm.md`.

## Goals / Non-Goals

**Goals:**

- One record per rule and event for each outcome in the table of `brainstorm.md`, on both hosts.
- No change to any decision, text, ledger entry or timing guarantee of the engine.
- A contract entry, examples and tests that prove the record through the real builder.

**Non-Goals:**

- Judging whether an agent followed a delivered rule.
- The receiver's parser, storage and report (`raidenyn/server-config`).
- Records for plug-in guards, for skipped deliveries or for the engine's own failure notices.

## Decisions

### D1. The outcome is part of the decision

`decide` returns `outcomes: RuleOutcome[]` beside `result` and `ledger`. The value that travels through `withLedger` becomes `Decided` (`result` and `outcomes`), so the outcomes always belong to the decision whose result is returned: the locked one when a lock was taken, the unlocked one otherwise. An event that expired yields no value, and so no outcome. Deriving outcomes from the ledger afterwards was rejected: it cannot tell a first delivery from an old one, nor see proofs that held.

- `skill` wins when one event matched a rule by a skill and a command.
- Only rules whose text was included are `delivered`, or `denied` at `gate`. A rule left out by the 9000-byte cap did not act; the same holds for a stop block (D3).
- A deny-once rule confirmed by its retry is `passed` although `result` is null.

### D2. Proof gates are reported by the handler, not by `decide`

`gatedCommand` already holds the applying rules and the resolved proofs, and it denies even when the ledger lock is lost. It adds `proofOutcomes(applied, proofs)` once, right after the proofs resolve, and `decide` returns no outcome for a rule with `requires`. The lost-lock path is then reported without a second branch, and no rule is counted twice.

A proof that timed out or is not registered also denies and is reported `denied`: the runtime returns both as failure text, so the engine cannot tell them apart. The metrics reference states this.

### D3. Collected per call, reported once

`Env` is built for each `handle` call and gains an empty `outcomes` array. Each path pushes to it, and `handle` reports after `handleEvent` returned. A call that throws reports nothing. `ctx.report` is optional and its failure is swallowed, so telemetry can never change the engine's answer.

- Protected edit: one `denied` per rule that protects a touched path, from `protectedRules(rules, files)`, which `protectedDenial` also uses.
- Turn end: `blocked` once per rule whose text is in the block, also when two stops list the same rule. `stopText` returns `included` beside the text, as `capped` does, and `blockText` stays its text alone. A rule the cap left out is not reported, even though its stop blocked. The rule names travel inside the engine and are taken off before the block goes to the runtime.

### D4. Record

`outcomeRecords(outcomes, ctx, nowMs)` in `lib/outcomes.mts` builds the records: name `harness.rule`, fields `rule`, `moment` and `outcome`, and `timeMs` from a positive `hostCreatedAt`, else a positive `receivedAt`, else `nowMs`. The contract's time source is `record` (D5). `rule` is the file name without `.md`, so a repository rule and a shipped rule of the same name count together, as the engine treats them.

The types come from the `telemetry` module, so `rule-engine` lists it in `uses`, as `verify-gate` does; the module table in `module-structure` changes with it.

### D5. Contract

`contract.json` gains the event with fixed sets for `moment` and `outcome`, and the pairs in the `rule` texts. The two sets are not crossed mechanically; the engine's tests pin the pairs.

The event's time source stands in its own entry, `events["harness.rule"].timeSource`, and `envelope` does not change. The guard and the hooked rule treat every envelope change as one that needs a raised `eventVersion`, so a new key in `envelope.timeUnixNano.sources` would fail `check`. Letting the guard accept such a key was rejected: it loosens the check that judges this very change. Raising `eventVersion` was rejected: nothing a reader of the two existing events relies on changes. The cost is two places for a time source, which the contract's README states; a later change of `timeSource` is caught by the unit contract test and the fingerprint, not by the comparison with the base.

`modules/rule-engine/tests/integration/contract.test.mts` proves the built hook posts the record, and joins the fingerprinted contract tests in `scripts/harness-contract.mts` and `scripts/affected.mts`.

### D6. Metrics

`references/metrics.md` gains a section apart from the seven existing metrics. It says plainly that no `agent-stats` section shows them yet, and names the follow-up issue. Definitions:

- **Attempts caught**: `denied` at `protect` and `proof`, per rule. For `proof` the rate is `denied / (denied + passed)`; `protect` has no denominator, because an edit that touches no protected path is not an event of the rule.
- **Repeated denials**: more than one `denied` of one rule in one session and agent.
- **Deliveries and first-match denials**: `delivered`, and `denied` at `gate`; reach, not compliance.
- **Per PR and version**: join by `session.id` to the session's latest branch and to `harness.versions`.

## Risks / Trade-offs

- [A denial is read as disobedience] → `moment` separates the kinds, and the metrics reference says what each denial means.
- [A sender process per reporting event on Claude Code] → it starts only when a rule acted and an endpoint is set, after the host has its answer; deliveries and deny-once gates act once per context and trigger.
- [Work an agent never tried is invisible] → stated in the metrics reference: the data counts caught attempts, not silent omissions or shell writes that a protected path does not see.
- [A block superseded on OpenCode is still reported] → same limit as `block_n` of the verify gate; stated in the contract.
- [Records are lost until the receiver knows them] → the follow-up issue; nothing breaks meanwhile.

## Migration Plan

Merge, release, then a separate `chore` pull request pins the harness here with `node scripts/harness-pin.mts <version>`. Rollback is a release without the report; the receiver needs no change.

## Open Questions

None.
