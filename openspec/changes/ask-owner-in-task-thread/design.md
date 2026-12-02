## Context

- Task #39 builds on #38 (PR #122), which added the run mark `<git dir>/agent-harness/conductor-run.json` and the stop predicate. The predicate already treats `handoff: waiting` as handed off, so a waiting turn ends without being held (`src/hooked-rules/lib/run-mark.mts`, `HANDOFFS`). The mark's `question` is `null` in that version.
- The policy template `skills/superspec-setup/references/decision-policy.md` is copied unchanged by onboard (`cp`) and never touched by `update`.
- The conductor's Slots (`run-github.md` › Slots) count in use from `board.json`, which already holds each issue's labels (`labels(first: …) { totalCount nodes { name } }`). Repair skips `blocked` items, and Advance does not judge reports of blocked items.
- The conductor's stop comments start with `Run stopped by the conductor.` The label is created by `gh label create blocked --color B60205 --description "Waiting for the owner"` after a 404 lookup.

## Goals / Non-Goals

**Goals:**
- The template carries the conductor rows. Every existing row stays.
- `task-run` has one written ask handshake, and a matching answer handshake.
- A `blocked` item does not hold a slot.

**Non-Goals:**
- The run mark and stop predicate (#38). Holding a resumed run until a slot is free (the "Answer overrun" assumption: it resumes at once). Parking mechanics and the home-device attempt (#45). PR-thread questions. Copying the rows into this repository's policy (`…/4`). Phase report or Settings changes. Any `src/` code.

## Decisions

1. **Rows are conditional on the run mark, written in the template's style.** Each row starts "In a conductor run (the worktree has the run mark):" in short form, after one sentence in the preamble that defines a conductor run. This keeps the rows generic and makes them read as not applying elsewhere. Alternative: a separate "Conductor runs" table. Rejected because the preamble rule "a specific row wins" should cover all rows in one table.
2. **Mechanics live in `task-run`, not in the policy.** The policy row says what happens. `task-run` › Ask the owner says how: the commands, the comment format and the order. The template is frozen in every repository once copied, so mechanics written there could never be fixed.
3. **Write order: comment, label, mark, thread question, end the turn.** If the run dies midway, the owner still sees the question on the issue first. The mark is written last of the issue and mark writes (the brainstorm entry follows), so `waiting` exists without the visible question only when the comment post itself failed; then no label is added, and the thread says so. A failed label read or create is reported in the thread, and the question still goes out. Before the comment, the thread reads the issue's labels: when `blocked` is already set (a conductor stop) or the read fails, the question comment says `Label blocked was already set.`, and the answer keeps the label.
4. **Comment formats.** The question comment's first line is `Question from the task thread.`, its second line `Resume in phase: <phase>.`, then the question. The answer comment's first line is `Answer from the task thread.`, followed by the owner's answer, quoted. A fixed first line lets the thread find its own question, and lets later tooling (M3/M4) find it too.
5. **Removing `blocked` safely.** Read the agent's comments and keep those that start with `Run stopped by the conductor.` or `Question from the task thread.`. Remove the label only when the newest of them is the thread's own question and that question does not say `Label blocked was already set.`. Otherwise a conductor stop holds the issue, before or after the question, so the label stays. A failed read keeps the label. One thread runs per issue, so any question comment by the agent account is the thread's own. The answer comment is written first, so the record exists even if the label removal fails.
6. **Slots drop `blocked`, whoever added it.** The in-use jq adds `and (no label named blocked, compared lower-cased)`. An issue whose labels overflow their page still counts as in use, the safe side. Alternative: read comments to free only thread questions. Rejected because it contradicts the task and costs reads.
7. **Proof.** Slots: a fixture `evidence/board-slots.json`, plus an overflow variant, run through the Ready filter and the in-use jq with `maxParallel=2` as a shell value and the free-slot arithmetic, with the output recorded. Template: the new rows' phrases are asserted in the existing policy test, and its row-count assertion moves from 10 to 14 because rows are added (reported in the PR); a recorded onboard copy into a throwaway repository. Handshake: spec scenarios, the commands checked on sample data, and one manual run in a scratch repository (the `raidenyn-shadow/task-run-scratch` repository) with the transcript in the PR.

## Risks / Trade-offs

- [The owner answers while every slot is taken, and the run overruns `maxParallel`] → Accepted by the task ("Answer overrun"). It lasts until a running task ends.
- [A `blocked` added by hand for another reason frees the slot while a thread may still be running] → The label means "waiting for the owner" by its description. Repair and Advance already treat it as a stop, so Slots matches them.
- [The template rows are not in repositories onboarded before this change] → Documented as out of scope. `…/4` adds them here by hand.
- [The answer comes in a fresh session that lacks the question] → The question is in the mark's `question`, on the issue, and in `brainstorm.md`, so the answer handshake reads it from there.

## Migration Plan

Docs-only change to skills. It ships with the next release, and rollback is reverting the PR. Existing waiting items are unaffected: no item is `waiting` yet, because no writer existed before.

## Open Questions

None.
