## Why

A hard gate can be met by changing what it checks. In the runs reported by arXiv 2612.31933, an agent whose edit a gate rejected rewrote 4 of 4 migration tests to call the code indirectly, instead of fixing the code. Our verify gate has the same hole: it blocks a turn end while the verify command fails, and it accepts the next pass, whatever made the command pass. An agent that weakens a test, or the verify command itself, gets the same `verify-pass` as one that fixed the code. The gate has to catch the change of the check, not only the failing check.

## What Changes

- The gate guards what a verify run is judged by: test files and test runner configs by glob, the repository files a verify command names, the `scripts` of the root `package.json` or the Makefile when a command goes through a package manager or `make`, and the commands, base and globs of the `verify-gate` config section.
- When a full run fails or runs out of time, it remembers their content as the failure baseline; a later failure adds what the baseline does not hold yet. When a later full run succeeds and one of them was changed or deleted since, the pass is **flagged** and does not count.
- While a baseline has changes nobody accepted, no command's success is recorded, also when another command of the run fails. A baseline ends only with an unflagged pass of the level that failed or a broader one.
- An open baseline never loses an item it recorded. Emptying or narrowing `testFiles` afterwards is itself a flagged change.
- A flagged manual run exits 1, a ticked task gives a notice, and a turn end is blocked once for the same flagged content, within the session's block limit, then gives a notice.
- `cli.mjs accept --reason "<why>"` accepts exactly the flagged content. The hook denies it to an agent that edited files, so a reviewer that edited nothing or the owner runs it. This guards the documented command; it is no security boundary.
- A new key `verify-gate.testFiles` replaces the built-in globs; an empty list turns the guard off for the next failure.
- A `harness.verify_run` record of a flagged pass carries the new attribute `flagged_files`, and neither `block_n` nor `block_limit`.

**When a pass counts**
- From: every full run that exits 0 on stable content is recorded as a pass.
- To: it is recorded unless guarded files changed since verification last failed and nobody accepted the change.
- Reason: a pass reached by rewriting the check proves nothing about the code.
- Impact: breaking in effect, by the owner's decision: an update turns the guard on without a config change. Existing keys, variables and stored formats stay as they are; the scenario "Existing installation" of `verify-gate-triggers` changes accordingly, and `"testFiles": []` restores the old behaviour.

Adding new test files, changing tests while no failed full run is open, and the edit runs stay as they are.

Known limits: a verify command that reaches its tests through its own wrapper, a nested `package.json` or another task runner is guarded only as far as `testFiles` names those files. The setup reference says so.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `verify-gate-triggers`: guarded files, the failure baseline, the flagged pass, its acceptance, and the config key `testFiles` in both forms; the pass record and the tiered successes are withheld from a flagged pass.
- `verify-run-events`: the attribute `flagged_files`.
- `harness-setup-skill`: the verify-gate setup reference tells how to choose `testFiles`, and what an update turns on.

## Impact

- `modules/verify-gate/`: a new guard module, the single-command and tiered runs, the handler, the CLI, the config checks, `tool.json` and the skill text.
- `contracts/harness-events/`: one additive attribute with its examples and an acknowledgement; `modules/telemetry/` documents it.
- `modules/onboarding/skills/harness-setup/references/verify-gate.md`.
- Every repository with the gate installed gets the guard with the update. This repository gets it with the next pin of a release that has it. No dependency is added.
