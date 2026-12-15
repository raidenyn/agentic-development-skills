# Retrospective: run-board-from-tick

## Wins

- The tick is fully testable without T3: the engine adapter and fake driver let almost every
  conductor-tick requirement be proved as unit/driven tests, and the pilot then proved the real
  server path (timer tick, genuine GitHub `closed` delivery, forged refusals, idle tick, takeover,
  who-answered routes, board-thread notice/relay).
- The whole-branch review on Opus caught three real integration defects the per-task reviews could
  not see: CLI run-id parsing from `t3 workflow start`, paused-run fields nested under `run`, and
  Repair restarting work the owner stopped. Fix rounds 1–3 and the scoped re-reviews closed them
  with tests.
- The pilot's open questions (public origin from T3's own tunnel/records, `boardThread` creation,
  page answer) were settled from the server's own data rather than guessed.

## Misses

- The first pilot stopped at the webhook proof because the public origin is not in
  `t3 workflow hooks --json` or the workflow files; it lives in T3's server trace / Connect tunnel
  record and the scheduled-task table. The onboarding/task text did not name where to look.
- Fakes encoded guessed T3 output shapes (flat `pauseOf` fields, `t3 workflow start` plain text),
  which hid Critical 1 and 2 until the whole-branch review checked installed T3 JSON.
- `tasks.md` ticks lagged for five coarse tasks (1.1, 3.4, 3.6, 4.1, 4.2) until the final sweep;
  the ledger tracked the plan-task numbering, not every checkbox.
- `readComments` stopped at 100 comments and `status` omitted `boardThread`/T3-project gaps; both
  were found by the whole-branch review and fixed.
- `status`'s trigger hint still calls `--check-triggers` "the full diagnosis" although it does not
  run the missed-event diagnosis; `workflow-triggers.md` still overstates the tick result's
  missing-delivery lines. Both are ledgered deferred minors.

## Plan deviations

- Task 6 ran before Task 5; Task 1 was folded into Task 19's report; Task 3a ran late after Task 6
  and absorbed `IssueComment` helpers into `lib/board.mts`.
- Task 6's `acceptedTakeover` failed record write was fixed with Critical 3 in the whole-branch wave.
- The whole-branch review added four fix/re-review rounds (`c32ac2ab`, `2a8a99d2`, `5f0a7ca0`) and
  fixed the reviewer's "must fix before merge" deferred minors; the residual round 4 low is ledgered.

## Skill/workflow compliance

- Superpowers SDD: fresh implementer per task, TDD, one task review each (Opus per owner
  instruction; rounds 4–5 escalated to gpt-6.2-sol when Opus quota/usage required, Task 15 Astra
  fallback recorded), scoped re-reviews, whole-branch loop with one fix wave per round.
- Superspec artifacts: brainstorm, proposal, design, specs, tasks, plan; apply receipt, verify
  artifact; finalize ship flow.
- Owner instructions recorded: Opus for reviews; implementation subagents on
  `ollama-cloud/deepseek-v4.1-flash:1214#high`; T3 `delegate_task` for follow-up delegations.

## Surprises

- T3 keeps ended workflow runs after their workflow file is removed; the pilot had to clean 17
  throwaway probe runs and one relay run from T3's state database.
- A removed workflow file leaves its hook token stable across edits/version bumps, but a GET on the
  hook URL also starts a run; the token must be treated as sensitive (redacted in the PR report).
- The task run's own `cli.mjs cancel` posts a takeover comment; the pilot board's #8/#9 stay
  In progress and assigned after takeover by design.
- The owner's phone did not receive a notice; the spec allows recording that as "not supported".

## Promote candidates

- Onboarding/status: report a missing `boardThread` and unrecorded webhook origin as owner steps
  (proposed in PR report §11; fits #190).
- A small T3/conductor cleanup command for throwaway workflow probes (proposed in PR report §11).
- The whole-branch reviewer's residual minor in `ended.mts` `showsClaim` (Status "In progress"
  alone counts as claim evidence after a swept `before-claim` record); ledgered for a follow-up.
