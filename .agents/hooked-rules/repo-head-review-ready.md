---
pointer: "Ready and merge need a Head review line that covers the PR head"
gates: ["(?:^|[;&|\\n(`])\\s*(?:(?:[A-Za-z_]\\w*=[^\\s;&|()`]*|env|command|sudo|time|nohup|exec|nice(?:\\s+-n\\s*[^-\\s]\\S*|\\s+-\\d+)?|if|elif|while|until|then|do|else|\\{|!|timeout\\s+\\S+)\\s+)*(?:[^\\s;&|()`]*/)?gh(?:\\s+(?:-R|--repo)(?:=|\\s+|(?=[^\\s=]))(?:\"[^\"]*\"|'[^']*'|\\S+))*\\s+pr(?:\\s+(?:-R|--repo)(?:=|\\s+|(?=[^\\s=]))(?:\"[^\"]*\"|'[^']*'|\\S+))*\\s+(?:ready|merge)\\b"]
requires: ["head-review"]
exempt: ["\\bready\\b.*\\s--undo(?=[\\s)`]|$)", "\\bmerge\\b.*\\s--disable-auto(?=[\\s)`]|$)"]
---
Mark a PR ready or merge it only when its description has a `Head review:` line that covers the PR head commit. Add or update that line after a review of the current head, then run the command again. The owner can run the command by hand.
