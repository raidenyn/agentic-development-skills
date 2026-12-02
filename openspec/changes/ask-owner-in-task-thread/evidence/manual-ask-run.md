# Manual ask-and-answer run

Run on 2026-12-02 by the commands of `skills/task-run/SKILL.md`, section "Ask the owner", copied literally with placeholders filled.

- Scratch issue: https://github.com/raidenyn-shadow/task-run-scratch/issues/36 ("Scratch: ask handshake check (#39)"), closed afterwards.
- Run mark: a throwaway `git init` directory in the session scratchpad (not this repository's git dir), phase `plan`, removed afterwards.
- `<repo>` = `raidenyn-shadow/task-run-scratch`, `<issue>` = `36`, `<work>` = a `mktemp -d` folder, agent = `raidenyn-shadow`.
- Question: "Which option should the scratch run take: A or B?"; short question: "Option A or B?". Owner's answer, played as plain text: "Use option A."
- The brainstorm-entry steps (Ask step 6, Answer step 5) write to the real change's `brainstorm.md` and were not run in the scratch directory.

Result: every command exited 0; the answer step printed `remove`; `blocked` was added after the Ask half and removed after the Answer half; the mark went `plan/null` -> `waiting` -> `null`.

## Transcript (`set -x` trace; state dumps between the halves)

```
+ cd <scratch>
++ mktemp -d
+ W=/tmp/tmp.WHDapD3ivS
++ git rev-parse --git-dir
+ mark=.git/agent-harness/conductor-run.json
++ dirname .git/agent-harness/conductor-run.json
+ mkdir -p .git/agent-harness
+ jq -n --arg issue https://github.com/raidenyn-shadow/task-run-scratch/issues/36 --arg key 'scratch attempt 1' --arg thread scratch-conductor --arg phase plan --arg model none --argjson rounds 1 $'{issue: $issue, launchKey: $key,\n    attempt: (($key | capture("attempt (?<n>[0-9]+)$").n | tonumber) // error("launch key has no attempt")),\n    conductorThread: $thread, phase: $phase, reviewModel: (if $model == "none" then null else $model end),\n    reviewRounds: $rounds, handoff: null, question: null}'
+ mv .git/agent-harness/conductor-run.json.tmp .git/agent-harness/conductor-run.json
+ cat .git/agent-harness/conductor-run.json
{
  "issue": "https://github.com/raidenyn-shadow/task-run-scratch/issues/36",
  "launchKey": "scratch attempt 1",
  "attempt": 1,
  "conductorThread": "scratch-conductor",
  "phase": "plan",
  "reviewModel": null,
  "reviewRounds": 1,
  "handoff": null,
  "question": null
}
++ git rev-parse --git-dir
+ test -f .git/agent-harness/conductor-run.json
+ echo 'conductor run: ask by this section'
conductor run: ask by this section
+ echo '=== ASK ==='
=== ASK ===
+ gh issue view 36 --repo raidenyn-shadow/task-run-scratch --json labels --jq '[.labels[].name | ascii_downcase] | index("blocked") != null'
false
+++ git rev-parse --git-dir
++ jq -r .phase .git/agent-harness/conductor-run.json
+ printf 'Question from the task thread.\nResume in phase: %s.\n%s\n%s\n' plan '' 'Which option should the scratch run take: A or B?'
+ gh issue comment 36 --repo raidenyn-shadow/task-run-scratch --body-file /tmp/tmp.WHDapD3ivS/question.md
https://github.com/raidenyn-shadow/task-run-scratch/issues/36#issuecomment-7353899516
+ gh api repos/raidenyn-shadow/task-run-scratch/labels/blocked --jq .name
+ echo 'exit 0'
exit 0
+ gh issue edit 36 --repo raidenyn-shadow/task-run-scratch --add-label blocked
https://github.com/raidenyn-shadow/task-run-scratch/issues/36
++ git rev-parse --git-dir
+ mark=.git/agent-harness/conductor-run.json
+ jq --arg q 'Option A or B?' '.handoff = "waiting" | .question = $q' .git/agent-harness/conductor-run.json
+ mv .git/agent-harness/conductor-run.json.tmp .git/agent-harness/conductor-run.json
+ set +x
--- state after Ask
{"comments":[{"id":"IC_kwDOV7nCMc8AAAABtlOZ_A","author":{"login":"raidenyn-shadow"},"authorAssociation":"OWNER","body":"Question from the task thread.\nResume in phase: plan.\n\nWhich option should the scratch run take: A or B?\n","createdAt":"2026-12-02T18:03:23Z","includesCreatedEdit":false,"isMinimized":false,"minimizedReason":"","reactionGroups":[],"url":"https://github.com/raidenyn-shadow/task-run-scratch/issues/36#issuecomment-7353899516","viewerDidAuthor":true}],"labels":[{"id":"LA_kwDOV7nCMc8AAAADFFNz1A","name":"blocked","description":"Waiting for the owner","color":"B60205"}]}
{
  "issue": "https://github.com/raidenyn-shadow/task-run-scratch/issues/36",
  "launchKey": "scratch attempt 1",
  "attempt": 1,
  "conductorThread": "scratch-conductor",
  "phase": "plan",
  "reviewModel": null,
  "reviewRounds": 1,
  "handoff": "waiting",
  "question": "Option A or B?"
}
=== ANSWER (owner says: Use option A.) ===
+ printf '%s\n' 'Use option A.'
+ sed 's/^/> /'
+ printf 'Answer from the task thread.\n'
+ cat
+ gh issue comment 36 --repo raidenyn-shadow/task-run-scratch --body-file /tmp/tmp.WHDapD3ivS/answer.md
https://github.com/raidenyn-shadow/task-run-scratch/issues/36#issuecomment-7353900555
++ git rev-parse --git-dir
+ jq -r '(.question // "") | startswith("(not posted to the issue) ")' .git/agent-harness/conductor-run.json
false
++ gh api user --jq .login
+ A=raidenyn-shadow
+ gh api repos/raidenyn-shadow/task-run-scratch/issues/36/comments --paginate
+ jq -rs --arg a raidenyn-shadow '[.[][] | select(.user.login == $a) | (.body | gsub("\r";"")) as $b | select($b | startswith("Run stopped by the conductor.") or startswith("Question from the task thread.")) | {at: .created_at, b: $b}] | sort_by(.at) | (last // {b: ""}).b as $b | if ($b | startswith("Question from the task thread.")) and ($b | split("\n") | index("Label blocked was already set.") == null) then "remove" else "keep" end' /tmp/tmp.WHDapD3ivS/comments.json
remove
+ gh issue edit 36 --repo raidenyn-shadow/task-run-scratch --remove-label blocked
https://github.com/raidenyn-shadow/task-run-scratch/issues/36
++ git rev-parse --git-dir
+ mark=.git/agent-harness/conductor-run.json
+ jq '.handoff = null | .question = null' .git/agent-harness/conductor-run.json
+ mv .git/agent-harness/conductor-run.json.tmp .git/agent-harness/conductor-run.json
+ set +x
--- state after Answer
{"comments":[{"id":"IC_kwDOV7nCMc8AAAABtlOZ_A","author":{"login":"raidenyn-shadow"},"authorAssociation":"OWNER","body":"Question from the task thread.\nResume in phase: plan.\n\nWhich option should the scratch run take: A or B?\n","createdAt":"2026-12-02T18:03:23Z","includesCreatedEdit":false,"isMinimized":false,"minimizedReason":"","reactionGroups":[],"url":"https://github.com/raidenyn-shadow/task-run-scratch/issues/36#issuecomment-7353899516","viewerDidAuthor":true},{"id":"IC_kwDOV7nCMc8AAAABtlOeCw","author":{"login":"raidenyn-shadow"},"authorAssociation":"OWNER","body":"Answer from the task thread.\n> Use option A.\n","createdAt":"2026-12-02T18:03:27Z","includesCreatedEdit":false,"isMinimized":false,"minimizedReason":"","reactionGroups":[],"url":"https://github.com/raidenyn-shadow/task-run-scratch/issues/36#issuecomment-7353900555","viewerDidAuthor":true}],"labels":[]}
{
  "issue": "https://github.com/raidenyn-shadow/task-run-scratch/issues/36",
  "launchKey": "scratch attempt 1",
  "attempt": 1,
  "conductorThread": "scratch-conductor",
  "phase": "plan",
  "reviewModel": null,
  "reviewRounds": 1,
  "handoff": null,
  "question": null
}
```

## Turn ends while `waiting`

`src/hooked-rules/conductor-stop.test.mts`, test `handed off passes` (line 151), loops over `plan-reported`, `waiting` and `pr-armed`: for each it writes the mark, calls the turn-end handler and asserts it returns `null` (the turn ends, no hold) and records nothing. `node --test src/hooked-rules/conductor-stop.test.mts`: 21 tests, 21 pass, 0 fail.
