# Verification Report

> This file is the `verify` artifact, written after apply completes,
> to confirm that the implementation is consistent with specs / design / tasks.
> Failed checks must be fixed in the corresponding artifact, then re-run verify.

**Change**: `set-up-unattended-runs`
**Verified at**: `2026-12-03 03:46`
**Iteration**: `1`
**Verifier**: `Claude Opus 5.5 (openspec-verify-change), main session`

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
26 items, 0 invalid (non-strict, as the check specifies)
```

| Item | Type | Issues |
|---|---|---|
| — | — | — |

Strict validation, run as well because the change requires it (unattended-run-setup › Specs pass strict
validation): in the repository, 25 passed and 1 failed. The only issue is `spec/hooked-rules-delivery`
requirement "This repository delivers hooked rules" (over 500 characters), which this change's delta REMOVES at
archive. In a scratch copy archived with `openspec archive set-up-unattended-runs -y`, strict gives 26 of 26
passed: `hooked-rules-delivery` +4 −1 and `unattended-run-setup` +3 with its Purpose. This failure is expected
until the archive. Finalize re-runs strict after its archive step.

---

## 2. Task Completion (`tasks.md`)

- [x] All `- [ ]` have been changed to `- [x]`

18 of 18 complete.

| Task | Reason incomplete | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Delta Spec Sync State

| Capability | Sync status | Notes |
|---|---|---|
| hooked-rules-delivery | ✗ pending sync | Finalize archives it: REMOVED "This repository delivers hooked rules"; ADDED "Hooked rules installed in this repository", "Push rule in this repository", "Stop rules in this repository", "Conductor rule text" |
| unattended-run-setup | ✗ pending sync | New capability; created at archive with its Purpose from the delta |

---

## 4. Design / Specs Coherence Spot Check

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| Update by update mode, owner approves before commit | Decisions › Update by the skill's update mode | unattended-run-setup › Superspec copy at the fork's main (stamp names the newest report's commit) | None. Stamp `d8c3247…` matches `openspec/superspec-updates/2026-12-03-d8c3247.md`; commit `a193ba9a` |
| Policy insert, not replace | Decisions › Insert the policy's conductor part | unattended-run-setup › Decision policy with the conductor part | None. `diff` against the template is empty, and the commit has only `+` lines (`66b06398`) |
| Rule file from the docs example, stop-only | Decisions › Rule file from the docs example | hooked-rules-delivery › Conductor rule text | None. `.agents/hooked-rules/repo-conductor-run.md` lists only `stops: ["conductor-phase-open"]`; the delivery test asserts `skills` `[]` |
| Config switches both predicates | Decisions › Config order | hooked-rules-delivery › Stop rules in this repository | None. `.agents/harness.json:10` |
| Strict cleanup, wording only, with owner exceptions | Decisions › Strict cleanup | unattended-run-setup › Specs pass strict validation | None. The guard re-run gives 0 differences beyond the 74 logged exceptions, and all 310 names are kept |
| Tests track the real config | Decisions › Tests track the real config | hooked-rules-delivery › Hooked rules installed in this repository | None |
| Hand sessions unchanged | Decisions › Proof that hand sessions are unchanged | hooked-rules-delivery › Stop rules › Hand session / Conductor run scenarios | None. A simulated Stop with no run mark printed nothing (not blocked); with a temporary open mark it blocked once with the conductor line and the rule text, and the mark was then removed |

**Drift warnings** (non-blocking):

- `tasks.md` 1.2 says "17 of 26 failing" (items) and `proposal.md`/`design.md` say "17 of 24 specs". Both are true; the wording differs.
- Strict validation has no gate in CI or `scripts/verify.mts` (design Risks). The PR proposes a follow-up task.
- Minor wording left in the split specs, approved by the owner, with no behaviour change: `conductor-wake/spec.md:314` (cut sentence without "and"), and `task-run-thread` "Go on after the owner's answer: conductor's label" starts with "It".

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (this change's `apply.md`, `verify.md` and `tasks.md` are exempt)

**Commit range** (if known): `57c1f5ad..aeb71e7d`

Checks on the head: `pnpm run check` exit 0 (unit, integration, lint, types, build check); `node scripts/skills.mts
validate` (11 skills, 0 errors); `claude plugin validate .` passed; hooked-rules `check` and `pointers --check`
exit 0. Task reviews were clean after one fix round on Task 1. The whole-branch review (Fable) found no critical or
important issue.

---

## Overall Decision

- [ ] ✅ PASS — no CRITICAL issue, failed `openspec validate`, uncommitted code, warning or unverified check; ready for the finalize artifact
- [x] ⚠️ PASS_WITH_WARNINGS — none of the FAIL causes, but warnings or checks reported as not verified: in-repo strict validation fails on the one requirement the archive removes (proved 26/26 in a scratch archive); strict validation has no CI gate; minor wording drift listed above; ready for the finalize artifact
- [ ] ❌ FAIL — CRITICAL issue, failed `openspec validate` or uncommitted code: `<which>`

**Next step**:

Go on to the `finalize` artifact. After its archive step, run `openspec validate --all --strict` and expect no
failed item; put that output in the PR as the evidence for "Set up".

> **Convergence loop reminder**:
> - PASS / PASS_WITH_WARNINGS → the finalize artifact (`openspec-continue-change`).
> - FAIL, code-fixable → fix the findings (directly, or as new tasks), then the receipt (next iteration) and verify again.
> - FAIL, artifact-level → fix the artifact, then what that leaves to do in the code, then the receipt (next iteration) and verify again.
> - Iteration > 5 → stop and report to the user.
