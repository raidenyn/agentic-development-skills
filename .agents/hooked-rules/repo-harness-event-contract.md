---
pointer: "Harness event contract: tell the user what a change may break before acknowledging; non-additive changes raise event.version"
gates: ["(?:^|[;&|\\n(`])\\s*(?:(?:[A-Za-z_]\\w*=[^\\s;&|()`]*|env|command|sudo|time|nohup|exec|nice(?:\\s+-n\\s*[^-\\s]\\S*|\\s+-\\d+)?|if|elif|while|until|then|do|else|\\{|!|timeout\\s+\\S+)\\s+)*(?:[^\\s;&|()`]*/)?node\\s+(?:\\S*/)?scripts/harness-contract\\.mts\\s+acknowledge\\b"]
---

The fingerprint covers the contract at `contracts/harness-events/contract.json`, every example under `contracts/harness-events/examples/`, their contract tests (`src/shared/lib/harness-contract.test.mts`, `tests/integrations/verify-gate/contract.test.mts`, `tests/integrations/hook-runtime/contract.test.mts`), the guard `scripts/harness-contract.mts`, and the Claude fixtures those integration tests read. A test-only or README edit cannot change the wire; the examples are checked against the real record builders.

Before `acknowledge`, tell the user what the change may break: for harness events already stored and for the agent-stats parser in `raidenyn/server-config`. Record what you told them in `--note`, which lands in `acknowledged.json`:

```sh
node scripts/harness-contract.mts acknowledge --note "<what you told the user>"
```

A new event attribute or a new allowed attribute value is additive and needs only the acknowledgement, as does a raised phase cap. A removed or renamed field or value, a changed OTLP type, an attribute that becomes optional, a free-form attribute narrowed to a fixed set, a change to the envelope or the phase line, a field's changed meaning, or a lowered phase cap needs a raised `eventVersion` and the matching `event.version` on the wire. `check` refuses a removal or narrowing mechanically, but it cannot see a change of meaning: that call is yours, and you must tell the user.

`check` runs in `pnpm run check`, in PR CI and in the verify command, so an unacknowledged change fails all three.
