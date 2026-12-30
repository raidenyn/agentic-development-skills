## Design Summary

A green gate says that a form was checked. It does not say what was compared, or that the gate would go red on bad input. This change makes both visible:

1. **The published `harness-audit` skill** gets the checklist item `C17. Gates proven on bad input` and `references/gate-inventory.md`: the table an auditor fills in for each gate, how a gate can pass without looking, and how to word a green run. The report gets a gate inventory section.
2. **This repository's inventory** is `tests/gate-inventory.md`: one row for each gate with what it compares, whether it blocks, when it looks, the test that proves it goes red, and how it can pass without seeing the fault. A unit test fails when an installed gate has no row or a row names a test that does not exist.
3. **Missing negative controls** are added: the lint's function limits, the type check, a skill without a licence, and a run that reaches the right end state through a forbidden step.
4. **A licence is required.** `node scripts/skills.mts validate` fails on a skill without `license`; the published `skill-authoring` `check` warns.
5. **The repository changes from AGPL-3.0 to MIT**, and every published skill carries `license: MIT`.
6. **A meaning audit** is described as a separate advisory step in the published skill. No tool is built for it and the Superspec schema stays as it is.

## Outcome

Outcome: ready
Authority: the owner's answers of 2026-12-30, recorded under Key Decisions and Questions to the owner; the scope is issue #249
Assumptions:
- The gates of this repository can be listed by a program — the keys, rules and stops are in `.agents/harness.json`; own rules are files in `.agents/hooked-rules/`; plug-in guards are the `guard` key of each `modules/*/src/*/plugin.mts` default export; every `run` step of the five workflows has a `name` (read with the `yaml` package, which is a dev dependency); the release commands are in `.releaserc.json`.
- Most gates have a negative control already — read in the test sources: a rewritten test after a failure (`guard-tiers.test.mts`), a push without a pass (`verify-proof.test.mts`), a protected edit (`shipped-rules.test.mts`), an uncovered PR head (`head-review.test.mts`), a pending finalize (`stops.test.mts`).
- No test runs Biome on a function over the limits or the type check on a wrong type — the only matches for the two rule names are the hint tests, which feed fixed text.
- Both controls are cheap and work outside the repository's tree — a probe with this repository's `biome.json` without `vcs` reported `noExcessiveLinesPerFunction` and `noExcessiveCognitiveComplexity` in 0.2 s each; `tsc` with a `tsconfig.json` that extends ours and sets `types: []` and its own `include` reported TS2322 in 0.3 s and exited 1, and exited 0 on a clean file.
- No gate looks at a licence — `conventions.mts` only lists `license` as an allowed key, and no `SKILL.md` has it.
- No gate notices an OpenSpec scenario that was not updated with the code, or a test that was weakened before any failing run — no workflow or verify check reads a change's scenarios, and the verify gate's guard starts at a failed run.
- The change to MIT needs nobody else's consent as far as the repository shows — all commits come from the owner's accounts and one agent; `raidenyn/superspec`, whose schema copy lies in `openspec/schemas/`, is MIT.
Constraints:
- Items of the audit name no concrete tool; IDs, titles and priorities of existing items stay (`openspec/specs/harness-audit-checklist/spec.md`).
- The audit is read-only (same file, Requirement: Tool research for the audited repository).
- `SKILL.md` stays under about 500 lines (`AGENTS.md`).
- Shipped tools: strict erasable TypeScript, Node built-ins, Node 24.0.0; `version` in `tool.json` rises once per pull request; `dist/` and `.agents/harness/` are never edited (`AGENTS.md`).
- Unit tests start no outside program; a test that runs Biome or `tsc` is an integration test (`openspec/specs/node-test-suites/spec.md`).
- Functions stay under a complexity of 15 and 80 lines (`AGENTS.md`).
- A convention check exists once, in the `skill-authoring` module's `api/` (`openspec/specs/skill-authoring/spec.md`).
- The skill's files name no `modules/` or `scripts/` path (same file, Requirement: Skill text).
- Every live spec has one owner in a `module.json` or `modules/repo.json` (`scripts/modules/structure.mts`).

## Approach and alternatives

- Chosen: guidance for any repository, plus this repository's own inventory kept true by a test. Gates differ per repository, so a person or agent must say what one compares; what a program can check is that no gate is left out and that the named tests exist.
- Not chosen: guidance only. Nothing would keep our inventory complete.
- Not chosen: a shipped script that reads gate definitions. It understands only our own formats and cannot say what a foreign gate compares.

## Key Decisions

- 2026-12-30, the owner, asked what form the inventory takes: "Guidance + checked list (Recommended)".
- 2026-12-30, the owner, asked what happens to a `SKILL.md` without a licence: "Error in our validators. And change the license to MIT. In the repo too".
- 2026-12-30, the owner, asked whether the published `check` fails too: "Ours error, published warning".
- 2026-12-30, the owner, asked whose name goes into the copyright line: "Yuriy Nagaev (Recommended)".
- 2026-12-30, the owner, asked where a meaning audit belongs: "Advisory guidance (Recommended)".

## Work decisions

Design: detailed — the inventory's columns, gate ids and what the test checks are a contract that two implementers could settle differently.
Planning: detailed — the opt-in row for tasks-only planning is absent.
Execution: direct — the inventory names the tests of the tasks before it, and the licence tasks share one tool.

## Review mode

Mode: per-artifact
Source: criteria
- Downstream cost: holds — the owner settled the choices that shape the change.
- Reversible: fails — a release under MIT cannot be taken back for the copies it reached.
- No staged review required: holds — the Ask rows were answered in brainstorm.

## Decided without you

- Review mode: per-artifact, by the criteria (Reversible fails: a release under MIT cannot be taken back).
- Reviewer: claudeAgent/claude-opus-5-6#medium for planning reviews (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- Issue #249 has no Start section and is no task file of an accepted RFC, so its open choices were asked and not taken as approved.
- The inventory lives in `tests/gate-inventory.md`, as a Markdown table a person can read, and not as JSON. It is not under `docs/`, which `openspec/specs/module-structure/spec.md` forbids.
- From the issue's comment (path adherence and rule compliance named separately): the column "When" says whether a gate judges each step or only the end state, and one test drives a run that ends in the right state over a forbidden step. No trace tool is built.
- A weakened test before any failing run, and an OpenSpec scenario that was not updated, are listed as faults no gate catches. A deterministic check for either would only check form again.
- The published `new` gets an optional `--license`, so that a new skill can pass `check` without a warning. This repository's `new` writes `license: MIT`.
- The published `new` refuses a blank licence. `scripts/affected.mts` selects the inventory's test on ticked tasks and at turn end only.
- `validate` checks that a licence is named, not that it is the right one.
- Reviewer: claudeAgent/claude-opus-5-6#medium for apply reviews, head review (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- Two verify-gate flags on a test changed after a failed run were accepted by a reviewer that edited nothing: `scripts/skills/new.test.mts` (Biome wrapped one assert; the expected frontmatter gained `license: MIT`), and `modules/onboarding/tests/unit/harness-audit.test.mts` (the header regex allows the cell padding Biome writes).

## Open Questions

None.

## Questions to the owner

### 2026-12-30: What form the gate inventory takes

Guidance plus a checked list for this repository (recommended), guidance only, or a shipped script.

Answer: "Guidance + checked list (Recommended)"

### 2026-12-30: What happens to a SKILL.md without a licence

An error in this repository's `validate` and `license: AGPL-3.0` in every skill (recommended), a warning only, or a listed gap.

Answer: "Error in our validators. And change the license to MIT. In the repo too"

### 2026-12-30: Where a meaning audit belongs

Advisory guidance in `harness-audit` (recommended), out of scope, or built into the review.

Answer: "Advisory guidance (Recommended)"

### 2026-12-30: Whether the published check fails too

Both an error (recommended, breaking for other repositories), ours an error and the published one a warning, or only ours.

Answer: "Ours error, published warning"

### 2026-12-30: Whose name goes into the new LICENSE file

Yuriy Nagaev (recommended), raidenyn, or the contributors without a name.

Answer: "Yuriy Nagaev (Recommended)"
