## 1. The head-review check

- [ ] 1.1 Add `src/hooked-rules/lib/head-review.mts` (types in `head-review.types.mts`) with `checkHeadReview` and the record parser, by design D0–D5 and D11 and the `head-review-coverage` requirements "Head-review check" through "Head-review check: time"; unit tests in `lib/head-review.test.mts` with a fake runner cover each scenario of those requirements (record, scope, PR repository, head moved, exempt commits, failure texts, Git older than 2.38 via `merge-tree` exit 129, truncation, timeouts, refs deleted).
- [ ] 1.2 Add `tests/integrations/hooked-rules/head-review.test.mts`: real `git` repositories (a bare `origin` with `refs/pull/<n>/head`) and a fake `gh` on `PATH` cover a covered head, receipts after the record, a clean base merge, a hand-resolved base merge, a feature-branch merge, a rebased branch, two checks of two PRs at once in one checkout, and the private refs being removed.

## 2. The gate in hooked-rules

- [ ] 2.1 Add `segmentSpans` to `lib/deliver.mts` and the selector reader (design D2, D6, D11; spec "Head-review selector from the segment" and its two follow-ups) (the reader re-runs the matched gate with `exec` on the segment, on a copy of the regex without `g` or `y`, to find where the match ends) with unit tests for every listed form, `-R` after `pr` and after the subcommand, `--subject --help`, `"$N"`, `--` and a second argument.
- [ ] 2.2 Resolve `head-review` as a reserved built-in in `gatedCommand` (design D5, D6): widen `Ctx` with `spawn`, add the factory's `runner`, run one check per distinct selector and `-R` in parallel with the runtime proofs under the same cutoff, join the failures, keep `names` for the fail-closed text; handler tests cover the MODIFIED and ADDED `hooked-rules-delivery` scenarios ("Reserved name not asked of the runtime", "One head-review check per PR", "No runner", "Injected runner in tests", "Two PRs, one failing", "Not a Superspec PR").
- [ ] 2.3 Add `.agents/hooked-rules/repo-head-review-ready.md` (design D7, spec "Head-review rule in this repository"), regenerate the pointer block with `node .agents/harness/hooked-rules/cli.mjs pointers`, and test the pattern in `tests/integrations/hooked-rules/delivery.test.mts`, where the repository's own rules are tested (gated forms, exempt forms, mentions; the rule added to the no-blow-up loop with the `"("`×60000 and `gh pr -R x`×26 inputs).

## 3. CLI and CI

- [ ] 3.1 Add the `head-review` command to `src/hooked-rules/cli.mts` (design D8, spec "Head-review CLI command"): `--pr`, `--ci`, `--repo DIR`, the `execFile` runner with the 1 MiB limit mapped to `truncated`, the new USAGE line, exit codes; argument parsing moved out of `main` into its own function so `cli.mts` stays within its Biome limit; existing CLI tests updated for the new USAGE line; tests in `tests/integrations/hooked-rules/` for a pass, a notice, a draft with `--ci`, a failure, and `install --pr 5`, `head-review --pr` without a value and `head-review --check` rejected with the usage text (exit 1).
- [ ] 3.2 Add `.github/workflows/head-review.yml` (design D9, specs "Head-review workflow in this repository" and its steps) with action SHAs pinned as in `pr-title.yml`, and `scripts/head-review-workflow.test.mts` matching its key lines.

## 4. Docs, version and install

- [ ] 4.1 Add item `C16. Review covers the merged head` after C15 in `skills/harness-audit/SKILL.md` (design D10, `harness-audit-checklist` delta), with no concrete tool named and every earlier ID, title and priority unchanged.
- [ ] 4.2 Document in `skills/agent-harness-hooked-rules/SKILL.md` the built-in `head-review` proof, the rule, the CLI command, the workflow to copy, and the open paths, the exempt-word case and the self-attested record (specs "Head-review known open paths", "Head-review exempt words in option values", "Head-review record is self-attested"), the details in a new `references/head-review.md` linked from the skill; list the same open paths, and the owner settings (`head-review` as a required check of the `main` ruleset, guarding `.github/workflows/`, the superspec fork follow-up), under "Decided without you" in `brainstorm.md`, so finalize copies them into the PR body.
- [ ] 4.3 Bump `version` in `src/hooked-rules/tool.json` to `0.9.0`, run `pnpm run harness:update`, then `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check`, all passing.

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
