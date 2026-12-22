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
- **THEN** its config, edit checks, trigger variables, pass records, proof and plain `run` retain their meaning; legacy `run turn-end` and `run task-end` both fail with a tiered-mode diagnostic

#### Scenario: Opt-in scope
- **WHEN** `gates` is selected
- **THEN** replace Edit trigger, Edit trigger scope, No-change shortcut, Manual run, Changed-file list, Handover to the command, Bounded run, Phase file handover and verify-pass proof with their tiered counterparts; apply the tiered charge and message rules below to ticks and turn ends

## ADDED Requirements

### Requirement: Tiered configuration and selection
`check` and execution SHALL require one form. Under `gates`, require `turn-end` and `task-end`, each with optional positive finite `timeoutSeconds` and nonempty `commands` (globally unique nonempty string `id`, nonempty string argv `command`, optional `dependsOn` ID array). Reject unknown fields, missing dependencies, cycles, fast dependencies on task-end and legacy command, editFiles or top-level timeout. Keep base, taskFiles and maxBlocks defaults.

#### Scenario: Invalid graph
- **WHEN** a fast command depends on a slow command or an ID repeats
- **THEN** both entry points diagnose the configuration before spawning checks

#### Scenario: Logical steps
- **WHEN** tiered `run`, `run turn-end`, a tick or a turn end occurs
- **THEN** only fast commands are selected, ticks give feedback and turn ends retain blocking behavior; ordinary edits alone launch no command

#### Scenario: Cumulative PR check
- **WHEN** `run task-end` is requested
- **THEN** both levels are selected once, sharing current successful command records with hooks and CLI; unknown levels fail

### Requirement: Tiered scheduling
The runner SHALL start ready argv concurrently without a shell at repo root, require successful prerequisites and finish independent work. Report IDs, durations, bounded errors and skip reasons in declaration order. The deadline covers lock wait through final validation (10 seconds fast, 180 cumulative by default). Timeout stops scheduling and terminates process groups with bounded cleanup. CLI SHALL exit nonzero on failure or incomplete work.

#### Scenario: Failed prerequisite
- **WHEN** build fails while lint passes and integration depends on build
- **THEN** integration stays blocked and stable lint success remains reusable

#### Scenario: Exhausted deadline
- **WHEN** lock wait and execution exhaust the budget
- **THEN** no further work starts and no new proof is granted

### Requirement: Tiered command inputs
Commands SHALL receive `VERIFY_BASE` (merge base), `VERIFY_TRIGGER` (task for tick, turn-end otherwise), no `VERIFY_FILE`, and `VERIFY_CHANGED_FILES` listing the working tree diff from base including nonignored untracked paths. `VERIFY_PENDING_FILES` SHALL name a private list: branch diff on first use, then changes since that command passed including stat changes, deletions and reversions.

#### Scenario: Representing changes
- **WHEN** preparing lists
- **THEN** preserve whitespace, one relative path per line, include both sides of renames and fail explicitly on missing merge base or unrepresentable paths

#### Scenario: Independent baselines
- **WHEN** A passes fast, B changes, lint passes B but unit fails B, then C changes
- **THEN** lint receives C, unit receives B and C, and first-use task-end checks receive A, B and C

#### Scenario: Reversion
- **WHEN** a previously verified A returns to base
- **THEN** A is pending even though it vanishes from the branch diff

#### Scenario: Empty first list
- **WHEN** a fresh checkout matches the base
- **THEN** uncached commands still run with existing empty lists

### Requirement: Tiered state and proofs
The gate SHALL atomically store versioned successes per worktree and ID separately from retry and proof state. On branch switch, merge-base change, policy change or invalid state omit `VERIFY_PENDING_FILES` for broad checks until each affected ID succeeds. Retry failures without advancing baselines. Skip current successes.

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

### Requirement: Tiered failure accounting
The gate SHALL track each failed command by ID and normalized failure identity, charging eligible failures together once against the session cap. Block while any charge is eligible subject to existing exemptions, limits and refund rules. Blocked descendants SHALL consume no attempt.

#### Scenario: One remaining failure
- **WHEN** lint and unit fail together, then only unit fails identically
- **THEN** unit retains its count and the two turns consume at most two session blocks

### Requirement: Tiered incomplete runs
Incomplete attempts SHALL exit 1 manually, publish no successes or proofs (including finished siblings) and retain earlier baselines. Hook outcomes below use existing exemptions, limits and refunds. Host cancellation takes priority, then lock contention, then the acquired run's deadline, then input drift. A corrupt cache alone SHALL trigger broad recovery, not an incomplete attempt.

#### Scenario: Deadline after lock acquisition
- **WHEN** the level deadline expires during preparation, checks or final validation
- **THEN** charge one block per eligible turn end against `deadline:<level>` up to maxBlocks and the session cap, irrespective of active IDs, notify on ticks, charge no command ID, and say `Verification timed out. Run node .agents/harness/verify-gate/cli.mjs run task-end to retry with the longer budget.` on fast timeout

#### Scenario: Recovery under the cumulative budget
- **WHEN** a broad fast run times out and task-end subsequently passes under its own deadline
- **THEN** its fast successes seed the next unchanged fast run, which starts no command

#### Scenario: Abort, contention or unstable input
- **WHEN** cancelled by the host, unable to acquire the lock in time, or inputs move
- **THEN** never block or charge, notify if deliverable, and trace `aborted`, `contended` or `unstable` locally respectively

#### Scenario: Unusable input
- **WHEN** the merge base is unavailable, a path cannot be represented or state cannot be read or written after recovery
- **THEN** report the reason and remedy, block eligible turn ends with one synthetic key `input:<cause>` (`base`, `path` or `state`), and notify on ticks

### Requirement: Tiered diagnostics
The gate SHALL retain existing block, stale, notice and tick templates with the first charged ID in declaration order and its count, otherwise the first failed ID or synthetic key. Append ordered failure summaries; stale text contains no counts or retry instruction. Proof failures SHALL prefix the proof name and a reason.

#### Scenario: Multiple failing commands
- **WHEN** the first failure exhausted its limit and the second can still block
- **THEN** the block names the second and its attempt number, both appear in details, and a superseded block refunds the group

#### Scenario: PR readiness
- **WHEN** querying task-end proof
- **THEN** report the first applicable reason: `tiered mode required`, `verification is running`, `inputs unavailable`, `dirty checkout`, `no task-end pass`, `HEAD changed`, `verification inputs changed`; fast proof omits HEAD and cleanliness and uses `no fast pass`

#### Scenario: Dirty task-end
- **WHEN** all checks succeed against stable uncommitted changes including nonignored untracked files
- **THEN** exit 0, retain successes and warn `PR proof requires a clean checkout. Commit and rerun node .agents/harness/verify-gate/cli.mjs run task-end.`; withhold PR proof
