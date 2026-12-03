# Retrospective — send-verify-run-events

## Wins

- The end-to-end tests run the built entries against real local OTLP receivers, so the
  contract is proven at the wire level: three triggers, all block-field variants, raw
  `intValue`/`stringValue` bodies, phases, and the stalled-receiver budget.
- Opus reviews caught three real defects before merge: a FIFO at the phase path could
  block the reader forever, one malformed handler record could silently drop a whole
  dispatch's records, and the "no process is started" tests could never fail because
  the sender swallows errors.
- The phase file is read before the pass record is recomputed, so a command cannot
  change its own pass decision through the file.
- The branch ended green (`pnpm run check`: 833 integration tests) with no regressions
  in the existing gate, runtime or rules suites.

## Misses

- The plan estimated M, ~600 lines; the branch is roughly 4.8k added lines, most of it
  tests, planning artifacts and generated copies. The estimate underweighted the
  host-path suite.
- Several tasks needed a fix round for test fidelity (a FIFO test that would hang, a
  no-spawn test that could not fail, a stalled-receiver bound measured from the wrong
  point). The first pass at a negative test was often too weak.
- The 32-record per-dispatch merged cap is enforced but not stated in the hook-runtime
  skill; only the per-call and 24 KiB caps are.
- The bad-record integration fixture uses `fields: []`, which did not throw under the
  old code; the unit test with `fields: null` is the one that reproduces the bug.

## Plan deviations

- Each task committed the generated assets and the installed `.agents/harness` copy at
  unchanged versions, because `build:check` and the vendored-copy test require the tree
  to match; Task 6 made the version bumps.
- The OpenCode send is defined to follow the dispatch result, not the synthetic
  turn-end message or queued context, because waiting for those would outlast the
  one-second budget. The requirement and design D3a were clarified to say so.
- The detached Claude payload is capped at 24 KiB to stay under OS command-line limits;
  records beyond it are dropped silently.
- The mkfifo regression test lives in the integration suite: the unit preload blocks
  external programs and Node has no built-in `mkfifo`.
- `emptyPhaseFile` also removes a stale non-regular file before writing, so a FIFO left
  by a crashed gate cannot block the next run.

## Skill/workflow compliance

- `subagent-driven-development`: one fresh implementer per task, a task review after
  each, a whole-branch review at the end, one fix wave and one scoped re-review.
- Reviews ran on Claude Opus as requested. The final review and the fix re-review ran
  at extra-high effort.
- No controller code fixes; every code change came from a reviewed implementer commit.

## Surprises

- A malformed telemetry record thrown inside `logRecords` was swallowed by
  `postRecords`, losing the whole batch rather than one record.
- The `hooked-rules` integration tests hardcode the tool version and break on every
  bump.
- The Claude API hit its five-hour limit during the first review; the delegate resumed
  after the reset.

## Promote candidates

- Negative-path tests must be able to fail: assert the call count, not that a throwing
  stub did not throw.
- Any new filesystem reader or writer on a hook path must handle non-regular files
  (FIFO, directory, unreadable) without blocking.
- Document every silent drop bound next to the contract it trims.
