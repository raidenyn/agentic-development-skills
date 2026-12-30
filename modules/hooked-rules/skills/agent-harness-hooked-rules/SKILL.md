---
name: agent-harness-hooked-rules
description: "Use when a repository wants the ready-made generic rules (push-verified, search-first, harness-read-only) delivered to an agent, or when asking what one of them does, needs or why it denies a command."
license: MIT
---

# Agent harness hooked rules

Ready-made rules any repository can use. The `hooked-rules` tool is a plug-in of the rule engine (skill
`agent-harness-rule-engine`), which delivers them; rule files of your own, the rule format, gates, the
pointer block and the settings are described there.

Setting up, updating or removing the tool belongs to the onboarding module; this skill covers the tool
once it is installed.

Before starting an agent in a clone you do not trust, read its `.claude/settings.json`, `.codex/hooks.json`, `opencode.json`,
`.agents/harness.json` and `.agents/harness/`, its `.agents/hooked-rules/`, and the scripts the
`verify-gate.command` in `.agents/harness.json` runs: these hooks run code on every tool call, and rule
text is injected into the model's context.

## Shipped rules

The `hooked-rules` tool is a plug-in of the rule engine (skill `agent-harness-rule-engine`). A repository turns
its rules on in the `rule-engine` settings, without copying them:

```json
"rule-engine": {"rules": ["push-verified", "search-first"]}
```

| Rule                | What it does                                                                                                          | What it needs                                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `push-verified`     | Denies `git push` until verify passed for the current tree                                                            | the verify gate, whose proof `verify-pass` it requires |
| `search-first`      | Points to `repo-search` before `grep`/`rg` for where/why questions, and is delivered at the planning and apply skills | a `repo-search` command                                |
| `harness-read-only` | Denies an edit of `.agents/harness/` and says how the folder may change                                               | nothing; on OpenCode, hook-runtime 0.11.0 for `patch`  |

A repository file `.agents/hooked-rules/<name>.md` with the same file name wins over a shipped rule, which
is how a repository gives its own text.

## Check

```sh
node .agents/harness/hooked-rules/cli.mjs check
node .agents/harness/rule-engine/cli.mjs pointers --check
```

`check` fails when a copied file differs from the lock, the rule engine is missing or too old, or a
`hooked-rules` section with `rules` or `stops` still stands in `.agents/harness.json`. `pointers --check`
fails when the `AGENTS.md` block is missing, stale or not under its heading.
