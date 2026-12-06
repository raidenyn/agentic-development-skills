## 1. Regression test

- [x] 1.1 Add `tests/integrations/project-conductor/attempt-print.test.mts`: pull the item-facts, Claim read-back and Restart facts fences out of `run-github.md`, run them with `jq` on item JSON written as text with `"number": 1.0` (and `2.0` through both the Claim read-back and the Restart facts, and an unset "Attempt"), and assert `attempt=1`, `launch-key=o/r#1 attempt 1`, `attempt=2`, `attempt=` in the facts and `attempt=null` in the Claim read-back; run it and see it fail on the current doc

## 2. Print the attempt as a whole number

- [x] 2.1 In "The facts of one item", print `attempt=` with `(.attempt.number | if . == null then "" else floor end)` and the launch key with `(.attempt.number // 1 | floor)`
- [x] 2.2 In the Restart facts, print `attempt=` with the same whole-number form; in the Claim read-back use `(.attempt.number | if . == null then . else floor end)` so Release write 3 still reads `attempt=null`
- [x] 2.4 Added in apply (whole-branch review): a Switch facts fence that prints `attempt=` as a whole number; the Apply message's `<attempt>` and Stop's `<Attempt>` are taken from it, with the test `switch facts print attempt=1 for 1.0`
- [x] 2.3 Confirm no other jq in `skills/` prints `.attempt.number` raw (`grep -rn 'attempt.number' skills/`), and the new test passes

## 3. Checks

- [x] 3.1 Run `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check`, and fix what fails

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
