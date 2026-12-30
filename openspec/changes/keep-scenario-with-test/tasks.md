## 1. The check

- [x] 1.1 `lib/scenario-links.mts`: words, test paths, scenarios of a spec, tests by the scenario they name, changed tests and updated scenarios; its unit tests pass for each language form in the plan (evidence: scenario-links.test.mts 17/17, typecheck, biome at 2cd84b4e)
- [x] 1.2 `lib/scenario-check.mts` over a git runner and the command `cli.mjs scenarios [--base REF]`; the integration test of the built command passes in a real repository (evidence: scenarios.test.mts 4/4, typecheck, biome at d7441275)

## 2. The reminder

- [x] 2.1 The session part of the slot, the edit notice, the comparison at root events and the stop `superspec-scenario-unchanged`, wired into the plug-in, with the rule `superspec-scenario`; the unit tests, the shipped-rules test and the test through the installed hooks pass, and `tool.json` reads 0.2.0 (evidence: guard unit, scenario-stop, shipped-rules and migrate tests failed first then passed; test:unit at 771601d1)

## 3. Skills and docs

- [x] 3.1 The `agent-harness-superspec-guards` skill with `references/scenario-reminder.md`, the setup reference, the audit table, `README.md` and the module's own files describe the reminder; `check:modules`, `validate` and `scan` pass (evidence: unit test failed first then 5/5; check:modules, skills validate and scan 0 errors; lint at 251a7253)
- [x] 3.2 `task-run` settles the scenarios of changed tests before the pull request; its text test passes and `SKILL.md` stays within 85 lines (evidence: task-run.test.mts failed first then 25/25; SKILL.md 78 lines at 2f0d17f7)

## 4. Whole change

- [x] 4.1 `pnpm run check`, `claude plugin validate .` and `openspec validate keep-scenario-with-test` pass (evidence: pnpm run check, claude plugin validate, openspec validate at 2f0d17f7)

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
