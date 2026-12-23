## 1. Guard

- [x] 1.1 Give `ContentKey` the mode and object id of every path, and compile path globs once per use. Outcome: `contentKey` returns `blobs` with no added git call and unchanged `tree` and `stat`; `matchesPathGlob` keeps its behaviour on top of a compiled matcher. (evidence: tree.test.mts, triggers.test.mts at f367cb09)
- [x] 1.2 Accept `testFiles` in both config forms. Outcome: `check` accepts a list, an empty one included, and rejects anything else; a section without the key keeps its config and policy hash. (evidence: levels.test.mts, cli-verify.test.mts at 3c5a03fa)
- [x] 1.3 Write `lib/guard.mts`: the guarded items, the baseline file, applicability, judging, acceptance and texts. Outcome: unit tests on real files and a scripted git prove the module's own rules: items, applicability, opening and adding, judging, the base-branch exemption, acceptance and texts. (evidence: guard.test.mts, pnpm run test:unit at 6007966f)

## 2. Runs

- [x] 2.1 Use the guard in the single-command run. Outcome: in a real repository a pass after a rewritten test records nothing and has the status `flagged`; the scenarios of "Guarded files", "Guarded settings", "Failure baseline", "Scope and end of a baseline" and "Flagged pass" that are not about tiered mode hold, those about the base branch and a new branch with real git history. (evidence: guard-run.test.mts and the verify-gate integration tests at d20fa5a3)
- [x] 2.2 Use the guard in the tiered run. Outcome: a flagged run publishes no success at either level, a deadline opens a baseline, and a fast pass does not end one of `task-end`. (evidence: guard-tiers.test.mts and the verify-gate integration tests at 81b66a70)

## 3. Surfaces

- [x] 3.1 Report a flagged pass from the hooks and deny `accept` to an editing agent. Outcome: turn end, tick, read-only and background cases behave as "Outcome of a flagged pass" says, in both forms, and the denial holds for a root whose subagent edited. (evidence: guard-handler.test.mts and the verify-gate integration tests at 10c932b9)
- [x] 3.2 Add `accept` to the CLI and make a flagged manual run exit 1. Outcome, in both forms and for `run task-end`: `accept --reason` followed by `run` records the pass; without a reason or a flagged item it exits non-zero; a failed tiered run lists flagged items after its failures. (evidence: cli-verify.test.mts at f3582319)
- [x] 3.3 Send `flagged_files` and extend the event contract. Outcome: the contract, an example, the contract tests and the telemetry skill have the attribute, and `node scripts/harness-contract.mts check` passes after the acknowledgement, made last, with its note also under "Decided without you" in `brainstorm.md`. (evidence: report.test.mts, harness-contract.test.mts and harness-contract check at 00ab7461)

## 4. Documentation and release data

- [x] 4.1 Document the guard in the verify-gate skill and the setup reference, and raise the tool's minor version in `tool.json`. Outcome: the skill has the built-in globs, what a flag means, how to accept and the limits; the reference has the choice of `testFiles` and what an update turns on; `node scripts/skills.mts validate` and `pnpm run check` pass. (evidence: pnpm run check and skills validate at 3cb5376e)

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
