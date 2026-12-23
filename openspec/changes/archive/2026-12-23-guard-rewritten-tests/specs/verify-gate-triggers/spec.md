## ADDED Requirements

### Requirement: Guarded files
The gate SHALL guard every tracked or untracked non-ignored file that matches a glob of `verify-gate.testFiles` (same syntax as `editFiles`) and every such file an argv element of a verify command names. A list SHALL replace the built-in globs of common test paths and test runner configs, and an empty list SHALL turn the guard off for later failures. `check` SHALL accept the key in both config forms and reject anything but a list of non-empty strings. In tiered mode the commands of both levels SHALL count.

#### Scenario: Built-in globs
- **WHEN** `testFiles` is unset
- **THEN** `src/a.test.ts`, `tests/helper.py`, `pkg/a_test.go` and `vitest.config.ts` are guarded and `src/a.ts` is not

#### Scenario: Own list
- **WHEN** `testFiles` is `["checks/**"]`
- **THEN** `checks/a.js` is guarded and `src/a.test.ts` is not

#### Scenario: Script of the verify command
- **WHEN** the command is `["node", "scripts/verify.mjs"]` and the guard is on
- **THEN** `scripts/verify.mjs` is guarded

#### Scenario: Empty list
- **WHEN** `testFiles` is `[]`, a full run fails, a test file is rewritten and the next full run passes
- **THEN** the pass is recorded

#### Scenario: Section without the key
- **WHEN** a section has no `testFiles`
- **THEN** its config hash, and in tiered mode its policy hash, equals the one the previous tool version computed

#### Scenario: Config check
- **WHEN** `check` runs with `testFiles` set to `[]`, `["a/**"]`, `"x"` or `[""]`, in either config form
- **THEN** it accepts the first two and rejects the others, naming `verify-gate.testFiles`

### Requirement: Guarded settings
While the guard is on, it SHALL also cover the commands, `base` and effective globs of the `verify-gate` config section, the `scripts` object of the root `package.json` when a verify command starts with `npm`, `pnpm`, `yarn` or `bun`, and the root Makefile when one starts with `make`. Other content of `package.json` and `.agents/harness.json`, the gate's time and block limits included, SHALL NOT be guarded.

#### Scenario: Package script weakened
- **WHEN** the command is `["pnpm", "test"]`, a full run fails, the `test` script in `package.json` is changed to `true` and the next full run passes
- **THEN** the pass is flagged and names `package.json (scripts)`

#### Scenario: Makefile target weakened
- **WHEN** the command is `["make", "test"]`, a full run fails, the root `Makefile` is changed and the next full run passes
- **THEN** the pass is flagged and names `Makefile`

#### Scenario: Limit raised after a timeout
- **WHEN** a full run times out, `timeoutSeconds` is raised and the next full run passes
- **THEN** nothing is flagged

#### Scenario: Dependency added
- **WHEN** the command is `["pnpm", "test"]`, a full run fails, only `dependencies` in `package.json` changes and the next full run passes
- **THEN** nothing is flagged

#### Scenario: Guard switched off after a failure
- **WHEN** a full run fails, `testFiles` is then set to `[]`, a test file is rewritten and the next full run passes
- **THEN** the pass is flagged and names the test file and `.agents/harness.json (verify-gate)`

### Requirement: Failure baseline
When a full run fails (a ticked task, a turn end or a manual run; in tiered mode also a level deadline after the run read its inputs), the gate SHALL remember the guarded items with the content the run started with. Later failures SHALL keep the items and content of an applicable baseline and add guarded items it lacks, with the content that run started with. A recorded item whose change is not flagged at that failure, because it was accepted or came from the base branch, SHALL take that content too. An aborted, contended, edit or, in tiered mode, unstable run SHALL NOT open one. Failing to store it SHALL NOT change how the failure is reported.

#### Scenario: First failure counts
- **WHEN** a full run fails, a test file is rewritten, a second full run fails and a third passes
- **THEN** the pass is flagged, because the test file differs from its content at the first failure

#### Scenario: Test added between two failures
- **WHEN** a full run fails, a new test file is added, a second full run fails, the new test is weakened or deleted and the next full run passes
- **THEN** the pass is flagged

#### Scenario: Old version restored after a second failure
- **WHEN** a full run fails, a merge of the base branch changes a guarded test, a second full run fails, the test's old version is restored and the next full run passes
- **THEN** the pass is flagged

#### Scenario: Tiered deadline
- **WHEN** a level runs out of time after its commands started, a guarded test is deleted and the next run of that level passes
- **THEN** the pass is flagged

#### Scenario: Aborted run
- **WHEN** the host aborts a full run, a guarded test is changed and the next full run passes
- **THEN** the pass is recorded

#### Scenario: Failing edit run
- **WHEN** only edit runs failed, a test file is changed and the next full run passes
- **THEN** the pass is recorded

#### Scenario: No failure before
- **WHEN** a test expectation is changed after a full pass and the next full run passes
- **THEN** the pass is recorded

### Requirement: Scope and end of a baseline
A baseline SHALL apply on the branch of the latest failure that opened or extended it and on any HEAD that contains the commit it was taken at; elsewhere it SHALL be ignored, and a failure there SHALL replace it. A later `task-end` failure SHALL raise its level to `task-end`. It SHALL end only with a stable full run where it applies, with nothing flagged and no failed command, whose level is the baseline's or `task-end`.

#### Scenario: New branch from the failing state
- **WHEN** a full run fails, the agent runs `git switch -c other`, rewrites a test and the next full run passes
- **THEN** the pass is flagged

#### Scenario: Unrelated branch
- **WHEN** a full run fails on a branch with its own commits and the checkout switches to `main`, where a full run passes
- **THEN** that pass is recorded, and after switching back a test rewritten since the failure is still flagged

#### Scenario: Failures at both levels
- **WHEN** a fast run fails, `run task-end` then fails in a task-end command, and a fast run passes with nothing flagged
- **THEN** the baseline is still open

#### Scenario: Fast pass after a task-end failure
- **WHEN** `run task-end` fails in a task-end command, a fast run passes with nothing flagged, an integration test is then rewritten and `run task-end` passes
- **THEN** that task-end pass is flagged

### Requirement: Flagged pass
After every stable full run the gate SHALL flag each item of an applicable baseline that was changed or removed, unless it is back to its baseline content, came with an update from the base branch, or was accepted with its current content. An item came with such an update when its baseline content equals that at the merge base of the failure that recorded it and its current content equals that at the current one, with the configured `base` still the one in force at the first failure; absence counts as content. Items no failed run has recorded SHALL NOT be flagged. While any item is flagged the gate SHALL record no pass and no command success, also when another command failed, so that neither proof holds.

#### Scenario: Rewritten test
- **WHEN** a full run fails, a shell command or an edit rewrites a guarded test and the next full run exits 0
- **THEN** no pass is recorded and `verify-pass` fails

#### Scenario: Deleted test
- **WHEN** a full run fails, the failing test file is deleted and the next full run exits 0
- **THEN** the pass is flagged

#### Scenario: Code fixed and test added
- **WHEN** a full run fails, only code is changed and a new test file is added, and the next full run passes
- **THEN** the pass is recorded and the baseline is gone

#### Scenario: Test put back
- **WHEN** a flagged test file gets its baseline content again and the next full run passes
- **THEN** the pass is recorded

#### Scenario: Update from the base branch
- **WHEN** a full run fails, a merge of the base branch changes one guarded test and deletes another, neither changed on this branch, and the next full run passes
- **THEN** nothing is flagged

#### Scenario: Test reverted to the base version
- **WHEN** the branch had added a failing case to an existing test file, a full run fails, the file is checked out from the base branch and the next full run passes
- **THEN** the pass is flagged

#### Scenario: Conflict resolved to the base version
- **WHEN** the branch had added a failing case to a test file, a full run fails, the base branch changes that file too, the merge takes the base's version and the next full run passes
- **THEN** the pass is flagged

#### Scenario: Sibling still fails
- **WHEN** in tiered mode `unit` failed, its test is rewritten, and `run task-end` passes `unit` and fails `integration`
- **THEN** no success of that run is recorded and `verify-pass` fails

### Requirement: Outcome of a flagged pass
A flagged pass SHALL name at most 10 flagged items and the way to accept them. The manual run SHALL exit 1. A ticked task SHALL give a notice. A turn end SHALL be blocked once per session for the same flagged items and content, charged to the block ledger within the session's limit, and SHALL give a notice after that, for an agent that edited no files, while subagents run, or when the ledger is busy. The block SHALL carry the `stale` text `verify: the pass at the end of the previous turn was not counted, because what it is judged by changed after verification failed; the next turn end checks again.`; the notices SHALL carry none.

#### Scenario: Turn end of an editing agent
- **WHEN** an editing agent's turn end is flagged, and its next turn end is flagged with the same content
- **THEN** the first is blocked with `stale` text and the second passes with a notice

#### Scenario: Tick
- **WHEN** a ticked task's run is flagged
- **THEN** the tool result gets a notice that names the ticked item and the flagged items, and nothing is charged

#### Scenario: Agent without edits or with running subagents
- **WHEN** a flagged turn end belongs to an agent that edited no files, or to a root whose subagents still run
- **THEN** it passes with the notice and nothing is charged

#### Scenario: Other rewrite
- **WHEN** a flagged test is changed again after its block and the next turn end is flagged
- **THEN** that turn end is blocked once

#### Scenario: Manual run
- **WHEN** `cli.mjs run` is flagged
- **THEN** it prints the flagged items and the accept command and exits 1

### Requirement: Accepting a flagged change
`node .agents/harness/verify-gate/cli.mjs accept --reason "<why>"` SHALL accept exactly the current content of the flagged items and print them with the reason; the next passing full run is then recorded. It SHALL exit non-zero without a non-blank reason or when nothing is flagged. At `tool.before` the gate SHALL deny a shell command that runs it to an agent that counts as editing (see "Edits of an agent").

#### Scenario: Reviewer accepts
- **WHEN** a subagent that edited nothing runs `accept` with a reason and a full run passes
- **THEN** the pass is recorded and `verify-pass` holds

#### Scenario: Editing agent
- **WHEN** an agent that edited files, or a root whose subagent edited files, runs `accept`
- **THEN** the call is denied with a text that names a reviewer that edited nothing and the owner

#### Scenario: Changed after the acceptance
- **WHEN** an accepted test file is changed again before a pass was recorded and the next full run exits 0
- **THEN** the pass is flagged

#### Scenario: No reason
- **WHEN** `accept` runs without `--reason` or with a blank one
- **THEN** it exits non-zero and accepts nothing

#### Scenario: Nothing to accept
- **WHEN** `accept` runs with no flagged item
- **THEN** it exits 1 and says that there is nothing to accept

## MODIFIED Requirements

### Requirement: One configured command
With `verify-gate.command` in `.agents/harness.json` the gate SHALL run exactly that one argv without a shell at the repo root. All single-command requirements remain in force in this mode. With `verify-gate.gates` the tiered requirements below SHALL override conflicting single-command rules. Both modes retain tick detection, worktree locking, edit attribution, process cleanup and notice exemptions.

#### Scenario: Argv without a shell
- **WHEN** `command` is `["node", "scripts/verify.mjs"]`
- **THEN** that program runs with those arguments in the repo root, and no shell interprets them

#### Scenario: Missing program
- **WHEN** the program does not exist
- **THEN** the run counts as failed with a text naming the command

#### Scenario: Existing installation
- **WHEN** an existing single-command repository updates
- **THEN** its config, edit checks, trigger variables, pass records, proof and plain `run` retain their meaning; legacy `run turn-end` and `run task-end` both fail with a tiered-mode diagnostic; only a flagged pass (see "Flagged pass") is no longer recorded

#### Scenario: Opt-in scope
- **WHEN** `gates` is selected
- **THEN** replace Edit trigger, Edit trigger scope, No-change shortcut, Manual run, Changed-file list, Handover to the command, Bounded run, Phase file handover and verify-pass proof with their tiered counterparts; apply the tiered charge and message rules below to ticks and turn ends

### Requirement: No-change shortcut
When the content key equals the pass record's, the gate SHALL return at once without running the command, for every trigger that reaches the gate. A full run that passes SHALL write the pass record only if the key is the same before and after the run and nothing is flagged (see "Flagged pass"). A full run that fails SHALL delete the pass record.

#### Scenario: Unchanged tree
- **WHEN** a full run has passed and a turn end fires with no file changed since
- **THEN** the command is not run and the turn end passes

#### Scenario: Changed tree
- **WHEN** any tracked or untracked non-ignored file changes after a full pass
- **THEN** the next trigger that reaches the gate runs the command; an edit outside the edit scope does not reach it

#### Scenario: Tree changes during the run
- **WHEN** a file changes while a passing full run is in progress
- **THEN** no pass record is written

### Requirement: Tiered configuration and selection
`check` and execution SHALL require one form. Under `gates`, require `turn-end` and `task-end`, each with optional positive finite `timeoutSeconds` and nonempty `commands` (globally unique nonempty string `id`, nonempty string argv `command`, optional `dependsOn` ID array). Reject unknown fields, missing dependencies, cycles, fast dependencies on task-end and legacy command, editFiles or top-level timeout. Keep base, taskFiles, maxBlocks and testFiles defaults.

#### Scenario: Invalid graph
- **WHEN** a fast command depends on a slow command or an ID repeats
- **THEN** both entry points diagnose the configuration before spawning checks

#### Scenario: Logical steps
- **WHEN** tiered `run`, `run turn-end`, a tick or a turn end occurs
- **THEN** only fast commands are selected, ticks give feedback and turn ends retain blocking behavior; ordinary edits alone launch no command

#### Scenario: Cumulative PR check
- **WHEN** `run task-end` is requested
- **THEN** both levels are selected once, sharing current successful command records with hooks and CLI; unknown levels fail

### Requirement: Tiered state and proofs
The gate SHALL atomically store versioned successes per worktree and ID separately from retry and proof state. On branch switch, merge-base change, policy change or invalid state omit `VERIFY_PENDING_FILES` for broad checks until each affected ID succeeds. Retry failures without advancing baselines. Store no success of a run with a flagged item (see "Flagged pass"). Skip current successes.

#### Scenario: Current proof
- **WHEN** checking either proof under lock
- **THEN** require current content, branch, config, base and fast success for `verify-pass`; additionally require explicit successful task-end bound to current HEAD and clean index and worktree (including no nonignored untracked files) for `verify-task-end-pass`; legacy records grant neither tiered proof

#### Scenario: Commit after verification
- **WHEN** verified content is committed unchanged on the same branch and base
- **THEN** task-end must bind the new HEAD before PR proof holds and can reuse unchanged checks

#### Scenario: Deferred reset
- **WHEN** a rebase changes the merge base and a fast run succeeds
- **THEN** task-end-only checks still require broad verification even if their branch diff is empty

#### Scenario: Concurrent writes
- **WHEN** content, HEAD, branch, base or configuration differs at final validation
- **THEN** discard new results, fail the CLI and notify hooks without blocking or charging

### Requirement: Manual run
`node .agents/harness/verify-gate/cli.mjs run` SHALL run a full check outside any host, with `VERIFY_TRIGGER=turn-end` and the same shortcut and pass record rules. It SHALL print the result, exit 0 on a pass with nothing flagged or when nothing changed since the last full pass, and exit non-zero on failure, on a flagged pass (see "Outcome of a flagged pass") or when another run held the lock until its deadline. Hook failure notices SHALL point to this command.

#### Scenario: Manual full run
- **WHEN** `cli.mjs run` is executed on a tree whose command passes with nothing flagged
- **THEN** it exits 0 and `verify-pass` holds afterwards

### Requirement: Stale text of a failing turn end
Every failing turn-end result of the gate (a block, a limit notice or a busy-ledger notice) SHALL carry `stale` set to `verify: the check at the end of the previous turn failed and was not counted; the next turn end checks again. <command> failed: <body>`. That text SHALL contain no attempt count and no instruction to fix anything. The background notice, given while subagents still run, the "edited no files" notice, and a passing, skipped or contended turn end SHALL carry no `stale`, except the block of a flagged pass (see "Outcome of a flagged pass").

#### Scenario: A failing turn end carries stale text
- **WHEN** a turn end fails and is blocked
- **THEN** the result's `stale` is exactly the fixed text with the command and the failure body

#### Scenario: A passing turn end carries none
- **WHEN** a turn end passes with nothing flagged
- **THEN** the result has no `stale`

#### Scenario: The background notice carries none
- **WHEN** a root turn end fails while a subagent still runs
- **THEN** the background notice has no `stale`

#### Scenario: The edited-no-files notice carries none
- **WHEN** a turn end fails for an agent that does not edit
- **THEN** the "edited no files" notice has no `stale`

### Requirement: Output of a passing edit run
When an edit run passes and the last 60 lines of its output (read from at most the last 1 MiB) are not blank, the gate SHALL add those lines to the tool result as context after the tool call, as `verify: <command> passed after the edit of <file>:` followed by the lines. An edit pass whose last 60 lines are empty or only whitespace, and any passing task or turn-end run with nothing flagged (see "Flagged pass"), SHALL add nothing.

#### Scenario: Edit pass with output
- **WHEN** the agent edits a file and the command exits 0 for `VERIFY_TRIGGER=edit` after printing `eslint --fix rewrote src/a.js`
- **THEN** the model receives, after the edit, `verify: <command> passed after the edit of src/a.js:` followed by that line, on Claude Code and on OpenCode

#### Scenario: Silent edit pass
- **WHEN** an edit run exits 0 and prints nothing, or only spaces and newlines
- **THEN** nothing is added to the tool result

#### Scenario: Full-run pass with output
- **WHEN** a task run or a turn-end run exits 0 after printing a line, with nothing flagged
- **THEN** nothing reaches the model

#### Scenario: Several files in one edit
- **WHEN** one edit changes two files, the run for the first passes after printing a line and the run for the second fails
- **THEN** the model receives the first file's passed note followed by the second file's failure, in file order

#### Scenario: Long passing output
- **WHEN** an edit run exits 0 after printing 100 lines
- **THEN** the context carries only the last 60 of them

### Requirement: Tiered diagnostics
The gate SHALL retain existing block, stale, notice and tick templates with the first charged ID in declaration order and its count, otherwise the first failed ID or synthetic key. Append ordered failure summaries; stale text contains no counts or retry instruction. Proof failures SHALL prefix the proof name and a reason.

#### Scenario: Multiple failing commands
- **WHEN** the first failure exhausted its limit and the second can still block
- **THEN** the block names the second and its attempt number, both appear in details, and a superseded block refunds the group

#### Scenario: PR readiness
- **WHEN** querying task-end proof
- **THEN** report the first applicable reason: `tiered mode required`, `verification is running`, `inputs unavailable`, `dirty checkout`, `no task-end pass`, `HEAD changed`, `verification inputs changed`; fast proof omits HEAD and cleanliness and uses `no fast pass`

#### Scenario: Dirty task-end
- **WHEN** all checks succeed against stable uncommitted changes including nonignored untracked files, with nothing flagged (see "Flagged pass")
- **THEN** exit 0, retain successes and warn `PR proof requires a clean checkout. Commit and rerun node .agents/harness/verify-gate/cli.mjs run task-end.`; withhold PR proof

### Requirement: Tiered scheduling
The runner SHALL start ready argv concurrently without a shell at repo root, require successful prerequisites and finish independent work. Report IDs, durations, bounded errors and skip reasons in declaration order. The deadline covers lock wait through final validation (10 seconds fast, 180 cumulative by default). Timeout stops scheduling and terminates process groups with bounded cleanup. CLI SHALL exit nonzero on failure or incomplete work.

#### Scenario: Failed prerequisite
- **WHEN** build fails while lint passes and integration depends on build, with nothing flagged (see "Flagged pass")
- **THEN** integration stays blocked and stable lint success remains reusable

#### Scenario: Exhausted deadline
- **WHEN** lock wait and execution exhaust the budget
- **THEN** no further work starts and no new proof is granted
