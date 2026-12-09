## Why

The test "opencode: a three-file patch runs all three close to the deadline with a stalled receiver" fails
required checks of pull requests that did not touch it: its three runs share a 14 s deadline and sleep
13.5 s of it, so any load tips the third run into a timeout. Each failure costs a conductor run a wake and
a retry. Contributors also have no written rule for what to do with a timing test.

## What Changes

**The three-file patch test**
- From: three 4.5 s sleeps against the shared hook deadline, a control that the session-start report
  already satisfies, and a comparison of two empty texts.
- To: a command that records each file and prints a line, with a limit no run comes near; direct checks
  that the three files ran, that the result came before the report, and that the non-empty context text
  is the same with and without the receiver.
- Reason: the outcome must not depend on the machine's speed.
- Impact: non-breaking; test only.

**README**
- Adds a "Timing tests" section: run one test file alone, repeat a test under load, and a table of when to
  retry a check and when to fix the test.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `verify-run-events`: in "Reporting budget", the scenario for an edit of several files no longer asks for
  runs close to the deadline and states that the result comes before the report. The requirement text is
  unchanged.

## Impact

- `tests/integrations/verify-gate/telemetry.test.mts` (one test and one import), `README.md`, and the
  `verify-run-events` spec.
- No change to `src/`, `skills/*/assets/`, `.agents/harness/`, other tests or dependencies.
