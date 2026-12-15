# Run mark

The run mark's fields and the commands that write and record it, for the section Run mark of `../SKILL.md`.

When a start, apply, planning or close instruction arrives and the worktree check passes, this skill writes the run mark, `$(git rev-parse --git-dir)/agent-harness/conductor-run.json` in the thread's worktree. Only this skill writes it. The session that writes the mark owns the run, so reviewers and fixers it starts in that worktree are not held. A care message, an item run's hand-offs and a refresh message use the commands below instead of a whole write. The mark is a JSON object:

- `issue`: the issue URL.
- `launchKey`, `attempt`, `conductorThread`: as in the instruction, the attempt being the number after `attempt` in the launch key; in a workflow run `run`, the `Run:` value, in place of `conductorThread`.
- `phase`: `plan` for the start, planning or close instruction, `implement` for the apply instruction. In a workflow run an item run keeps `plan` and a care turn keeps the phase the mark has; only its step result names the phase `care` or `item`.
- `reviewModel`: the `Review model` cell of the instruction, or of a later refresh message, as written, `null` for `none`.
- `reviewRounds`: the `Review rounds` number.
- `handoff`: `null` when the mark is written for a new phase; `plan-reported`, `pr-armed` or `item-closed` after a hand-off; `waiting` while asking the owner by [Ask the owner](../SKILL.md#ask-the-owner); in a [workflow run](workflow-run.md), `step-done`, `step-question`, `step-waiting` or `step-stopped` just before the step result is given, `step-done` recording an item run in place of `item-closed`.
- `question`: the short question while `handoff` is `waiting`, or the question's short text with `step-question` in a workflow run, otherwise `null`.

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
mark="$(git rev-parse --git-dir)/agent-harness/conductor-run.json"; jq --arg h <plan-reported|pr-armed|item-closed|step-done|step-waiting|step-stopped> '.handoff = $h' "$mark" > "$mark.tmp" && mv "$mark.tmp" "$mark" || { rm -f "$mark.tmp"; false; }
```

Record a [review refresh](../SKILL.md#review-refresh) with this command, in phase `plan` only. It changes `reviewModel` and nothing else, and it fails, leaving the mark as it is, in another phase or once the plan is reported (`plan-reported`) or, in a workflow run, finished (`step-done`):

```bash
refreshed='<Review model>'; mark="$(git rev-parse --git-dir)/agent-harness/conductor-run.json"
jq --arg model "$refreshed" 'if .phase != "plan" or .handoff == "plan-reported" or .handoff == "step-done" then error("no refresh in this phase") else . end
  | .reviewModel = (if $model == "none" then null else $model end)' "$mark" > "$mark.tmp" && mv "$mark.tmp" "$mark" || { rm -f "$mark.tmp"; false; }
```

In a [workflow run](workflow-run.md), write the whole mark with this command instead, at every instruction that writes the mark. It writes `run`, the `Run:` value, in place of `conductorThread`, and every other field as above:

```bash
run='<Run>'; mark="$(git rev-parse --git-dir)/agent-harness/conductor-run.json"; mkdir -p "$(dirname "$mark")"
jq -n --arg issue '<Issue>' --arg key '<Launch key>' --arg run "$run" --arg phase <plan|implement> \
  --arg model '<Review model>' --argjson rounds <Review rounds> \
  '{issue: $issue, launchKey: $key,
    attempt: (($key | match("attempt ([0-9]+)$").captures[0].string | tonumber) // error("launch key has no attempt")),
    run: $run, phase: $phase, reviewModel: (if $model == "none" then null else $model end),
    reviewRounds: $rounds, handoff: null, question: null}' > "$mark.tmp" && mv "$mark.tmp" "$mark" || { rm -f "$mark.tmp"; false; }
```

In a workflow run, record a question with this command, which sets `handoff` to `step-question` and `question` to the question's short text together. Write each `'` in the question as `'\''`:

```bash
asked='<Question>'; mark="$(git rev-parse --git-dir)/agent-harness/conductor-run.json"
jq --arg asked "$asked" '.handoff = "step-question" | .question = $asked' "$mark" > "$mark.tmp" && mv "$mark.tmp" "$mark" || { rm -f "$mark.tmp"; false; }
```

In a workflow run, a message of the run that starts task work sets `handoff` and `question` back to `null` with:

```bash
reset=null; mark="$(git rev-parse --git-dir)/agent-harness/conductor-run.json"
jq --argjson reset "$reset" '.handoff = $reset | .question = $reset' "$mark" > "$mark.tmp" && mv "$mark.tmp" "$mark" || { rm -f "$mark.tmp"; false; }
```

A care message resets with it before its work, an item run records `step-done` with the hand-off command, and a refresh message changes only `reviewModel` above, leaving `handoff` as it is; [workflow-run.md](workflow-run.md) gives their order.

A hand-started session writes no mark. Delete the file to end a run by hand.
