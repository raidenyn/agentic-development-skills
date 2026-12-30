## 1. The procedure

- [x] 1.1 Write `references/held-out-eval.md` and link it from `SKILL.md`, with the unit tests first. Outcome: the new tests in `modules/skill-authoring/tests/unit/skill-authoring.test.mts` pass, and the reference covers every point of the three requirements. (evidence: skill-authoring unit tests and cli check at 7dc398ea)
- [x] 1.2 Name measuring in the skill's description, its marketplace entry, its README row and the module's description, and add the release step and the `agent-evals/` row to the README. Outcome: `node scripts/skills.mts validate`, `node scripts/modules.mts check` and `claude plugin validate .` pass, and the module map is regenerated. (evidence: skills validate, modules check, plugin validate at 518e9fb4)

## 2. The pilot

- [x] 2.1 Have a separate agent pick the held-out set, three tasks in three buckets, into `agent-evals/skills/skill-authoring/tasks.md`. Outcome: the file follows the reference's form, each check fails on its untouched starting copy, and the set is committed before any run. (evidence: untouched-copy checks and set committed at 52565d23)
- [x] 2.2 Run the 9 runs, score them and write `agent-evals/skills/skill-authoring/results.md`. Outcome: 9 counted runs, both differences per bucket, a decision line, and the note that one run per arm is only an indication. (evidence: 9 counted runs, results.md at ff6df684)
- [x] 2.3 Correct the reference where the pilot showed that a step cannot be followed as written. Outcome: each correction, or that none was needed, is listed under "Decided without you" in `brainstorm.md`, and `pnpm run check` passes. (evidence: build, check parts, validate and plugin validate passed at 86e6290e)

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
