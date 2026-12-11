# Verification Report

> This file is the `verify` artifact, written after apply completes,
> to confirm that the implementation is consistent with specs / design / tasks.

**Change**: `prepare-milestone-close`
**Checked head**: `eb6170dc637b55cab2844e0a10bd8de72a033149`
**Checked tree**: `3d638f3386323dfe545f860c6e1cbce33342fbd9`
**Iteration**: `1`
**Verifier**: the conductor run's session (OpenCode), executor `subagent-driven-development`

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
{"totals": {"items": 31, "passed": 31, "failed": 0},
 "byType": {"change": {"items": 2, "passed": 2, "failed": 0},
            "spec": {"items": 29, "passed": 29, "failed": 0}}}
```

Warning-level issues only (no item invalid): `board-onboarding`, `conductor-wake`,
`hooked-rules-delivery`, `prepare-milestone-close`, `superspec-onboarding`, `task-run-thread`,
`telemetry-guidance`, `writable-child-guard` each report "Requirement text is very long
(>500 characters)" for one or more requirements. The repository's existing requirements use the same
shape, and the delta specs' MODIFIED requirements must carry their full text.

## 2. Task Completion (`tasks.md`)

- [x] All `- [ ]` have been changed to `- [x]`

**Incomplete tasks** (if any):

| Task | Reason incomplete | Blocks archive? |
|---|---|---|
| — | — | — |

7 of 7 checkboxes are `- [x]` (1.1, 1.2, 1.3, 2.1, 2.2, 3.1, 4.1).

## 3. Delta Spec Sync State

| Capability | Sync status | Notes |
|---|---|---|
| `conductor-wake` | ✗ pending sync | ADDED "Plan items are started as close runs" and "Close instruction"; MODIFIED Ready rule, Items that are not tasks, Claim order, Claim order: thread launch and failures, Instruction command character, Instructions load task-run first, Other mismatches and report only, Repair half-made claims, Restart a task: resume phase, Planning items are started as item runs, Item run reports are reported only, Settle a closed item run, Restart an item run |
| `task-run-thread` | ✗ pending sync | ADDED the six "Close run…" requirements and "Breakdown owner points of a close in a conductor run"; MODIFIED Skill exists, Run mark, Run mark: fields, Hand-offs recorded in the mark, Skill holds only the protocol, Board edits only for the follow-up, Messages told apart…, Item run, Item run: review refresh, the two follow-up requirements, Park a criterion that needs a device or account |

The sync runs in the finalize step of this pull request.

## 4. Design / Specs Coherence Spot Check

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| D1 item kind | the plan marker or Phase Planning, `firstline` with `// ""` | conductor-wake "Plan items are started as close runs", Ready rule | None |
| D5 close instruction | exact first line, Start's field lines, no reviewer sentence, attempt paragraph | conductor-wake "Close instruction" and its three scenarios | None |
| D6 Judge/Settle/Resume | the plan marker in each fence; not-a-task verdicts `not-task`, `closed`, `outline` | conductor-wake Item run reports…, Settle a closed item run, Restart an item run | None |
| D7 close run | nine steps, question/answers/close/restart/refresh, follow-up variant | task-run-thread "Close run" to "Close run: review refresh" | None; the paginated sub-issue read-back in D7 and `close-run.md` agree |
| D8 breakdown skills | `### Milestone close` in both skills, order 1, 2, 4, 3 | task-run-thread "Breakdown owner points of a close in a conductor run" | None |

**Drift warnings** (non-blocking):

- None.

## 5. Implementation Signal

- [x] No unstaged files in the worktree (this change's `apply.md`, `verify.md`, `tasks.md` and `brainstorm.md` are exempt)
- [x] Checked tree computed again after the checks equals the recorded one

**Commit range** (if known): `972fa972..eb6170dc` (8 implementation commits after the planning commit `ba9cb886`)

Scenario coverage evidence: the Ready-filter, Repair, branch, close-instruction, Judge, Settle and
Resume scenarios are executed by `tests/integrations/project-conductor/plan-item.test.mts` (14 cases)
and `planning-item.test.mts` (10 cases); the close-run scenarios are procedure text, verified by reading
`skills/task-run/references/close-run.md` and the two `### Milestone close` subsections against each
scenario, as Task 4's scenario walk and the two reviews record.

---

## Overall Decision

- [ ] ✅ PASS
- [x] ⚠️ PASS_WITH_WARNINGS — warnings: the `openspec validate` long-requirement warnings listed in
  check 1 (8 items, none invalid); ready for the finalize artifact
- [ ] ❌ FAIL

**Next step**:

Run the `finalize` artifact: sync the delta specs, run the ship flow, open the pull request and
complete the ready/head-review steps.
