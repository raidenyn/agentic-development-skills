## 1. Make the three-file patch test stable

- [x] 1.1 Rewrite the test in `tests/integrations/verify-gate/telemetry.test.mts` without sleeps, with the checks of design D1 to D4
- [x] 1.2 Record in `evidence.md` 10 passes in a row with every core busy, and the failing output for a file that is not run and for a context text that differs; commit the test and the evidence before group 2 starts

## 2. Document timing tests

- [x] 2.1 Add the section "Timing tests" to `README.md` (design D5): the two commands and the table
- [x] 2.2 Run both commands as written in the README, record their output in `evidence.md`, and commit

## 3. Checks before the pull request

- [x] 3.1 `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .` pass
- [x] 3.2 Push the branch, and check the README section in the GitHub app on a physical iPhone, with a screenshot as evidence (design D6); without a reachable iPhone, park the task and open no pull request — waived by the owner on 2026-12-08: no iPhone was available, and the owner asked for task 3.2 to be recorded as waived and the pull request opened

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
