# Verification Report

**Change**: `prove-harness-event-contract`
**Verified at**: `2026-12-04 13:52`
**Iteration**: `1`
**Verifier**: `task-run apply (subagent-driven-development)`

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
changes: 2 items, 2 passed, 0 failed
specs:  25 items, 25 passed, 0 failed
```

---

## 2. Task Completion (`tasks.md`)

- [x] All `- [ ]` have been changed to `- [x]`

`openspec instructions apply --json`: `progress.total` 8, `progress.complete` 8, `progress.remaining` 0,
`unavailableTrackingFiles` empty.

**Incomplete tasks** (if any): none.

---

## 3. Delta Spec Sync State

| Capability | Sync status | Notes |
| --- | --- | --- |
| `harness-event-contract` | ✗ pending sync | New capability; archive syncs it to `openspec/specs/harness-event-contract/spec.md`. |
| `code-quality-checks` | ✗ pending sync | Modified requirement; archive applies the delta to `openspec/specs/code-quality-checks/spec.md`. |

---

## 4. Design / Specs Coherence Spot Check

| Sample item | design description | specs counterpart | Gap |
| --- | --- | --- | --- |
| D1 contract file | `contracts/harness-events/contract.json` is the single machine-readable source | "Written wire contract": every sent attribute listed with its OTLP type and presence | None |
| D2 examples and index | One exact posted body per case under `examples/<event>/<case>.json` + `index.json` | "Shared example records" requirement and its scenarios | None |
| D3 tests | `node:test` only; unit bodies through the real builders and `postRecords`; integration through the built hooks | "Contract proved through the real sending code" scenarios | None |
| D4 guard | Fingerprint + base-contract diff in `scripts/harness-contract.mts`, wired into `pnpm run check`, the verify command and now PR CI, with a gate-only hooked rule | "No silent contract change", "Non-additive change raises the event version", "The guard runs in the standard checks", "Agents are told the duty" | None; the final review added the CI step and the malformed-base failure, which the spec's guard requirement already covers |
| `code-quality-checks` delta | `pnpm run check` runs the contract check after the tests | Modified requirement "One command runs every Node check" and its unacknowledged-change scenario | None |

**Drift warnings** (non-blocking): none.

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (this change's `apply.md`, `verify.md` and `tasks.md` are exempt)

**Commit range**: `24cf8e2eca58c053ab35230ebbb1d2da9e2e3eea..58a1a87f` (29 commits; the branch starts at
`f599df7e`, the planning commit is `24cf8e2e`).

---

## Overall Decision

- [x] ✅ PASS — no CRITICAL issue, failed `openspec validate`, uncommitted code, warning or unverified check; ready for the finalize artifact

**Next step**:

Continue at the finalize artifact (`openspec instructions finalize --change prove-harness-event-contract`):
archive, draft pull request, head review, ready and auto-merge.

> **Convergence loop reminder**:
> - PASS / PASS_WITH_WARNINGS → the finalize artifact (`openspec-continue-change`).
> - FAIL, code-fixable → fix the findings (directly, or as new tasks), then the receipt (next iteration) and verify again.
> - FAIL, artifact-level → fix the artifact, then what that leaves to do in the code, then the receipt (next iteration) and verify again.
> - Iteration > 5 → stop and report to the user.
