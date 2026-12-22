# Two verification levels in the existing gate

## Intent

Agents need fast feedback at each logical step and a stronger check before opening a PR. When A
passes and the agent changes B, a related-test command should receive only B next. A test shared by
A and B may still run again. The repository knows which tests depend on B.

Today the gate runs one argv and remembers one full pass. Its changed list combines the branch diff
with changes since that pass, so it can include A again. This repository adds dependency selection
and finer caching in `scripts/affected.mts`, `scripts/verify.mts` and `scripts/verify-cache.mts`.
Other repositories should get the common machinery when they install the gate.

## Approaches

We chose **A: extend verify-gate**. Its CLI and hook handler share an internal runner, the existing
worktree lock, process supervision and proof machinery. This adds complexity to one tool and keeps
one installation. **B: a standalone runner** would serve independent CI users but add another tool
and compatibility boundary. **C: generate a runner for each repository** offers flexibility but
leaves every repository maintaining its own scheduler and cache.

## Agent workflow

Onboarding supplies a repo-root `./verify` wrapper that forwards arguments and exit status to
`node .agents/harness/verify-gate/cli.mjs run`. The Node command works without a global install.

| Invocation                        | When                                   | Required work                        | Default total budget                |
| --------------------------------- | -------------------------------------- | ------------------------------------ | ----------------------------------- |
| `./verify` or `./verify turn-end` | After a logical step                   | Fast commands                        | Aim for 5 seconds, limit 10 seconds |
| `./verify task-end`               | Before opening a PR, including a draft | Fast commands plus task-end commands | Aim for 2 minutes, limit 3 minutes  |

In tiered mode a checkbox tick and a host turn end both request `turn-end`. Preserve tick feedback,
turn-end blocking, exemptions and retry limits. An ordinary edit alone launches no checks. Keep
watching edits for ticks and attribution. Hosts cannot see every logical step: onboarding instructs
agents to run `./verify` explicitly when completing a step without a detectable tick or turn end.

Run `./verify task-end` explicitly before PR creation. A passing task-end run proves both levels.
Keep `verify-pass` for fast checks and existing push rules. Add `verify-task-end-pass` for PR rules.
The proof checks current content, effective config and resolved base under the lock. A fast pass
alone never grants it. No proof launches verification commands. The PR proof requires a clean local
checkout at the commit recorded by task-end. After committing previously verified work, rerun
task-end to bind the proof to HEAD; reuse unchanged checks. The proof has no PR arguments or remote
lookup. Onboarding installs a proof requirement for supported PR creation commands and instructs the
agent to confirm the intended head and target before opening the PR, including through APIs. Push the
verified HEAD explicitly, check the source branch (including forks) points to that commit, and use
the configured target. If either differs, check out the intended head or correct the base and verify
again. CI remains authoritative for remote changes.

## Repository contract

Use the existing `.agents/harness.json` section. Example commands belong to the target repository:

```json
{
  "verify-gate": {
    "base": "origin/main",
    "gates": {
      "turn-end": {
        "timeoutSeconds": 10,
        "commands": [
          { "id": "lint", "command": ["node", "scripts/lint-pending.mjs"] },
          { "id": "unit", "command": ["node", "scripts/test-related.mjs"] }
        ]
      },
      "task-end": {
        "timeoutSeconds": 180,
        "commands": [
          { "id": "build", "command": ["pnpm", "build"] },
          { "id": "types", "command": ["pnpm", "typecheck"] },
          { "id": "integration", "command": ["pnpm", "test:integration"], "dependsOn": ["build"] }
        ]
      }
    }
  }
}
```

Require both levels, nonempty command lists, globally unique IDs, nonempty argv arrays and positive
finite timeouts when supplied. Reject unknown keys, missing dependencies, cycles, fast commands
depending on task-end commands, and mixed legacy and tiered settings. Validate on `check` and run.
Keep common base, taskFiles and maxBlocks settings. Existing `command` configurations retain their
current triggers, editFiles, timeout, variables, CLI, proof and cache behavior. Upgrades do not
silently convert them. A legacy pass cannot seed tiered state. Migrate this repository separately
after a released tool is pinned; retain its dependency graph and any useful test-level caching.

## Execution and reporting

Expand the requested level into a set of commands. Start independent ready commands concurrently
from the repository root. A dependency must pass before its consumer starts. Let independent work
finish after failures; mark blocked dependents explicitly. Reuse a current command pass across
levels. Commands must check the same thing wherever invoked. Give checks with broader scope their
own ID. Commands requiring generated outputs must ensure those outputs exist on reuse, for example
by running an incremental build inside the consuming command. Ignored build output is outside the
gate's snapshot.

Use one deadline for lock wait, change detection, scheduling and final validation. Task-end uses
its own total budget, including outstanding fast work. Stop launching work on timeout, terminate
active process groups and allow bounded cleanup. Report contention, timeout, cancellation and
unstable inputs as incomplete; never certify them. Report each command's status, duration and
bounded failure output in declaration order. Identify failures by command ID and existing normalized
failure details so completion order cannot alter retry accounting. Charge each failing command
independently when blocking, counting the turn once toward the session cap. Fixing lint leaves the
unit failure count intact. Block while any failure has attempts left, subject to existing exemptions
and session limits. Never charge skipped dependents. Preserve existing hook event
fields and privacy limits, isolate phase files per command, and aggregate one hook run with elapsed
wall time. If commands pass but inputs move, the CLI exits nonzero and hooks issue a retry notice
without blocking or charging. Trace the discarded result locally; omit the aggregate verify-run
event for that incomplete attempt. Manual runs remain outside hook telemetry.

## What each command receives

- `VERIFY_BASE`: the resolved merge base with the configured target.
- `VERIFY_CHANGED_FILES`: in tiered mode, the complete current branch diff against that base,
  including local working-tree changes and nonignored untracked paths.
- `VERIFY_PENDING_FILES`: a private list of changes since **this command's** last successful
  snapshot. Both variables point to files of repo-relative paths, one per line. Reject ambiguous
  newline paths with a diagnostic. Preserve whitespace. Represent a rename as deletion plus addition.
- Keep the existing hook trigger values, including `task` for a tick. Manual requests use the
  existing manual trigger convention. Level selection determines command membership.

Compute one input snapshot under the worktree lock. On first use, pending equals the branch list.
Run uncached commands even if that list is empty. A missing merge base must never silently omit
committed work: require the base to be fetched or corrected before certifying a tiered run.
Compare subsequent snapshots across the **whole worktree**, including removals and reversions
that disappear from the branch diff. Reuse the gate's Git tree and conservative per-path stat
checks; a metadata-only rewrite may cause extra work. A commit alone with unchanged inputs and
merge base should preserve passes.

Keep atomic, versioned per-command records per worktree. Scope reuse to the branch, resolved base,
effective verification config and command identity. Store the last successful snapshot separately
from current eligibility for a proof. A failed command keeps its baseline and must retry even when
its pending list is empty. Never advance a blocked command. After a normal run, recheck inputs;
only publish successful records if inputs stayed stable, even if a sibling failed. Publish a level
proof only when every required command passed or has a valid current record. Invalidate stale
proofs on failure. Discard new results if inputs changed during execution.

On a branch switch, resolved merge-base change, invalid state or changed verification policy,
force broad verification before trusting a fresh
baseline. Signal this by omitting `VERIFY_PENDING_FILES`; consumers must run their full scope when
it is absent or unreadable. This applies to each command on its next invocation, including deferred
task-end checks. Keep fast commands small enough for this case. A fresh worktree with no prior state
starts with the branch diff. Keep this distinct from an existing empty list. A repository must
include relevant tracked settings, lockfiles, fixtures and test infrastructure in its selection
logic. The gate cannot infer dependency graphs, detect changes inside ignored installations or
assign partial credit within one failed command.

## Onboarding and acceptance

Update the verify-gate skill and the harness-setup reference together. Start with the target's CI
commands. Prefer native related-test selection, then repository-owned reverse dependency traversal.
Use pending paths as seeds, including changed tests themselves. Broaden on unknown paths, deleted
dependencies, shared config or incomplete graphs. Keep exhaustive checks in CI. Measure cold,
incremental and unchanged runs on the target repository, including Git overhead. Split or move
expensive work to meet the budgets; a timeout is a failure.

Verify these cases with injected clocks for deadlines and real Git worktrees for file selection:

1. Change A, pass, change B: each fast command sees only B. The first task-end-only command sees
   A and B. Repeating either level unchanged starts no command.
2. Lint passes B and unit fails B. Change C: lint receives C, unit receives B and C. Changing B
   must still select a shared test that already passed for A.
3. Cover untracked files, staged changes, deletion, rename, revert, branch switch, base movement,
   missing base, config edits, corrupt records, concurrent writers and separate worktrees.
4. Prove independent commands overlap, dependencies wait, failed prerequisites block descendants,
   and timeouts clean up children. Check that CLI and hooks agree on results and reuse.
5. Fast success alone cannot authorize PR creation. Task-end success covers both levels. Editing
   after a pass invalidates both proofs. Existing single-command repositories retain their behavior.

The builder chooses the internal module split, snapshot storage and deduplication format, scheduling
implementation and test fixtures. Update the owned specifications alongside implementation. No
separate distribution, language-specific dependency engine or remote PR service is in scope.
