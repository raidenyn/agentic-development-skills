## Design Summary

A failing verify gate can push an agent to rewrite the tests instead of the code. The gate then sees a pass and counts it. `verify-gate` gets a guard that compares content, so it sees every way a file can change, shell writes included, on both hosts.

- **Guarded files.** The files that match `verify-gate.testFiles`, a glob list next to the verify command. Without the key a built-in list of common test paths and test runner configs applies, so the guard is on in every installation; a list replaces the built-in one, and an empty list turns the guard off. While the guard is on it also covers each repository file named in a verify command, the `scripts` of the root `package.json` when a command starts with a package manager, the Makefile when one starts with `make`, and the `verify-gate` config section.
- **The failure baseline.** When a full run (ticked task, turn end or manual run) fails, the gate remembers the content of the guarded files. A tiered run that hits its deadline counts as failed here. Later failures keep what the first one recorded and add guarded files it did not have. The recorded set is what counts, whatever `testFiles` says afterwards. Edit runs neither set nor use it, so writing a failing test first stays free.
- **The flag.** After every later full run the gate compares. A file of the baseline that was changed or deleted is flagged, unless it is back to its content in the baseline, came with an update from the base branch, or was accepted with exactly this content. A file no failed run has seen is not flagged.
- **What a flag does.** No success of the run is recorded, also when another command still fails, so `verify-pass` and `verify-task-end-pass` do not hold. The manual run exits 1, a ticked task gives a notice, and a turn end is blocked once for the same flagged content and then only gives a notice, so the agent can stop and ask.
- **Clearing it.** Put the files back, or run `cli.mjs accept --reason "<why>"`. The hook denies that command to an agent that edited files. A pass without a flag ends the baseline when its level covers the one that failed.
- **Telemetry.** The `harness.verify_run` record of a flagged pass carries the number of flagged items as `flagged_files`.

## Outcome

Outcome: ready
Authority: the owner's decisions of 2026-12-23 in Key Decisions, on the "To decide" points of issue #224.
Assumptions:
- The gate can read the content of every guarded file without a new mechanism — `contentKey` in `modules/verify-gate/src/verify-gate/lib/tree.mts` refreshes a private index of tracked and untracked files under the gate lock, and `fingerprintsOf` in `snapshots.mts` already lists its modes and object ids with `ls-files -s -z`. The guard compares mode and object id only: `fingerprintsOf` also mixes in stat data, under which a restored file would still differ. The two parts of files (`scripts` and the config section) are compared by a digest of the parsed part, also at the merge base.
- Every full run ends in one place per form — `attempt` in `gate.mts` (single command) and `complete` in `tiers.mts` (tiered), both under the gate lock, for hooks and the CLI alike. A tiered deadline leaves `complete` through the catch block of `runTier`; it opens a baseline only once the run's inputs were captured.
- The gate knows which agents edited — `countsAsEditing` in `handler.mts` reads the per-agent `edited` marker, and a root counts as editing when any agent of its session edited.
- The gate can deny a command on both hosts — the handler already receives shell calls at `tool.before`, and the runtime turns `{deny}` into a denial for any tool (evidence recorded in the archived change `deny-protected-edits`).
- An additive integer attribute needs no new event version — `.agents/hooked-rules/repo-harness-event-contract.md`: "A new event attribute ... is additive and needs only the acknowledgement".
- The existing tests do not trip the guard — their verify scripts live in the git dir, outside the hashed tree (`tests/support/tiered.mts`, `tests/support/verify.mts`), and they name no test file.
Constraints:
- Tool source only in `modules/<module>/src/<tool>/`; bump `tool.json` once per pull request; never edit `dist/` or `.agents/harness/` (`AGENTS.md`, `.agents/hooked-rules/repo-harness-tools.md`).
- Functions stay under 80 lines and complexity 15; no limit is raised (`.agents/hooked-rules/repo-function-size.md`).
- Unit tests start no outside program; no test asserts on wall-clock time; shipped tools' tests use only Node built-ins (`AGENTS.md`).
- Contract changes are acknowledged with a note that is also listed under "Decided without you" (`.agents/hooked-rules/repo-harness-event-contract.md`).
- Day-to-day skills hold no setup steps; setup text goes to `harness-setup` (`openspec/specs/harness-setup-skill/spec.md`).
- `verify-gate` may use only `hook-runtime` and `telemetry` (`modules/verify-gate/module.json`).

## Approach and alternatives

**Chosen: compare content in `verify-gate`, on by default.** It needs no knowledge of how a file was changed, reuses the private index, the block ledger and the edit markers, and judges the state that matters: what the passing run was judged by.

- **The same guard as an opt-in key:** recommended to the owner, because built-in globs are wrong for some repositories and an update changes when a pass counts. Not chosen by the owner.
- **A hooked rule that denies edits of test files while the gate fails:** stops the edit earlier, but misses shell writes, blocks legitimate test fixes, and an agent refused an edit may look for a way around it, which is the behaviour the paper describes. Not chosen by the owner.

## Key Decisions

- **2026-12-23, owner:** asked how the harness should catch tests rewritten while verification was failing, with the options "Flag in verify-gate" (opt-in), "Same, on by default" and "Deny the edit", the owner answered: "Same, on by default".
- **2026-12-23, owner:** asked who may accept a flagged test change, the owner answered: "Owner or non-editing agent (Recommended)".
- A flagged pass publishes nothing, instead of being recorded with a mark. Both proofs then fail without a change, and the next turn end runs the command again and reports it.
- A failed full run of any kind sets the baseline, not only a blocked turn end. An agent that runs the gate by hand before it ends its turn would otherwise never be flagged.
- A baseline applies on the branch it was taken on and on any HEAD that contains its commit, so `git switch -c` does not drop it. Elsewhere it is ignored, and a failure there replaces it.

## Work decisions

Design: detailed — two implementers could store and compare the baseline, order it with the pass record and settle the tiered form in incompatible ways.
Planning: detailed — `openspec/decision-policy.md` has no row that allows tasks-only planning.
Execution: direct — the tasks build on each other's interfaces in one module, so a split gives no gain.

## Review mode

Mode: per-artifact
Source: criteria
- Downstream cost: holds — the owner settled the approach, and no later step rests on an open intermediate decision.
- Reversible: holds — only added and modified requirements, no migration, and an empty list turns the guard off.
- No staged review required: fails — a default that changes when a pass counts is not backward compatible, which the policy marks Stop; the owner decided it, but the row still applies to the planned work.

## Decided without you

- Mode: per-artifact (criteria)
- Reviewer: claudeAgent/claude-opus-5-6#medium for planning reviews (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- The issue has no Start section and names no RFC task file. Its "To decide" points were asked in the thread; the rest was decided here.
- The pull request title takes `feat!`: an update makes some passes not count without any config change.
- This repository changes nothing in its own config. The guard becomes active here when a release that has it is pinned.
- The owner was told that files matching the base branch are not flagged. This holds only for content the base branch changed since the failure: putting the old base version back would drop a failing expectation the branch had added.
- A changed limit (`timeoutSeconds`, `maxBlocks`) or `taskFiles` is not flagged, because the gate itself advises to raise a limit after a timeout.
- An acceptance made with the CLI sends no telemetry, as no manual command does; only flagged hook runs are reported.
- Harness event contract: Adds the optional int attribute flagged_files to harness.verify_run. Stored events stay valid and event.version stays 1. A run with this attribute has status passed but was not recorded as a pass, so a pass rate in agent-stats that ignores it counts such runs as passes, as it does today.
- Reviewer: claudeAgent/claude-opus-5-6#medium for apply reviews, head review (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- From the branch review: the base-branch exemption needs the `base` in force at the first failure, and a baseline follows the branch of the latest failure. Design D4, D6, D7 and the spec say so.
- Apply, whole-branch review: 2 rounds; 3 high findings fixed, none critical or high open. Low findings left unfixed: fixing a `package.json` syntax error after a failure is flagged as a change of its scripts; a failure before a new branch's first commit follows to unrelated branches; `cli.mjs accept` run from inside the harness folder, or with `accept` quoted, is not denied; after a failure on a second branch, a history rewrite on the first one drops the baseline.
- Head review, low findings left unfixed: after an amended commit and a second failure, a branch made from that state is not guarded, because the baseline keeps the first failure's commit; matching paths against the built-in globs takes about 1.6 s per 20,000 files on a failed run, so a very large repository could overrun the hook's time.

## Questions to the owner

### 2026-12-23: How to catch rewritten tests

Question: how should the harness catch tests that were rewritten while verification was failing? Options: an opt-in glob list in `verify-gate` that withholds the pass until the change is accepted (recommended); the same, on by default with built-in globs, which changes behaviour for existing installations and whose globs will be wrong for some; or a hooked rule that denies the edit.

Answer: "Same, on by default".

### 2026-12-23: Who may accept a flagged change

Question: who may accept a flagged test change with `cli.mjs accept --reason`? Options: the owner or an agent that edited nothing (recommended), only the owner, or anyone with a reason.

Answer: "Owner or non-editing agent (Recommended)".

## Open Questions

None.
