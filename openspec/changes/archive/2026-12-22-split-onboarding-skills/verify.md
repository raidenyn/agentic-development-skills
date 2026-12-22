# Verification Report

> Written after apply completes, to confirm the implementation matches specs, design and tasks.
> Its times are those of the commits that changed it (`git log --follow --format=%cI -- <file>`).

**Change**: `split-onboarding-skills`
**Checked head**: `251a047d72a05ba103dafb1980b0d7f33508f8c6`
**Checked tree**: `4049f7b4def18360ed21828923b8a82661105057`
**Iteration**: `1`
**Verifier**: the session agent (OpenCode harness, `ollama-cloud/deepseek-v4.1-flash:1017`), running `openspec-verify-change`

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
40 items checked, 0 invalid; the 13 capabilities of this change are among them.
```

| Item | Type | Issues |
|---|---|---|
| — | — | — |

---

## 2. Task Completion (`tasks.md`)

- [x] All `- [ ]` have been changed to `- [x]`

**Incomplete tasks** (if any):

| Task | Reason incomplete | Blocks archive? |
|---|---|---|
| — | — | — |

All 16 boxes carry an `(evidence: … at <sha7>)` reference: the unit and integration commands of
`plan.md`, at the commit that delivered each task, plus the final `pnpm run check`,
`claude plugin validate .` and `openspec validate --all` at `e013690f` for 6.1 to 6.3.

---

## 3. Delta Spec Sync State

Compare each `openspec/changes/<name>/specs/` capability with `openspec/specs/<capability>/spec.md`:

| Capability | Sync status | Notes |
|---|---|---|
| code-quality-checks | ✗ pending sync | modified; archived by finalize |
| commit-validation | ✗ pending sync | modified |
| harness-audit-checklist | ✗ pending sync | modified |
| harness-setup-skill | ✗ pending sync | new capability; created in the main specs by the archive |
| harness-source-build | ✗ pending sync | modified |
| harness-tool-install | ✗ pending sync | modified |
| hooked-rules-delivery | ✗ pending sync | modified |
| instruction-file-check | ✗ pending sync | modified |
| module-structure | ✗ pending sync | modified |
| node-test-suites | ✗ pending sync | modified |
| skill-distribution-catalogs | ✗ pending sync | modified |
| skill-release-pipeline | ✗ pending sync | modified |
| telemetry-guidance | ✗ pending sync | modified |

Every capability is pending sync by design: this change is not archived yet, and the archive step applies
the deltas and writes the new capability.

---

## 4. Design / Specs Coherence Spot Check

Spot-check `design.md` decisions against `specs/*.md`:

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| D1 | A tool's skill may live in its own module or in a module that lists it in `uses`; the error names both checks | `harness-source-build` "A tool names the skill it ships from"; `scripts/build.mts` `shipsFrom` and its two tests | none |
| D2 | No path names the old skills: `collectRules` takes the rules folder from the tool plan, the commits edge and `tests/support/assets.mts` read the manifests | `module-structure`, `node-test-suites`, `harness-source-build` requirements | none; the D2 grep finds only the fixtures it lists |
| D3 | Layout of `harness-setup` with one reference per module, `<skill>` commands and the trust warning | `harness-setup-skill` "Setup references per module" and "Install order and shared rules" | none |
| D4 | Only day-to-day text stays in the six skills, each with a `## Check` section | `instruction-file-check`, `hooked-rules-delivery`, `commit-validation`, `telemetry-guidance`, `harness-tool-install` | none |
| D5 | The audit offers setup after its report, from a map with a named part per item | `harness-audit-checklist` "The audit offers setup after its report"; `references/setup-modules.md` and its unit test | none |
| D6 | The three tool messages and both rules name `harness-setup`; hooked-rules 0.17.0 and verify-gate 0.8.0 | `harness-tool-install`, `commit-validation` | none |
| D7 | Manifests, catalogs, docs and the four Purposes follow the move | `module-structure`, `skill-distribution-catalogs`, `skill-release-pipeline` | none |

**Drift warnings** (non-blocking):

- None.

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (this change's `apply.md`, `verify.md`, `tasks.md` and `brainstorm.md` are exempt)
- [x] Checked tree computed again after the checks equals the recorded one

**Commit range** (if known): `95e4236c..251a047d`

---

## 6. Project Checks

The checks the repository documents as required for the change, each for the checked tree (none documented: say so).

| Check | Required by | Result | Source |
|---|---|---|---|
| `pnpm run check` (build, module boundaries, typecheck, Biome, unit and integration tests, contract check) | `AGENTS.md` Workflow | pass | run at `251a047d` after the record, 7 shards `fail 0` |
| `claude plugin validate .` | `AGENTS.md` Workflow | pass | run at `251a047d` after the record |
| `openspec validate --all` | verify check 1 | pass, 40 items and 0 invalid | run at `251a047d` after the record |

---

## Overall Decision

- [x] ✅ PASS — no CRITICAL issue, failed `openspec validate`, uncommitted code, changed checked tree, failed or unverified required check, warning or unverified check; ready for the finalize artifact
- [ ] ⚠️ PASS_WITH_WARNINGS — none of the FAIL causes, but warnings or checks not required reported as not verified: `<list>`; ready for the finalize artifact
- [ ] ❌ FAIL — CRITICAL issue, failed `openspec validate`, uncommitted code, a changed checked tree, or a required project check that failed, is absent or was produced for another tree: `<which>`

**Next step**:

`Follow openspec instructions finalize --change split-onboarding-skills: write the finalize receipt, archive the change, and carry the one pull request to merge.`

> **Convergence loop reminder**: PASS or PASS_WITH_WARNINGS → the finalize artifact. FAIL → follow the convergence procedure: fix code, a `Missing prerequisite:` line waits, a `revision pending:` reason finishes the revision; then the receipt (next iteration) and verify again. Iteration > 5 → stop and report to the user.
