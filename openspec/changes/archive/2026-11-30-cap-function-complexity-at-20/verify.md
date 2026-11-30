## Verification Report: cap-function-complexity-at-20

### Summary
| Dimension    | Status |
|--------------|--------|
| Completeness | 30/30 tasks; 1 ADDED requirement implemented; 1 REMOVED requirement confirmed gone |
| Correctness  | 6/6 scenarios covered |
| Coherence    | Design followed; code patterns consistent |

Verified at `88a3e44` (branch `refactor/complexity-limit-20`, 43 commits from `3386c96`).
All per-task reviews and the final whole-branch review are clean; the only deferred items are
non-blocking polish recorded in the SDD ledger.

### Completeness

- **Task Completion:** 30 of 30 checkboxes in `tasks.md` are `- [x]` (`progress: 30/30`, `remaining: 0`).
- **Spec Coverage:** the delta has one ADDED requirement (Function limits with a bounded baseline)
  and one REMOVED requirement (Function complexity and length limits).
  - ADDED: implemented in `biome.json:29-39` (global 15 complexity / 80 lines, both `error`) and the
    14 per-file entries at `biome.json:50-189`.
  - REMOVED: the removed behavior was a per-file baseline at any height plus length overrides.
    The baseline is the old requirement in `openspec/specs/code-quality-checks/spec.md` (the main spec
    still holds it until archive). At head there are 14 overrides, all
    `noExcessiveCognitiveComplexity`, max 20, and zero `noExcessiveLinesPerFunction` overrides.
    Base was 24 override entries (23 complexity, 5 length, max 69); head is 14 (14 complexity, 0 length,
    max 20). No entry was added: 9 values were lowered and 23 complexity/length lines removed
    (`git diff 3386c96..HEAD -- biome.json`). The removed behavior is gone.

### Correctness

Requirement implementation mapping and scenario coverage (ADDED requirement):

| Scenario | Evidence |
|---|---|
| A new function over the complexity limit (16, no override) | Probe: a 16-complexity function in an unlisted `src/` file made `VERIFY_TRIGGER=edit VERIFY_FILE=... node scripts/verify.mts` exit 1, naming `lint/complexity/noExcessiveCognitiveComplexity`, the file and line. Probe removed afterwards. |
| No file allows more than 20 | No override exceeds 20 (`biome.json`, measured). Global limit is 15. A 21 would fail in any covered file. |
| A new function over the length limit (81 lines) | Probe: an 81-line function under `tests/` made `biome check` exit non-zero, naming `noExcessiveLinesPerFunction`. Probe removed afterwards. |
| An override covers one file at its worst score | Task 7's audit and the final review independently removed every entry and re-measured: all 14 values equal the file's worst (16, 16, 16, 17, 18, 19, 19, 19, 19, 19, 20, 20, 20, 20). Lowering any by one fails lint on that file. |
| The set of overridden files only shrinks | 24 base entries to 14 head; no new entry, none raised; the diff adds only lowered values (9 lines). |
| A violation fails at the edit | Probe above: `VERIFY_TRIGGER=edit` with `VERIFY_FILE` exited 1 because the rules are errors (`scripts/verify.mts:31-45,138-149`). |

REMOVED requirement: the old unbounded baseline is not implemented anywhere. No length override
remains, and the maximum complexity override is 20.

### Coherence

**Design Adherence:** followed.
- Extraction along responsibilities: `planBuild`/`run`/`project-ready`, hooked-rules parsers and
  handler, verify-gate walk/gate/command, runtime and Claude entry.
- Shared closure state became typed environments (`createRuntime` env, hooked-rules handler env,
  adapter `host`/`state`); no module keeps a second mutable copy.
- The OpenCode adapter is split into seven modules plus a types file, importing only earlier modules,
  with `setup` as composition. The final review read the old adapter against each new module and
  found no cycles and no behaviour drift.
- Async ordering, the catch-record rule, comment movement (including the final fix wave that moved
  four type comments out of emitted source and restored one binding sentence), and the rollout order
  (versions bumped once per tool, `harness:update` after tests) all hold.
- Tests were the safety net: characterization tests landed before refactors (the tab-vs-closing
  parser order, the `main` catch-release test, delivery timeout, foreign turn end), and no existing
  test was weakened. The only required edits to existing tests are the version literals that the
  mandated bump made stale.

**Code Pattern Consistency:** new code follows the repo's patterns: `lib/*.mts` modules,
`*.types.mts` for types, no new `biome.json` override, no `biome-ignore`, Conventional Commits, and
generated assets only via the build.

### Issues

#### CRITICAL (Must fix before archive)
None.

#### WARNING (Should fix)
None.

#### SUGGESTION (Nice to fix)
1. `tests/integrations/hook-runtime/supervisor.test.mts` has one unrelated deadline test that is
   load-sensitive at extreme CPU load (24 burn processes). It is not caused by this change.
   Recommendation: poll or widen its deadline if CI ever sees it.
2. `scripts/project-ready.test.mts` could add one item with an unmanaged status to exercise
   `applyDecisions`' `!wanted` branch. `decide` is already tested on its own.
   Recommendation: optional coverage polish.

### Final Assessment

All checks passed. Ready for archive.

Next: the finalize artifact, which syncs the delta spec and archives the change before merge.
