---
pointer: "Harness tools: bump tool.json, never edit assets, run harness:update"
skills: ["agent-harness-hook-runtime", "agent-harness-verify-gate", "agent-harness-hooked-rules", "agent-harness-instruction-files", "agent-harness-commits", "agent-harness-hook-runtime:agent-harness-hook-runtime", "agent-harness-verify-gate:agent-harness-verify-gate", "agent-harness-hooked-rules:agent-harness-hooked-rules", "agent-harness-instruction-files:agent-harness-instruction-files", "agent-harness-commits:agent-harness-commits"]
commands: ["(?:^|[;&|\\n(`])[^\\S\\n]*(?:(?:[A-Za-z_]\\w*=(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*|env|command|sudo|time|nohup|exec|nice(?:[^\\S\\n]+-n[^\\S\\n]*(?:[^-\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*|[^\\S\\n]+-\\d+)?|if|elif|while|until|then|do|else|\\{|!|timeout[^\\S\\n]+(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))+)[^\\S\\n]+)*(?:(?:(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\)))*/)?pnpm[^\\S\\n]+(?:run[^\\S\\n]+)?(?:build|harness:update)(?:\\s|$)"]
---

This repo ships its harness tools from `modules/<module>/src/<tool>/` as committed `.mjs` under `modules/<module>/skills/<skill>/assets/<tool>/`.

- Change a tool in `modules/<module>/src/<tool>/`, never by hand: bump `version` in `modules/<module>/src/<tool>/tool.json` once per pull request, then run `pnpm run harness:update`. It rebuilds the assets and refreshes the installed copy in `.agents/harness/` and `.agents/harness/lock.json`.
- Never edit `modules/*/skills/*/assets/` or `.agents/harness/` directly; the build and `harness:update` write them. Each tool's `check` compares its own installed copy with its lock entry, while `tests/integrations/build/vendored.test.mts` compares every installed tool folder with its skill assets byte for byte.
