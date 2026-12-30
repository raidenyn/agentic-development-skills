# Run mark

The run mark is `$(git rev-parse --git-dir)/agent-harness/conductor-run.json` in the thread's worktree. It tells a session that the worktree is a conductor run, and the stop hook whether a turn may end. The conductor's tick reads it, and never writes it: a thread that ended its turn with `handoff` `null` gets a message to go on, one with `waiting` does not. Only `task-run` writes it: at the first instruction, once the checks pass, and at the apply instruction. The session that writes it owns the run, so reviewers and fixers it starts in that worktree are not held.

**An older mark.** A mark of the same repository and issue with a smaller attempt is replaced. A mark of another issue or of a later attempt stops the thread and stays unchanged: say so and end the turn.

The mark is a JSON object:

- `issue`: the issue URL.
- `launchKey`, `attempt`, `run`: as in the instruction, the attempt being the number after `attempt` in the launch key and `run` the value of `Run:`.
- `phase`: `plan` for the start and the item instruction, `implement` for the apply instruction. It stays `implement` while the pull request is cared for.
- `reviewModel`: the `Review model` cell as written, `null` for `none`.
- `reviewRounds`: the `Review rounds` number.
- `phaseStartedAt`: the time this phase's mark was written, in UTC; hand-offs keep it.
- `handoff`: `null` when the mark is written, else one of the values below.
- `question`: the short text of a plain-text question while `handoff` is `waiting` for its answer, otherwise `null`.

## Hand-offs

Set `handoff` just before you end a turn, to one of these and nothing else:

| Value           | When                                                                                                                                                                                                                                                                                                            |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plan-reported` | The switch was requested, or its command failed and the tick makes it.                                                                                                                                                                                                                                          |
| `waiting`       | You wait for the owner after a plain-text question or a plain stop, for background work whose end the host reports, or for a watched pull request whose required checks are unfinished or whose branch you just updated. The owner said "stop" or took the task over, or the pull request merged or was closed. |
| `pr-armed`      | The pull request is ready and watched, with auto-merge settled.                                                                                                                                                                                                                                                 |
| `item-closed`   | An item run ended.                                                                                                                                                                                                                                                                                              |

A question asked with the question tool ends no turn and records nothing. A turn that goes on with task work first sets `handoff` and `question` back to `null`.

## Commands

Write each mark in its own foreground shell call, never alongside another call or while a reviewer runs in the background: the hook gives the run to the session of the first shell call that sees the new mark.

Write the whole mark, at an instruction. A launch key without `attempt <n>` makes the command fail, and the old mark stays:

```bash
run='<Run>'; mark="$(git rev-parse --git-dir)/agent-harness/conductor-run.json"; mkdir -p "$(dirname "$mark")"
jq -n --arg issue '<Issue>' --arg key '<Launch key>' --arg run "$run" --arg phase <plan|implement> \
  --arg model '<Review model>' --argjson rounds <Review rounds> \
  '{issue: $issue, launchKey: $key,
    attempt: (($key | match("attempt ([0-9]+)$").captures[0].string | tonumber) // error("launch key has no attempt")),
    run: $run, phase: $phase, reviewModel: (if $model == "none" then null else $model end),
    reviewRounds: $rounds, phaseStartedAt: (now | todate), handoff: null, question: null}' > "$mark.tmp" && mv "$mark.tmp" "$mark" || { rm -f "$mark.tmp"; false; }
```

Record a hand-off:

```bash
handoff=<plan-reported|waiting|pr-armed|item-closed>; mark="$(git rev-parse --git-dir)/agent-harness/conductor-run.json"
jq --arg h "$handoff" '.handoff = $h | .question = null' "$mark" > "$mark.tmp" && mv "$mark.tmp" "$mark" || { rm -f "$mark.tmp"; false; }
```

Record a plain-text question, which sets `waiting` too. Write each `'` in the question as `'\''`:

```bash
asked='<Question>'; mark="$(git rev-parse --git-dir)/agent-harness/conductor-run.json"
jq --arg asked "$asked" '.handoff = "waiting" | .question = $asked' "$mark" > "$mark.tmp" && mv "$mark.tmp" "$mark" || { rm -f "$mark.tmp"; false; }
```

Go on with task work:

```bash
reset=null; mark="$(git rev-parse --git-dir)/agent-harness/conductor-run.json"
jq --argjson reset "$reset" '.handoff = $reset | .question = $reset' "$mark" > "$mark.tmp" && mv "$mark.tmp" "$mark" || { rm -f "$mark.tmp"; false; }
```

A hand-started session writes no mark. Delete the file to end a run by hand.
