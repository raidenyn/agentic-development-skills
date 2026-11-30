---
pointer: "Search: repo-search first for where/why; grep for exact strings, YAML and extensionless files"
skills: ["task-run", "openspec-apply-change", "openspec-new-change", "openspec-ff-change", "feature-rfc", "milestone-breakdown"]
gates: ["(?:^|[;&|\\n])\\s*(?:\\(\\s*)?(?:(?:[A-Za-z_]\\w*=\\S*|env|command|sudo|time|nohup|exec|nice(?:\\s+-n\\s*[^-\\s]\\S*|\\s+-\\d+)?|then|do|else|\\{|!|timeout\\s+\\S+)\\s+)*(?:(?:\\S*/)?rg\\b|(?:\\S*/)?git(?:\\s+(?:-[Cc]\\s+(?:\"[^\"]*\"|'[^']*'|[^-\\s\"']\\S*)|--(?:git-dir|work-tree|namespace)\\s+[^-\\s]\\S*|--?\\w[\\w-]*(?:=\\S+)?))*\\s+grep\\b|(?:\\S*/)?grep\\b(?=[^;&|\\n]*(?:\\s-[A-Za-z]*[rR][A-Za-z]*\\b|\\s--recursive\\b)))"]
---

For a where/why/which question, run `repo-search -- "<the words the code uses>"` before grep. Use `grep`/`rg` for exact identifiers and strings, YAML/CI workflows, extensionless files, or when repo-search is missing or prints the weak-query warning. Open the printed ranges before relying on a hit.
