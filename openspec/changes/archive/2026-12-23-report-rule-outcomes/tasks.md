## 1. Rule engine outcomes

- [x] 1.1 `decide` returns the outcome of every delivery, deny-once denial and confirmed retry, and `proofOutcomes` and `protectedRules` name the rules behind a proof gate and a protected edit; the unit tests in `lib/deliver.test.mts` pass and no existing decision test changes its expectation (evidence: lib/deliver.test.mts 16/16 and typecheck at 1083dd43)
- [x] 1.2 The handler reports one `harness.rule` record per acting rule through `ctx.report`, once per event, for all six moments, the lost-lock denial included; the handler tests pass, `rule-engine` is version 0.2.0 and `pnpm run check:modules` passes (evidence: unit and rule-engine integration tests, check:modules at 6fa3c356)

## 2. Contract

- [x] 2.1 `contract.json`, its README and the example bodies describe `harness.rule`, and `tests/unit/harness-contract.test.mts` proves every field, value and the time source through the real builder, with `envelope` unchanged (evidence: harness-contract and telemetry unit tests, guard check at 78f839e2)
- [x] 2.2 An integration contract test shows the built hook posting a rule's denial to a receiver; the guard fingerprints that test, a full verify run selects the guard for it, and the change is acknowledged with the note in `brainstorm.md` (evidence: integration contract test, affected and guard tests, guard check at 1aa6fb1f)

## 3. Guidance

- [x] 3.1 A follow-up issue in `raidenyn/server-config` asks for the `harness.rule` parser and report, is on the board in Backlog and is blocked by #225 (evidence: raidenyn/server-config#18 read back at d0bf0c1d)
- [x] 3.2 The telemetry skill lists `harness.rule` in step with the contract and defines the rule metrics, and the rule engine skill says what the engine sends; `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` pass (evidence: pnpm run check exit 0, skills validate and plugin validate at c234b711)

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
