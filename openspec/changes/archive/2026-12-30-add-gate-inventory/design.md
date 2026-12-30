## Context

`harness-audit` walks a checklist and reports what a repository has. It names no gate's comparison and does not ask whether the gate was ever seen red. This repository has gates in five places: the harness settings and rules, plug-in guards, the workflows, the release configuration and the commit hook. Most have a test that feeds them bad input; the function limits of the lint and the type check have none, and no gate reads a skill's licence.

The owner's decisions, the assumptions with their evidence and the constraints are in `brainstorm.md`.

## Goals / Non-Goals

**Goals:**

- An auditor can say for each gate of any repository what it compares, whether it blocks, when it looks and whether a test proves it goes red.
- This repository's own inventory is complete and names real tests, and stays so.
- A skill without a licence fails here and warns elsewhere; the repository and its skills are under MIT.

**Non-Goals:**

- A tool that reads the gates of another repository.
- A meaning audit that runs, or any change to the Superspec schema.
- Proof by a program that a named test is a good negative control. The inventory's test checks that it exists; a reviewer judges what it feeds.
- Catching a weakened test before any failing run, or a scenario that was not updated. Both are listed as uncaught.

## Decisions

### D1. The inventory file

`tests/gate-inventory.md` starts with a short text on how to read it, then has three sections. It sits in `tests/` because the live structure spec allows no `docs/` folder and because it says which test proves which gate; Biome formats it.

`## Gates` holds one table with exactly these columns:

| Column | Content |
|---|---|
| `Gate` | one or more gate ids, each in backticks; ids that run the same check share a row |
| `Compares` | the exact state or field the gate reads and what it is held against |
| `Effect` | one or more words, separated by commas: `blocks` (until the state is right), `once` (stops one time, then lets go) or `advisory` (tells only) |
| `When` | one or both words: `step` (judges an action as it happens, so it sees the path) or `end state` (judges only what is there at the end) |
| `Goes red in` | one or more `` `<test file>`: `<test name>` `` pairs, or `unverified: <reason>` |
| `Passes without seeing` | how the gate can be green while the fault is there, or `nothing known` |

`## Not gates` holds a table `Id` and `Why`: installed parts that compare nothing, such as a rule that only delivers text, a step that installs packages, or the board sync.

`## Faults no gate catches` is a list in prose. It has at least the test weakened before any failing run and the OpenSpec scenario that was not updated with the code.

When a cell holds two words, `Compares` says which part has which. `When` answers the question of path and end state for each hooked rule: a rule with `gates`, `requires` or `protects` judges a step; a stop judges the state at a turn end.

### D2. Gate ids, and where they are read

| Id | Read from |
|---|---|
| `tool:<key>` | each top-level key of `.agents/harness.json` |
| `rule:<name>` | `rule-engine.rules` in `.agents/harness.json` and each `.agents/hooked-rules/*.md` |
| `stop:<name>` | `rule-engine.stops` in `.agents/harness.json` |
| `guard:<tool>` | each `.agents/harness/<tool>/plugin.mjs` whose text has a `guard:` key |
| `ci:<file>/<job>/<step name>` | each step with `run` in `.github/workflows/*.yml`, for example `ci:validate.yml/validate/Type-check` |
| `release:<key>` | `verifyReleaseCmd` and `prepareCmd` of the exec plug-in in `.releaserc.json` |
| `hook:<name>` | each file in `.githooks/` |

A step with `run` and no `name` is itself a problem, since it has no id. A step that uses an action is not listed. The checks inside `scripts/verify.mts` have no ids of their own: the row `tool:verify-gate` says that the gate reads an exit code and that it also compares the test files with the ones a failed run saw, with a test for each; each check has its row through the workflow step that runs it.

### D3. The check

`scripts/gate-inventory.mts` has no command. It exports three functions: `parseInventory(text)`, `installedGates(root)`, which gives `{ ids, problems }` (a `run` step without a name is a problem there), and `inventoryProblems(inventory, ids, readTest)`, where `readTest` gives a test file's text or null. The problems are lines that name the id or cell:

- an installed id in neither table, an id in both or twice, and an id that is not installed;
- a missing or renamed column, an empty cell, and an `Effect` or `When` outside its words;
- a `Goes red in` that is neither pairs nor `unverified: <reason>`, a path that is no `*.test.mts` file of the repository, and a name for which that file has no `test('<name>'` call (single, double or back quotes; `test.skip`, `test.todo` and `it` do not count). The name is compared with the source text between the quotes, so a template name is written as in the source. A name that holds a backtick or `|` cannot be named; pairs are read by their backticks, so a name may hold `; `;
- a missing section.

`scripts/gate-inventory.test.mts` asserts that this repository has no problem, and has one failing fixture for each kind, so the check has its own negative controls. It sits in `scripts/`, not in `tests/unit/`, because it reads the workflows with the `yaml` package, and the Node 24 job runs `tests/unit/` without `node_modules`.

A missing row fails with the id and the text `add a row to tests/gate-inventory.md`.

### D4. When the verify command runs it

`scripts/affected.mts` adds `scripts/gate-inventory.test.mts` to the selected tests on a ticked task and at turn end (`full` mode, not on an edit) when a changed path is `tests/gate-inventory.md`, `.agents/harness.json`, under `.agents/hooked-rules/` or `.agents/harness/`, or a test file that the inventory names. The planner reads the named files itself, as every backticked `*.test.mts` path in the inventory's text, when it reads its graph; so a deleted or renamed test still selects it. It does not import `scripts/gate-inventory.mts`: a unit test that the Node 24 job runs without `node_modules` imports `affected.mts`, and `yaml` must not be loaded there. Without an inventory, as in the planner's fixtures, it names no file. Workflows, `.releaserc.json` and `.githooks/` already run every check.

### D5. New negative controls

- **Lint and type check:** `tests/integrations/scripts/code-checks.test.mts`. In a temporary folder it runs the installed Biome with this repository's `biome.json` (without `vcs`, as `markdown-format.test.mts` does) over a function with a complexity over 15, a function over 80 lines and a clean one, and the installed `tsc` with a `tsconfig.json` that extends this repository's and sets `types: []` and its own `include`, over a wrong type and a clean file. The bad ones exit non-zero and name the rule or `TS2322`; the clean ones exit 0.
- **Licence:** unit tests of `validate` and `check` (D6).
- **Right end, forbidden step:** a case in `tests/integrations/rule-engine/shipped-rules.test.mts`. In a repository with `harness-read-only` enabled, the hook denies an edit of a file under `.agents/harness/`. The file is then changed past the hook, where the tool's `check` fails, and restored, where it passes. The end-state gate is green for a run in which the step gate was red.

Any other gate found without a control while the table is filled in gets a row `unverified: <reason>`, or a test when one existing test file can hold it. It changes no gate.

### D6. The licence check

`conventions.mts` gets `checkLicense(license, where, out)`: when `license` is not a string or is blank it adds `<where>: no license; name one, for example license: MIT` to `out`. `checkFrontmatter` keeps its signature. `scripts/skills/validate.mts` passes its errors, the tool's `check.mts` its warnings, so the message exists once and the caller gives the level. The fixtures that `validate`, `new` and `build-pages` tests expect to pass get `license: MIT`, except those that test the finding.

`renderTemplate(name, description, license?)` writes a `license:` line after `description` when a licence is given: plain when it matches `^[A-Za-z][A-Za-z0-9.+-]*$` and is no YAML 1.1 word, else double-quoted as the description is. The tool's `new` takes `--license <license>` after the description and refuses a blank one; without it the file has no `license` line, as today. `scripts/skills/new.mts` always passes `MIT`, so the live requirement that both write the same file becomes: the same file when the tool gets `--license MIT`.

Alternative: a level parameter on `checkFrontmatter`. Not chosen: a seventh parameter for one finding.

### D7. The published audit

`SKILL.md` gets, after C16 and before D1:

- **C17. Gates proven on bad input.** *What:* for every gate, it is written down what it compares, whether it blocks and when it looks, and a test exists in which a known-bad input makes it fail. *Detect:* list the gates (hooks, verify command, CI jobs, release checks, commit hooks) and fill in the table of the reference; look for the test of each. *Add:* the missing tests, first for gates that block a merge or a release; a fix for each gate that can pass without looking; the inventory in the repository when it has more than a few gates. *Applies when:* any repository whose gates decide whether agent work is accepted. P1. *Backed by:* own research, Dec 2026 (arXiv 2612.40769); *Confidence:* Med.

The status is `Present` when every blocking gate has a negative control, `Partial` when some have, `Missing` when none has. A gate without one is listed as unverified, never as passing.

The report format gets a `## Gate inventory` section before `## Already good`, and step 6 of the Procedure says that a green run is reported as "form checked" and not as proof that the result is right. The audit reads tests and runs none.

C13 gets one sentence: a reviewer who sees green gates still has to judge the meaning, and the reference describes a separate audit for it.

`references/gate-inventory.md` holds: the table with one filled-in example row in neutral words; how to find what a gate compares; the ways a gate passes without looking (the allow-list contains the checked artefact or is written by the same agent; it confirms that a step ran and not what it found; it is skipped or selects nothing and exits 0; it falls back to a pass when its input is missing); what makes a good negative control, with the three examples of the issue (a weakened test, a scenario that was not updated, a skill without a licence) and a run that reaches the right end over a forbidden step; the wording of a green run; and the meaning audit: a separate reader with the sources and the result, a budget of its own of about 1% of the run it audits, advisory, its findings confirmed by a second look before anyone acts on them.

`references/setup-modules.md` does not change: no setup target covers a part of C17.

### D8. MIT

`LICENSE` becomes the MIT text with `Copyright (c) 2026 Yuriy Nagaev`. `README.md` names MIT. Every `modules/*/skills/*/SKILL.md` gets `license: MIT` after `description`. The test that reads every skill of this repository asserts it, and that `LICENSE` starts with `MIT License`. Earlier releases keep the terms they were published under; the pull request says so.

`AGENTS.md` says in its existing bullets that a skill needs `license: MIT` and that a new gate needs a row; the file stays within its line cap. `modules/repo.json` owns the capability `gate-inventory`; the live scenario that lists that file's content gets it too. The `skill-authoring` tool goes to 0.3.0.

## Risks / Trade-offs

- [The table says something untrue about a gate] → the check cannot see that; each row is written from the gate's source, and the apply review reads the rows against it.
- [A named test does not feed bad input] → same; the test name is in the row, so a reader can open it.
- [Renaming a test or a workflow step now fails a unit test] → the message names the row; that is the purpose.
- [A gate's id is found by a text pattern (`guard:`)] → a unit test asserts the two guards of today, so a pattern that stops matching fails.
- [A release under MIT cannot be taken back] → the owner's explicit decision, recorded with its words.
- [Other repositories see a new warning from `check`] → it exits 0; the message says how to end it.

## Migration Plan

One pull request with a `feat` title, so the next release is a minor version. The new tool and skill text reach users with that release. Nothing in `.agents/harness/` changes. A rollback is a revert, except for the licence of a published release.

## Open Questions

None.
