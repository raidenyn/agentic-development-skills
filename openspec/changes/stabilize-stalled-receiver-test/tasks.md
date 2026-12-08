## 1. Make the three-file patch test stable

- [ ] 1.1 Rewrite the test in `tests/integrations/verify-gate/telemetry.test.mts` without sleeps, with the checks of design D1 to D4
- [ ] 1.2 Record in `evidence.md` 10 passes in a row with every core busy, and the failing output for a file that is not run and for a context text that differs; commit the test and the evidence before group 2 starts

## 2. Document timing tests

- [ ] 2.1 Add the section "Timing tests" to `README.md` (design D5): the two commands and the table
- [ ] 2.2 Run both commands as written in the README, record their output in `evidence.md`, and commit

## 3. Checks before the pull request

- [ ] 3.1 `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .` pass
- [ ] 3.2 Push the branch, and check the README section in the GitHub app on a physical iPhone, with a screenshot as evidence (design D6); without a reachable iPhone, park the task and open no pull request

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
