## Why

This repository ships changes meant to make agentic development faster and cheaper, and no statistic carries a
harness or skill version, so their effect is unknown (0 of 369 measured sessions). This is the first task of
the accepted telemetry RFC: a session reports its versions to the receiver that already collects host
telemetry. It also produces the two contracts every other task of the RFC consumes.

## What Changes

- At the start of a root session, on Claude Code and OpenCode, the hook runtime posts one
  `harness.versions` OTLP log record to the receiver named in `~/.config/agent-harness/telemetry.json`.
- With no file, no address or an unreadable file, nothing is sent. A failed or slow post is dropped within
  1 second and never changes a hook result.
- Installing or updating any harness tool creates the settings file, without an address, when it is missing.
- New optional config key `hook-runtime.buildFiles`; when set, the event carries `build.config`.
- The hook runtime skill documents the event, the settings file and the key.
- Tool versions: `hook-runtime` 0.5.0, `verify-gate` 0.4.0, `hooked-rules` 0.5.0.

Out of scope: `harness.skills` on OpenCode and the release stamp
([#105](https://github.com/raidenyn/agentic-development-skills/issues/105)); anything in agent-stats or
server-config; the `harness.verify_run` event and the verify gate's behaviour; retries, queues or local event
files; new dependencies.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `agent-hook-runtime`: the runtime reports harness versions at session start and reads the telemetry
  settings file.
- `harness-tool-install`: install and update create the telemetry settings file; "a repeated install changes
  nothing" is limited to the repository.
- `node-test-suites`: tests run with a temporary home folder.
- `code-quality-checks`: a change to the isolation file selects every test.

## Impact

- Code: `src/shared/lib/telemetry.mts` (new), `src/shared/lib/install.mts`, `src/build.json`,
  `src/hook-runtime/` (`claude.mts`, `cli.mts`, `lib/opencode-dispatch.mts`, new `lib/versions.mts` and
  `lib/claude-release.mts`), generated assets and `.agents/harness/`.
- Tests: new unit and integration tests; a `HOME`-isolating preload used by the `package.json` test scripts and
  `scripts/affected.mts`, which the verify gate runs.
- Machines: install writes one file outside the repository. A session may make one request of about 800 bytes.
- Dependencies: none added.

## Design constraints

- **RFC:** https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md · **Milestone:** Versions on sessions
- **Task:** https://github.com/raidenyn/agentic-development-skills/issues/104
- **Decisions this task implements:** [Transport](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#decisions-to-approve), [Settings file](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#decisions-to-approve), [Versions content](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#decisions-to-approve), [Additions from the report](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#decisions-to-approve)
- **Contracts:** [Harness event](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#harness-event) (provisional), produced · [Settings file](https://github.com/raidenyn/agentic-development-skills/blob/main/openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md#settings-file) (frozen), produced
- **Conditions:** none
- **Rule:** Follow the frozen contracts and agreed decisions as written. If one turns out wrong, stop and propose a follow-up RFC. Do not diverge in this change's own design.
