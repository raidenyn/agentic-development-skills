# Per-worktree verify record Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each worktree keeps its own verify pass record, and an empty changed list from the gate selects nothing, so a new worktree counts as passing (issue #182).

**Architecture:** `cacheDir` in `scripts/verify-cache.mts` moves from `--git-common-dir` to `--git-dir`. `scripts/verify.mts` tells "no changed list" (`null`, full run) apart from "empty list from the gate" (`[]`, nothing), in one helper that `recordedPlan` and `plainPlan` share. The planner (`scripts/affected.mts`) is unchanged.

**Tech Stack:** Node 26 `.mts` scripts (erasable TypeScript), `node:test` integration tests with stub `node`/`pnpm`/`biome` binaries, git worktrees.

**Spec:** `openspec/changes/per-worktree-verify-record/design.md` (D1–D3) and `openspec/changes/per-worktree-verify-record/specs/code-quality-checks/spec.md`; the input is issue #182.

## Global Constraints

- `VERIFY_CACHE_DIR`, when set, still overrides the record folder; `VERIFY_NO_CACHE` still disables the record.
- No change to `src/verify-gate/`, `.agents/harness/`, `scripts/affected.mts` (`quickPlan`, `isGlobal`, `isKnown`) or dependencies.
- Functions stay under Biome's cognitive complexity 15 and 80 lines; no new override in `biome.json`.
- Tests are strict `.mts`; integration tests live in `tests/integrations/`, unit tests start no outside program.
- Commits follow Conventional Commits (`fix(verify): …`, `test(verify): …`, `docs: …`).

## Review Focus

- `VERIFY_CHANGED_FILES` set to an empty string (not unset): must read as no list → full run (Task 2 test).
- `VERIFY_CHANGED_FILES` naming a missing file: no list → full run, never "nothing" (Task 2 test).
- The main checkout (not a linked worktree): its record stays at `.git/verify-cache/` (Task 1 test asserts the main repo's record path too).
- A linked worktree whose record folder does not exist yet: the first pass creates it under `.git/worktrees/<name>/verify-cache/` (Task 1 test).
- An empty gate list with a stale record of a unit: the recorded unit still follows its own snapshot diff, not the empty list (Task 2 test `'an empty changed list still runs a recorded unit its own diff selects'`).

---

### Task 1: Pass record per worktree

**Files:**
- Modify: `scripts/verify-cache.mts` (header comment lines 8–10; `cacheDir`)
- Modify: `scripts/verify.mts` (`runTests`: create the record folder first)
- Test: `tests/integrations/scripts/verify.test.mts`

**Interfaces:**
- Produces: `cacheDir(root: string): string | null` — unchanged signature; returns `VERIFY_CACHE_DIR` when set, else `join(<absolute git dir>, 'verify-cache')`, else `null`.
- Produces (test helper): `recordedRepo()` gains a runner that takes `{ cwd?: string; cache?: string | null; changed?: string[] | null; changedPath?: string }`. `cwd` defaults to `r.dir`, and `PATH` puts `<cwd>/bin` first (`stubTools(cwd)` writes the three stubs there). `cache: null` passes `VERIFY_CACHE_DIR: undefined`; the default stays `join(r.dir, 'cache')`. `changed: null` passes `VERIFY_CHANGED_FILES: undefined`. `changedPath` is passed as `VERIFY_CHANGED_FILES` verbatim (a missing path or `''`), and no `changed.txt` is written. Every run passes `VERIFY_NO_CACHE: undefined`. `runNode` merges `process.env`, and the gate runs these tests with its own values set, so "unset" must be explicit (Node drops `undefined` values). Existing `turnEnd(paths, opts)` callers keep working.

- [ ] **Step 1: Extend the fixture.** Generalise `turnEndRun` in `recordedRepo` with the options above. Add `stubTools(dir)` that writes `bin/node` (`RECORDING_NODE`), `bin/pnpm` and `node_modules/.bin/biome` into a folder, since they are gitignored and a linked worktree does not get them. Use `linkedWorktree` from `tests/support/temp.mts`.

- [ ] **Step 2: Write the failing tests.**
  - `'each worktree keeps its own pass record under its git dir'`: commit `src/tool/a.mts` changes on `main` so that the linked worktree `wt` (made before the commit) sits on an older commit. Stub `wt`'s tools (`stubTools(wt.dir)`). Run `turnEnd(['src/tool/a.mts'], { cache: null })` in `r.dir`, then the same in `wt.dir`. Assert that `<r.dir>/.git/verify-cache/passes.json` exists, that `<git -C wt.dir rev-parse --git-dir>/verify-cache/passes.json` exists, and that the two files differ.
  - `'a pass in one worktree does not change what another worktree runs'`: with `cache: null`, run `turnEnd(['src/tool/a.mts'])` in `wt` after `stubTools(wt.dir)` (it runs and records the checks). Then commit a `package.json` change in `r.dir` (a repo-global path) and run `turnEnd(['package.json'], { cache: null })` there, which passes and records. Then run `wt` again with the same list and unchanged content. Assert that the log is `[]`. With the shared record, `r`'s pass would have overwritten `wt`'s entries with a snapshot holding `package.json`, and `wt` would rerun every unit.
  - `'a removed worktree takes its pass record with it'`: run a pass in `wt` after `stubTools(wt.dir)`, with `cache: null`. Assert that `<wt git-dir>/verify-cache/passes.json` exists (this fails on the current code). Then `git worktree remove --force wt.dir` and assert that the file is gone.
  - Every test removes its worktree (`wt.cleanup()`) before `r.cleanup()`, in `finally`.

- [ ] **Step 3: Run them to verify they fail.**
  Run: `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test --test-name-pattern='worktree' tests/integrations/scripts/verify.test.mts`
  Expected: FAIL. Test 1 and test 3 fail because no record exists under `wt`'s git dir. Test 2 fails because the main checkout's `package.json` pass overwrote the shared entries, so `wt`'s second log is not `[]`.

- [ ] **Step 4: Implement.** In `runTests` (`scripts/verify.mts`), call `mkdirSync(recorder.store.dir, { recursive: true })` before the results file is written. This is a defensive guard: the folder can be missing on a worktree's first run, and the test runner fails with ENOENT on a missing results folder. In practice a recorded non-test check usually runs first and creates it, so the guard has no test of its own. In `cacheDir`, use `['rev-parse', '--path-format=absolute', '--git-dir']`. Rewrite the header comment: the record lives in the worktree's own git dir, so worktrees never share it and `git worktree remove` deletes it. Snapshots stay content-addressed.

- [ ] **Step 5: Run the tests.** Same command, then `node scripts/unit-tests.mts scripts/verify-cache.test.mts`. Expected: PASS.

- [ ] **Step 6: Commit.** `git commit -m "fix(verify): keep the pass record in each worktree's git dir"`

### Task 2: An empty changed list from the gate selects nothing

**Files:**
- Modify: `scripts/verify.mts` (`changedFiles`, `plainPlan`, `recordedPlan`)
- Test: `tests/integrations/scripts/verify.test.mts`

**Interfaces:**
- Consumes: the Task 1 fixture options `{ cwd, cache, changed, changedPath }`.
- Produces: `changedFiles(path: string | undefined): string[] | null`. It returns `null` when `path` is unset or empty, or names no existing file; otherwise it returns the trimmed non-empty lines. It also produces `gatePlan(planner: Planner, changed: string[] | null): string[][] | null`, which returns `null` for `null`, `[]` for `[]`, and `planner.plan(changed, 'full')` otherwise.

- [ ] **Step 1: Write the failing tests.** For the recorded fixture with a fresh record dir (no passes), except where a test says otherwise:
  - `'an empty changed list from the gate runs no check in a new worktree'`: first pass `turnEnd(['src/tool/a.mts'], { cache: null })` in `r.dir`, then commit a `package.json` change there (so a shared record would make `wt` rerun everything). Then make `wt = linkedWorktree(r)`, stub its tools, and run `turnEnd([], { cwd: wt.dir, cache: null })`. The log is `[]`. This needs both D1 and D2.
  - `'a changed list with one file and a fresh record runs only what it selects'`: `turnEnd(['src/tool/a.mts'])` deep-equals the five-line list of the existing test `'a turn end skips every check that passed on content that would not select it again'`.
  - `'an empty changed list still runs a recorded unit its own diff selects'`: self-contained. Run `turnEnd(['src/tool/a.mts'])` first, then change `src/tool/a.mts` again, then run `turnEnd([])`. The log includes `node scripts/unit-tests.mts src/tool/a.test.mts` (recorded, and the diff since its pass selects it), and it has no line naming `src/tool/b.test.mts` (no record, and the empty list selects nothing).
  - `'a turn end without a changed list runs every unit'`: `turnEnd(..., { changed: null })` includes `node scripts/unit-tests.mts src/tool/a.test.mts src/tool/b.test.mts` and `pnpm run typecheck`.
  - `'a changed list path that does not exist runs every unit'`: `changedPath` set to a missing path, with the same assertion.
  - `'a changed list variable set to an empty string runs every unit'`: `changedPath: ''`, with the same assertion as the unset case.
  - `'an empty changed list outside a git work tree runs nothing'` and `'no changed list outside a git work tree runs the full checks'`: `cwd` is a fresh `mkdtemp` folder, not a git repo. It has stubs `bin/node` and `bin/pnpm` that log their argv to `commands.log` and exit 0 (every `FULL_CHECKS` command is `node` or `pnpm`) and are put first on `PATH`; it passes `VERIFY_TRIGGER: 'turn-end'`, `VERIFY_FILE: ''`, `VERIFY_PHASES_FILE: undefined`, `VERIFY_CACHE_DIR: undefined` and `VERIFY_NO_CACHE: undefined`, since the gate may run this file with its own `VERIFY_TRIGGER=edit` in the environment. An empty `changed.txt` leaves no `commands.log`. With `VERIFY_CHANGED_FILES: undefined`, the log has one line per `FULL_CHECKS` entry.

- [ ] **Step 2: Run them to verify they fail.**
  Run: `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test --test-name-pattern='changed list' tests/integrations/scripts/verify.test.mts` (every Task 2 test name contains "changed list")
  Expected FAIL (the full list runs today): `'an empty changed list from the gate runs no check in a new worktree'`, `'an empty changed list still runs a recorded unit its own diff selects'`, `'an empty changed list outside a git work tree runs nothing'`.
  Expected PASS already (they pin behaviour that must not change): `'a changed list with one file and a fresh record runs only what it selects'`, `'a turn end without a changed list runs every unit'`, `'a changed list variable set to an empty string runs every unit'`, `'a changed list path that does not exist runs every unit'`, `'no changed list outside a git work tree runs the full checks'`.

- [ ] **Step 3: Implement.** Change `changedFiles` and add `gatePlan` (see Interfaces). In `recordedPlan`, `const gate = gatePlan(planner, changedFiles(process.env.VERIFY_CHANGED_FILES))`; the fallback is unchanged (`gate === null || unit.selectedBy(gate)`). In `plainPlan`, `const gate = gatePlan(createPlanner(), changedFiles(...)); checks = gate ?? FULL_CHECKS`. Update the file's top comment: an empty list from the gate means nothing changed, and only a missing list runs everything.

- [ ] **Step 4: Run the whole verify test file and the unit tests.**
  Run: `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/scripts/verify.test.mts && node scripts/unit-tests.mts scripts/verify.test.mts scripts/affected.test.mts scripts/verify-cache.test.mts`
  Expected: PASS.

- [ ] **Step 5: Commit.** `git commit -m "fix(verify): an empty changed list from the gate selects nothing"`

### Task 3: Docs, real run and full checks

**Files:**
- Modify: `AGENTS.md` (the "Agent hooks run …" paragraph)
- Spec delta already written: `openspec/changes/per-worktree-verify-record/specs/code-quality-checks/spec.md` (synced at archive)

- [ ] **Step 1: Update `AGENTS.md`.** "the record is in `<git common dir>/verify-cache/`" → "each worktree keeps its record in `<git dir>/verify-cache/`". Also say that `cli.mjs run` follows the gate's changed list, so a clean worktree runs nothing, and that `node scripts/verify.mts` without `VERIFY_CHANGED_FILES` runs the full list. Run `node .agents/harness/instruction-files/cli.mjs lint`. Expected: exit 0.
- [ ] **Step 2: Real run.** The gate's changed list is `"$(git rev-parse --git-dir)/agent-harness/verify-gate/changed.txt"`; a turn end has written it. To show what a new worktree runs, use an empty record (`VERIFY_CACHE_DIR="$(mktemp -d)"`) and a phase file:
  - `VERIFY_TRIGGER=turn-end VERIFY_FILE= VERIFY_CHANGED_FILES="$(git rev-parse --git-dir)/agent-harness/verify-gate/changed.txt" VERIFY_CACHE_DIR="$(mktemp -d)" VERIFY_PHASES_FILE=<scratch>/phases-branch.jsonl node scripts/verify.mts`. Expected: executed lines only for the phases this branch's own diff selects.
  - First copy `changed.txt` to the scratchpad and use the copy, because the gate rewrites the original on every trigger.
  - The same with `VERIFY_CHANGED_FILES` pointing at an empty scratch file and `VERIFY_PHASES_FILE=<scratch>/phases-empty.jsonl`, created empty first (`: > <scratch>/phases-empty.jsonl`, as the gate does). Expected: the file stays empty, because no check runs.
  Keep both phase outputs for the PR.
- [ ] **Step 3: Full checks.** `node scripts/skills.mts validate && claude plugin validate . && pnpm run check`. Expected: all pass.
- [ ] **Step 4: Commit.** `git commit -m "docs: the verify pass record is per worktree"`
- [ ] **Step 5: PR note.** In the PR body, say that the old shared `.git/verify-cache/` is now only the main checkout's record and may be deleted once (`rm -rf "$(git rev-parse --git-common-dir)/verify-cache"`) to drop the other worktrees' stale snapshots.
