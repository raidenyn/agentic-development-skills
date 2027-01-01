# Harness event contract

This folder is the checked-in wire contract of the five events the harness sends to the telemetry
receiver, `harness.versions`, `harness.verify_run`, `harness.rule`, `harness.usage` and
`harness.unknown_call`, and of the Verify phase report the verify
command writes for the gate. It is written from the code on `main`, which wins over the RFC: see
`openspec/changes/archive/2026-12-04-prove-harness-event-contract/rfc-differences.md`.

- `contract.json` is the machine-readable source: the OTLP envelope, every attribute of each event
  with its OTLP type, allowed values (or a value rule), and its presence rule, the records that are
  never sent, and the phase-file line and `phases` entry formats.
- `examples/` holds the exact JSON body `postRecords` posts for one record per case, built from fixed
  inputs, and `examples/index.json` names the field and value each case proves.
- `acknowledged.json` (written by the guard) is the fingerprint that makes any change here loud.

`contract.json` is authoritative. This README explains the same contract for people; it is prose and
is not machine-checked.

## Envelope

Every event is one OTLP/HTTP JSON log record posted to `<endpoint>/v1/logs`.

| Part                        | Value                                                                                                                                                         |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resource.attributes`       | `service.name` = `agent-harness`                                                                                                                              |
| `scopeLogs[].scope.name`    | `agent-harness`                                                                                                                                               |
| `logRecords[].body`         | the event name as a `stringValue`                                                                                                                             |
| `logRecords[].timeUnixNano` | the event time in integer milliseconds + `000000`, as a decimal string: the declaration is `kind` = `milliseconds-plus-000000` with per-event `sources` below |
| `logRecords[].attributes`   | the attributes below, encoded as `stringValue` or `intValue` (an `intValue` is a decimal string)                                                              |

The time is per event, and `contract.json` names each event's source:

- `harness.verify_run` (`sources` `record`): the trigger time `timeOf` recorded, stored as the
  record's `timeMs`: a finite and positive `hostCreatedAt`, else a finite and positive `receivedAt`,
  else the fallback clock at record build. An invalid but present `hostCreatedAt` takes the non-host
  path.
- `harness.versions` (`sources` `send`): the send time (`Date.now` when `postRecords` serializes),
  because `reportSessionStart` passes no `timeMs`.
- `harness.rule` (`timeSource` `record`): the host's event time when finite and positive, else the
  receipt time when that is, else the clock at record build.

- `harness.usage` (`timeSource` `record`): the time of the newest model response in the record.
- `harness.unknown_call` (`timeSource` `record`): the time of the recovery, at the session's start.

`harness.rule`, `harness.usage` and `harness.unknown_call` state their source in their own event entry and not in `envelope.timeUnixNano.sources`: a
changed envelope key needs a raised `eventVersion`, and adding an event must not.

In every case `postRecords` truncates the record's `timeMs` and substitutes its own send time when the
original is not finite and positive or the truncation is not a safe integer.

Several records may share one POST; each record carries its own `body`, time and attributes.

## Attributes

All attributes are strings except the `int` ones. `values` in `contract.json` is a fixed set; `null`
means a free value governed by its rule.

### All events

| Attribute       | Type   | Presence | Values                             | Rule                                                                  |
| --------------- | ------ | -------- | ---------------------------------- | --------------------------------------------------------------------- |
| `event.name`    | string | always   | the event's own name               | The record name.                                                      |
| `event.version` | int    | always   | `1`                                | The wire event version; it must equal `contract.json` `eventVersion`. |
| `session.id`    | string | always   | free                               | The root session id as the host reports it.                           |
| `agent.id`      | string | always   | free                               | `main` for a root agent, else the subagent id.                        |
| `agent.host`    | string | always   | `claude-code`, `opencode`, `codex` | The host that ran the hook. `harness.usage` is not sent from `codex`. |

### `harness.versions`

| Attribute        | Type   | Presence | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------- | ------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `harness.tools`  | string | optional | The tools in `.agents/harness/lock.json` as `name@version`, sorted by tool name and joined by `,`. Absent when the lock is missing, unreadable, not a regular file, holds unparseable JSON or a malformed `tools` map (not an object), has no tools, or a tool version is not a string or is empty. `modules/hook-runtime/src/hook-runtime/lib/versions.test.mts` proves the broken-lock case (`a broken lock leaves out harness.tools ...`).                                                                                                                                                                                                                                                               |
| `harness.config` | string | optional | The first 12 hex digits of sha256 over the raw bytes of `.agents/harness.json`. Absent when the file is missing or unreadable.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `harness.skills` | string | optional | The release of the installed skill set. On Claude Code the records come from `$CLAUDE_CONFIG_DIR/plugins/installed_plugins.json`, else `~/.claude/plugins/installed_plugins.json`; within each matching `@agentic-development-skills` plugin, records for this repository win over records without a `projectPath`, and the releases combined from all such plugins must agree on one valid `major.minor.patch` release, else the field is absent. On OpenCode the value is the newest valid release stamped into the `metadata` of a cached `SKILL.md`, ignoring entries that are not releases; it is absent when the cache holds none. Absent when the host keeps no readable record or gives no release. |
| `build.config`   | string | optional | The first 12 hex digits of sha256 over the sorted, deduplicated `path\nsha256(file)\n` lines of `hook-runtime.buildFiles` in `.agents/harness.json`. Absent when the list is absent or invalid, a path is missing, outside the repository or not a regular file, or the read fails.                                                                                                                                                                                                                                                                                                                                                                                                                         |

### `harness.verify_run`

| Attribute       | Type   | Presence | Values                                     | Rule                                                                                                                                                                                                                                                                              |
| --------------- | ------ | -------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `trigger`       | string | always   | `edit`, `task`, `turn-end`                 | What started the gate run.                                                                                                                                                                                                                                                        |
| `status`        | string | always   | `passed`, `failed`                         | `passed` only when `exit_kind` is `exit` and the process exited 0; `failed` otherwise, including a command that failed to start (`spawn-error`). A run the gate never attempted (`skipped`, `contended`) sends nothing.                                                           |
| `exit_kind`     | string | always   | `exit`, `timeout`, `signal`, `spawn-error` | A normal process exit, the run's timeout, a signal, or a command that could not be started. A failed launch is still a sent `failed` run. `aborted` is never sent.                                                                                                                |
| `duration_ms`   | int    | always   | free                                       | The wall time of the command run only (`runCommand`), from just before it starts to just after it returns, rounded to integer milliseconds; it excludes the lock wait, content-key and changed-file work, phase-file reading and pass/block bookkeeping.                          |
| `block_n`       | int    | optional | free                                       | Turn end only, when the failure was charged: the number of this block, counting earlier charges with the same failure identity. Absent for other triggers, a busy counter, or a refused block.                                                                                    |
| `block_limit`   | int    | optional | free                                       | Turn end only, when the failure was not charged because a limit was reached: either `maxBlocks` or the session backstop. Absent for other triggers, a busy counter, or an accepted block.                                                                                         |
| `flagged_files` | int    | optional | free                                       | Only on a passed run that does not count, because guarded items changed after verification failed: their number, encoded as intValue, a decimal string. Such a run carries no block field, also when it blocked the turn end.                                                     |
| `phases`        | string | optional | free                                       | The valid phase file entries joined by `,` in file order, at most `maxEntries`, read from at most the first `maxBytes` (1 MiB) of a regular file. Absent when the file is missing, unreadable, not a regular file, or has no valid line; valid lines past 1 MiB are ignored.      |
| `time_source`   | string | always   | `host`, `receipt`, `receipt-late`          | `host` when the hook context carried a finite and positive `hostCreatedAt` (an invalid but present value takes the non-host path). Otherwise `receipt`, or `receipt-late` for an OpenCode turn end without usable `hostCreatedAt`; the fallback clock does not change the source. |

### `harness.rule`

| Attribute | Type   | Presence | Values                                                 | Rule                                                                                                                                                                           |
| --------- | ------ | -------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `rule`    | string | always   | free                                                   | The rule file's name without `.md`.                                                                                                                                            |
| `moment`  | string | always   | `skill`, `command`, `gate`, `proof`, `protect`, `stop` | `gate` is a gate without `requires`, `proof` a gate with it.                                                                                                                   |
| `outcome` | string | always   | `delivered`, `denied`, `passed`, `blocked`             | `skill`, `command`: `delivered`. `gate`, `proof`: `denied` or `passed` (this rule let the command go). `protect`: `denied`. `stop`: `blocked` (a host may still supersede it). |

### `harness.usage`

One record per model for the responses a turn end added to the local usage ledger. Each record holds only what was added since the record before it, so a reader sums records.

| Attribute            | Type   | Presence | Rule                                                                                                        |
| -------------------- | ------ | -------- | ----------------------------------------------------------------------------------------------------------- |
| `model`              | string | always   | The model as the host names it, or `unknown`.                                                               |
| `source`             | string | always   | `transcript` (Claude Code) or `events` (OpenCode).                                                          |
| `responses`          | int    | always   | The model responses in this record.                                                                         |
| `input_tokens`       | int    | always   | Input neither read from nor written to a cache.                                                             |
| `cache_read_tokens`  | int    | always   | Input read from a cache.                                                                                    |
| `cache_write_tokens` | int    | always   | Input written to a cache.                                                                                   |
| `output_tokens`      | int    | always   | Output, thinking included.                                                                                  |
| `cost_microusd`      | int    | optional | The cost the host logged, in millionths of a US dollar; absent unless every response in the record has one. |

The four token attributes are disjoint and add up to the record's total.

### `harness.unknown_call`

One record per tool call that had started without a recorded result and was found at a root session's start.

| Attribute     | Type   | Presence | Values                   | Rule                                                                                                                     |
| ------------- | ------ | -------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `tool`        | string | always   | free                     | The tool's name as the host gives it.                                                                                    |
| `kind`        | string | always   | `shell`, `edit`, `other` | The kind of the recorded call.                                                                                           |
| `age_ms`      | int    | always   | free                     | Milliseconds from the start of the call to the recovery, at least 0.                                                     |
| `reported_by` | string | always   | `runtime`, `host`        | `runtime`: the runtime's notice covers the call. `host`: the notice left it out because the host tells the model itself. |

No attribute carries the call's input.

## Never sent

The `notSent` array of each event lists records the code builds or decides not to build but never
posts. Each entry is `{rule, values?}`.

`harness.versions`:

- a `SessionStart` whose agent id is not `main` (a subagent);
- a `SessionStart` after compaction (`afterCompact`);
- no usable `endpoint` in `~/.config/agent-harness/telemetry.json`. The endpoint is usable only when
  that path is a regular file, parses as an object with a string `endpoint`, and the value is an
  http(s) URL without embedded credentials;
- preparation of the record uses up the 900 ms send budget, leaving no time before the request.

`harness.verify_run`:

- `status` `skipped` (the pass record proves the tree unchanged) or `contended` (the gate lock never
  came free): the gate never attempted the command. A command that failed to start is a sent `failed`
  run with `exit_kind` `spawn-error`;
- an untimed result (`durationMs` is not a finite number);
- `exit_kind` `aborted`: the hook deadline cut the run off and the runtime drops the record;
- no usable endpoint in `~/.config/agent-harness/telemetry.json`, by the same rule as above;
- the sender finds the report deadline already passed.

`harness.rule`:

- a rule that did not act: no match, already delivered, or left out by the text cap, in a stop block too;
- a plug-in guard's denial, because no rule made it;
- an event that expired or failed before its answer;
- no usable endpoint, or a report deadline already passed, as above.

`harness.unknown_call`:

- a session start without a recorded call;
- a session start after a compaction on Claude Code and Codex, or the start of a subagent;
- a call of kind `read` or `skill`, or one that was denied;
- a call whose result arrived, or whose agent's turn ended;
- a session that is never resumed;
- no usable endpoint, or a report deadline already passed, as above.

`harness.usage`:

- a turn end that adds no response to the usage ledger;
- a ledger that cannot be written;
- a response without a valid input or output count, which is left out;
- no usable endpoint, or a report deadline already passed, as above.

## Phase report

The gate sets `VERIFY_PHASES_FILE`. The verify command may append one JSON line per phase:

```json
{"phase": "build", "ms": 1200, "ok": true, "cached": false}
```

- `line` declares each field:

  | Field    | Type    | Required | Rule                                                                                                                                                                  |
  | -------- | ------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `phase`  | string  | no       | one of `phaseReport.names` (the single authoritative name list); any other name becomes `fallback` (`other`), and a missing or non-string phase also becomes `other`. |
  | `ms`     | number  | yes      | finite and `>= min` (0); `round`ed and capped at `max` (`maxMs`, 86 400 000). Any other value rejects the whole line.                                                 |
  | `ok`     | boolean | yes      | any other value rejects the whole line.                                                                                                                               |
  | `cached` | boolean | no       | a present non-boolean value rejects the whole line.                                                                                                                   |

`phaseReport.names` is the one authoritative list of names; `line.phase.valuesFrom` points at it, so
adding a name changes only `names`. A missing or non-string `phase` is not an error: the reader
defaults it to `other`.

The gate reads at most the first `maxBytes` (1 MiB) of a regular file. A missing, unreadable or
non-regular file yields no phases, and valid lines past 1 MiB are ignored. It reads the valid lines
in file order, keeps at most `maxEntries` (32), and joins them into the `phases` attribute as
`phase:ms:ok[:cached]`, where `ok` and `cached` are `1` for true and `0` for false. The `:cached`
part appears only when the line had a boolean `cached`. The complete `phaseReport` object (`line`,
`names`, `entry`, `entryRule`, `maxEntries`, `maxMs`, `maxBytes`, `readRule`) is in `contract.json`.

## Examples

```text
examples/
  index.json
  harness.rule/<case>.json
  harness.unknown_call/<case>.json
  harness.usage/<case>.json
  harness.verify_run/<case>.json
  harness.versions/<case>.json
```

Each file is the exact body `postRecords` posts for one record, pretty-printed with two spaces and a
final newline. Inputs are fixed so the bytes are stable: session `ses-example`, agent `main` (the
subagent case uses `agent-example`), host `claude-code` (`opencode` for the host and `time_source`
cases and `harness.versions/all-fields`, `codex` for the `agent.host-codex` cases), `duration_ms` `1234`. Times are distinct so the source is
visible: the `harness.versions` cases take the serializer's send time `1767225605000` ms while the
reporter's preparation clock is `1767225600000`; the verify cases take the trigger time from
`receivedAt` `1767225600000` (`time_source` `receipt`, what Claude Code produces), except the
`time_source` `host` case, whose host clock is `1767225600037` ms. The `harness.rule` cases use the rule
`example-rule.md` and the receipt time, except `agent.host-opencode` and `agent.host-codex`, whose
host clock is `1767225600037` ms.

`examples/index.json` is a list of rows:

```json
[
  {"file": "harness.verify_run/default.json", "event": "harness.verify_run", "field": "agent.id", "value": "main"},
  {"file": "harness.verify_run/phases-absent.json", "event": "harness.verify_run", "field": "phases", "absent": true},
  {"file": null, "event": "harness.verify_run", "field": "status", "value": "skipped", "note": "never sent"}
]
```

- `file` is relative to `examples/`.
- `value` is omitted when `absent` is true; `absent` proves an optional attribute is left out.
- One body may prove several values, so several rows may name the same file.
- `file: null` with `note: "never sent"` names a value of a `notSent` entry that has `values`.
  `notSent` entries without `values` are proved by tests, not by index rows.
- A `phases` row's `value` is the whole posted string, for example `build:5:1`.

## Consuming the examples from server-config

`raidenyn/server-config#17` consumes these bodies: copy the `.json` files the index names under
`contracts/harness-events/examples/harness.verify_run/`, `.../harness.versions/` `.../harness.rule/` `.../harness.unknown_call/` and `.../harness.usage/` into the
receiver's test fixtures and run the agent-stats parser over each body. Copy only those indexed body
files, never `examples/index.json` itself: it is the manifest, not a wire body. The files are
byte-stable (fixed inputs, two-space JSON, final newline), so a copy is a plain file copy, not a
re-serialization. Re-copy after an acknowledged contract change and rerun the receiver tests;
`index.json` says what each body proves.

## Changing the contract

`contracts/harness-events/acknowledged.json` holds the guard's fingerprint of `contract.json`, every
example, the contract tests, the guard script and the Claude fixtures those tests read.
`node scripts/harness-contract.mts check` fails when any of them changed without a new
acknowledgement, and when a comparison with the base removes an event, attribute or value, changes a
type, makes an always-present attribute optional, restricts a free-form attribute to a fixed set,
removes a phase name, changes `phaseReport.entry` or `phaseReport.line`, lowers `maxEntries`, `maxMs`
or `maxBytes`, or changes an envelope key, unless `eventVersion` was raised. Additions, including a
phase name or a raised cap, pass after an acknowledgement.

The compatibility rule is additive only: a new field or value needs no version change; a removed or
renamed field or value, a changed type, or a changed meaning needs a raised `event.version`.

Before acknowledging, tell the user what the change may break: comparison with harness events already
stored and the agent-stats parser in `raidenyn/server-config`. Then run:

```sh
node scripts/harness-contract.mts acknowledge --note "<what you told the user>"
```

The note is required and lands in `acknowledged.json`, so the diff shows what the user was told, or in a
conductor run what the pull request tells the owner. A hooked rule delivers this duty before the first
`acknowledge` call in a session.

In a conductor run nobody is there to tell: the note goes under "Decided without you" in the change's
`brainstorm.md` and into `--note`. The rest is in `.agents/hooked-rules/repo-harness-event-contract.md`.

`check` runs in the verify command at turn end and on ticked tasks (so before a push), in
`pnpm run check` and in PR CI; edits do not run it, so an unacknowledged change fails at the next
ticked task or turn end.
