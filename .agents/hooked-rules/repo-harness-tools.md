---
pointer: "Harness tools: bump tool.json, never edit assets, run harness:update"
skills: ["agent-harness-hook-runtime", "agent-harness-verify-gate", "agent-harness-hooked-rules", "agent-harness-instruction-files", "agent-harness-commits", "agent-harness-hook-runtime:agent-harness-hook-runtime", "agent-harness-verify-gate:agent-harness-verify-gate", "agent-harness-hooked-rules:agent-harness-hooked-rules", "agent-harness-instruction-files:agent-harness-instruction-files", "agent-harness-commits:agent-harness-commits"]
commands: ["(?:^|[;&|\\n(`])\\s*(?:(?:[A-Za-z_]\\w*=[^\\s;&|()`]*|env|command|sudo|time|nohup|exec|nice(?:\\s+-n\\s*[^-\\s]\\S*|\\s+-\\d+)?|if|elif|while|until|then|do|else|\\{|!|timeout\\s+\\S+)\\s+)*(?:[^\\s;&|()`]*/)?pnpm\\s+(?:run\\s+)?(?:build|harness:update)(?=\\s|$)"]
---

This repo ships its harness tools from `src/<tool>/` as committed `.mjs` under `skills/<skill>/assets/<tool>/`.

- Change a tool in `src/`, never by hand: bump `version` in `src/<tool>/tool.json` once per pull request, then run `pnpm run harness:update`. It rebuilds the assets and refreshes the installed copy in `.agents/harness/` and `.agents/harness/lock.json`.
- Never edit `skills/*/assets/` or `.agents/harness/` directly; the build and `harness:update` write them. Each tool's `check` compares its own installed copy with its lock entry, while `tests/integrations/build/vendored.test.mts` compares every installed tool folder with its skill assets byte for byte.
