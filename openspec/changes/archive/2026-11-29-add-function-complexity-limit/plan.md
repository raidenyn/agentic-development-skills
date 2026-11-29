# Function Complexity Limit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enforce function complexity and length limits in this repository, tell agents about them before they write code, and let other repositories adopt both through the skills.

**Architecture:** The limit is two Biome rules with per-file overrides for legacy code; the existing verify command enforces them and adds a fix hint. A hooked rule delivered at apply, plus its pointer in `AGENTS.md`, is the notice. `agent-harness-hooked-rules` ships the rule template, and `harness-audit` gets a tool research step, tool-free items and a new item C15.

**Tech Stack:** Biome 2.6.6, Node 26 test runner, Markdown skills.

**Spec:** `openspec/changes/add-function-complexity-limit/` — `design.md` and `specs/*/spec.md`. Read both before starting.

## Global Constraints

- Change no function under `src/`, `scripts/` or `tests/` to make lint pass, except the new helper in `scripts/verify.mts`.
- No `biome-ignore` comment for `noExcessiveCognitiveComplexity` or `noExcessiveLinesPerFunction`.
- Limits: cognitive complexity 15, 80 lines per function, both at level `error`.
- An override names exactly one file and is set to that file's measured worst score, never higher.
- No numeric limit in the rule file or in the template. No concrete linter named in the template.
- Nothing under `src/` changes, so no `tool.json` bump and no `pnpm run harness:update`. Never edit `skills/*/assets/` or `.agents/harness/`.
- `harness-audit` item IDs, titles and base priorities do not change.
- Commits follow Conventional Commits.

## Review Focus

- A file whose worst score changed since `design.md` was written: the override must match the fresh measurement, not the table. Test files (`*.test.mts` under `src/` and `scripts/`, and `tests/`) are linted too and count.
- A Biome failure whose output names one of the two rules and other rules too: the hint is printed once.
- A failing check that is not Biome (the build) whose output happens not to name the rules: no hint.
- An agent host that calls the apply skill with a plugin namespace: this repository uses the plain name only, and the template must tell other repositories to list both.
- An audit item where a host feature and a third-party tool sit in one sentence (C14, E3): the host feature stays, the tool goes.

---

### Task 1: Biome limits with a legacy baseline

**Files:**
- Modify: `biome.json`

- [ ] **Step 1: Measure.** Add the two rules to `linter.rules.complexity` in `biome.json`:

```json
"complexity": {
  "noExcessiveCognitiveComplexity": { "level": "error", "options": { "maxAllowedComplexity": 15 } },
  "noExcessiveLinesPerFunction": { "level": "error", "options": { "maxLines": 80 } }
}
```

Run: `node_modules/.bin/biome lint src scripts tests --only=complexity/noExcessiveCognitiveComplexity --only=complexity/noExcessiveLinesPerFunction --max-diagnostics=500`
Expected: errors in 24 files. For each file, record the highest "Excessive complexity of N" and the highest "too many lines (N)". Compare with the table in `design.md`; where they differ, the measurement wins.

- [ ] **Step 2: Add the overrides.** Add a top-level `overrides` array with one entry per file, in path order. An entry sets only the rule or rules that file exceeds:

```json
{
  "includes": ["src/hook-runtime/lib/runtime.mts"],
  "linter": {
    "rules": {
      "complexity": {
        "noExcessiveCognitiveComplexity": { "level": "error", "options": { "maxAllowedComplexity": 69 } },
        "noExcessiveLinesPerFunction": { "level": "error", "options": { "maxLines": 203 } }
      }
    }
  }
}
```

- [ ] **Step 3: Verify it passes.**

Run: `pnpm run lint`
Expected: exit 0. `git diff --name-only` shows only `biome.json`.

- [ ] **Step 4: Verify it still bites.** Overrides resolve from `biome.json`, so test inside the tree: append a function with six nested `if` blocks (cognitive complexity 21) to `src/hook-runtime/lib/worker-entry.mts`, which has no override, run `node_modules/.bin/biome check src/hook-runtime/lib/worker-entry.mts`, expect a `noExcessiveCognitiveComplexity` error and exit 1, then `git checkout -- src/hook-runtime/lib/worker-entry.mts`. The verify gate blocks on this edit; that is the point, and the `git checkout` clears it.

- [ ] **Step 5: Commit.** `git add biome.json && git commit -m "feat: limit function complexity and length in Biome"`

### Task 2: Verify fix hint

**Files:**
- Modify: `scripts/verify.mts` (the `run` function and a new helper above it)
- Test: `tests/integrations/scripts/verify.test.mts` (after "a failing edit check prints its output on stderr"), the output tests
- Test: `scripts/verify.test.mts` (unit suite), the matching test

**Interfaces:**
- Produces: `export const FUNCTION_LIMIT_HINT: string` and `export function functionLimitHint(output: string): string | null` in `scripts/verify.mts`.

- [ ] **Step 1: Write the failing tests.** The first four go in `tests/integrations/scripts/verify.test.mts` and use its existing `editRun` helper, which stubs Biome and `pnpm`:

```ts
const HINT =
  'verify: split the function by responsibility; do not raise an override in biome.json, add biome-ignore or split the file to pass\n';
const FAILED = 'verify: failed (exit 1): node_modules/.bin/biome check scripts/x.mts\n';

test('a complexity failure adds the fix hint before the failed line', async () => {
  const out = await editRun("echo 'x.mts:1:1 lint/complexity/noExcessiveCognitiveComplexity'; exit 1");
  assert.equal(out.stderr, `x.mts:1:1 lint/complexity/noExcessiveCognitiveComplexity\n${HINT}${FAILED}`);
});

test('a function length failure adds the fix hint', async () => {
  const out = await editRun("echo 'x.mts:1:1 lint/complexity/noExcessiveLinesPerFunction' >&2; exit 1");
  assert.equal(out.stderr, `x.mts:1:1 lint/complexity/noExcessiveLinesPerFunction\n${HINT}${FAILED}`);
});

test('both rules in one output add the hint once', async () => {
  const out = await editRun(
    "echo 'lint/complexity/noExcessiveCognitiveComplexity'; echo 'lint/complexity/noExcessiveLinesPerFunction' >&2; exit 1",
  );
  assert.equal(out.stderr.split(HINT).length, 2);
});

test('another failure adds no hint', async () => {
  const out = await editRun("echo 'x.mts:1 lint/bad'; exit 1");
  assert.doesNotMatch(out.stderr, /split the function/);
});

// scripts/verify.test.mts (unit suite: no child process)
test('functionLimitHint matches only the two rule names', () => {
  assert.equal(functionLimitHint('lint/complexity/noExcessiveCognitiveComplexity'), FUNCTION_LIMIT_HINT);
  assert.equal(functionLimitHint('lint/complexity/noUselessUndefined'), null);
  assert.equal(functionLimitHint(''), null);
});
```

`FUNCTION_LIMIT_HINT` has no trailing newline. Add the first four tests now. Hold back the fifth, `functionLimitHint matches only the two rule names`, and the addition of `FUNCTION_LIMIT_HINT` and `functionLimitHint` to the existing `./verify.mts` import in `scripts/verify.test.mts` until Step 3: importing a missing export makes Node reject the whole test file, and with it the whole unit suite.

- [ ] **Step 2: Run to see them fail.** `node --disable-warning=ExperimentalWarning --test tests/integrations/scripts/verify.test.mts` — the first three new tests fail on the missing hint line. `another failure adds no hint` passes already; it guards against a hint that is too broad.

- [ ] **Step 3: Implement,** and add the fifth test with its import. `functionLimitHint` returns the hint when the text contains either `lint/complexity/noExcessiveCognitiveComplexity` or `lint/complexity/noExcessiveLinesPerFunction`. Add a second, unexported helper `printFunctionLimitHint(output: string): void` that owns the conditional: it calls `functionLimitHint` and prints the result with `console.error` when it is not null. In `run`, declare `let captured = ''` before the `if (quiet)` block, append the captured stdout and stderr to it inside that block, and call `printFunctionLimitHint(captured)` after the trailing newline is ensured and before the `verify: failed` line. `run` gains no branch: it is at complexity 21 and its override in `biome.json` must stay at 21.

- [ ] **Step 4: Run to see them pass.** `pnpm run test:unit && node --disable-warning=ExperimentalWarning --test tests/integrations/scripts/verify.test.mts && pnpm run lint && pnpm run typecheck` — all pass.

- [ ] **Step 5: Commit.** `git commit -am "feat: hint how to fix a function limit failure on an edit"`

### Task 3: The rule in this repository

**Files:**
- Create: `.agents/hooked-rules/repo-function-size.md`
- Modify: `AGENTS.md` (generated block, and one line in "Node code")

- [ ] **Step 1: Create the rule file** with exactly the text under "The rule file in this repository" in `design.md`.

- [ ] **Step 2: Regenerate the pointer block.** `node .agents/harness/hooked-rules/cli.mjs pointers`

- [ ] **Step 3: Add one line to "Node code" in `AGENTS.md`:** "Biome fails a function over a cognitive complexity of 15 or 80 lines; a file with a higher limit under `overrides` in `biome.json` is legacy, and its limit only goes down."

- [ ] **Step 4: Verify.**

Run: `node .agents/harness/hooked-rules/cli.mjs check && node .agents/harness/hooked-rules/cli.mjs pointers --check`
Expected: both exit 0.
Run: `! sed '1,/^---$/d' .agents/hooked-rules/repo-function-size.md | sed '1,/^---$/d' | grep -n '[0-9]'`
Expected: no output, exit 0.

- [ ] **Step 5: Commit.** `git add .agents/hooked-rules/repo-function-size.md AGENTS.md && git commit -m "feat: deliver the function-size rule at apply"`

### Task 4: Rule template in `agent-harness-hooked-rules`

**Files:**
- Create: `skills/agent-harness-hooked-rules/references/function-size-rule.md`
- Modify: `skills/agent-harness-hooked-rules/SKILL.md` (a short paragraph after the "Rule files" section)

- [ ] **Step 1: Write the reference file** with these sections, in this order:
  1. **When to use** — a repository wants agents to know its function limits before writing code. Precondition: the limit already fails the repository's verify command.
  2. **Generic part** — the intro sentence and the three bullets from this repository's rule, verbatim, with the instruction to copy them unchanged.
  3. **Choose the form** — the two-row table from `brainstorm.md` ("Repository has / Form / Repo part").
  4. **Hooked-rule form** — the full file with frontmatter, the pointer text from `design.md`, and a table with placeholder rows `<path>` and `<linter config file>`. Say to list both `openspec-apply-change` and `<plugin>:openspec-apply-change` when the OpenSpec skills come from a plugin, then to run `pointers` and `pointers --check`.
  5. **Path-scoped form** — one rule per module, scoped by glob to that module's source files, the three bullets, and one line "This module's limits are set in `<linter config file>`." in place of the table. Say that the scope is written in the frontmatter each host reads, that every host the repository uses must deliver the rule, and that a module's instruction file should list the rule so it stays discoverable.
  6. **Keeping it true** — no number in the text; when a module or its linter config moves, update the repo part only.

- [ ] **Step 2: Link it from `SKILL.md`:** one paragraph naming the file and when to read it.

- [ ] **Step 3: Verify.**

Compare the three behaviour bullets, with their continuation lines, in four places: `.agents/hooked-rules/repo-function-size.md`, and the "Generic part", "Hooked-rule form" and "Path-scoped form" sections of the reference file. Extract only the bullet block from each place with `awk '/^- Write small functions/{p=1} p; /^- Do not split a file/{exit}'`, applied to the rule file and to each section of the reference file (cut a section first with `awk '/^## <section>/{p=1; next} /^## /{p=0} p'`). `diff` each of the three section results against the rule file's result.
Expected: no difference in any of the three comparisons.
Run: `grep -n 'references/function-size-rule.md' skills/agent-harness-hooked-rules/SKILL.md`
Expected: one match.
Run: `python3 scripts/skills.py validate`
Expected: exit 0.
Copy the hooked-rule form to a temporary file in `.agents/hooked-rules/`, fill one row, run `node .agents/harness/hooked-rules/cli.mjs check`, expect no invalid rule, then delete the temporary file.

- [ ] **Step 4: Commit.** `git add skills/agent-harness-hooked-rules/references/function-size-rule.md skills/agent-harness-hooked-rules/SKILL.md && git commit -m "feat(hooked-rules): ship the function-size rule template"`

### Task 5: `harness-audit`

**Files:**
- Modify: `skills/harness-audit/SKILL.md`
- Modify: `README.md` and `.claude-plugin/marketplace.json` if they state the item count (57 becomes 58)

- [ ] **Step 1: Record the headings.** `grep '^### ' skills/harness-audit/SKILL.md > <scratch>/audit-headings-before.txt`, in the session scratch directory.

- [ ] **Step 2: Add the Procedure step** "Research tools for this repository" with the text in `design.md`, before the report step, and renumber the steps after it. Add the definition of a concrete tool from `design.md` in two sentences.

- [ ] **Step 3: Rewrite the items.** For every item, rewrite `What`, `Detect`, `Add` and `Confidence` by the rule in `design.md`. These items name tools today and must change: A5, A7, B3, C1, C2, C3, C7, C8, C9, C10, C11, C12, C14, E3, E4, E5, F1, H3, I1. Check the rest too. Keep host features (hook names, settings keys, built-in sandbox), OpenSpec commands, and formats. Where a `Confidence` note was only a tool's vendor figure, keep the level and drop the figure.

- [ ] **Step 4: Rewrite A3** as in the `Path-scoped rules on every host` requirement.

- [ ] **Step 5: Add C15** after C14 with `What`, `Detect`, `Add`, `Applies when` (any repository where agents write code, P1), `Backed by` and `Confidence` as in `design.md`; add the clause to the legend that an item may name its own source. `Add` says the TODO holds only the steps that are missing. `Add` is the three numbered steps and names `references/function-size-rule.md` of `agent-harness-hooked-rules`. Step 3 regenerates the pointer block only for the hooked-rule form; for the path-scoped form it lists each rule in its module's instruction file. Add the sentence that a file-length cap is not part of the item.

- [ ] **Step 6: Verify.**

Run: `grep '^### ' skills/harness-audit/SKILL.md | diff <scratch>/audit-headings-before.txt -`
Expected: one added line, `### C15. Function complexity and length limits`, and nothing else.
Run: `wc -l skills/harness-audit/SKILL.md`
Expected: about 500 lines or fewer.
Run: `grep -rn '57' README.md .claude-plugin/marketplace.json skills/harness-audit/SKILL.md`
Expected: read the matches; none is a stale item count (an exit status of 1 with no match is the clean result).
Read the file once from top to bottom against the definition of a concrete tool.
Run: `python3 scripts/skills.py validate && claude plugin validate .`
Expected: both exit 0.

- [ ] **Step 7: Commit.** `git add skills/harness-audit/SKILL.md README.md .claude-plugin/marketplace.json && git commit -m "feat(harness-audit): research tools per repo and add the function limit item"`

### Task 6: Full checks

- [ ] **Step 1:** `python3 -m unittest discover -s scripts -p 'test_*.py'` — passes.
- [ ] **Step 2:** `pnpm run check` — passes; it runs the unit and the integration suite.
- [ ] **Step 3:** `node .agents/harness/verify-gate/cli.mjs run` — passes.
- [ ] **Step 4:** `openspec validate add-function-complexity-limit` — valid. Warnings that a requirement is over 500 characters are expected.
