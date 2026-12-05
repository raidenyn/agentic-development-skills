## Why

The harness event contract rule tells an agent to tell the user what a contract change may break
before `acknowledge`, but an unattended conductor run has nobody to tell, so its notes claim a
conversation that never happened (issue #150). And the guard runs after every edit of a contract file,
failing each edit until the next acknowledgement, which pushes agents to acknowledge early and often
instead of once the change is settled.

## What Changes

**Contract guard on edits**
- From: an edit of a contract file, a contract test, the guard or a file under
  `contracts/harness-events/` runs `node scripts/harness-contract.mts check` in the verify command.
- To: edits do not run the guard; an edit under `contracts/harness-events/` still runs
  `src/shared/lib/harness-contract.test.mts`. The guard runs in the full verify run (turn end, ticked
  task, and so before a push, which needs a passing verify), in `pnpm run check` and in PR CI.
- Reason: the issue's expected behaviour; acknowledgement should follow a settled change.
- Impact: non-breaking; an unacknowledged change still fails at turn end, push and CI.

**Unattended acknowledgement**
- From: the rule only says to tell the user before `acknowledge`.
- To: in a conductor run, the agent writes what the change may break under "Decided without you" in the
  change's `brainstorm.md` (which reaches the PR body; and the PR body itself once it exists) and passes the
  same text as `--note`, acknowledging when a full verify run blocks rather than after each edit; a change
  that needs a raised `eventVersion` stops by the decision policy.
- Reason: the owner reads the PR at approval; that is where an unattended run tells them.
- Impact: non-breaking; outside a conductor run nothing changes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `harness-event-contract`: "The guard runs in the standard checks" drops the edit trigger; a new
  requirement "Unattended acknowledgement" gives the rule its conductor-run path.

## Impact

- `scripts/affected.mts` (`staticChecks`) and `scripts/affected.test.mts`.
- `.agents/hooked-rules/repo-harness-event-contract.md`.
- `contracts/harness-events/README.md` ("Changing the contract").
- No change to `scripts/harness-contract.mts`, the contract, its examples or tests, so no
  acknowledgement is needed.
