# Apply Receipt

**Change**: `split-node-tests`
**Iteration**: `1`
**Applied at**: `2026-11-29 18:40`
**Executor**: `in-session` (the main agent implemented the plan; the branch is for one fresh whole-branch review)

---

## Workspace

- **Worktree**: `/home/dev/.t3/worktrees/agentic-development-skills/t3-e5f63b48-f4adf9bdb1f9c39e`
- **Branch**: `feat/openspec-ff-issue-91`

---

## Commits

- **Range**: `cf0b3ef..9fb63de`
- **Count**: `14`

Implementation commits:

- `a58994b` test: record the Node test baseline for the suite split
- `15c8d6a` docs(openspec): scaffold split-node-tests change
- `1885869` refactor: import shared harness files by their real path
- `eb0bfc6` test: add typed test support modules and the unit preload
- `50b9467` feat: let tests swap the harness git lookups and keep tests out of the build
- `ade7710` feat!: require Node 24 for the harness tools
- `1480889` feat: run the unit suite on verify edit checks
- `adf68f2` test: move the repo script tests to the unit and integration suites
- `1ece1fc` test: move the verify gate tests to the unit and integration suites
- `43314f1` test: move the hooked-rules tests to the unit and integration suites
- `1c1378d` test: move the shared tests to the unit and integration suites
- `3722e8b` test: move the hook-runtime tests to the unit and integration suites
- `55b1369` test: finish the test split and delete the legacy suite
- `9fb63de` ci: name the Node test step

---

## Tasks

- **Completed**: `33 of 33` checkboxes in tasks.md are `- [x]`
- **Remaining**: none

---

## Verification evidence

- `pnpm run check` exit 0: build check, strict typecheck, Biome, `221` unit tests and `645`
  integration tests pass.
- `pnpm run test:unit` 221 tests, about `3.5 s` wall clock.
- `node --run test:tools` on Node `24.0.0` in a copy without `node_modules` (with
  `NODE_OPTIONS=--disable-warning=ExperimentalWarning`): 190 unit tool tests and 602 integration
  tool tests pass.
- `python3 scripts/skills.py validate` → 10 skills, 0 errors.
- `npx -y @anthropic-ai/claude-code@2.1.330 plugin validate .` → Validation passed.
- `python3 -m unittest discover -s scripts -p 'test_*.py'` → 65 tests, OK.
- `node .agents/harness/verify-gate/cli.mjs run` exit 0.
- `node .agents/harness/hooked-rules/cli.mjs pointers --check` exit 0.
- Baseline comparison (`test-moves.md`): 836 baseline tests, 864 now; the only dropped names are
  recorded renames, and 28 tests are new.

---

## Next step

Run `openspec-verify-change split-node-tests`, then finalize.
