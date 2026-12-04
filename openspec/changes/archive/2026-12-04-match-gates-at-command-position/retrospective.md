# Retrospective: match-gates-at-command-position

## Evidence

- Branch `feat/apply-openspec-issue-131`, implementation `39fccbe0..f5bb0b44`; receipt `2fe7ed28`.
- `pnpm run check` on the receipt head: 867 tests, 867 pass, 133.6 s.
- `openspec validate --all --json`: 27 items, 27 valid; three non-blocking long-requirement warnings on this change.
- Task reviews: five per-task reviews on Claude Opus 5.5 plus a whole-branch review (xhigh) and a scoped re-review. All task verdicts ended clean.

## Wins

- Masking the command before every rule regex fixes both #131 cases for every rule, including rules other repositories wrote; anchoring the shipped patterns also removes the unquoted-mention false positives.
- The reviews caught two real fail-opens the tests did not: a substitution escaping an unquoted heredoc body, and a backslash-newline after a heredoc opener starting the body one line early.
- The scanner stayed linear: adversarial 60–300 KB inputs mask in 4–68 ms, and every new shipped pattern joined the no-blow-up test.
- The branch kept the repository's own verify gate green throughout, including after the vendored-copy mismatch the build created.

## Misses

- The plan missed that the build emits every module, so a new unimported module still changes the shipped asset and the vendored-copy test; the installed copy had to be synced early.
- The plan missed the fifth, regex-escaped `0.7.1` in the CLI version test.
- The first scanner passed its tests but had a real fail-open on a heredoc continuation line; the final review found it.
- Three documentation-precision minors are parked: the guide's stated reasons for the quoted-assignment and nested `-C` misses, and design D1's "arithmetic closer" wording for a bare `((…))#`.

## Plan deviations

- Ran `pnpm run harness:update` at 0.7.1 after Task 1, not only at 0.8.0 in Task 5, to keep the vendored check green.
- Anchored the example rule's `commands` pattern as well as its `gates`, because the spec binds the example rule and names both.
- Added one final fix wave after the whole-branch review (scanner fixes and docs); one scoped re-review followed, with no second wave.
- Documented the quoted-assignment, `xargs` and nested `-C` misses instead of widening the prefix across every shipped rule and the design.

## Skill and workflow compliance

- `subagent-driven-development` with a fresh implementer per plan task and TDD evidence for each code task; per-task reviews, one final review, one fix wave, one scoped re-review.
- `openspec-apply-change` receipt and `openspec-verify-change` checks recorded in `apply.md` and `verify.md`; the finalize ship flow started after `PASS_WITH_WARNINGS`.

## Surprises

- The deny-once commit gate fires again in a fresh context after a rule file changes, because the rule's sha256 changed.
- The full check is 867 tests and about 134 s; the verify cache makes reruns much faster.

## Promote candidates

- Commit a property/fuzz test for `maskCommand` (length, newlines, idempotence); the implementer ran 20,000 cases locally but did not commit them.
- Add a test that the hooked-rules skill's example gate byte-equals the shipped commit gate, so the guide cannot drift.
