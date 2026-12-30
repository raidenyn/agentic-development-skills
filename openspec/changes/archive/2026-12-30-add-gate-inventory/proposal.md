## Why

"All gates green" reads as "the result is right", but our gates mostly check form. arXiv 2612.40769 audited reports that had passed every blocking gate and still held 46 confirmed errors of meaning; three of its gates were weaker than their authors believed. `harness-audit` lists gates without saying what each one compares, and nothing here shows whether a gate goes red on bad input. Two of our own checks, the function limits and the type check, have no such test, and no gate looks at a skill's licence at all.

## What Changes

- `harness-audit` gets the item `C17. Gates proven on bad input`, a reference with the inventory table to fill in, and a gate inventory section in its report. A gate without a negative control is reported as unverified. A green run is worded as "form checked".
- `harness-audit` describes a meaning audit as a separate, advisory step with its own small budget.
- This repository gets `tests/gate-inventory.md` and a unit test that fails when a gate has no row or a row names a test that does not exist.
- New negative controls: the function limits of the lint, the type check, a skill without a licence, and a run that reaches the right end state over a forbidden step.

**Licence of a skill**
- From: `license` is an allowed key that nothing asks for.
- To: `node scripts/skills.mts validate` fails on a skill without it; the published `skill-authoring` `check` prints a warning and still exits 0. The published `new` takes an optional `--license`.
- Reason: a reader of one installed skill cannot tell under which terms they may use it.
- Impact: non-breaking for other repositories.

**Licence of this repository**
- From: AGPL-3.0.
- To: MIT, copyright Yuriy Nagaev, and `license: MIT` in every published skill.
- Reason: the owner's decision.
- Impact: applies from the next release; earlier releases stay under AGPL-3.0.

## Capabilities

### New Capabilities

- `gate-inventory`: this repository's list of gates, what each compares, the test that proves it goes red, the check that keeps the list complete, and when the verify command runs that check.

### Modified Capabilities

- `harness-audit-checklist`: the new item, its reference, the report's inventory section and wording, and the meaning audit.
- `skill-authoring`: the licence finding, whose level the caller gives, and `new --license`.
- `repo-script-tooling`: `validate` fails on a skill without a licence, and `new` writes `license: MIT`.
- `module-structure`: `modules/repo.json` also lists `gate-inventory`.
- `code-quality-checks`: the inventory is the one linted Markdown file whose change also runs a test.
- `skill-distribution-catalogs`: the repository and every published skill are under MIT.

## Impact

- Skills: `harness-audit` (text and one new reference), `skill-authoring` (text), the frontmatter of every skill.
- Code: `modules/skill-authoring/api/lib/`, `modules/skill-authoring/src/skill-authoring/`, `scripts/skills/validate.mts`, `scripts/skills/new.mts`, `scripts/affected.mts`, the new `scripts/gate-inventory.mts`.
- Tests: a unit test for the inventory, integration tests for the lint and the type check, one more case for the protected path.
- Documents: `LICENSE`, `README.md`, `AGENTS.md`, `tests/gate-inventory.md`, `modules/repo.json`.
- Dependencies: none added.
