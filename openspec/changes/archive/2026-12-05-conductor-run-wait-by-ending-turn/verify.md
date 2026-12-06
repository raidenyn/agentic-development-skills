# Verification Report

> This file is the `verify` artifact, written after apply completes,
> to confirm that the implementation is consistent with specs / design / tasks.
> Failed checks must be fixed in the corresponding artifact, then re-run verify.
> Its times are those of the commits that changed it (`git log --follow --format=%cI -- <file>`).

**Change**: `conductor-run-wait-by-ending-turn`
**Checked head**: `8af88e34bfed69d54498d041e1d490931e0dff32`
**Checked tree**: `4294ad384bf1cfb29b392366b707c0053f56423a`
**Iteration**: `1`
**Verifier**: Claude Opus 5.5 (session), openspec-verify-change

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] All items `"valid": true`

**Result**:

```text
totals: 28 items, 28 passed, 0 failed (change: 2/2, spec: 26/26)
```

| Item | Type | Issues |
|---|---|---|
| — | — | — |

---

## 2. Task Completion (`tasks.md`)

- [x] All `- [ ]` have been changed to `- [x]`

Progress from `openspec instructions apply`: 4 of 4 complete, no unavailable tracking files.

| Task | Reason incomplete | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Delta Spec Sync State

| Capability | Sync status | Notes |
|---|---|---|
| task-run-thread | ✗ pending sync | 5 ADDED requirements ("Wait by ending the turn" and its four "Wait by ending the turn: …" parts) not yet in `openspec/specs/task-run-thread/spec.md`; finalize syncs them |
| hooked-rules-delivery | ✗ pending sync | ADDED "Conductor rule text: waiting" not yet in `openspec/specs/hooked-rules-delivery/spec.md`; finalize syncs it |

---

## 4. Design / Specs Coherence Spot Check

| Sample item | design description | specs counterpart | Gap |
|---|---|---|---|
| End the turn only for waits the host reports | Decisions: subagent, background command on Claude Code, T3-watched PR; others foreground | task-run-thread "Wait by ending the turn" + "Reviewer command on OpenCode" | none |
| `background` 0 meets the phase's one stop | Context, Decisions, Risks | "Wait by ending the turn: the conductor stop"; hooked-rules-delivery "Conductor rule text: waiting" | none |
| `gh pr checks --watch --required` fallback after required checks are reported (`--required` added at the head review) | Decisions | "Wait by ending the turn: pull request without the watch" (3 scenarios) | none |
| Ready gate's waits are not polling | Goals | "Wait by ending the turn: no polling" | the spec now also paces the wait (re-read at most once a minute); design.md does not mention the pace |
| Example copy kept in step, pinned by a test | Decisions | "Example copy matches" | none |

Implementation evidence: `skills/task-run/SKILL.md:34` (the **Waiting.** bullet, 78 lines in all), `.agents/hooked-rules/repo-conductor-run.md:8`, its equal copy in `skills/agent-harness-hooked-rules/SKILL.md`, and the assertions in `tests/integrations/hooked-rules/delivery.test.mts` (test "this repository's rules load and its harness command matches build and update"). The behaviour scenarios are agent behaviour the text instructs; the test pins the rule text and the copy, and `task-run` has no test of its own (its scenario "Skill text" was checked by reading the line and `wc -l`).

**Drift warnings** (non-blocking):

- `design.md` (Goals, Decisions) and `proposal.md` (What Changes) do not mention the "re-read at most once a minute" pace that the whole-branch review's fix wave added to `skills/task-run/SKILL.md:34` and to the task-run-thread delta spec's "no polling" requirement. (Superseded: the head review's low fixes added the pace, as a foreground `sleep 60` between reads, to design.md Goals and proposal.md What Changes.)
- `pnpm run check` did not pass in this environment: under a load average of 19-28 on 6 cores, different timing-bound integration tests failed on each of three runs (listed in `brainstorm.md`); each failing file passes run alone, and build, typecheck, lint, unit tests and `contract:check` pass. CI on the PR decides. Superseded after this report: on the owner's rerun at a load average of about 9, `pnpm run check` and the verify gate passed, and CI on PR #154 passed.

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (this change's `apply.md`, `verify.md`, `tasks.md` and `brainstorm.md` are exempt)
- [x] Checked tree computed again after the checks equals the recorded one (`4294ad38…`)

**Commit range** (if known): `97d21b20..8af88e34`

---

## Overall Decision

- [ ] ✅ PASS
- [x] ⚠️ PASS_WITH_WARNINGS — none of the FAIL causes; warnings: design/proposal do not mention the once-a-minute pace; `pnpm run check` not passing locally under load (timing-bound tests unrelated to the change); ready for the finalize artifact
- [ ] ❌ FAIL

**Next step**:

Go on to the `finalize` artifact (`openspec instructions finalize --change conductor-run-wait-by-ending-turn`).
