---
pointer: "Harness tools: source in modules/, bump tool.json, never edit dist/ or .agents/harness/"
skills: ["agent-harness-hook-runtime", "agent-harness-verify-gate", "agent-harness-hooked-rules", "agent-harness-instruction-files", "agent-harness-commits", "harness-setup", "harness-setup:harness-setup", "agent-harness-hook-runtime:agent-harness-hook-runtime", "agent-harness-verify-gate:agent-harness-verify-gate", "agent-harness-hooked-rules:agent-harness-hooked-rules", "agent-harness-instruction-files:agent-harness-instruction-files", "agent-harness-commits:agent-harness-commits", "agent-harness-rule-engine", "agent-harness-rule-engine:agent-harness-rule-engine", "agent-harness-conductor-guards", "agent-harness-conductor-guards:agent-harness-conductor-guards", "agent-harness-superspec-guards", "agent-harness-superspec-guards:agent-harness-superspec-guards"]
commands: ["(?:^|[;&|\\n(`])[^\\S\\n]*(?:(?:[A-Za-z_]\\w*=(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*|env|command|sudo|time|nohup|exec|nice(?:[^\\S\\n]+-n[^\\S\\n]*(?:[^-\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*|[^\\S\\n]+-\\d+)?|if|elif|while|until|then|do|else|\\{|!|timeout[^\\S\\n]+(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))+)[^\\S\\n]+)*(?:(?:(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\)))*/)?pnpm[^\\S\\n]+(?:run[^\\S\\n]+)?build(?:\\s|$)"]
---

This repo ships its harness tools from source in `modules/<module>/src/<tool>/`.

- Change a tool only in `modules/<module>/src/<tool>/`, and bump `version` in its `tool.json` once per pull request.
- `dist/` is build output: `node scripts/build.mts` (`pnpm run build`) writes it from source. Never edit it by hand; an edit there is overwritten by the next build.
- `.agents/harness/` is an installed release, not build output. It changes only in a pull request that runs `node scripts/harness-pin.mts <version>`; never edit it by hand.
