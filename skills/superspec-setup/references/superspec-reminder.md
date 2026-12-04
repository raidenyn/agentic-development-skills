---
pointer: "Superspec: before each step reread its instructions; decide by openspec/decision-policy.md"
skills: ["openspec-new-change", "openspec-continue-change", "openspec-ff-change", "openspec-apply-change", "openspec-verify-change", "openspec-sync-specs", "openspec-archive-change"]
gates: ["(?:^|[;&|\\n(`])\\s*(?:(?:[A-Za-z_]\\w*=[^\\s;&|()`]*|env|command|sudo|time|nohup|exec|nice(?:\\s+-n\\s*[^-\\s]\\S*|\\s+-\\d+)?|if|elif|while|until|then|do|else|\\{|!|timeout\\s+\\S+)\\s+)*(?:[^\\s;&|()`]*/)?gh\\s+pr\\s+(?:create|ready)\\b"]
commands: ["(?:^|[;&|\\n(`])\\s*(?:(?:[A-Za-z_]\\w*=[^\\s;&|()`]*|env|command|sudo|time|nohup|exec|nice(?:\\s+-n\\s*[^-\\s]\\S*|\\s+-\\d+)?|if|elif|while|until|then|do|else|\\{|!|timeout\\s+\\S+)\\s+)*(?:[^\\s;&|()`]*/)?git(?:\\s+(?:-[Cc]\\s+(?:\"[^\"]*\"|'[^']*'|[^-\\s\"'=][^\\s\"'=]*(?:=(?:\"[^\"]*\"|'[^']*'|[^\\s\"']*))?)|--(?:git-dir|work-tree|namespace)\\s+[^-\\s]\\S*|--?\\w[\\w-]*(?:=\\S+)?))*\\s+push\\b", "(?:^|[;&|\\n(`])\\s*(?:(?:[A-Za-z_]\\w*=[^\\s;&|()`]*|env|command|sudo|time|nohup|exec|nice(?:\\s+-n\\s*[^-\\s]\\S*|\\s+-\\d+)?|if|elif|while|until|then|do|else|\\{|!|timeout\\s+\\S+)\\s+)*(?:[^\\s;&|()`]*/)?(?:(?:npx|pnpm\\s+exec)\\s+)?openspec\\s+instructions\\b"]
stops: ["superspec-finalize-pending"]
---

Read `openspec/decision-policy.md` in full before you act; it says when to decide, ask or stop.
Before each Superspec step, run `openspec instructions <step> --change <name>` and follow it.
After archive, reread `finalize` in `openspec/schemas/superspec/schema.yaml`.
