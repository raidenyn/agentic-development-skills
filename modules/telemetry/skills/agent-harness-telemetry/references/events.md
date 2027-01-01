# Harness events

`contracts/harness-events/contract.json` is the authoritative description of the harness events. This page explains them and is checked against the contract by a unit test, but where the two disagree, the contract wins.

## Envelope

Each event is one OTLP/HTTP JSON log record. The sender makes a `POST` to `<endpoint>/v1/logs`, where `<endpoint>` is the usable `endpoint` of `~/.config/agent-harness/telemetry.json`. The resource attribute `service.name` is `agent-harness`, the instrumentation scope is `agent-harness`, and the log record body is the event name, which the `event.name` attribute repeats. Integer attributes are encoded as `intValue`, a decimal string; string attributes use `stringValue`. `timeUnixNano` uses the `send` time for `harness.versions` and the `record` time for `harness.verify_run`, `harness.rule`, `harness.usage` and `harness.unknown_call`, in milliseconds with `000000` appended. The contract declares the first two in `envelope` and the others in their own entries. For `harness.usage` the record time is that of the newest response in the record, and for `harness.unknown_call` that of the recovery.

## `harness.versions`

One record is sent when a root session starts, and only on a machine with a usable endpoint.

| Field            | Type   | Presence | Values                             | Meaning                                                                                                                                                                                                                                                                                            |
| ---------------- | ------ | -------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `event.name`     | string | always   | `harness.versions`                 | The record name, always this event's own name.                                                                                                                                                                                                                                                     |
| `event.version`  | int    | always   | `1`                                | The wire event version; it equals the contract's `eventVersion` and is sent as a decimal string.                                                                                                                                                                                                   |
| `session.id`     | string | always   | free                               | The root session id as the host reports it.                                                                                                                                                                                                                                                        |
| `agent.id`       | string | always   | free                               | `main` for a root session, else the subagent id the host reports. A versions record is sent only when this is `main`.                                                                                                                                                                              |
| `agent.host`     | string | always   | `claude-code`, `opencode`, `codex` | The host that ran the `SessionStart` hook.                                                                                                                                                                                                                                                         |
| `harness.tools`  | string | optional | free                               | The tools in `.agents/harness/lock.json` as `name@version`, sorted by name and joined by `,`. Absent when the lock is missing, unreadable, not a regular file, unparseable, malformed, empty, or a tool version is not a non-empty string.                                                         |
| `harness.config` | string | optional | free                               | The first 12 hex digits of the sha256 over the raw bytes of `.agents/harness.json`. Absent when the file is missing or unreadable.                                                                                                                                                                 |
| `harness.skills` | string | optional | free                               | The release of the installed skill set: on Claude Code, the one valid `major.minor.patch` release of the matching `agentic-development-skills` plugins; on OpenCode, the newest valid release stamped into a cached `SKILL.md`. Absent when the host keeps no readable record or gives no release. |
| `build.config`   | string | optional | free                               | The first 12 hex digits of sha256 over the sorted, deduplicated `path\nsha256(file)\n` lines of `hook-runtime.buildFiles`. Absent when the list is absent or invalid, a path is missing, outside the repository or not a regular file, or the read fails.                                          |

### Never sent

No `harness.versions` record is sent when:

- a `SessionStart` has an agent id other than `main` (a subagent);
- a `SessionStart` follows compaction (`afterCompact`);
- the machine has no usable endpoint in `~/.config/agent-harness/telemetry.json`: the path must be a regular file that parses as an object with a string `endpoint`, and the value must be an http(s) URL without embedded credentials;
- preparing a versions record uses up the 900 ms send budget, so no time is left before the request.

## `harness.verify_run`

One record is sent after each hook-started `edit`, `task` or `turn-end` run that ran the verify command, when the machine has a usable endpoint.

| Field           | Type   | Presence | Values                                     | Meaning                                                                                                                                                                                                                              |
| --------------- | ------ | -------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `event.name`    | string | always   | `harness.verify_run`                       | The record name, always this event's own name.                                                                                                                                                                                       |
| `event.version` | int    | always   | `1`                                        | The wire event version; it equals the contract's `eventVersion` and is sent as a decimal string.                                                                                                                                     |
| `session.id`    | string | always   | free                                       | The root session id as the host reports it.                                                                                                                                                                                          |
| `agent.id`      | string | always   | free                                       | `main` for a root run, else the subagent id that started the run.                                                                                                                                                                    |
| `agent.host`    | string | always   | `claude-code`, `opencode`, `codex`         | The host that ran the verify hook.                                                                                                                                                                                                   |
| `trigger`       | string | always   | `edit`, `task`, `turn-end`                 | What started the gate run: an edit, a ticked task, or a turn end.                                                                                                                                                                    |
| `status`        | string | always   | `passed`, `failed`                         | `passed` only when `exit_kind` is `exit` and the process exited 0; `failed` for every other attempt, including a command that could not be started.                                                                                  |
| `exit_kind`     | string | always   | `exit`, `timeout`, `signal`, `spawn-error` | How the attempt ended: a normal process exit, the run's timeout, a signal, or a command that could not be started. `aborted` is never sent.                                                                                          |
| `duration_ms`   | int    | always   | free                                       | The command's wall time only, rounded to integer milliseconds and sent as a decimal string; it excludes the lock wait, content-key and changed-file work, phase-file reading and block bookkeeping. An untimed result is never sent. |
| `block_n`       | int    | optional | free                                       | Turn end only, when the failure was charged: the number of this block, counting earlier charges with the same failure identity. Absent for other triggers, a busy counter, or a refused block.                                       |
| `block_limit`   | int    | optional | free                                       | Turn end only, when the failure was not charged because a limit was reached: the `maxBlocks` or session backstop that stopped it. Absent for other triggers, a busy counter, or an accepted block.                                   |
| `flagged_files` | int    | optional | free                                       | Only on a passed run that does not count, because guarded items changed after verification failed: their number, encoded as intValue, a decimal string. Such a run carries no block field, also when it blocked the turn end.        |
| `phases`        | string | optional | free                                       | The valid phase file entries in file order, joined by `,`: at most `maxEntries` entries from at most the first `maxBytes` of a regular file. Absent when the file is missing, unreadable, not a regular file, or has no valid line.  |
| `time_source`   | string | always   | `host`, `receipt`, `receipt-late`          | `host` when the hook context carried a finite, positive `hostCreatedAt`; otherwise `receipt`, or `receipt-late` for an OpenCode turn end without a usable host time.                                                                 |

### Never sent

No `harness.verify_run` record is sent when:

- the gate never attempted the run: `skipped` when the pass record proves the tree unchanged, or `contended` when the gate lock never came free (a command that failed to start is a sent `failed` run with `exit_kind` `spawn-error`);
- the result is untimed: `durationMs` is not a finite number;
- the run was aborted: the hook deadline cut it off and the runtime drops the record;
- the machine has no usable endpoint in `~/.config/agent-harness/telemetry.json`;
- a sender finds its report deadline already passed.

| Field       | Never sent values      |
| ----------- | ---------------------- |
| `status`    | `skipped`, `contended` |
| `exit_kind` | `aborted`              |

A run started by hand with `node .agents/harness/verify-gate/cli.mjs run` and the `verify-pass` proof also send nothing, because neither is a hook-started run that the gate reports.

## `harness.rule`

One record is sent for each rule that acted on a hook event, when the machine has a usable endpoint.

| Field           | Type   | Presence | Values                                                 | Meaning                                                                                                                                             |
| --------------- | ------ | -------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `event.name`    | string | always   | `harness.rule`                                         | The record name, always this event's own name.                                                                                                      |
| `event.version` | int    | always   | `1`                                                    | The wire event version; it equals the contract's `eventVersion` and is sent as a decimal string.                                                    |
| `session.id`    | string | always   | free                                                   | The root session id as the host reports it.                                                                                                         |
| `agent.id`      | string | always   | free                                                   | `main` for a root run, else the subagent id whose call the rule acted on.                                                                           |
| `agent.host`    | string | always   | `claude-code`, `opencode`, `codex`                     | The host that ran the rule engine hook.                                                                                                             |
| `rule`          | string | always   | free                                                   | The rule file's name without `.md`. A repository rule and a shipped rule of the same name count together.                                           |
| `moment`        | string | always   | `skill`, `command`, `gate`, `proof`, `protect`, `stop` | When the rule acted: at a skill, after a command, at a deny-once gate, at a gate with `requires`, on an edit of a protected path, or at a turn end. |
| `outcome`       | string | always   | `delivered`, `denied`, `passed`, `blocked`             | `skill` and `command` give `delivered`; `gate` and `proof` give `denied` or `passed`; `protect` gives `denied`; `stop` gives `blocked`.             |

### Never sent

No `harness.rule` record is sent when:

- a rule did not act: it matched nothing, was already delivered, or was left out by the text cap, in a stop block too;
- a plug-in guard denied, because no rule made the denial;
- an event expired or failed before its answer;
- the machine has no usable endpoint in `~/.config/agent-harness/telemetry.json`;
- a sender finds its report deadline already passed.

## `harness.usage`

Records of the tokens the model responses used, sent at a turn end of a root agent or a subagent, when the machine has a usable endpoint. There is one record per model, and it holds only the responses added since the record before it, so a reader sums records. On OpenCode a run that failed or was interrupted sends them too, as does a title that arrives after the turn end.

| Field                | Type   | Presence | Values                    | Meaning                                                                                                                |
| -------------------- | ------ | -------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `event.name`         | string | always   | `harness.usage`           | The record name, always this event's own name.                                                                         |
| `event.version`      | int    | always   | `1`                       | The wire event version; it equals the contract's `eventVersion` and is sent as a decimal string.                       |
| `session.id`         | string | always   | free                      | The root session id as the host reports it.                                                                            |
| `agent.id`           | string | always   | free                      | `main` for a root agent, else the id of the subagent that made the responses.                                          |
| `agent.host`         | string | always   | `claude-code`, `opencode` | The host whose record the usage was taken from.                                                                        |
| `model`              | string | always   | free                      | The model as the host names it, or `unknown` when the host names none.                                                 |
| `source`             | string | always   | `transcript`, `events`    | `transcript`: the Claude Code transcript. `events`: the OpenCode plugin's event stream.                                |
| `responses`          | int    | always   | free                      | The model responses in this record.                                                                                    |
| `input_tokens`       | int    | always   | free                      | Input neither read from nor written to a cache.                                                                        |
| `cache_read_tokens`  | int    | always   | free                      | Input read from a cache.                                                                                               |
| `cache_write_tokens` | int    | always   | free                      | Input written to a cache.                                                                                              |
| `output_tokens`      | int    | always   | free                      | Output, thinking included.                                                                                             |
| `cost_microusd`      | int    | optional | free                      | The cost the host logged, in millionths of a US dollar; present only when every response has one. It is not estimated. |

The four token attributes are disjoint and add up to the record's total.

### Never sent

No `harness.usage` record is sent when:

- a turn end adds no response to the usage ledger;
- the ledger cannot be written;
- the machine has no usable endpoint in `~/.config/agent-harness/telemetry.json`;
- a sender finds its report deadline already passed.

A response without a valid input or output count is left out of the record.

## `harness.unknown_call`

One record per tool call that had started without a recorded result and was found when a root session started again, when the machine has a usable endpoint. It carries none of the call's input.

| Field           | Type   | Presence | Values                             | Meaning                                                                                                           |
| --------------- | ------ | -------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `event.name`    | string | always   | `harness.unknown_call`             | The record name, always this event's own name.                                                                    |
| `event.version` | int    | always   | `1`                                | The wire event version; it equals the contract's `eventVersion` and is sent as a decimal string.                  |
| `session.id`    | string | always   | free                               | The root session id as the host reports it.                                                                       |
| `agent.id`      | string | always   | free                               | `main` for a root agent, else the id of the subagent that made the call.                                          |
| `agent.host`    | string | always   | `claude-code`, `opencode`, `codex` | The host that ran the hook.                                                                                       |
| `tool`          | string | always   | free                               | The tool's name as the host gives it.                                                                             |
| `kind`          | string | always   | `shell`, `edit`, `other`           | The kind of the recorded call.                                                                                    |
| `age_ms`        | int    | always   | free                               | Milliseconds from the start of the call to the recovery, at least 0.                                              |
| `reported_by`   | string | always   | `runtime`, `host`                  | `runtime`: the runtime's notice covers the call. `host`: the notice left it out because the host tells the model. |

### Never sent

No `harness.unknown_call` record is sent when:

- a session start has no recorded call;
- a start follows a compaction on Claude Code or Codex, or is a subagent's;
- a call is of kind `read` or `skill`, or was denied, and so was never recorded;
- a call's result arrived, or its agent's turn ended;
- the session is never resumed;
- the machine has no usable endpoint in `~/.config/agent-harness/telemetry.json`;
- a sender finds its report deadline already passed.

## Phase report

A verify command may report how long each of its phases took. A hook-started run sets `VERIFY_PHASES_FILE` to a file in the gate's state folder that is empty when the command starts, and reads it back after the command ends while it still holds the gate lock. `node .agents/harness/verify-gate/cli.mjs run` does not set the variable, and unsets an inherited value.

Append one JSON object per line to that file:

```json
{"phase": "build", "ms": 1234, "ok": true, "cached": false}
```

`phase` is optional and `ms` and `ok` are required; `cached` is optional. `ms` must be a finite number of at least 0, and `ok` and `cached` must be booleans; a line that does not meet this is rejected and ignored. An unknown or missing phase name counts as `other`. `ms` is rounded and capped at 86,400,000. At most 32 valid lines are kept in file order.

| Phase       |
| ----------- |
| `build`     |
| `test`      |
| `lint`      |
| `typecheck` |
| `other`     |

The gate reads only a regular file, and only its first 1 MiB: a missing, unreadable or non-regular file yields no phases, and valid lines past that limit are ignored. A valid entry is `phase:ms:ok[:cached]`; `ok` and `cached` are `1` for true and `0` for false, the `:cached` part appears only when the line had a boolean `cached`, and entries are joined by `,` in file order. The report is optional and provisional: it changes neither the command's exit code and output nor the gate's result, messages, blocks, pass record or proof.
