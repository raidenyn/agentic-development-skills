# Verification Report

> This file is the `verify` artifact, written after apply completes,
> to confirm that the implementation is consistent with specs / design / tasks.
> Failed checks must be fixed in the corresponding artifact, then re-run verify.
> Its times are those of the commits that changed it (`git log --follow --format=%cI -- <file>`).

**Change**: `restart-task-attempt`
**Checked head**: `f7feb8aebfef2b8f95cd4f1e1ae2b620df5050d7`
**Checked tree**: `7ca2d6b237f499a6ba9568d0915f9c12e94a021c`
**Iteration**: `1`
**Verifier**: Claude Code session (claude-opus-5-5), openspec-verify-change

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

10 of 10 complete (`openspec instructions apply`: total 10, complete 10, remaining 0).

| Task | Reason incomplete | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Delta Spec Sync State

| Capability | Sync status | Notes |
|---|---|---|
| conductor-wake | ✗ pending sync | Restart requirements, `earlier-attempt`, modified Start instruction and others not yet in `openspec/specs/conductor-wake/spec.md`; finalize syncs |
| task-run-thread | ✗ pending sync | "Restarted attempt" requirements and the modified phase report not yet in the main spec; finalize syncs |

---

## 4. Design / Specs Coherence Spot Check

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| D2 preconditions, fresh/resume/finish | D2 | "Restart a task: preconditions", "resume preconditions", "finish" | none |
| D4 write order (14 writes) | D4 | "write order", "claim reset", "thread launch" | none |
| D4 Resume by "Attempt" | D4 Resume | "Restart a task: resume by attempt" | none |
| D5 attempt paragraph | D5 | "Start instruction: restarted attempt" | none |
| D6 task-run | D6 | task-run-thread "Restarted attempt", "clean worktree" | none |
| D7 `earlier-attempt` route | D7 | "Drop reports from an earlier attempt", "Blocked items are not advanced" | none |

Implementation evidence: `skills/project-conductor/references/run-github.md` (`## Restart` with 14 writes, comments
read, `workspaceRoot`, `git worktree list --porcelain` fallback, `existing_worktree`, finish and "already restarted";
`judge.jq` `earlier-attempt` and its prose; Start template `<attempt>` and `<restart sentences>`),
`skills/project-conductor/SKILL.md` (five procedures, `## Restart a task`, Advance answers),
`skills/task-run/SKILL.md` (attempt field, report line, branch, pull request, Start hand-off),
`tests/integrations/project-conductor/judge.test.mts` (8 route cases + block test).

**Drift warnings** (non-blocking):

- The restart scenarios (conductor-wake "Restart a task…") are agent-procedure text with no automated test, like
  the other conductor procedures; only the Judge scenarios are covered by `judge.test.mts`. Not verified end to end
  on a live board.
- `pnpm run check` fails only on load-dependent timing tests unrelated to this change (a different set each run,
  e.g. "gate pattern has no backtracking blow-up", a supervisor fresh-worker test, a telemetry budget test; each
  passes alone; load average 15–22). Recorded in brainstorm.md for the PR.

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (this change's `apply.md`, `verify.md`, `tasks.md` and `brainstorm.md` are exempt)
- [x] Checked tree computed again after the checks equals the recorded one

**Commit range** (if known): `3b7def63..c82da97d` (implementation), receipt `f7feb8ae`

---

## Overall Decision

- [ ] ✅ PASS — no CRITICAL issue, failed `openspec validate`, uncommitted code, changed checked tree, warning or unverified check; ready for the finalize artifact
- [x] ⚠️ PASS_WITH_WARNINGS — none of the FAIL causes, but warnings or checks reported as not verified: restart scenarios not tested end to end; unrelated load-dependent timing tests in `pnpm run check`; ready for the finalize artifact
- [ ] ❌ FAIL — CRITICAL issue, failed `openspec validate`, uncommitted code or a checked tree that changed during the checks: —

**Next step**:

Go on to the `finalize` artifact.
