# Verification Report

> Written after apply completes, to confirm the implementation matches specs, design and tasks.
> Its times are those of the commits that changed it (`git log --follow --format=%cI -- <file>`).

**Change**: `run-tasks-in-visible-threads`
**Checked head**: `dd5e7d4e5c42bd4f4c68c6127e1d9fedd8aa1388`
**Checked tree**: `e5fa346e2381f75f8eee875086f86f9773e69a20`
**Iteration**: `1`
**Verifier**: `the implementing session (Claude Opus 5.6), after a clean whole-branch review by a separate child agent`

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
40 items, 40 passed, 0 failed (1 change, 38 specs, 1 config)
```

| Item | Type | Issues |
|---|---|---|
| — | — | — |

---

## 2. Task Completion (`tasks.md`)

- [x] All `- [ ]` have been changed to `- [x]`

22 of 22, each with its evidence.

**Incomplete tasks** (if any):

| Task | Reason incomplete | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Delta Spec Sync State

| Capability | Sync status | Notes |
|---|---|---|
| board-onboarding | ✗ pending sync | 5 modified |
| conductor-rules | ✗ pending sync | 12 added, 14 modified, 28 removed |
| conductor-tick | ✗ pending sync | 12 added, 10 modified, 17 removed |
| conductor-workflow | ✗ pending sync | 8 added, 8 modified, 23 removed |
| superspec-onboarding | ✗ pending sync | 1 modified |
| task-run-thread | ✗ pending sync | 8 added, 32 modified, 21 removed |

The sync is part of the archive step. The Purpose sections of `conductor-rules`, `conductor-tick`, `conductor-workflow` and `task-run-thread` are updated by hand there.

---

## 4. Design / Specs Coherence Spot Check

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| D2 no ledger | the start run holds the board's lock, Repair heals a broken claim | conductor-workflow "Claim writes", conductor-tick "Repair step" | none: `ledger`, `run-record`, `cancel` and `owner` are deleted |
| D4 switch in the same thread | idle thread, set the model, read again, send | conductor-workflow "Switch run: the switch" | none (`lib/switch.mts`, `switch-run.mts`) |
| D5 thread table | one row per claim, one message and one notice per state | conductor-tick "Thread table" | none (`lib/thread-table.mts`, `lib/states.mts`, `lib/threads.mts`) |
| D6 cap | open items "In progress", default 2 | conductor-tick "Parallel limit and Start" | none (`countInProgress` in `lib/ready.mts`) |
| Risk: a start that fails | released, then tried with a growing pause | conductor-tick "Parallel limit and Start" | none (`lib/start-pause.mts`); added after the whole-branch review |

**Drift warnings** (non-blocking):

- None

**Requirements and removals.** 110 added or modified requirements. The conductor's scenarios were compared with the test titles of `modules/execution`; the ones without a test of the same name were looked up by their behavior. The 89 removed requirements describe the hidden run (ledger, run record, step results, signals, issue questions, takeover, stuck threads, review refresh); no code path, template or skill text delivers them any more. `modules/hooked-rules` still accepts the old hand-off values, which the design keeps on purpose.

**Warnings**:

- The change has not run on the live T3 server. That needs an install and a server restart, which are the owner's to start. A start of a visible thread from inside a workflow step is proven only against fakes and T3's documented command line, so the first real start is to be watched.
- The scenarios of `task-run-thread` describe what an agent does. They are proven by tests of the instruction texts and of the commands in them, and by review, not by a run of an agent.

**Suggestions**:

- One comment in `lib/conductor.types.mts` still gives "an item Stuck skipped" as its example.

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (this change's `apply.md`, `verify.md`, `tasks.md` and `brainstorm.md` are exempt)
- [x] Checked tree computed again after the checks equals the recorded one

**Commit range** (if known): `95e4236c..dd5e7d4e`

---

## 6. Project Checks

| Check | Required by | Result | Source |
|---|---|---|---|
| `node scripts/skills.mts validate` | `AGENTS.md`, Workflow 2 | passed | run after the record |
| `claude plugin validate .` | `AGENTS.md`, Workflow 2 | passed | run after the record |
| `pnpm run check`, run as its parts: build, check:modules, typecheck, lint, test:unit, both halves of test:integration, contract:check | `AGENTS.md`, Workflow 2 | passed: 2904 unit and 1221 integration tests, 0 failed | run after the record, independent parts side by side |

---

## Overall Decision

- [ ] ✅ PASS — no CRITICAL issue, failed `openspec validate`, uncommitted code, changed checked tree, failed or unverified required check, warning or unverified check; ready for the finalize artifact
- [x] ⚠️ PASS_WITH_WARNINGS — none of the FAIL causes, but warnings or checks not required reported as not verified: `not run on the live T3 server; agent behavior proven through its instruction texts`; ready for the finalize artifact
- [ ] ❌ FAIL — CRITICAL issue, failed `openspec validate`, uncommitted code, a changed checked tree, or a required project check that failed, is absent or was produced for another tree

**Next step**:

Produce the finalize artifact: `openspec instructions finalize --change run-tasks-in-visible-threads`.
