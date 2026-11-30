---
pointer: "Superspec: before each step reread its instructions; decide by openspec/decision-policy.md"
skills: ["openspec-new-change", "openspec-continue-change", "openspec-ff-change", "openspec-apply-change", "openspec-verify-change", "openspec-sync-specs", "openspec-archive-change"]
gates: ["\\bgh\\s+pr\\s+(?:create|ready)\\b"]
commands: ["\\bgit\\b[^;&|\\n]*?\\spush\\b", "\\bopenspec\\s+instructions\\b"]
stops: ["superspec-finalize-pending"]
---

Read `openspec/decision-policy.md` in full before you act; it says when to decide, ask or stop.
Before each Superspec step, run `openspec instructions <step> --change <name>` and follow it.
After archive, reread `finalize` in `openspec/schemas/superspec/schema.yaml`.
Never offer the next step; ask or stop only where the policy says to.
