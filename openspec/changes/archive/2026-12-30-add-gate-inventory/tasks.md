## 1. Licence

- [x] 1.1 `renderTemplate` with an optional licence, the tool's `new --license`, and `license: MIT` from this repository's `new`; `tool.json` of `skill-authoring` at 0.3.0. Outcome: unit tests cover a plain and a quoted licence read back by the shared reader, no licence, a blank one that writes nothing, and that both generators write the same file for `MIT`. (evidence: unit tests and verify gate at 65b676b9)
- [x] 1.2 `checkLicense` in the shared convention code, called by `validate` with its errors and by the tool's `check` with its warnings. Outcome: unit tests show the same message from both, exit 1 from `validate` and exit 0 from `check`, for a missing, a blank and a non-string value; every `modules/*/skills/*/SKILL.md` has `license: MIT`, so `node scripts/skills.mts validate` reports 0 errors; the fixtures of the `validate`, `new` and `build-pages` tests carry a licence except those that test the finding; a skill scaffolded by `node scripts/skills.mts new` passes `validate`. (evidence: unit tests, skills validate and skills.test integration at 9bfd3bfd)
- [x] 1.3 The text of the `skill-authoring` skill: the licence row in the table of conventions, `--license` under "Create a skill", and the warning. Outcome: the skill's content test and `node scripts/skills.mts validate` and `scan` pass. (evidence: skill-authoring.test, skills validate and scan at 5bd824a0)
- [x] 1.4 MIT for the repository: `LICENSE`, `README.md`, and the convention in `AGENTS.md` within its line cap. Outcome: the unit test that reads every skill asserts `license` is `MIT` and that `LICENSE` starts with `MIT License` and holds the copyright line; a `build-pages` test asserts that a catalog `SKILL.md` keeps its `license` line beside the release stamp; the instruction-file lint passes. (evidence: validate and pages tests, instruction-files lint at f9a1cffa)

## 2. Missing negative controls

- [x] 2.1 `tests/integrations/scripts/code-checks.test.mts`: Biome with this repository's rules and `tsc` with its compiler options, each over bad and clean files. Outcome: the test passes; it names both function-limit rules and `TS2322`, and it fails when a limit in the copied configuration is raised above the fixture, tried once by hand. (evidence: code-checks.test, red once with the limit raised, at 02cc1790)
- [x] 2.2 The run that ends right over a forbidden step, in `tests/integrations/rule-engine/shipped-rules.test.mts`. Outcome: the hook denies the edit, the tool's `check` exits 1 while the file is changed and 0 after the restore. (evidence: shipped-rules.test at 38e95cfe)

## 3. The inventory of this repository

- [x] 3.1 `scripts/gate-inventory.mts` with `parseInventory`, `installedGates` and `inventoryProblems`. Outcome: `scripts/gate-inventory.test.mts` has a failing fixture for each kind of problem in the design's D3, shows that a valid fixture has none, and that the ids of this repository hold `ci:validate.yml/validate/Type-check`, `guard:conductor-guards` and `guard:superspec-guards`. (evidence: gate-inventory.test at 8900b12e)
- [x] 3.2 `tests/gate-inventory.md` with a row for every installed gate, each written from the gate's source and naming a test that feeds it bad input, or `unverified:` with the reason; the parts that are no gates; the faults no gate catches; `gate-inventory` in `modules/repo.json`. Outcome: the test that this repository's inventory has no problem passes, Biome and `node scripts/modules.mts check` pass. (evidence: gate-inventory.test, modules check and lint at bfac5987)
- [x] 3.3 The selection in `scripts/affected.mts`, in `full` mode only and without loading a package, and the sentence on new gates in `AGENTS.md`. Outcome: planner tests show the inventory test selected for the inventory, the harness settings, an own rule, an installed tool's file and a deleted named test, not selected on an edit or for an unnamed test, and no failure in a root without an inventory; one more test follows the imports of `scripts/affected.mts` and finds no `yaml`. (evidence: affected, verify and verify-cache tests, instruction-files lint at e1a3af4a)

## 4. The published audit

- [x] 4.1 `references/gate-inventory.md` of `harness-audit`: the table with an example row, how to find what a gate compares, the ways to pass without looking, the negative controls, the wording of a green run and the meaning audit. Outcome: new cases in `modules/onboarding/tests/unit/harness-audit.test.mts` find each part and no `modules/` or `scripts/` path. (evidence: harness-audit.test at 7fffc19c)
- [x] 4.2 C17 after C16, the report's `## Gate inventory` section, the wording rule in the Procedure and the sentence in C13. Outcome: the same test file checks the order of the headings, that C17 links the reference, and that the ids and titles before C17 are unchanged; `SKILL.md` stays under 500 lines. (evidence: harness-audit.test, skills validate and scan, lint at 7fffc19c)

## 5. The whole change

- [x] 5.1 Full checks on the final tree. Outcome: `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .` pass. (evidence: pnpm run check, skills validate, claude plugin validate at 7fffc19c)

For the pull request: its title starts with `feat`, and its text says that earlier releases stay under AGPL-3.0.

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
