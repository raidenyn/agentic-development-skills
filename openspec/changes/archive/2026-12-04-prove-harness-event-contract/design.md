## Context

Records are built in `src/verify-gate/lib/report.mts` (`runRecord`, `timeOf`) and
`src/hook-runtime/lib/versions.mts` (`versionFields`, `reportSessionStart`), serialized by `logRecords` and
posted by `postRecords` in `src/shared/lib/telemetry.mts`; `src/hook-runtime/send.mts` posts verify records
after the hook answers. The `phases` attribute comes from `encodePhases` in `src/verify-gate/lib/phases.mts`,
which reads the phase file lines `{"phase","ms","ok","cached"?}`. Existing tests cover the envelope and
several values (`src/shared/lib/telemetry.test.mts`, `src/verify-gate/lib/report.test.mts`,
`tests/integrations/verify-gate/telemetry.test.mts`); attempt 1's matrix lists 19 cells no test proves.
The consumer is agent-stats in raidenyn/server-config, whose contract tests (server-config#17) will read
this change's example records.

## Goals / Non-Goals

**Goals:** one checked-in contract; a test per field and value against the real serializer; shared example
bodies; a guard that makes any contract or contract-test change loud and demands a raised `event.version`
for a non-additive one.

**Non-Goals:** changing what is sent; agent-stats tests; freezing names; editing the RFC; new dependencies.

## Decisions

### D1. Contract file: `contracts/harness-events/contract.json`

One JSON object:

```json
{
  "eventVersion": 1,
  "envelope": { "path": "/v1/logs", "resource": {"service.name": "agent-harness"}, "scope": "agent-harness",
                "body": "event name as stringValue", "timeUnixNano": "event time in ms + 000000",
                "types": {"int": "intValue as decimal string", "string": "stringValue"} },
  "events": {
    "harness.versions":   { "attributes": { "<key>": { "type": "string|int", "presence": "always|optional", "values": ["..."] | null, "rule": "text" } } },
    "harness.verify_run": { "attributes": { ... },
                            "notSent": [ { "rule": "text", "values": { "status": ["skipped", "contended"] } },
                                         { "rule": "cut off at the hook deadline", "values": { "exit_kind": ["aborted"] } } ] }
  },
  "phaseReport": { "line": {...}, "names": ["build","test","lint","typecheck","other"], "entry": "phase:ms:ok[:cached]",
                   "maxEntries": 32, "maxMs": 86400000 }
}
```

`values` lists a fixed set (`trigger`, `status`, `exit_kind`, `time_source`, `agent.host`, `event.name`,
`event.version`); free values (`session.id`, hashes, `harness.tools`, `phases`) carry `values: null` and a
`rule` text. `notSent` is always an array of `{rule, values?}` (the same shape on both events).
`timeUnixNano` is the trigger time for `harness.verify_run` (from `timeOf`) and the send time for
`harness.versions` (`reportSessionStart` passes no `timeMs`); the envelope says so per event. Presence rules: `block_n` only on a charged turn-end block, `block_limit` only on a refused
turn-end block, `phases` only when the phase file had a valid line, `harness.*` and `build.config` absent
when their source cannot be read. Written from the code, which wins over the RFC; differences go to the PR.
`README.md` beside it explains the same for people and how to consume and acknowledge.
Alternatives: Markdown only (not machine-checkable), JSON Schema (needs a validator to be useful).

### D2. Example records: `contracts/harness-events/examples/`

`examples/<event.name>/<field>-<value>.json` (for example `exit_kind-signal.json`, `phases-capped.json`,
`block_n-present.json`, `phases-absent.json`, `agent.host-opencode.json`; `default.json`, `all-fields.json`
and `no-optional-fields.json` for the multi-value cases) is the exact body `postRecords` posts for one record, `JSON.stringify(body, null, 2) + "\n"`.
Inputs are fixed so bodies are byte-stable: time 1767225600000 ms, session `ses-example`, agent `main`
unless the case is the subagent one (`agent-example`), host `claude-code` unless the case needs `opencode`,
`duration_ms` 1234, hashes from a fixture tree written from fixed strings. Verify-run cases default to
`receivedAt` (giving `time_source` `receipt`, which is what Claude Code produces); the `time_source` `host`
and `receipt-late` cases use host `opencode`, the only host that gives a host time or a late receipt. `examples/index.json` lists
`{file, event, field, value?, absent?}` rows (`value` omitted when `absent: true`), several per file when one body proves several values (`absent: true` for a case proving an optional attribute is
left out) and one `{file: null, event, field, value, note: "never sent"}` row per value of every `notSent`
entry (`status` `skipped` and `contended`, `exit_kind` `aborted`); `notSent` entries without `values`
(untimed result, non-`main` agent, compact, no endpoint) are proved by tests, not index rows.
A `phases` row's `value` is the whole posted string (for example `build:5:1`); the unit test also asserts
that every `phaseReport.names` entry and both cached flags `:0` and `:1` occur in some `phases` row.
Required rows: `harness.versions/all-fields.json` proves `harness.tools`, `harness.config`, `harness.skills` and
`build.config` present; `harness.versions/no-optional-fields.json` proves those four absent; the default verify case
(`harness.verify_run/default.json`: edit, passed, exit, receipt) proves `event.name`, `event.version`, `session.id`,
`agent.id` `main`, `agent.host` `claude-code`, `duration_ms`, `time_source` `receipt`, and `block_n`,
`block_limit` and `phases` absent; both events' bodies prove `event.name`.
Cases: one per allowed value of every fixed-set field, one per optional attribute present and absent, the
phase names each once, `cached` `0` and `1`, and two `harness.versions`: `all-fields` (host `opencode`, a
home with the stamped OpenCode skill cache `.cache/opencode/skills/c1/demo/SKILL.md` whose `metadata`
stamps `agentic-development-skills-release: "0.9.0"`, as in `tests/integrations/hook-runtime/telemetry.test.mts`,
so `harness.skills` is present) and `no-optional-fields` (an empty repository, host `claude-code`).

### D3. Tests: `node:test` only

- `src/shared/lib/harness-contract.test.mts` (unit, built-ins only): for each example case, produces the
  posted body with the real code and `deepEqual`s it with the example file. Verify-run cases: `runRecord`
  with a `GateResult` and `HandlerContext` (`phases` from `encodePhases` on phase lines), posted with
  `postRecords` and a capturing `send`. Versions cases: `reportSessionStart` itself, with `env.HOME` set to a
  temporary home whose `telemetry.json` has an `endpoint`, a capturing `send`, `agentId` `main`, and
  `Date.now` pinned with `mock.method(Date, 'now', () => 1767225600000)` for that case only, because
  `postRecords` stamps the send time when the record has no `timeMs`. Paths are found from
  `import.meta.dirname`, never the working directory (the file also runs under `test:tools` on Node 24). It also checks that every
  `contract.json` attribute and fixed value has at least one case in `index.json`, and that every case's
  attribute appears in the contract with the right type.
- `tests/integrations/verify-gate/contract.test.mts`: built hook entries against a recording receiver
  (pattern of `telemetry.test.mts`): `exit_kind` `signal` (command kills itself with SIGKILL), `spawn-error`
  (command path does not exist), `timeout`, the `task` trigger, a subagent edit (`PostToolUse-Write-agent`
  fixture, after `PreToolUse-Write-agent`) giving a non-`main` `agent.id`, a phase file with `build`, `typecheck`, an unknown name (→
  `other`) and `cached` `false`; `aborted`: the deadline case sends no record. Each asserts raw attribute
  objects (`{stringValue: ...}`), not just types.
- `tests/integrations/hook-runtime/contract.test.mts`: `SessionStart-startup` with `buildFiles` configured
  posts `build.config` equal to the hash computed from the fixture.
- The unit test also checks that each index row is true: a row with a file has attribute `field` with value
  `value` (`stringValue` or `intValue`) in its example body, and an `absent` row lacks the attribute. It
  checks that every posted `event.version` equals `{intValue: String(contract.eventVersion)}` and that the
  contract's `event.version` values are `[String(eventVersion)]`, so raising `eventVersion` in the contract
  alone fails until the code sends the new version.
- Each example comparison carries an assertion message with the guard's duty text (`checkMessage` of
  `scripts/harness-contract.mts` is not imported, since shipped-tool tests run alone on Node 24; the text is
  a constant in the test, kept equal by a unit test of the guard), so a rename in the sending code fails
  with the duty in view.
- The contract tests keep their helpers local (no new shared helper module), so the fingerprint covers the
  contract test files and the fixtures they read; shared `tests/support` modules and built assets are not
  fingerprinted.
- The unit test keeps a write mode (`HARNESS_CONTRACT_WRITE=1` writes the examples and `index.json` instead of
  comparing). That is the silent regeneration Alternative C was rejected for, so it is accepted only because
  the guard (D4) fingerprints every example: a regenerated file fails `check` until acknowledged.
- If a test shows the code differs from the written contract, stop (task rule): do not adjust the code.

### D4. Guard: `scripts/harness-contract.mts`

- `fingerprint` = sha256 over the sorted list of `path\nsha256(content)\n` for `contracts/harness-events/contract.json`,
  `contracts/harness-events/examples/**`, the three contract test files, `scripts/harness-contract.mts` and
  the Claude fixtures those tests read (see Risks).
  `acknowledged.json` is `{fingerprint, files: {<path>: <sha256>}, note}`; `files` lets `check` name what changed.
- `check`: (a) fingerprint ≠ `acknowledged.json.fingerprint` → exit 1 with the message
  "harness event contract changed: <files>. Tell the user before going on: this change may break comparison
  with harness events already stored and the agent-stats parser (raidenyn/server-config). A removed or renamed
  field or value, or a changed type, needs a raised eventVersion. After the user agreed, run
  `node scripts/harness-contract.mts acknowledge --note \"<what you told the user>\"`."
  (b) `contract.json` versus `git show <merge-base origin/main>:contracts/harness-events/contract.json`
  a removed event, attribute or value, a changed `type`, a `presence` change from `always`, a removed
  `phaseReport.names` entry, a changed `phaseReport.entry` or `line`, a lowered `maxEntries` or `maxMs`, or a
  changed `envelope` key → exit 1 unless
  `eventVersion` rose; additions pass. The base defaults to the merge base with `origin/main`; `--base <ref>`
  overrides it (used by the demonstration, since `main` has no contract until this change merges). When a
  `git` call fails (CI's shallow checkout has no `origin/main`) or the base has no contract file, the base
  comparison is skipped and says so on stderr; the fingerprint part still runs.
- `acknowledge --note <text>`: requires a non-empty note, writes `{fingerprint, files, note}`.
- Wiring: `package.json` gets `"contract:check": "node scripts/harness-contract.mts check"` and `check` runs it
  after the tests; `scripts/affected.mts` exports `CONTRACT_CHECK` and `fullUnits()` in `scripts/verify.mts`
  includes it (task and turn-end runs with a pass record use those units, not `pnpm run check`);
  `scripts/affected.mts` also adds that argv when a changed file is a contract test or
  `scripts/harness-contract.mts`. `contracts/harness-events/` stays unknown to `isKnown`, so a change there
  falls back to the full checks in full mode (which run the unit contract test too); in edit mode a path
  under it adds `CONTRACT_CHECK` and `src/shared/lib/harness-contract.test.mts`. A change to the sending code
  is caught by the contract tests, which the import graph already selects; the check itself reads only the
  contract set.
- Hooked rule `.agents/hooked-rules/repo-harness-event-contract.md`, gate-only (no `skills`: a rule already
  delivered at a skill never denies, which would skip the gate on the normal apply path), `gates` matching `node scripts/harness-contract.mts acknowledge` at a command position: a gate denies the
  first matching call with the rule's text, so the duty arrives before the acknowledgement, and the retry
  passes. No `commands` entry: a command moment fires only after success, too late. Pointer block refreshed with `node .agents/harness/hooked-rules/cli.mjs pointers` (write form).
- Git calls go through an injectable runner (`main(argv, {root, git})`); a thrown or failed call skips the
  base comparison. Unit tests pass a fake runner (the unit preload forbids child processes).
- Pure logic (fingerprint, diff of two contracts) lives in small functions with a unit test
  `scripts/harness-contract.test.mts`; the git and file reads stay in the CLI wrapper.

## Risks / Trade-offs

- [The fingerprint changes on a harmless test refactor] → acknowledging is one command with a note; that is
  the intended friction.
- [Example bytes depend on hashes of fixture files] → fixtures are created in the test from fixed strings.
- [A Claude fixture the integration contract tests read changes what they prove] → those fixtures are in
  the fingerprinted set; the exact list is `CONTRACT_FILES` (plan Task 5), and the guard's unit test checks
  that every fixture name the two integration contract test files read is in it. Fixtures are global paths in `scripts/affected.mts`,
  so a fixture edit is covered only by the full checks (which include the guard), not by edit-mode selection.
- [An agent acknowledges without telling the user] → the note is required and lands in the diff; the
  hooked rule and the check message both state the duty. A mechanical guarantee is impossible.
- [A test shows the code differs from the contract as first written] → the contract is written from the
  code; a real mismatch stops the task as the task says.

## Migration Plan

None: new files and checks only. Rollback is reverting the PR.

## Open Questions

None.
