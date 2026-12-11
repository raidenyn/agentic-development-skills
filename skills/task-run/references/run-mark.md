# Run mark

The run mark's fields and the commands that write and record it, for the section Run mark of `../SKILL.md`.

When a start, apply, planning or close instruction arrives and the worktree check passes, this skill writes the run mark, `$(git rev-parse --git-dir)/agent-harness/conductor-run.json` in the thread's worktree. Only this skill writes it. The session that writes the mark owns the run, so reviewers and fixers it starts in that worktree are not held. The mark is a JSON object:

- `issue`: the issue URL.
- `launchKey`, `attempt`, `conductorThread`: as in the instruction, the attempt being the number after `attempt` in the launch key.
- `phase`: `plan` for the start, planning or close instruction, `implement` for the apply instruction.
- `reviewModel`: the `Review model` cell of the instruction, or of a later refresh message, as written, `null` for `none`.
- `reviewRounds`: the `Review rounds` number.
- `handoff`: `null` when the mark is written for a new phase; `plan-reported`, `pr-armed` or `item-closed` after a hand-off; `waiting` while asking the owner by [Ask the owner](../SKILL.md#ask-the-owner).
- `question`: the short question while `handoff` is `waiting`, otherwise `null`.

Write each mark in its own foreground shell call, never alongside another call or while a reviewer runs in the background: the owner claim lands on the first shell call that sees the new mark identity, and it must be this session's.

Write the whole mark with:

```bash
mark="$(git rev-parse --git-dir)/agent-harness/conductor-run.json"; mkdir -p "$(dirname "$mark")"
jq -n --arg issue '<Issue>' --arg key '<Launch key>' --arg thread '<Conductor thread>' --arg phase <plan|implement> \
  --arg model '<Review model>' --argjson rounds <Review rounds> \
  '{issue: $issue, launchKey: $key,
    attempt: (($key | capture("attempt (?<n>[0-9]+)$").n | tonumber) // error("launch key has no attempt")),
    conductorThread: $thread, phase: $phase, reviewModel: (if $model == "none" then null else $model end),
    reviewRounds: $rounds, handoff: null, question: null}' > "$mark.tmp" && mv "$mark.tmp" "$mark" || { rm -f "$mark.tmp"; false; }
```

A launch key without `attempt <n>` makes `jq` fail, so the command exits non-zero and the old mark stays.

Record a hand-off with:

```bash
mark="$(git rev-parse --git-dir)/agent-harness/conductor-run.json"; jq --arg h <plan-reported|pr-armed|item-closed> '.handoff = $h' "$mark" > "$mark.tmp" && mv "$mark.tmp" "$mark" || { rm -f "$mark.tmp"; false; }
```

Record a [review refresh](../SKILL.md#review-refresh) with this command, in phase `plan` only. It changes `reviewModel` and nothing else, and it fails, leaving the mark as it is, in another phase or once the plan is reported:

```bash
refreshed='<Review model>'; mark="$(git rev-parse --git-dir)/agent-harness/conductor-run.json"
jq --arg model "$refreshed" 'if .phase != "plan" or .handoff == "plan-reported" then error("no refresh in this phase") else . end
  | .reviewModel = (if $model == "none" then null else $model end)' "$mark" > "$mark.tmp" && mv "$mark.tmp" "$mark" || { rm -f "$mark.tmp"; false; }
```

A hand-started session writes no mark. Delete the file to end a run by hand.
