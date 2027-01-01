---
name: agent-harness-telemetry
description: "Use when wiring a machine for harness telemetry or checking it: the receiver address in ~/.config/agent-harness/telemetry.json, Claude Code and OpenCode OpenTelemetry wiring, a missing harness.versions, harness.verify_run, harness.rule, harness.usage or harness.unknown_call record, token usage and cost per session, reporting verify phases from a verify command, or what a harness metric such as first-run pass rate, verify runs per turn, blocked turn ends or rule denials means and where agent-stats shows it."
license: MIT
---

# Agent harness telemetry

Each host sends its own OTLP records: Claude Code and OpenCode export session, prompt, tool and API records, and the agent harness adds five events to the same receiver — `harness.versions` at a root session start, `harness.verify_run` after a verify run, `harness.rule` when a hooked rule acts, `harness.usage` with the tokens a turn's model responses used and `harness.unknown_call` for a call a resumed session found without a result. `agent-stats` joins its session records to those events by `session.id`, so the harness events say which tool and skill versions ran a session, how often and how long verification ran, and which rules stepped in. This skill wires a machine, checks that records arrive and names the metrics; the event fields and the metric definitions are in the two references.

## When to use

- A machine should send harness telemetry and you need the host keys and the settings file.
- A `harness.versions`, `harness.verify_run`, `harness.rule`, `harness.usage` or `harness.unknown_call` record is missing, or records should be confirmed.
- You need the tokens or cost of a session or a run.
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

### Codex CLI

Codex CLI sends the harness events except `harness.usage`, with `agent.host` `codex`; they use the same settings file. Codex's own OpenTelemetry export is not covered here.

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

## Check it works

Start a new session on each host: a `harness.versions` record is sent only at a root session start, so a session that was already running before the wiring sent none.

- `agent-stats check --repo <owner/name>` prints its `Harness versions` block: `with versions`, `of` and `share` per agent. This is the share of the repository's sessions that reported harness versions.
- `agent-stats report --repo <owner/name> --section versions` prints the tool versions, skill release and config hash tables. A session with no record is grouped under `(none)`: its turns appear but carry no harness version.
- With the verify gate, `agent-stats report --repo <owner/name> --section verify` adds the runs, first-run pass rate, blocks, timings and phases. [Harness metrics](references/metrics.md) names each figure.
- With hook-delivered rules, `agent-stats report --repo <owner/name> --section rules` shows what each rule delivered, denied, passed or blocked.

A record that is still missing after a new session is one of the cases under **When nothing is sent**; check the machine's `endpoint` and start another new session. A dropped record is not retried.

## When nothing is sent

- a rule did not act (it matched nothing, was already delivered or did not fit), or a plug-in guard denied: no `harness.rule`;
- the machine has no usable `endpoint` in `~/.config/agent-harness/telemetry.json` (the rule above);
- a session start is a subagent or follows a compaction;
- preparing a `harness.versions` record uses up the 900 ms send budget, so no time is left before the request;
- the verify gate never attempted the run: `skipped` because the pass record proves the tree unchanged, or `contended` because the lock never came free;
- a verify run is untimed, or was aborted by the hook deadline;
- a sender finds its report deadline already passed;
- the run was started by hand with `node .agents/harness/verify-gate/cli.mjs run`, or it is the `verify-pass` proof;
- a turn end adds no response to the usage ledger, or the ledger cannot be written: no `harness.usage`;
- a session start finds no recorded call without a result: no `harness.unknown_call`;
- the receiver is down or unreachable: the request times out, and nothing is retried, queued or written to disk.

[Harness events](references/events.md) lists every never-sent rule per event.

## Reference

- [Harness events](references/events.md): the five events, every attribute, the values never sent and the Verify phase report. `contracts/harness-events/contract.json` is authoritative.
- [Harness metrics](references/metrics.md): the seven metrics, the cohorts and run placement, the `agent-stats` section that shows each, what `harness.rule` records show how to read usage and how to read unknown calls.
