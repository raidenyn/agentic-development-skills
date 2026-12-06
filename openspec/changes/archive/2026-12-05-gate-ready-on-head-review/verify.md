# Verification Report

> This file is the `verify` artifact, written after apply completes,
> to confirm that the implementation is consistent with specs / design / tasks.
> Failed checks must be fixed in the corresponding artifact, then re-run verify.
> Its times are those of the commits that changed it (`git log --follow --format=%cI -- <file>`).

**Change**: `gate-ready-on-head-review`
**Checked head**: `aefd36ddc79b3f20fd03fcf3785331f714f0be41`
**Checked tree**: `b5eaaf36d093db9cf86ad565a4bb2b9504368cd6`
**Iteration**: `1`
**Verifier**: Claude Opus 5.5 (session agent, openspec-verify-change)

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
totals: 28 items, 28 passed, 0 failed (changes 2/2, specs 26/26)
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

10 of 10 checkboxes ticked.

---

## 3. Delta Spec Sync State

| Capability | State |
|---|---|
| `head-review-coverage` (new, 16 requirements) | ✗ Needs sync |
| `hooked-rules-delivery` (2 MODIFIED, 7 ADDED) | ✗ Needs sync |
| `harness-audit-checklist` (3 ADDED) | ✗ Needs sync |

Sync happens at archive (finalize).

---

## 4. Design/Specs Coherence

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| D1 record | one `Head review:` line between orientation markers, before `## Decided without you` | "Head-review check: record" | none; implemented in `parseRecord` (`src/hooked-rules/lib/head-review.mts:63-74`) |
| D3 exempt commits | one-parent only `openspec/changes/`; clean two-parent base merge via `merge-tree` | "Head-review check: exempt commits" | none; tested with real git (`tests/integrations/hooked-rules/head-review.test.mts`) |
| D6 built-in proof | resolved per segment, reserved name kept out of `resolveProofs` | MODIFIED "Gate that requires a proof", ADDED "Built-in head-review proof" | none (`src/hooked-rules/lib/head-review-proof.mts`, `handler.mts`) |
| D7 rule | gate with `-R` before/after `pr`, exempts after their subcommand | "Head-review rule in this repository" | none (`.agents/hooked-rules/repo-head-review-ready.md`) |
| D8/D9 CLI and workflow | `head-review --pr --ci`, base-commit workflow | "Head-review CLI command", "Head-review workflow in this repository" | none |
| D10 C16 | item after C15 | harness-audit delta | none (`skills/harness-audit/SKILL.md:280`) |

**Drift warnings** (non-blocking):

- Design D0 places the stale-ref sweep between the repository check and the fetch; the code runs it first (`head-review.mts:284`), as the plan and global constraints say ("at the start"; a sweep timeout ends with the no-PR recovery line).
- Design D11 says a failure of the stale-ref sweep is ignored; the code fails the check on a sweep timeout or truncated output, as the plan's global constraints say.
- Design D4 lists a missing `git` among the failures before the PR number is known; the code ends it with the PR's recovery line, since `gh pr view` runs first (recorded in `brainstorm.md`).

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (this change's `apply.md`, `verify.md`, `tasks.md` and `brainstorm.md` are exempt)
- [x] Checked tree computed again after the checks equals the recorded one

**Commit range** (if known): `c73ab14e..27f0fb61` (implementation), receipt `aefd36dd`

---

## Overall Decision

- [ ] ✅ PASS — no CRITICAL issue, failed `openspec validate`, uncommitted code, changed checked tree, warning or unverified check; ready for the finalize artifact
- [x] ⚠️ PASS_WITH_WARNINGS — none of the FAIL causes, but warnings or checks reported as not verified: three design-text drifts in D0, D4 and D11 (the code follows the plan); ready for the finalize artifact
- [ ] ❌ FAIL — CRITICAL issue, failed `openspec validate`, uncommitted code or a checked tree that changed during the checks: `<which>`

**Next step**:

Go on to the `finalize` artifact.
