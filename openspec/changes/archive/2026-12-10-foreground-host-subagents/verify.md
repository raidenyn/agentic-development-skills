# Verification Report

> This file is the `verify` artifact, written after apply completes,
> to confirm that the implementation is consistent with specs / design / tasks.
> Failed checks must be fixed in the corresponding artifact, then re-run verify.

**Change**: `foreground-host-subagents`
**Checked head**: `82d1ca86986e8fe3bcbf567114563a9e48670e39`
**Checked tree**: `7fb098fd1df5a7082e1890c4138e0fc79fefa8c1`
**Iteration**: `1`
**Verifier**: OpenCode apply session (`subagent-driven-development`; Opus reviews)

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
openspec validate --all --json: exit 0
31 items, 31 valid, 0 invalid.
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

7 of 7 checkboxes are `- [x]`; progress from `openspec instructions apply`: `total 7, complete 7, remaining 0`.

---

## 3. Delta Spec Sync State

For each capability directory under `openspec/changes/foreground-host-subagents/specs/`,
compare with `openspec/specs/<capability>/spec.md`:

| Capability | Sync status | Notes |
|---|---|---|
| `hooked-rules-delivery` | ✗ pending sync | Main spec exists but has no `Foreground subagents in a conductor run` requirements yet; the delta is applied when the change is archived. |
| `task-run-thread` | ✗ pending sync | Main spec's `Wait by ending the turn` still has the old wording; the modified requirement is applied at archive. |
| `writable-child-guard` | ✗ pending sync | Main spec lacks the foreground-check scoping in `Denial of a second child`; applied at archive. |

---

## 4. Design / Specs Coherence Spot Check

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| D1 text | task-run Waiting and `repo-conductor-run.md` add foreground subagents on Claude Code; end the turn for a subagent still running after its call, a background command on Claude Code, a watched pull request. | `task-run-thread` "Wait by ending the turn"; `hooked-rules-delivery` "Conductor rule text: waiting" and "Example copy matches". | None |
| D2 hook order | `foregroundDeny` runs first in `toolBefore`; on a deny, `applyFinished` runs before the deny returns; no `childBefore` start is recorded. | `hooked-rules-delivery` "Foreground subagents in a conductor run: order and failure" and its completion/session-update scenarios. | None |
| D3 arming | `conductor-phase-open` in `stops` plus a run mark; no rule needs the predicate. | Requirement "Foreground subagents in a conductor run" (arming clause). | None |
| D4 scope and ownership | Claude Code, main agent, `isChildTool`, every phase; another session's matching owner record passes; missing/stale/invalid owner is the run's own; known claim gaps accepted. | Requirement ": ownership" and its four scenarios. | None |
| D5 missing flag and search | Only boolean `false` passes; search agents and forks are denied in the background; the writable-child guard never denies a search itself. | Requirement "Foreground subagents in a conductor run" and `writable-child-guard` "Denial of a second child". | None |
| D6 fail open | Any mark-read error returns no deny; the existing handling decides the call. | Requirement ": order and failure" and "Damaged mark". | None |
| D6b runtime guide | `skills/agent-harness-hook-runtime/SKILL.md` background-subagent note qualified; no contract change. | Documentation only; no requirement. | None |
| D7 release | `src/hooked-rules/tool.json` 0.10.0 -> 0.11.0; `pnpm run harness:update` rebuilt assets and installed copy. | Plan/tasks release constraint; version is 0.11.0 in all copies. | None |

**Drift warnings** (non-blocking):

- None. The T3 display acceptance ("the owner sees subagent work before the call returns") is the documented manual check after merge, not a CI check (design D6 non-goal); it is recorded in `brainstorm.md` for the pull request.

**Requirement / scenario coverage spot check** (implementation and tests):

| Requirement | Evidence |
|---|---|
| Background subagent in a conductor run | `src/hooked-rules/lib/foreground.mts`; `src/hooked-rules/lib/foreground.test.mts`; `src/hooked-rules/handler.test.mts`; `tests/integrations/hooked-rules/foreground.test.mts` |
| Any hand-off; retry in the foreground; search agent; not a conductor run | Same unit/handler tests; the handler `background Explore` and retry cases |
| Ownership and unknown ownership | Unit ownership matrix; the `pr-armed` owned-elsewhere case |
| Completion notice and failed session update | Handler `finishedIds`, `waitingIds` and throwing-`withSession` tests |
| Damaged mark and deny text | Unit damaged-mark and literal-text tests |
| Waiting text and example copy | `tests/integrations/hooked-rules/delivery.test.mts` pinning test |

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (this change's `apply.md`, `verify.md`, `tasks.md` and `brainstorm.md` are exempt)
- [x] Checked tree computed again after the checks equals the recorded one

**Commit range** (if known): `7c3a7684..82d1ca86` (implementation through the apply receipt)

---

## Overall Decision

- [x] ✅ PASS — no CRITICAL issue, failed `openspec validate`, uncommitted code, changed checked tree, warning or unverified check; ready for the finalize artifact
- [ ] ⚠️ PASS_WITH_WARNINGS — none of the FAIL causes, but warnings or checks reported as not verified: `<list>`; ready for the finalize artifact
- [ ] ❌ FAIL — CRITICAL issue, failed `openspec validate`, uncommitted code or a checked tree that changed during the checks: `<which>`

**Next step**:

Go on to the `finalize` artifact (`openspec instructions finalize --change foreground-host-subagents`): open the pull request with the acceptance check and accepted ownership gaps, then archive.

> **Convergence loop reminder**:
> - PASS / PASS_WITH_WARNINGS → the finalize artifact (`openspec-continue-change`).
> - FAIL, code-fixable → fix the findings (directly, or as new tasks), then the receipt (next iteration) and verify again.
> - FAIL, artifact-level → fix the artifact, then what that leaves to do in the code, then the receipt (next iteration) and verify again.
> - FAIL, checked tree changed → commit or revert what changed it, then the receipt (next iteration) and verify again.
> - Iteration > 5 → stop and report to the user.
