---
pointer: "Conventional Commits for commits and PR titles"
skills: ["openspec-apply-change"]
gates: ["(?:^|[;&|\\n(`])\\s*(?:(?:[A-Za-z_]\\w*=[^\\s;&|()`]*|env|command|sudo|time|nohup|exec|nice(?:\\s+-n\\s*[^-\\s]\\S*|\\s+-\\d+)?|if|elif|while|until|then|do|else|\\{|!|timeout\\s+\\S+)\\s+)*(?:[^\\s;&|()`]*/)?git(?:\\s+(?:-[Cc]\\s+(?:\"[^\"]*\"|'[^']*'|[^-\\s\"'=][^\\s\"'=]*(?:=(?:\"[^\"]*\"|'[^']*'|[^\\s\"']*))?)|--(?:git-dir|work-tree|namespace)\\s+[^-\\s]\\S*|--?\\w[\\w-]*(?:=\\S+)?))*\\s+commit\\b", "(?:^|[;&|\\n(`])\\s*(?:(?:[A-Za-z_]\\w*=[^\\s;&|()`]*|env|command|sudo|time|nohup|exec|nice(?:\\s+-n\\s*[^-\\s]\\S*|\\s+-\\d+)?|if|elif|while|until|then|do|else|\\{|!|timeout\\s+\\S+)\\s+)*(?:[^\\s;&|()`]*/)?gh\\s+pr\\s+(?:create|edit)\\b"]
---

Commits and PR titles follow Conventional Commits: `type(optional scope): summary`.

- Allowed types: `feat`, `fix`, `perf`, `docs`, `chore`, `ci`, `build`, `refactor`, `test`, `style`, `revert`.
- `feat` bumps the minor version; `!` after the type or a `BREAKING CHANGE:` line bumps the major version; anything else bumps the patch version.
- A PR title is at most 92 characters. GitHub squashes with the PR title as the commit subject, so the title picks the bump, and the parser matches `BREAKING CHANGE:` even inside a code fence.
