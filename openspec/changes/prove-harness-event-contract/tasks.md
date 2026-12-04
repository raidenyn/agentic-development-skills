## 1. Contract and examples

- [x] 1.1 Write `contracts/harness-events/contract.json` and `README.md` from the code on `main` (design D1); write the list of differences from the RFC field reference into `openspec/changes/prove-harness-event-contract/rfc-differences.md`, and copy the 19 unproved cells of the attempt-1 matrix into `openspec/changes/prove-harness-event-contract/coverage-gap.md`, each marked producer (this change) or receiver (server-config#17).
- [x] 1.2 Write `src/shared/lib/harness-contract.test.mts` (design D3, unit part) with the case table, then generate `contracts/harness-events/examples/**` and `examples/index.json` from the real builders and `postRecords` (design D2); the tests pass against the checked-in files and check contract ↔ index coverage.

## 2. Real-run contract tests

- [x] 2.1 Add `tests/integrations/verify-gate/contract.test.mts`: `signal`, `spawn-error`, `timeout`, `task` trigger, subagent `agent.id`, phase names and `cached` `0`, and no record for an aborted run (design D3).
- [x] 2.2 Add `tests/integrations/hook-runtime/contract.test.mts`: `build.config` from a configured `buildFiles` equals the expected hash (design D3).

## 3. Guard

- [x] 3.1 Add `scripts/harness-contract.mts` (`check [--base <ref>]`, `acknowledge`) and `scripts/harness-contract.test.mts` for the fingerprint, the contract diff and the note rule (design D4); write the initial `acknowledged.json`.
- [x] 3.2 Wire the guard: `contract:check` in `package.json` and in `check`; `CONTRACT_CHECK` selection in `scripts/affected.mts` and in `fullUnits()` of `scripts/verify.mts`, with tests in `scripts/affected.test.mts` and `scripts/verify.test.mts`; add the `code-quality-checks` delta's behaviour.
- [x] 3.3 Add `.agents/hooked-rules/repo-harness-event-contract.md` (gate-only, before `acknowledge`) and refresh the `AGENTS.md` pointer block; `pointers --check` passes.

## 4. Evidence

- [x] 4.1 Record the PR evidence in `openspec/changes/prove-harness-event-contract/evidence.md`: the coverage table (every field and value → its test, the 19 cells of the attempt-1 matrix marked), and the demonstration (rename `exit_kind` in a scratch copy: the `check` output and the failing tests), then restore; run `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check`.

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
