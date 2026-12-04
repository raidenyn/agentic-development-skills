---
pointer: "Harness event contract: tell the user what a change may break before acknowledging; non-additive changes raise event.version"
gates: ["(?:^|[;&|\\n(`])\\s*(?:(?:[A-Za-z_]\\w*=[^\\s;&|()`]*|env|command|sudo|time|nohup|exec|nice(?:\\s+-n\\s*[^-\\s]\\S*|\\s+-\\d+)?|if|elif|while|until|then|do|else|\\{|!|timeout\\s+\\S+)\\s+)*(?:[^\\s;&|()`]*/)?node\\s+(?:\\S*/)?scripts/harness-contract\\.mts\\s+acknowledge\\b"]
---

A change under `contracts/harness-events/` or to its contract tests changes what the harness sends and what agent-stats reads.

Before `acknowledge`, tell the user what the change may break: for harness events already stored and for the agent-stats parser in `raidenyn/server-config`. Record what you told them in `--note`, which lands in `acknowledged.json`:

```sh
node scripts/harness-contract.mts acknowledge --note "<what you told the user>"
```

The contract is additive only. A new field or value, or a raised phase cap, needs only the acknowledgement. A removed or renamed field or value, a changed OTLP type, or a changed meaning needs a raised `eventVersion` and the matching `event.version` on the wire.

`check` runs in `pnpm run check` and in the verify command, so an unacknowledged change fails both.
