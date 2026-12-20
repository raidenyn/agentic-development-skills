# Verification Report

> This file is the `verify` artifact, written after apply completes,
> to confirm that the implementation is consistent with specs / design / tasks.
> Failed checks must be fixed in the corresponding artifact, then re-run verify.
> Its times are those of the commits that changed it (`git log --follow --format=%cI -- <file>`).

**Change**: `cut-over-to-workflow-conductor`
**Checked head**: `a59009c7032e8dbe9bc4b5fffa5cb20cd423b1b7`
**Checked tree**: `3608a38c00b922961fe4bc9363962e6262a82df6`
**Iteration**: `2`
**Verifier**: `Claude (session thread), with a read-only coverage agent`

Iteration 1 recorded head `80271dec`. Its coverage pass found that a missing or differing hook did not name an
outstanding owner step (`conductor-tick`, "Trigger check and missed events"). That was fixed in `94f980a1` and
`a59009c7`, reviewed again (rounds 3 and 4, the last with no finding), and `pnpm run check` passed on the fixed
content. Because the fix changed the checked tree, the receipt is iteration 2 and the five checks below were run again.

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
36 items, 36 passed, 0 failed
```

If any items failed, list id + issues:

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

47 of 47 are ticked. A ticked box is not a claim that every acceptance criterion of issue #190 is met: the live boards
have no repository hooks yet (`move-record.md`, and the table in the pull request).

---

## 3. Delta Spec Sync State

For each capability directory under `openspec/changes/<name>/specs/`,
compare with `openspec/specs/<capability>/spec.md`:

| Capability | Sync status | Notes |
|---|---|---|
| board-onboarding | ✗ pending sync | the archive applies it |
| conductor-rules | ✗ pending sync | new capability; its Purpose is written at finalize |
| conductor-tick | ✗ pending sync | the archive applies it |
| conductor-triggers | ✗ pending sync | retired by the archive |
| conductor-wake | ✗ pending sync | retired by the archive |
| conductor-workflow | ✗ pending sync | the archive applies it |
| hooked-rules-delivery | ✗ pending sync | the archive applies it |
| task-run-thread | ✗ pending sync | the archive applies it |

A trial archive on a scratch copy retired the two capabilities and validated 32 specs with 0 failures
(`move-record.md`, 9.2).

---

## 4. Design / Specs Coherence Spot Check

Spot-check whether decisions in `design.md` are reflected in the Requirements and
Scenarios in `specs/*.md`:

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| D1 `held` | a value of `conductor`; a held board is foreign to ticks and old wakes | `board-onboarding` "Board held until it is proved" | wording only: `status.mts:144` uses `isHeld` too |
| D2 smoke run | a third workflow, installed by `cli.mjs install` | `board-onboarding` procedure and "Activation" | none |
| D5 `task-run` | the workflow run is the only conductor run | `task-run-thread` start and restart requirements | D5 does not mention the later-attempt worktree rule |

**Drift warnings** (non-blocking):

- D1 says only `freshBoard` uses `isHeld`; `lib/status.mts:144` uses it to print the held state.
- D5 omits the exception for a later attempt, which `task-run-thread` "Restarted attempt: clean worktree" states.

**Coverage warnings** (non-blocking; the coverage agent read 107 of the 153 added or modified requirements in full,
found no critical issue, and its spot checks of removed requirements found them gone):

1. The restart worktree check (`lib/restart.mts`, near line 910) also refuses a worktree that is only ahead, which is
   stricter than `conductor-rules`; a diverged worktree is told `pull --ff-only`, which fails. It stops safely.
2. The "Unlinked board of a third account" scenario says the board is not found; `lib/tick.mts:39` says "may not find".
3. `skills/project-conductor/SKILL.md:187` accepts a smoke pass "in this thread since the last install";
   `board-onboarding` "Activation" asks for a pass "in this run of the procedure".
4. Several onboarding scenarios have only tests of the skill's text.
5. No test is named for "a run started for a held board writes nothing and ends stopped".

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (this change's `apply.md`, `verify.md`, `tasks.md` and `brainstorm.md` are exempt)
- [x] Checked tree computed again after the checks equals the recorded one

**Commit range** (if known): `00f66aee..a59009c7` (30 commits)

---

## Overall Decision

- [ ] ✅ PASS — no CRITICAL issue, failed `openspec validate`, uncommitted code, changed checked tree, warning or unverified check; ready for the finalize artifact
- [x] ⚠️ PASS_WITH_WARNINGS — none of the FAIL causes, but warnings or checks reported as not verified: `two design wording drifts and five coverage warnings (section 4)`; ready for the finalize artifact
- [ ] ❌ FAIL — CRITICAL issue, failed `openspec validate`, uncommitted code or a checked tree that changed during the checks: `<which>`

**Next step**:

The finalize artifact. The pull request stays a draft until the owner has added the repository hooks and said so.

> **Convergence loop reminder**:
> - PASS / PASS_WITH_WARNINGS → the finalize artifact (`openspec-continue-change`).
> - FAIL, code-fixable → fix the findings (directly, or as new tasks), then the receipt (next iteration) and verify again.
> - FAIL, artifact-level → fix the artifact, then what that leaves to do in the code, then the receipt (next iteration) and verify again.
> - FAIL, checked tree changed → commit or revert what changed it, then the receipt (next iteration) and verify again.
> - Iteration > 5 → stop and report to the user.
