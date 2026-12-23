# Verification Report

**Change**: `run-board-items-by-status-and-phase`
**Checked head**: `7b91f054b6fc15160e7f2b6275a00e1f716ced98`
**Checked tree**: `6302bd7d6efe5ef5cf93c6de0639c7320f4baaf8`
**Iteration**: `1`
**Verifier**: Claude Opus 5.6, the implementing session

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**: 45 items, 45 passed, 0 failed.

---

## 2. Task Completion (`tasks.md`)

- [x] All `- [ ]` have been changed to `- [x]`

14 of 14, each with its evidence.

---

## 3. Delta Spec Sync State

| Capability | Sync status | Notes |
|---|---|---|
| board-onboarding | ✗ pending sync | the Purpose text is edited by hand at the sync |
| board-ready-sync | ✗ pending sync | |
| board-task-contract | ✗ pending sync | the Purpose text is edited by hand at the sync |
| conductor-rules | ✗ pending sync | |
| conductor-tick | ✗ pending sync | |
| conductor-workflow | ✗ pending sync | |
| task-run-thread | ✗ pending sync | |
| unattended-breakdown-runs | ✗ pending sync | |

---

## 4. Design / Specs Coherence Spot Check

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| D3, D4 | the settings name the skill; one function gives the hold | conductor-rules "The skill of an item run"; `itemHold` in `admission.mts` | none |
| D6 | assign, "Attempt", Status, "Run phase", branch; the release in reverse of what repair needs | conductor-rules "Claim order", "Release order"; `claim.mts`, `repair.mts` | none |
| D7 | an item without a blocker waits in Backlog | board-ready-sync "Status follows blockers"; `scripts/project-ready.mts` | none |
| D10 | Phase, skill lines, what will start on each board | board-onboarding "Items that will start"; `onboarding-github.md` | none |
| D11 | a follow-up without a key | task-run-thread; `follow-up-github.md` | none |

**Drift warnings** (non-blocking): None

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (this change's `apply.md`, `verify.md`, `tasks.md` and `brainstorm.md` are exempt)
- [x] Checked tree computed again after the checks equals the recorded one

**Commit range**: `54bab8d2..7b91f054`

---

## 6. Project Checks

| Check | Required by | Result | Source |
|---|---|---|---|
| `pnpm run check` (build, modules, types, lint, unit and integration tests, contract) | AGENTS.md | passed, exit 0, 0 failed tests | run for this tree |
| `node scripts/skills.mts validate` | AGENTS.md | passed, 0 errors, 0 warnings | run for this tree |
| `claude plugin validate .` | AGENTS.md | passed; its warnings about missing author details are older than this change | run for this tree |

Not run: a real task run on a live T3 server, and the writes of the onboarding (option `Close`, Phase) on a real board. Neither is a required check. The onboarding's board read and lists ran against a real board, without a write.

---

## Overall Decision

- [x] ✅ PASS — ready for the finalize artifact

**Next step**: finalize.
