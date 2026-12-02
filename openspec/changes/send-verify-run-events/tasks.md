## 1. Shared sender

- [ ] 1.1 Widen `HarnessEventRecord` (number fields, optional `timeMs`); `logRecords` writes numbers as `intValue`, drops non-finite numbers, uses a finite positive truncated `timeMs`; `logRecord` and `postEvent` delegate to `logRecords`/`postRecords`; unit tests show `harness.versions` output unchanged

## 2. Hook runtime: trigger time and reports

- [ ] 2.1 Add optional `receivedAt`, `hostCreatedAt` and `report` to `HandlerContext`, `received` to `DispatchOptions` and `reports` to `DispatchResult`; set them in `handlerContext`, merge reports per dispatch, carry the times in the supervisor's `contextData`, and forward a worker `report` message like `trace`
- [ ] 2.2 Pass `{receivedAt: opts.start}` from the Claude Code entry, the recorded `Received` from OpenCode `run` (queued turn ends keep their completion's times) and the hook entry time from OpenCode tool hooks; keep `hostCreatedAt` only when finite and positive; proofs cannot report
- [ ] 2.3 Claude Code: `startSender` after the output is written and before exit, only when the settings give an endpoint, on `send.mts` (path extension from the running module); delegated calls send the delegate's reports; `send.mts` reads the settings itself and exits at `deadlineAt`; add the `RUNTIME_EDGES` entry
- [ ] 2.4 OpenCode: `sendReports` after the trace, deferred one timer turn, posting in process; never spawns
- [ ] 2.5 Runtime tests: in-process and worker handlers see the times and their reports reach `DispatchResult.reports`; late reports are dropped; an OpenCode queued turn end keeps `hostCreatedAt` for delayed receipt and delayed execution

## 3. Verify gate: timing and phases

- [ ] 3.1 `attempt` measures `durationMs` around `runCommand` only and returns `exitKind` on every run that started the command, including the aborted result
- [ ] 3.2 Add `src/verify-gate/lib/phases.mts` (reader and `phases` encoding per the contract) with unit tests: invalid line, unknown phase, `cached`, rounding and cap, more than 32 lines, missing file, byte bound
- [ ] 3.3 `runGate` takes optional `phasesFile`: empty it before the command, set or unset `VERIFY_PHASES_FILE`, read and remove it after, all under the lock; `cli.mjs run` passes none

## 4. Verify gate: records

- [ ] 4.1 Add `src/verify-gate/lib/report.mts`: build a record from a gate result, trigger, context and charge (`block_n`/`block_limit` rules, `time_source`, time); unit tests per case
- [ ] 4.2 Wire `handle` through `withRecords` so `afterTool` (task and every edit file) and `turnEnd` (charge, subagents) only push records and `ctx.report` is called once per hook call on every return path
- [ ] 4.3 Integration test `tests/integrations/verify-gate/telemetry.test.mts` with a local receiver: task, edit and turn-end records with `duration_ms`; skipped, contended, `cli.mjs run` and no-settings send nothing; `duration_ms` of a sleeping command excludes lock wait; block fields for charged, `maxBlocks`, session cap, busy and subagents; raw request body shows the OTLP envelope and value variants of `harness.verify_run` and `harness.versions`; phases end to end
- [ ] 4.4 Host-path tests with a stalled receiver: Claude Code hook command exits with its decision while stalled; OpenCode dispatcher gets the result while stalled, sent records carry `timeUnixNano`/`time_source` = `host` for a queued turn end (delayed receipt and delayed execution) and `receipt-late` without `created`; several-file OpenCode `patch` near the deadline; worker-path `timeout` record; worker retired at the deadline sends nothing; reporting adds at most 1 second

## 5. This repository's verify command

- [ ] 5.1 Add `scripts/verify-phases.mts` (phase of an argv, `PhaseLog` that never throws) with unit tests
- [ ] 5.2 Write executed lines from `run` and cached lines from `recordedPlan` (units dropped by a usable record, per phase); one `other` line for the `pnpm run check` fallback; start checks without `VERIFY_PHASES_FILE`
- [ ] 5.3 Extend `tests/integrations/scripts/verify.test.mts`: a fixture mixing executed, cached and unselected checks and files; every `runNode` call sets `VERIFY_PHASES_FILE` explicitly; a nested run leaves the outer file alone; nothing written without the variable; unchanged exit code and output with an unwritable path

## 6. Docs, versions, checks and the pull request

- [ ] 6.1 Document `VERIFY_PHASES_FILE`, its line format, which runs send `harness.verify_run` and the meaning of `block_n` in `skills/agent-harness-verify-gate/SKILL.md`; add `receivedAt`, `hostCreatedAt` and `report` to the handler context in `skills/agent-harness-hook-runtime/SKILL.md`
- [ ] 6.2 Bump `version` in `src/hook-runtime/tool.json`, `src/hooked-rules/tool.json` and `src/verify-gate/tool.json`; run `pnpm run harness:update`
- [ ] 6.3 `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` pass
- [ ] 6.4 The pull request reports each acceptance criterion with its evidence, names the producer's contract tests (phase reader and record unit tests, the raw-body integration test), and lists the contracts and areas changed, differences from the task, size against the estimate, effects on later tasks and discovered work

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
