## Context

PR #141 added the harness event contract guard: `node scripts/harness-contract.mts check` fails when a
fingerprinted file (`contract.json`, examples, contract tests, the guard, the Claude fixtures they read)
changed since `contracts/harness-events/acknowledged.json`, or when the contract drops something against
the base without a raised `eventVersion`. The hooked rule `.agents/hooked-rules/repo-harness-event-contract.md`
gates `acknowledge` and tells the agent to tell the user what the change may break first.

The guard runs in four places today:

- **Edit plan** of `scripts/verify.mts`: `staticChecks` in `scripts/affected.mts` adds `CONTRACT_CHECK`
  when a changed path is one of `CONTRACT_FILES` or lies under `contracts/harness-events/`, and in the
  second case also the unit test `src/shared/lib/harness-contract.test.mts`.
- **Full plan** (turn end, ticked task): `fullUnits` always lists `CONTRACT_CHECK`; `NEVER_RECORDED`
  keeps it out of the pass record, and path selection decides whether it runs. The contract folder is
  not `isKnown`, so a change there makes the full run fall back to every check.
- `pnpm run check` (`contract:check`) and the `validate.yml` step "Check the harness event contract".

A push needs a passing verify run for the current tree (`repo-push-verified`), which is the full plan.

The #108 conductor run (issue #150) hit both problems: every edit of a contract file failed until it
acknowledged again, and it recorded nine notes "told" to nobody.

## Goals / Non-Goals

**Goals:**

- Edits never run the guard; full verify runs (turn end and ticked tasks), push (through verify), `pnpm run
  check` and CI do.
- In a conductor run the agent has a defined place to tell the owner: "Decided without you".
- Outside a conductor run the duty is unchanged.

**Non-Goals:**

- Changing the guard script, the fingerprint scope, the contract or its examples.
- A dedicated push hook: the verify-pass gate already covers it.
- Making the guard read the run mark.

## Decisions

1. **Drop `CONTRACT_CHECK` from the edit plan only.** In `staticChecks`, add `CONTRACT_CHECK` only when
   `mode === 'full'`. Keep the contract unit test for an edit under `contracts/harness-events/`, so an
   example edit still gets its fast proof. Full mode needs no change: `fullUnits` lists the check and the
   gate's changed list selects it. Alternative: a separate `edit`-only warning mode (rejected: still
   noise, and the issue asks for it not to run on edits).
2. **The conductor-run path lives in the rule.** The rule gains a paragraph: in a conductor run (the run
   mark `<git dir>/agent-harness/conductor-run.json` exists), write what the change may break under
   "Decided without you" in the change's `brainstorm.md`, which finalize copies into the PR body, and pass
   the same text as `--note` (and, when the pull request already exists, add it to the PR body as well);
   acknowledge when a full verify run blocks on the guard, not after each edit, and again only if the
   contract changes after that.
   A change needing a raised `eventVersion` is a contract change that is not backward compatible: stop by
   the decision policy. Alternative: make `acknowledge` conductor-aware (rejected: it changes the
   fingerprinted guard and cannot see the PR body anyway).
3. **The rule's last line names where the check runs**: turn end, ticked tasks, before a push (verify),
   `pnpm run check` and PR CI, not after each edit. The README's "Changing the contract" section says the
   same about the note in a conductor run. The README is not fingerprinted.
4. **Ticked tasks keep the guard.** A ticked task plans a full run, so on a branch that touches a contract
   file every ticked task runs the guard. Removing it from the `task` trigger would need `verify.mts` to
   pass the trigger into planning, beyond the issue's ask; one acknowledgement per settled contract change
   is enough, and later tasks only fail again when the contract changes again.
5. **No acknowledgement for this change.** None of the fingerprinted files changes.

## Risks / Trade-offs

- [An agent edits contract files for a long time before learning the guard fails] → The turn-end run
  fails before the turn can end, and the rule is delivered on the first `acknowledge` attempt; the
  contract unit test still runs on edits under the contract folder.
- [Three texts an agent meets before the rule still say "tell the user": the guard's printed warning, the
  rule's pointer in `AGENTS.md`, and the `DUTY` string in the contract unit test's failure messages] → The
  hooked rule, delivered before the first `acknowledge`, carries the conductor-run path; the guard and the
  test are fingerprinted and the pointer is generic, so they stay unchanged to avoid a self-acknowledgement.
- [A contract change spread over several ticked tasks blocks each task until acknowledged] → One
  acknowledgement per blocked full run; a later task fails again only after another contract edit, and a
  repeated acknowledgement replaces the earlier "Decided without you" entry (Decision 4).
- [An unattended agent writes a note nobody checks] → The note is in the PR body under "Decided without
  you", which the owner reads at approval.

## Migration Plan

None. Rollback is a revert of the four changed files.

## Open Questions

None.
