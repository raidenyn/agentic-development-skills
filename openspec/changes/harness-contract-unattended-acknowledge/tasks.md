## 1. Guard off the edit plan

- [x] 1.1 In `scripts/affected.test.mts`, change the three contract tests so an edit of `scripts/harness-contract.mts`, `tests/integrations/verify-gate/contract.test.mts`, `contracts/harness-events/contract.json` or `contracts/harness-events/README.md` plans no `CONTRACT_CHECK` (the folder edits still plan `src/shared/lib/harness-contract.test.mts`), and add a case that `planChecks(['scripts/harness-contract.mts'], 'full', root)` includes `CONTRACT_CHECK`; run them and see the edit cases fail
- [x] 1.2 In `scripts/affected.mts` `staticChecks`, add `CONTRACT_CHECK` only in `full` mode; keep the contract unit test for an edit under `contracts/harness-events/`; update the comment above `CONTRACT_FILES`; run `node scripts/unit-tests.mts scripts/affected.test.mts scripts/verify.test.mts`

## 2. Rule and README

- [x] 2.1 In `.agents/hooked-rules/repo-harness-event-contract.md`, add the conductor-run paragraph (note under "Decided without you" in the change's `brainstorm.md` and in the PR body once it exists, the same text as `--note`, acknowledge when a full verify run blocks rather than after each edit, a raised `eventVersion` stops by the decision policy) and replace the last line with where the check runs: the full verify run (turn end and ticked tasks, so before a push), `pnpm run check` and PR CI, not after each edit; keep the frontmatter and pointer unchanged
- [x] 2.2 In `contracts/harness-events/README.md` "Changing the contract", say the same about a conductor run's note and where the check runs

## 3. Checks

- [ ] 3.1 Run `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check`; confirm `node scripts/harness-contract.mts check` passes without a new acknowledgement

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
