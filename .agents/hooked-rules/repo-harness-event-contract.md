---
pointer: "Harness event contract: tell the user what a change may break before acknowledging; non-additive changes raise event.version"
gates: ["(?:^|[;&|\\n(`])[^\\S\\n]*(?:(?:[A-Za-z_]\\w*=(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*|env|command|sudo|time|nohup|exec|nice(?:[^\\S\\n]+-n[^\\S\\n]*(?:[^-\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*|[^\\S\\n]+-\\d+)?|if|elif|while|until|then|do|else|\\{|!|timeout[^\\S\\n]+(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))+)[^\\S\\n]+)*(?:(?:(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\)))*/)?node[^\\S\\n]+(?:(?:(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\)))*/)?scripts/harness-contract\\.mts[^\\S\\n]+acknowledge\\b"]
---

The fingerprint covers the contract at `contracts/harness-events/contract.json`, every example under `contracts/harness-events/examples/`, their contract tests (`tests/unit/harness-contract.test.mts`, `modules/verify-gate/tests/integration/contract.test.mts`, `modules/hook-runtime/tests/integration/contract.test.mts`, `modules/rule-engine/tests/integration/contract.test.mts`), the guard `scripts/harness-contract.mts`, and the Claude fixtures those integration tests read. A test-only or README edit cannot change the wire; the examples are checked against the real record builders.

Before `acknowledge`, tell the user what the change may break: for harness events already stored and for the agent-stats parser in `raidenyn/server-config`. Record what you told them in `--note`, which lands in `acknowledged.json`:

```sh
node scripts/harness-contract.mts acknowledge --note "<what you told the user>"
```

In a conductor run (the run mark `<git dir>/agent-harness/conductor-run.json` exists) nobody is there to tell. Write what the change may break under "Decided without you" in the change's `brainstorm.md`, which reaches the pull request body (and in the PR body itself when the pull request already exists), and pass the same text as `--note`. Acknowledge when a full verify run (turn end or a ticked task) blocks on the guard, not after each edit. Acknowledge again only if a fingerprinted file (the contract, an example, a contract test or the guard) changes after that, and then replace the earlier "Decided without you" entry, so one current entry matches the latest `--note`. A change that needs a raised `eventVersion` is not backward compatible: stop by `openspec/decision-policy.md`.

A new event attribute or a new allowed attribute value is additive and needs only the acknowledgement, as does a raised phase cap. A removed or renamed field or value, a changed OTLP type, an attribute that becomes optional, a free-form attribute narrowed to a fixed set, a change to the envelope or the phase line, a field's changed meaning, or a lowered phase cap needs a raised `eventVersion` and the matching `event.version` on the wire. `check` refuses a removal or narrowing mechanically, but it cannot see a change of meaning: that call is yours, and you must tell the user.

`check` runs in the verify command at turn end and on ticked tasks (so before a push), in `pnpm run check` and in PR CI. Edits do not run it, so an unacknowledged change fails at the next ticked task or turn end.
