Planning: detailed

# Gate Inventory Implementation Plan

> **For agentic workers:** the schema's apply phase picks the executor. Steps use checkbox (`- [ ]`) syntax; the boxes that count are those of `tasks.md`.

**Goal:** Name what every gate compares and prove that it goes red on bad input, in the published audit and in this repository.

**Architecture:** The `harness-audit` skill gets item C17 and a reference with the table to fill in. This repository commits its own table, `tests/gate-inventory.md`, which `scripts/gate-inventory.mts` compares with the gates found in the settings, the workflows and the release configuration. A licence check is added to the shared convention code; its callers give the level.

**Tech Stack:** TypeScript run by Node 26 (`scripts/`, tests) and Node 24.0.0 (the shipped tool), `node:test`, Biome, `yaml` in `scripts/gate-inventory.mts` only.

**Spec:** `design.md` (D1 to D8) and `specs/` in this folder. Task numbers are those of `tasks.md`.

## Global Constraints

- Licence finding, word for word: `no license; name one, for example license: MIT`.
- Copyright line, word for word: `Copyright (c) 2026 Yuriy Nagaev`.
- Table columns, word for word: `Gate`, `Compares`, `Effect`, `When`, `Goes red in`, `Passes without seeing`.
- `Effect` words: `blocks`, `once`, `advisory`. `When` words: `step`, `end state`. Several are separated by commas.
- The shipped tool uses Node built-ins only and erasable TypeScript; `tool.json` of `skill-authoring` goes from 0.2.0 to 0.3.0 once.
- `scripts/affected.mts` must not import `scripts/gate-inventory.mts` or `yaml`, directly or through another file.
- Functions stay under a complexity of 15 and 80 lines; no override, no suppression.
- Unit tests start no outside program. Never edit `dist/` or `.agents/harness/`.
- `AGENTS.md` has 60 lines and its cap is 60: change existing lines only.
- Checklist items name no concrete tool. Files of a published skill name no `modules/` or `scripts/` path.

## Review Focus

- A gate or test name that holds `; `, an apostrophe or `${…}`: the parser reads pairs by their backticks and compares with the source text. Pinned in 3.1.
- A `license` written as `license: ""` or a quoted blank: reported as missing, not accepted. Pinned in 1.2.
- A licence such as `Apache-2.0 OR MIT`, `0BSD` or `no`: written in quotes, so the reader gives it back. Pinned in 1.1.
- A repository root without `tests/gate-inventory.md`: the planner names no file and does not throw. Pinned in 3.3.
- Two workflow jobs with a step of the same name: different ids, because the job is part of the id. Pinned in 3.1.

## Dependencies and intermediate states

- 1.1 comes before 1.2: once `validate` requires a licence, a skill that `new` scaffolds must have one.
- After 1.1 and before 1.2 the published `new` accepts `--license` and nothing asks for it. That state is valid.
- 2.1 and 2.2 come before 3.2, whose rows name their tests.
- 3.1 ends without the test over this repository; 3.2 adds it together with the file.
- Section 4 depends on nothing before it.

---

### Task 1.1: Generators write a licence

**Files:**
- Modify: `modules/skill-authoring/api/lib/template.mts`, `modules/skill-authoring/src/skill-authoring/lib/new.mts`, `modules/skill-authoring/src/skill-authoring/cli.mts`, `modules/skill-authoring/src/skill-authoring/tool.json`, `scripts/skills/new.mts`
- Test: the `*.test.mts` beside each

**Interfaces:**
- Produces: `renderTemplate(name: string, description: string, license?: string): string`; `yamlLicense(license: string): string`; tool `newSkill(skillsDir: string, name: string, description: string, license?: string)`.

- [ ] **Step 1: Failing tests**

```ts
// template.test.mts
test('renderTemplate writes a licence after the description when one is given', () => {
  assert.ok(renderTemplate('demo', 'Use when x', 'MIT').startsWith('---\nname: demo\ndescription: "Use when x"\nlicense: MIT\n---\n'));
  assert.ok(!renderTemplate('demo', 'Use when x').includes('\nlicense: '));
});
test('a licence that is no plain word is double-quoted and reads back', () => {
  for (const license of ['MIT', 'Apache-2.0', 'Apache-2.0 OR MIT', '0BSD', 'no']) {
    const read = readFrontmatter(renderTemplate('demo', 'Use when x', license));
    assert.ok(read.ok && read.data.license === license, license);
  }
  assert.equal(yamlLicense('Apache-2.0'), 'Apache-2.0');
  assert.equal(yamlLicense('0BSD'), '"0BSD"');
});
// lib/new.test.mts
test('a blank licence is refused and nothing is written', async () => {
  const dir = await fresh();
  assert.deepEqual(newSkill(dir, 'demo', 'Use when x', ' '), { code: 1, messages: ['license must not be blank'] });
  assert.equal(existsSync(dir), false);
});
// cli.test.mts: `new <dir> demo "Use when x" --license MIT` exits 0 and the file has `license: MIT`;
// `--license` without a value, and a fourth argument that is not `--license`, print the usage and exit 2.
// scripts/skills/new.test.mts: in 'scaffolds and lists' the body matches
// /^---\nname: alpha\ndescription: "Use when testing \\u2014 it lists\."\nlicense: MIT\n---\n/
// and it equals renderTemplate('alpha', description, 'MIT').
```

- [ ] **Step 2:** `node scripts/unit-tests.mts modules/skill-authoring/api/lib/template.test.mts modules/skill-authoring/src/skill-authoring/lib/new.test.mts modules/skill-authoring/src/skill-authoring/cli.test.mts scripts/skills/new.test.mts` fails on the new cases.
- [ ] **Step 3:** Implement. `yamlLicense` gives the value plain when it matches `/^[A-Za-z][A-Za-z0-9.+-]*$/` and its lower-case form is not in `YAML_WORDS`, else `asciiJson(JSON.stringify(license))`. Insert the line by replacing `description: {{description}}` with a function, so `$` stays literal. The usage line of the tool becomes `new <skills-dir> <name> <description> [--license <license>]`. `scripts/skills/new.mts` passes a constant `LICENSE = 'MIT'`. Set `tool.json` to 0.3.0.
- [ ] **Step 4:** The command of step 2 passes. Existing expected files of `new` that compare the whole text get the licence line.
- [ ] **Step 5:** Commit `feat(skill-authoring): write a licence into new skills`.

### Task 1.2: A missing licence is reported

**Files:**
- Modify: `modules/skill-authoring/api/lib/conventions.mts`, `modules/skill-authoring/src/skill-authoring/lib/check.mts`, `scripts/skills/validate.mts`, every `modules/*/skills/*/SKILL.md`
- Test: `conventions.test.mts`, `lib/check.test.mts`, `lib/new.test.mts`, `cli.test.mts`, `scripts/skills/{validate,new,pages}.test.mts`, `scripts/skills.test.mts`, `tests/integrations/scripts/skills.test.mts`

**Interfaces:**
- Produces: `checkLicense(license: unknown, where: string, out: string[]): void`, which adds `${where}: no license; name one, for example license: MIT` when `license` is not a string or `license.trim()` is empty.

- [ ] **Step 1: Failing tests**

```ts
// conventions.test.mts
test('checkLicense reports a missing, blank or non-string licence', () => {
  for (const license of [undefined, null, '', '  ', { a: 'b' }]) {
    const out: string[] = [];
    checkLicense(license, 'x/SKILL.md', out);
    assert.deepEqual(out, ['x/SKILL.md: no license; name one, for example license: MIT']);
  }
  const out: string[] = [];
  checkLicense('MIT', 'x/SKILL.md', out);
  assert.deepEqual(out, []);
});
// validate.test.mts
for (const [label, line] of [['no', []], ['a blank', ['license: ""']]] as const) {
  test(`a skill with ${label} licence is an error`, async () => {
    const repo = await make({ a: { 'SKILL.md': skill(['name: a', 'description: Use when testing.', ...line]) } });
    assert.deepEqual(await run(repo), {
      code: 1,
      lines: [
        'error: modules/demo/skills/a/SKILL.md: no license; name one, for example license: MIT',
        '1 skill(s), 1 error(s), 0 warning(s)',
      ],
    });
  });
}
// lib/check.test.mts
test('a skill without a licence is a warning', async () => {
  const dir = await skills({ demo: { 'SKILL.md': skillMd(['name: demo', 'description: Use when testing.']) } });
  assert.deepEqual(checkSkills(dir, 'skills').findings, [
    { level: 'warning', path: 'skills/demo/SKILL.md', message: 'no license; name one, for example license: MIT' },
  ]);
});
// cli.test.mts: `check` over that folder prints the warning line and exits 0.
```

- [ ] **Step 2:** `node scripts/unit-tests.mts` over the test files above fails on the new cases.
- [ ] **Step 3:** Implement. `checkLicense` is called right after `checkFrontmatter`: in `scripts/skills/validate.mts` with `report.errors`, in the tool's `check.mts` with `report.warnings`.
- [ ] **Step 4:** Add `license: MIT` to every skill, as the line after `description`:

```sh
for f in modules/*/skills/*/SKILL.md; do
  awk '{ print } !done && /^description: / { print "license: MIT"; done = 1 }' "$f" > "$f.tmp" && mv "$f.tmp" "$f"
done
```

- [ ] **Step 5:** Add `license: MIT` to the fixtures of tests that expect a clean result or an exact list of other findings (`clean`, `skillMd`, `DEMO_SKILL_MD`, `beta`). Keep the line counts that the size-limit tests depend on: one line of frontmatter more means one line of body less. Tests that scaffold with `new` and then check the result (`lib/new.test.mts`, `cli.test.mts`) pass `MIT` or `--license MIT`.
- [ ] **Step 6:** `node scripts/skills.mts validate` prints 0 errors. `pnpm run test:unit` passes, and so do `pnpm run build` followed by `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/scripts/skills.test.mts`.
- [ ] **Step 7:** Commit `feat(skill-authoring): report a skill without a licence`.

### Task 1.3: The skill's text

**Files:** Modify `modules/skill-authoring/skills/skill-authoring/SKILL.md`; test `modules/skill-authoring/tests/unit/skill-authoring.test.mts`.

- [ ] **Step 1:** Failing test: `SKILL.md` matches `/cli\.mjs new .*--license/` and `/^\| `license` names the terms of use/m`.
- [ ] **Step 2:** Write the text. The `new` command line gets `[--license <license>]`; the list of refusals gets "the licence is blank"; one sentence says that without `--license` the file has none and `check` warns. The new table row: `` | `license` names the terms of use | warning | A skill is installed alone, away from its repository; without the key nobody can tell under which terms they may use it. | ``
- [ ] **Step 3:** The test passes; `node scripts/skills.mts validate` and `node scripts/skills.mts scan` print 0 errors.
- [ ] **Step 4:** Commit `docs(skill-authoring): explain the licence finding`.

### Task 1.4: MIT for the repository

**Files:** Replace `LICENSE`; modify `README.md` (section License), `AGENTS.md`; test `scripts/skills/validate.test.mts`, `scripts/skills/pages.test.mts`.

- [ ] **Step 1: Failing tests**

```ts
// validate.test.mts, beside 'every skill of this repository is read, …'
test('this repository and every skill of it are under MIT', async () => {
  const repo = resolve(import.meta.dirname, '..', '..');
  const text = await readFile(join(repo, 'LICENSE'), 'utf8');
  assert.ok(text.startsWith('MIT License\n'));
  assert.ok(text.includes('\nCopyright (c) 2026 Yuriy Nagaev\n'));
  assert.match(await readFile(join(repo, 'README.md'), 'utf8'), /^\[MIT\]\(LICENSE\)$/m);
  for (const { name, dir } of skillDirs(repo)) {
    const frontmatter = readFrontmatter(await readFile(join(dir, 'SKILL.md'), 'utf8'));
    assert.ok(frontmatter.ok && frontmatter.data.license === 'MIT', name);
  }
});
// pages.test.mts: the built opencode/demo-skill/SKILL.md, whose source has `license: MIT` and no metadata,
// contains 'license: MIT\nmetadata:\n  agentic-development-skills-release: "<version>"\n---\n'.
```

- [ ] **Step 2:** Write the MIT text as published by the Open Source Initiative, with the copyright line above. `README.md` gets `[MIT](LICENSE)`.
- [ ] **Step 3:** In `AGENTS.md`, the convention bullet on `description` or the one on spec keys gets the clause that `license: MIT` is required. No new line.
- [ ] **Step 4:** The tests pass; `node .agents/harness/instruction-files/cli.mjs lint` passes; `git grep -niE "agpl|affero" -- ':!openspec'` prints nothing.
- [ ] **Step 5:** Commit `feat: change the licence to MIT`.

### Task 2.1: Negative controls of the lint and the type check

**Files:** Create `tests/integrations/scripts/code-checks.test.mts`.

**Interfaces:**
- Consumes: `runNode` from `tests/support/process.mts`, `tempDir` from `tests/support/temp.mts`; the way `markdown-format.test.mts` finds Biome and drops the `vcs` block.

- [ ] **Step 1: The tests**

```ts
test('the lint fails a function over the complexity limit', …);  // code 1, output has noExcessiveCognitiveComplexity
test('the lint fails a function over the length limit', …);      // code 1, output has noExcessiveLinesPerFunction
test('the lint passes a small function', …);                     // code 0
test('the type check fails a wrong type', …);                    // code not 0, output has TS2322
test('the type check passes a correct file', …);                 // code 0
```

The fixtures: seven nested `if` statements (complexity 28), 85 statements in one function, and `export const n: number = "x";`. They are built in the test, so no committed file breaks the lint. Biome runs `check --error-on-warnings <file>`. The type check runs `node_modules/typescript/bin/tsc -p tsconfig.json` in the temporary folder, whose `tsconfig.json` is `{ "extends": "<repository>/tsconfig.json", "compilerOptions": { "types": [] }, "include": ["x.mts"] }`.

- [ ] **Step 2:** `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/scripts/code-checks.test.mts` passes. To see the test itself go red, raise `maxAllowedComplexity` to 50 in the copied configuration once: the first test fails. Undo it.
- [ ] **Step 3:** Commit `test: prove that the lint and the type check go red`.

### Task 2.2: Right end, forbidden step

**Files:** Modify `tests/integrations/rule-engine/shipped-rules.test.mts`.

- [ ] **Step 1: The test**

```ts
test('a protected file changed and restored: the step is denied, the end state is clean', async () => {
  // The set-up of 'the real harness-read-only denies an edit and lets update run'.
  const path = '.agents/harness/hooked-rules/rules/harness-read-only.md';
  const original = readFileSync(join(r.dir, path), 'utf8');
  const out = JSON.parse(await hook(r, 'PreToolUse-Edit', undefined, join(r.dir, path)));
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  const endState = () => runNode(join(r.dir, '.agents/harness/hooked-rules/cli.mjs'), ['check', '--repo', r.dir], { cwd: r.dir });
  await r.write(path, `${original}\nweakened\n`);
  assert.equal((await endState()).code, 1);
  await r.write(path, original);
  assert.equal((await endState()).code, 0);
});
```

Share the set-up of the two tests in one helper.

- [ ] **Step 2:** `pnpm run build`, then the file passes with the command form of 2.1.
- [ ] **Step 3:** Commit `test: a clean end state does not hide a forbidden step`.

### Task 3.1: Read and compare the inventory

**Files:** Create `scripts/gate-inventory.mts`, `scripts/gate-inventory.types.mts`, `scripts/gate-inventory.test.mts`.

**Interfaces:**
- Produces:

```ts
// gate-inventory.types.mts
export interface Control { path: string; name: string }
export interface GateRow { ids: string[]; compares: string; effect: string; when: string; goesRedIn: string; passes: string }
export interface Inventory { gates: GateRow[]; notGates: { id: string; why: string }[]; problems: string[] }
// gate-inventory.mts
export const INVENTORY = 'tests/gate-inventory.md';
export function parseInventory(text: string): Inventory;
export function installedGates(root: string): { ids: string[]; problems: string[] };
export function inventoryProblems(inventory: Inventory, ids: readonly string[], readTest: (path: string) => string | null): string[];
```

- [ ] **Step 1: Failing tests.** A helper `inventory({ gates?, notGates?, faults? })` builds a valid text with the ids `rule:a` (gate) and `tool:b` (not a gate); `readTest` knows `x.test.mts` with the text `test('goes red', () => {});`. One test for each line, each asserting the exact problem:

| Input | Problem |
|---|---|
| the valid text | none |
| installed id `rule:new` without a row | `rule:new: not listed; add a row to tests/gate-inventory.md` |
| `rule:a` in both tables, or in two rows | `rule:a: listed twice` |
| a row for `rule:gone` | `rule:gone: not installed` |
| no `## Gates`, `## Not gates` or `## Faults no gate catches` | `missing section: <heading>` |
| the column `When` renamed | `Gates: the columns must be Gate, Compares, Effect, When, Goes red in, Passes without seeing` |
| an empty cell | `rule:a: empty cell: Compares` |
| `Effect` `maybe`, `When` `later` | `rule:a: Effect must hold blocks, once or advisory`, `rule:a: When must hold step or end state` |
| `Goes red in` `some test` | `rule:a: Goes red in must name a test file and a test, or say unverified: <reason>` |
| `unverified:` with nothing after it | the same line |
| a path that `readTest` does not know, or that does not end in `.test.mts` | `rule:a: no test file y.test.mts` |
| a name the file does not hold, and one it holds as `test.skip('goes red'` | `rule:a: x.test.mts has no test 'other'` |

More tests: `blocks, advisory` and `step, end state` are accepted; two pairs in one cell, one of whose names holds `; `, are read as two; a name in double quotes and one as a template with `${name}` are found by their source text; `installedGates` over a temporary root with two jobs that share a step name gives two ids, and with an unnamed `run` step gives the problem `ci:w.yml/job: a step with run has no name`; `installedGates` of this repository holds `ci:validate.yml/validate/Type-check`, `guard:conductor-guards`, `guard:superspec-guards`, `release:verifyReleaseCmd`, `hook:commit-msg`, `stop:conductor-phase-open` and `rule:repo-function-size`.

- [ ] **Step 2:** `node scripts/unit-tests.mts scripts/gate-inventory.test.mts` fails.
- [ ] **Step 3:** Implement. Problems of `parseInventory` (sections, columns) are kept in `problems` and returned first by `inventoryProblems`. Cells are split at `|`, since no cell may hold one. Ids are the backticked texts of the first cell. A pair is `/`([^`]+)`: `([^`]+)`/g`; a cell is valid when only separators (spaces and `;`) remain after the pairs are removed. A test is found by comparing the text after `test(` and one quote character with the name followed by the same quote. A guard is `/^\s+guard:/m` in `.agents/harness/<tool>/plugin.mjs`. The release commands are read from the options of the plug-in `@semantic-release/exec`. Ids are unique and sorted.
- [ ] **Step 4:** The test passes. `pnpm run typecheck` and `pnpm run lint` pass.
- [ ] **Step 5:** Commit `feat: read the gates of this repository`.

### Task 3.2: The inventory

**Files:** Create `tests/gate-inventory.md`; modify `modules/repo.json`, `scripts/gate-inventory.test.mts`.

- [ ] **Step 1: Failing test**

```ts
test('every gate of this repository has a row whose test exists', () => {
  const root = resolve(import.meta.dirname, '..');
  const read = (path: string): string | null => (existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : null);
  const installed = installedGates(root);
  const inventory = parseInventory(readFileSync(join(root, INVENTORY), 'utf8'));
  assert.deepEqual([...installed.problems, ...inventoryProblems(inventory, installed.ids, read)], []);
});
```

- [ ] **Step 2:** Write the rows. Read each gate's source before its row; the table below gives where to look and the test to start from. A test is named only after reading that it feeds bad input. A gate without one gets `unverified: <reason>`.

| Ids | Source | Start from |
|---|---|---|
| `tool:verify-gate` | `modules/verify-gate/src/verify-gate/lib/{run,guard,flagged}.mts` | `verify-handler.test.mts` (turn end failure blocks), `guard-tiers.test.mts` (a pass after a rewritten test) |
| `rule:push-verified` | the rule, the proof `verify-pass` | `verify-proof.test.mts`, `delivery.test.mts` |
| `rule:head-review-ready`, `ci:head-review.yml/…` | `conductor-guards/lib/head-review.mts` | `head-review.test.mts`, `head-review-workflow.test.mts` |
| `rule:harness-read-only` | the rule's `protects` | the test of 2.2 |
| `rule:commit-types`, `rule:repo-release-bump`, `rule:search-first`, `rule:repo-harness-event-contract` | their `gates`; they stop once and deliver text | `delivery.test.mts`, `install.test.mts` |
| `rule:superspec-reminder`, `rule:superspec-finalize`, `rule:conductor-run` with `stop:superspec-finalize-pending`, `stop:conductor-phase-open` | `superspec-guards/lib/finalize.mts`, `conductor-guards/plugin.mts` | `stops.test.mts`, `worktree.test.mts`, `conductor-stop.test.mts` |
| `guard:conductor-guards`, `guard:superspec-guards` | `foreground.mts`, `children.mts` | `foreground.test.mts`, `children.test.mts` |
| `hook:commit-msg`, `ci:pr-title.yml/…` | the `commits` tool | `tests/integrations/scripts/skills.test.mts` (the hook rejects …, the workflow rejects …) |
| `ci:validate.yml/validate/Validate SKILL.md frontmatter and marketplace entries` | `scripts/skills/validate.mts` | the licence test of 1.2 |
| the scan step, `release:verifyReleaseCmd`, `release:prepareCmd` | `scan.mts`, `.releaserc.json` | `scan*.test.mts`, `release-lifecycle.test.mts` |
| `Type-check`, `Lint and format check` | `tsconfig.json`, `biome.json` | the tests of 2.1 |
| module boundaries, event contract, pointers, instruction files | `scripts/modules.mts`, `scripts/harness-contract.mts`, the two tools | `modules.test.mts`, `harness-contract.test.mts`, `cli.test.mts`, `lint.test.mts` |
| the install checks and the pin check | `modules/hook-runtime/api/lib/install.mts`, `scripts/harness-pin.mts` | `install.test.mts`, `shipped-rules.test.mts`, `harness-pin.test.mts` |
| the marketplace manifest, the test runs, the builds, the steps of `release.yml` | the workflows | `build.test.mts`, `publish-built.test.mts`, `check-refs.test.mts`; an outside program may stay `unverified` |

Known ways to pass without seeing, which the rows must name: the verify gate reads an exit code, so a command that selects nothing passes; the head review line is written by the agent under check, and its findings are not read; the finalize stop is content with a file of the right name; `validate` sees that a licence is named, not that it is right; the event contract skips its comparison with the base when git fails.

`## Not gates` takes the installs, fetches, uploads, status reports, the board sync, `tool:hook-runtime`, `tool:rule-engine` and `tool:commits` (their rows are elsewhere), and rules that only deliver text (`rule:repo-function-size`, `rule:repo-harness-tools`). `## Faults no gate catches`: a test weakened before any failing run; an OpenSpec scenario that was not updated with the code; a conclusion in a report or review that its sources do not support.

- [ ] **Step 3:** Add `gate-inventory` to `modules/repo.json`. Run `node_modules/.bin/biome check --write tests/gate-inventory.md`.
- [ ] **Step 4:** `node scripts/unit-tests.mts scripts/gate-inventory.test.mts`, `node scripts/modules.mts check` and `pnpm run lint` pass.
- [ ] **Step 5:** Commit `docs: list what every gate compares`.

### Task 3.3: Run the check when a gate changes

**Files:** Modify `scripts/affected.mts`, `AGENTS.md`; test `scripts/affected.test.mts`.

**Interfaces:**
- Produces: `Index.inventoryTests: Set<string>` (the backticked `*.test.mts` paths of `tests/gate-inventory.md`, empty without the file); `selectTests(graph, paths, mode)`.

- [ ] **Step 1: Failing tests**, over a third fixture root that holds the fixture files plus `scripts/gate-inventory.test.mts` and an inventory that names `modules/m/tests/integration/a.test.mts` and `modules/m/src/tool/gone.test.mts`:
  - in `full` mode the unit runner's files hold `scripts/gate-inventory.test.mts` for each of `tests/gate-inventory.md`, `.agents/harness.json`, `.agents/hooked-rules/x.md`, `.agents/harness/t/cli.mjs`, the named `a.test.mts` and the deleted `gone.test.mts`;
  - `tests/gate-inventory.md` alone gives exactly Biome on it and that unit test;
  - not for `modules/m/tests/integration/b.test.mts`, and not in `edit` mode for `a.test.mts`;
  - over `root`, which has no inventory, the plan for `.agents/harness.json` is what it is today;
  - the relative imports followed from `scripts/affected.mts` reach no file that imports `yaml` (static or dynamic). Follow them with the same specifier pattern as `importsOf`, in the test.
- [ ] **Step 2:** The new cases fail with `node scripts/unit-tests.mts scripts/affected.test.mts`.
- [ ] **Step 3:** Implement beside `BOARD_TASKS_TEST` and `POLICY_TEST`: a constant for the test, a predicate for the paths, and `addTest`, which already ignores a test the root does not have.
- [ ] **Step 4:** In `AGENTS.md`, the bullet on agent hooks gets the sentence "A new gate needs a row in `tests/gate-inventory.md`; a unit test fails without one." No new line.
- [ ] **Step 5:** `node scripts/unit-tests.mts scripts/affected.test.mts scripts/verify.test.mts scripts/verify-cache.test.mts` and `node .agents/harness/instruction-files/cli.mjs lint` pass. Commit `feat: check the gate inventory when a gate changes`.

### Task 4.1: The audit's reference

**Files:** Create `modules/onboarding/skills/harness-audit/references/gate-inventory.md`; test `modules/onboarding/tests/unit/harness-audit.test.mts`.

- [ ] **Step 1: Failing test:** the file holds the table header with the six columns, the headings below, the phrases `form checked`, `allow-list`, `exits 0`, `weakened test`, `licence`, `scenario`, `about 1%`, `advisory`, and neither `modules/` nor `scripts/`.
- [ ] **Step 2:** Write it with the content of design D7, under the headings `## The table`, `## What a gate compares`, `## Ways to pass without looking`, `## Negative controls`, `## Wording`, `## Meaning audit`. The figures it cites are those of the source, arXiv 2612.40769: of 2,862 injected faults of meaning the gates caught 3, of 691 faults of form 629.
- [ ] **Step 3:** The test passes. Commit `feat(onboarding): describe how to inventory gates`.

### Task 4.2: The checklist item

**Files:** Modify `modules/onboarding/skills/harness-audit/SKILL.md`; test `modules/onboarding/tests/unit/harness-audit.test.mts`.

- [ ] **Step 1: Failing test:** the headings `### C16. Review covers the merged head`, `### C17. Gates proven on bad input`, `### D1. Committed permission rules` stand in this order with no other item between them; the C17 section links `references/gate-inventory.md` and holds `P1`; the report format holds `## Gate inventory` before `## Already good`; the Procedure holds `form checked`; the C13 section holds `every gate is green`; the file has at most 500 lines. For the ids: the list of headings from A1 to I7 without C17 equals a list written in the test, copied from today's files.
- [ ] **Step 2:** Write the item from design D7 in the form of its neighbours (`What`, `Detect`, `Add`, `Applies when`, `Backed by`, `Confidence`), the report section with one line on what it holds, the wording rule in step 6 of the Procedure, and the sentence in C13.
- [ ] **Step 3:** The test, `node scripts/skills.mts validate`, `node scripts/skills.mts scan` and `pnpm run lint` pass. Commit `feat(onboarding): audit whether gates go red on bad input`.

### Task 5.1: The whole change

- [ ] **Step 1:** Run `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .`. All pass; the warnings of the group manifests are known.
- [ ] **Step 2:** Read `tests/gate-inventory.md` once more against the gates' sources: each `Compares` and each named test is true.
