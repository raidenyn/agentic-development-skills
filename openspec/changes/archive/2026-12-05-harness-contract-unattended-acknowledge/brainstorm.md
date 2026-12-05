## Design Summary

Issue #150. The harness event contract guard from #141 has two problems:

- **Conductor runs.** `.agents/hooked-rules/repo-harness-event-contract.md` tells the agent to tell the
  user what a contract change may break before `acknowledge`. An unattended run has nobody to tell: the
  #108 run acknowledged about nine times and recorded notes "told" to no one.
- **Every session.** `scripts/affected.mts` `staticChecks` adds `node scripts/harness-contract.mts check`
  to the edit plan whenever a contract file or a file under `contracts/harness-events/` changes, so each
  edit fails "harness event contract changed" until the next acknowledgement. That pushes an agent to
  acknowledge early and often, before the change is settled.

Today the full plan (turn end, ticked task) already runs the check through `fullUnits`, and so do
`pnpm run check` and the `Check the harness event contract` step of `.github/workflows/validate.yml`.
A push already needs a passing verify run (`repo-push-verified`), so "on push" holds once the check runs
in the full plan only.

## Alternatives Considered

### Alternative A: Rule text plus edit-plan removal (chosen)
- **Approach**: drop `CONTRACT_CHECK` from the edit plan; give the rule a conductor-run paragraph that
  sends the note to "Decided without you" in the brainstorm and the PR body, the same text going into
  `--note`.
- **Pros**: two small edits; no change to the guard script, so no fingerprint change and no
  acknowledgement for this change itself; turn end, push and CI still enforce.
- **Cons**: the guard's own printed warning still says "Tell the user"; the unattended agent relies on
  the rule, which the hooked-rules gate delivers before the first `acknowledge`.
- **Why chosen**: smallest change that meets both expectations of the issue.

### Alternative B: Make the guard conductor-aware
- **Approach**: `harness-contract.mts` reads the run mark and prints a conductor-run message, or
  `acknowledge` refuses in a run without a PR-body reference.
- **Pros**: the message the agent sees first is right in both modes.
- **Cons**: changes the fingerprinted guard (acknowledgement needed for this change), couples the guard
  to the conductor's run mark, and the guard cannot see the PR body anyway.
- **Why not chosen**: more coupling for the same result the rule already gives.

### Alternative C: Keep the edit check but downgrade it to a warning
- **Approach**: on edit the check prints the warning and exits zero; full mode still fails.
- **Pros**: the agent still sees the change early.
- **Cons**: needs a new mode in the verify plan or the guard; a warning on every edit is still noise and
  the issue asks for the check not to run after every edit.
- **Why not chosen**: contradicts the expected behaviour in the issue.

## Agreed Approach

Alternative A. In edit mode `staticChecks` no longer adds `CONTRACT_CHECK`; an edit under
`contracts/harness-events/` still runs the contract unit test `src/shared/lib/harness-contract.test.mts`,
and the contract test files run through normal test selection. Full mode is unchanged. The rule gains a
conductor-run paragraph and its last line names where the check runs (turn end, push via verify, `pnpm
run check`, CI) and that edits no longer run it. In the `harness-event-contract` spec, "The guard runs in
the standard checks" changes and a new requirement "Unattended acknowledgement" holds the rule's
conductor-run path.

## Key Decisions

- The guard script (`scripts/harness-contract.mts`) is not edited, so this change needs no
  `acknowledge`.
- In a conductor run the note text is what would have been told to the user; it goes under "Decided
  without you" in `brainstorm.md` and therefore in the PR body, and the same text is the `--note`. A
  non-additive change (raised `eventVersion`) still falls under the decision policy's Stop row for a
  contract whose logic or compatibility changes; the rule says so.
- Push is covered by the existing verify-pass gate; no new push hook.

## Review mode

Mode: batch
Source: criteria
- Scope (2 or fewer capabilities): holds — only `harness-event-contract` is modified.
- No breaking spec change: holds — one requirement is MODIFIED and one ADDED, none removed or renamed; the check still fails turn end, push and CI.
- No migration: holds — no data, config or install change.
- Small work (8 or fewer checkboxes): holds — 5 checkboxes.
- No sensitive area: holds — no security, money or data loss; the event contract itself does not change.
Re-check: holds
Batched review: 2 rounds, clean

## Decided without you

- Review mode: batch (criteria).
- Re-check: holds
- Batched review: 2 rounds, clean
- Reviewer: fable for all reviews (owner instruction: "Review with Fable. Max 5 times.")
- Reviewer: opus for all reviews (owner instruction: "Use Opus for review")
- The guard script is left unchanged so this change needs no acknowledgement (Alternative A over B).
- Ticked tasks keep running the guard (they plan a full run); the rule says to acknowledge when a full run
  blocks, not after each edit. Taking it off the `task` trigger would need trigger-aware planning in
  `verify.mts` (batched review round 1, H1).
- Apply: executor subagent-driven-development in the session worktree; task and whole-branch reviews on opus via `claude -p --model opus --permission-mode plan`. Task 1 clean; Task 2 one high ("or" for "and" in the rule) fixed in round 1; whole-branch review 2 rounds, round 1 three lows fixed (ticks committed, MODIFIED "Agents are told the duty" delta, one more full-run assertion), round 2 clean.
- Unrelated failing check: under load average about 23, `pnpm run check` failed on different timing tests each run (`supervisor.test.mts` sync-loop deadline, `delivery.test.mts` backtracking budget, `telemetry.test.mts` block fields and phases end to end, `verify-handler.test.mts` timed-out handler). Each was retried twice in isolation; all passed but `a timed-out handler (signal aborted) writes no pass record`, which failed one of two retries. None touches `scripts/affected.mts` or the rule; left unchanged and reported here. `node scripts/harness-contract.mts check`, `node scripts/skills.mts validate` and `claude plugin validate .` pass.
- Finalize test baseline: `pnpm run check` failed again at load about 5 to 15, on `telemetry.test.mts` (raw request body, stalled receiver) and `verify-handler.test.mts` (timed-out handler, an aborted `git diff` subprocess). `verify-handler.test.mts` passed 3 of 3 alone on both this branch and `main` (97d21b20); the branch changes nothing under `src/`, `tests/` or `.agents/harness/`. Recorded the baseline as passing for this change's tests, with the flakes reported here (policy: unrelated failing check).
- Reviewer for head: opus (owner instruction "Use Opus for review"). Round 1: 0 critical, 0 high, 1 low (the rule said "if the contract changes"; any fingerprinted file re-blocks the guard), fixed in `.agents/hooked-rules/repo-harness-event-contract.md`.
- CI `validate` failed once on `telemetry.test.mts` "opencode: a three-file patch … stalled receiver" (a hook-deadline timing test outside the diff); rerun once and passed (policy: unrelated failing check).

## Open Questions

None.
