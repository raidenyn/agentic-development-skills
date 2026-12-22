---
name: agent-harness-telemetry
description: "Use when setting up or checking harness telemetry in a repository or on a machine: the receiver address in ~/.config/agent-harness/telemetry.json, Claude Code and OpenCode OpenTelemetry wiring, a missing harness.versions or harness.verify_run record, reporting verify phases from a verify command, or what a harness metric such as first-run pass rate, verify runs per turn or blocked turn ends means and where agent-stats shows it."
---

# Agent harness telemetry

Each host sends its own OTLP records: Claude Code and OpenCode export session, prompt, tool and API records, and the agent harness adds two events to the same receiver — `harness.versions` at a root session start and `harness.verify_run` after a verify run. `agent-stats` joins its session records to those events by `session.id`, so the harness events say which tool and skill versions ran a session and how often and how long verification ran. This skill wires a machine, onboards a repository, checks that records arrive and names the metrics; the event fields and the metric definitions are in the two references.

## When to use

- A machine should send harness telemetry and you need the host keys and the settings file.
- A repository should be onboarded to the hook runtime and the verify gate, in the right order.
- A `harness.versions` or `harness.verify_run` record is missing, or records should be confirmed.
- A verify command should report how long its phases take.
- You need to know what a harness metric means and where `agent-stats` shows it.

## Host wiring

This is per machine, in user-level files: set the host variables in the user-level settings so every repository on the machine sends. The harness settings file is user-level and outside the repository, so a repository cannot point the harness at a receiver. The receiver base URL below is `http://agent-stats:4318`, the dev server's; use your own receiver's base URL in all three places.

### Claude Code

In the user's `~/.claude/settings.json`, under `env`:

| Key                                   | Value                                              | Meaning                                                                                                                    |
| ------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `CLAUDE_CODE_ENABLE_TELEMETRY`        | `1`                                                | Turns Claude Code's OpenTelemetry export on.                                                                               |
| `OTEL_LOGS_EXPORTER`                  | `otlp`                                             | Sends logs, which carry the events.                                                                                        |
| `OTEL_TRACES_EXPORTER`                | `otlp`                                             | Sends spans, which bound turns and carry call ids.                                                                         |
| `OTEL_METRICS_EXPORTER`               | `none`                                             | Sends no metrics; the receiver uses logs and traces.                                                                       |
| `OTEL_EXPORTER_OTLP_PROTOCOL`         | `http/json`                                        | Uses OTLP/HTTP with JSON bodies, which the receiver reads.                                                                 |
| `OTEL_EXPORTER_OTLP_ENDPOINT`         | the receiver's base URL, `http://agent-stats:4318` | Where every signal is posted.                                                                                              |
| `CLAUDE_CODE_ENHANCED_TELEMETRY_BETA` | `1`                                                | Enables span tracing; without it `OTEL_TRACES_EXPORTER` sends nothing.                                                     |
| `OTEL_LOGS_EXPORT_INTERVAL`           | `5000`                                             | Batches logs for at most 5000 ms before sending.                                                                           |
| `OTEL_TRACES_EXPORT_INTERVAL`         | `5000`                                             | Batches spans for at most 5000 ms before sending.                                                                          |
| `OTEL_METRICS_INCLUDE_SESSION_ID`     | `true`                                             | Includes `session.id` on metrics and events.                                                                               |
| `OTEL_METRICS_INCLUDE_REPOSITORY`     | `true`                                             | Includes the `vcs.*` repository attributes on metrics and events; the receiver names the repository by them.               |
| `OTEL_LOG_TOOL_DETAILS`               | `1`                                                | Includes Bash commands, MCP server and tool names, skill names and command names; the receiver reads tool names from this. |

The receiver needs `OTEL_LOG_TOOL_DETAILS` and `OTEL_METRICS_INCLUDE_REPOSITORY` as shown.

### OpenCode

In the user's `~/.config/opencode/opencode.jsonc`, make the plugin entry in `plugins`:

```jsonc
{
  "package": "@devtheops/opencode-plugin-otel@2.1.0",
  "options": {
    "enabled": true,
    "endpoint": "http://agent-stats:4318",
    "protocol": "http/json",
    "combineReasoningTokens": false,
    "capturePromptInLogs": false,
    "captureModelContext": false,
    "metricPrefix": "opencode.",
    "disabledTraces": ["llm"],
    "disabledMetrics": [
      "session.count", "token.usage", "cost.usage", "commit.count",
      "tool.duration", "cache.count", "session.duration",
      "session.token.total", "session.cost.total", "model.usage",
      "retry.count", "message.count", "subtask.count"
    ]
  }
}
```

- **`package`** is pinned, not `@latest`, because the plugin sees all session content.
- **`enabled`** turns the plugin on; **`endpoint`** is the receiver's base URL and **`protocol`** `http/json` matches what it reads.
- **`capturePromptInLogs`** and **`captureModelContext`** are pinned `false`: an omitted capture option falls back to its `OPENCODE_*` environment variable, which could turn it on.
- **`combineReasoningTokens`** `false` reports reasoning tokens as their own type instead of folding them into output; **`metricPrefix`** sets the prefix of every metric name. Both matter only to metrics, which this setup leaves off.
- **`disabledTraces`** `["llm"]` drops only LLM spans; the session span bounds a turn and tool spans carry the call ids the receiver needs.
- **`disabledMetrics`** lists every metric suffix of plugin 2.1.0; the receiver uses logs and traces only.

### The harness

The harness reads its receiver from `~/.config/agent-harness/telemetry.json`:

```json
{"endpoint": "http://agent-stats:4318"}
```

`install` or `update` of any harness tool creates the file holding `{}` when it is missing and prints its path; an existing file is left as it was. Adding `endpoint` turns sending on and removing it turns it off. There is no `XDG_CONFIG_HOME` path and no environment variable: an OpenCode hook runs in the background server and sees that server's environment, not the caller's, so a variable set in a shell, a repository or the host config does not reach it. A file is the one place every hook can read.

The endpoint is usable only when that path is a regular file, parses as an object with a string `endpoint`, and the value is an `http` or `https` URL without embedded credentials; a trailing slash is dropped. Any other case sends nothing. This is the rule of `contract.json`.

### Proxy

OpenCode's plugin runs on Bun, whose `fetch` honours `HTTP_PROXY` and `HTTPS_PROXY`: when OpenCode runs behind a proxy, list the receiver in `NO_PROXY`. Claude Code hooks run on Node, whose `fetch` ignores those variables unless `NODE_USE_ENV_PROXY=1` is set (or `--use-env-proxy` is passed).

## Onboard a repository

Do these in order; each install step is in the named skill, not repeated here.

1. **Install the hook runtime** by the `agent-harness-hook-runtime` skill's Onboard. It copies the runtime, wires both hosts and creates the settings file holding `{}`.
2. **Optionally install the verify gate** by the `agent-harness-verify-gate` skill's Onboard, when agents should be blocked while the verify command fails.
3. **Check the settings file's `endpoint` on each machine** that should send, adding it if the file still holds `{}` (Host wiring). This is the step that turns sending on; the file itself was created in step 1.
4. **Optionally list `hook-runtime.buildFiles`** in `.agents/harness.json`, as the hook runtime skill describes, so `build.config` identifies the build.
5. **Optionally report verify phases** from the verify command, as the verify gate's Telemetry section and [Harness events](references/events.md) describe, so `harness.verify_run` carries `phases`.
6. **Start a new session on each host**, then confirm that its versions arrive with `agent-stats check --repo <owner/name>` and `agent-stats report --repo <owner/name> --section versions`; **Check it works** below says what each shows.

## Check it works

Start a new session on each host: a `harness.versions` record is sent only at a root session start, so a session that was already running before the wiring sent none.

- `agent-stats check --repo <owner/name>` prints its `Harness versions` block: `with versions`, `of` and `share` per agent. This is the share of the repository's sessions that reported harness versions.
- `agent-stats report --repo <owner/name> --section versions` prints the tool versions, skill release and config hash tables. A session with no record is grouped under `(none)`: its turns appear but carry no harness version.
- With the verify gate, `agent-stats report --repo <owner/name> --section verify` adds the runs, first-run pass rate, blocks, timings and phases. [Harness metrics](references/metrics.md) names each figure.

A record that is still missing after a new session is one of the cases under **When nothing is sent**; check the machine's `endpoint` and start another new session. A dropped record is not retried.

## When nothing is sent

- the machine has no usable `endpoint` in `~/.config/agent-harness/telemetry.json` (the rule above);
- a session start is a subagent or follows a compaction;
- preparing a `harness.versions` record uses up the 900 ms send budget, so no time is left before the request;
- the verify gate never attempted the run: `skipped` because the pass record proves the tree unchanged, or `contended` because the lock never came free;
- a verify run is untimed, or was aborted by the hook deadline;
- a sender finds its report deadline already passed;
- the run was started by hand with `node .agents/harness/verify-gate/cli.mjs run`, or it is the `verify-pass` proof;
- the receiver is down or unreachable: the request times out, and nothing is retried, queued or written to disk.

[Harness events](references/events.md) lists every never-sent rule per event.

## Reference

- [Harness events](references/events.md): both events, every attribute, the values never sent and the Verify phase report. `contracts/harness-events/contract.json` is authoritative.
- [Harness metrics](references/metrics.md): the seven metrics, the cohorts and run placement, and the `agent-stats` section that shows each.
- `agent-harness-hook-runtime`: the runtime, its Onboard, and `hook-runtime.buildFiles`.
- `agent-harness-verify-gate`: the gate, its Onboard, and phase lines.
