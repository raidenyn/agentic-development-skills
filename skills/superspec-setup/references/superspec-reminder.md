---
pointer: "Superspec: before each step reread its instructions; decide by openspec/decision-policy.md"
skills: ["openspec-new-change", "openspec-continue-change", "openspec-ff-change", "openspec-apply-change", "openspec-verify-change", "openspec-sync-specs", "openspec-archive-change"]
gates: ["\\bgh\\s+pr\\s+(?:create|ready)\\b"]
commands: ["\\bgit\\b[^;&|\\n]*?\\spush\\b"]
stops: ["superspec-finalize-pending"]
---

Before each Superspec step, run `openspec instructions <step> --change <name>` and follow it.
After archive, reread `finalize` in `openspec/schemas/superspec/schema.yaml`.
Decide, ask or stop by `openspec/decision-policy.md` before you act.
