## 1. Runner contracts

- [x] 1.1 Validate both config forms and dependency graphs; prove legacy defaults and hashes remain stable. (evidence: levels.test.mts, unit suite, typecheck and lint at 5fb0ef30)
- [x] 1.2 Capture Git inputs and implement atomic per-command baselines; prove pending paths, retries, resets and worktree isolation. (evidence: baselines.test.mts, tier-tree.test.mts, unit suite, typecheck and lint at be95bf8b)
- [x] 1.3 Schedule concurrent checks with dependencies, isolated files and bounded cleanup; prove ordering and deadlines. (evidence: schedule.test.mts, run.test.mts, unit suite and verify-gate integration tests at 6fc1fb2b)

## 2. Entry points and evidence

- [x] 2.1 Combine runner, CLI and proof lookup; prove stable reuse, incomplete-run rejection and clean HEAD binding. (evidence: tier-run, cli-verify, verify-proof and verify-handler integration tests, unit suite at 454ec850)
- [x] 2.2 Route hooks and account for concurrent failures; prove trigger selection, limits, refunds and notice behavior. (evidence: verify-handler, verify-hosts and ledger-worktree integration tests, unit suite at 14bbde2c)
- [x] 2.3 Report aggregate hook outcomes; prove one privacy-safe event and correct suppression and phases. (evidence: report.test.mts, telemetry, contract and verify-handler integration tests, contract:check at 0215c0c5)

## 3. Adoption

- [x] 3.1 Document and test wrapper, related-test onboarding, budgets and PR protection; verify built tool and compatibility. (evidence: tier-pr-proof, cli-verify, both skill doc tests; 1287 integration tests, unit suite, typecheck, lint, module, contract, skill and plugin validation at c2ab957e)

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
