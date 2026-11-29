# Retrospective: add-function-complexity-limit

## Wins

- The legacy baseline is exact. An independent measurement of the 24 overridden files matched every
  rule and value in `biome.json`, with no headroom. New code cannot slip above the general limits.
- The verify hint is tested at both levels: a pure unit test for the matcher and spawned-script tests
  that pin the exact stderr for each rule, both rules, and no hint.
- The rule text has one source of truth. The four-way comparison of the behaviour bullets (repo rule,
  generic part, hooked-rule form, path-scoped form) was identical by sha256, and the rule body has no
  number to drift.
- The final review re-measured the baseline and checked the hint against real piped Biome output, not
  just the test stubs.
- All checks are green on the final tree: `pnpm run check`, the Python suite, the verify gate and
  `openspec validate`.

## Misses

- Three audit items still named SuperSpec/Superpowers after the de-tooling pass. The task review caught
  them; they were fixed in one round.
- The audit Procedure's step 4 still said "a named tool is young" after step 5 said no item names a
  tool. The final review caught it.
- The path-scoped template repeated its lead-in line and was ambiguous about scope keys across hosts.
  Both were fixed in the final wave.

## Plan deviations

- The `AGENTS.md` limits line was placed by Task 3 instead of Task 6.1, because both tasks mandated the
  same line (pre-flight ruling).
- A3's `Applies when` is now "≥2 languages" without the Claude Code condition, which follows from the
  host-neutral requirement.
- Task 1's bite test rebuilds the generated assets after reverting the temporary `src/` edit, so the
  tree stays clean.
- The final fix moved the instruction-docs check from Procedure step 4 into step 5.

## Skill/workflow compliance

- Subagent-driven development: one implementer per plan task, a task review after each, a fix loop for
  the one failed review, and a final whole-branch review.
- TDD for Task 2: failing integration tests first, then the helper, then the unit test.
- Verify ran on the final tree before the push; the apply and verify receipts record the range and the
  task count.

## Surprises

- Biome counts a function's logical lines, not the lines from its signature to its closing brace: a
  92-line probe failed at 80, and a function that looks longer in the file can still pass.
- The verify gate's turn-end run can fail mid-task while a rule is being introduced; the transient
  failures on Tasks 1, 3 and 5 were expected and cleared by the next step.
- `pointers --check` fails between adding a hooked rule and regenerating the block, so those two steps
  must stay together.

## Promote candidates

- A check that an override in `biome.json` never goes up, compared with the base branch.
- A `paths` trigger for hooked rules, so the rule can reach quick fixes and subagents without a
  third-party plugin.
- A Python linter for `scripts/skills.py`, so the same limit reaches the Python code.
- A mechanical check that no `harness-audit` item names a product, using the concrete-tool definition.
