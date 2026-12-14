# Ask the owner on GitHub

In a workflow run (an instruction with a `Run:` line), ask by [workflow-run.md](workflow-run.md) instead: return `question`; post no comment and add no label.

Without a mark, ask in the thread plainly and wait. `<repo>` and `<issue>` are the `owner/name` and number of `Issue`; `<work>` is a folder made by `mktemp -d`. Write a `'` inside a quoted value as `'\''`.

## Ask

1. **Read the labels.** It prints `true` when `blocked` is already set. A failed read prints `true` too, the safe side:

   ```bash
   gh issue view <issue> --repo <repo> --json labels --jq '[.labels[].name | ascii_downcase] | index("blocked") != null' || echo true
   ```

2. **Post the question comment.** The third line is the marker: `<marker>` is `'Label blocked was already set.'` when step 1 printed `true`, and `''` otherwise. Then the question:

   ```bash
   printf 'Question from the task thread.\nResume in phase: %s.\n%s\n%s\n' "$(jq -r .phase "$(git rev-parse --git-dir)/agent-harness/conductor-run.json")" <marker> '<question>' > <work>/question.md
   gh issue comment <issue> --repo <repo> --body-file <work>/question.md
   ```

   When the post fails, say in the thread that the issue has no question, and skip steps 3 and 4: no label without the question. Still write the mark, starting its `question` with `(not posted to the issue) `, and ask.

   A question asked in the entry or in care records the pull request number in its issue comment and in its brainstorm entry, so the answer turn reads it before the pull request lookup.
3. **Make sure the label exists**, as the conductor does in [The label `blocked`](../../project-conductor/references/run-github.md#the-label-blocked):

   ```bash
   gh api repos/<repo>/labels/blocked --jq .name > <work>/label.txt 2> <work>/label.err; echo "exit $?"
   ```

   `exit 0`: it exists. Another exit with `HTTP 404` in `<work>/label.err`: it is missing. Create it, then run the lookup again, which must print `exit 0`:

   ```bash
   gh label create blocked --repo <repo> --color B60205 --description "Waiting for the owner"
   ```

   Any other failure, or a failed create: say in the thread that the label could not be added, with the error, and skip step 4.
4. **Add the label:** `gh issue edit <issue> --repo <repo> --add-label blocked`. A failed add is reported in the thread, and the run goes on.
5. **Write the mark** with the short question:

   ```bash
   mark="$(git rev-parse --git-dir)/agent-harness/conductor-run.json"; jq --arg q '<short question>' '.handoff = "waiting" | .question = $q' "$mark" > "$mark.tmp" && mv "$mark.tmp" "$mark" || { rm -f "$mark.tmp"; false; }
   ```

   A failed write is reported in the thread; still ask.

6. **Write the brainstorm entry.** Append `### <YYYY-MM-DD>: <title>` with the question under `## Questions to the owner` at the end of the change's `brainstorm.md`, the archived one once archived; add the heading when it is missing. From the arming line on, that entry is committed locally and pushed only with the next fix, never on its own. When no change folder exists yet (a reconcile question), write the entry right after the change is created. In an item run, write to the milestone's `00-plan.md` instead (carried into the full plan; before the folder exists, once it does).
7. **Ask in this thread** with the options, the consequences of each and a recommendation.
8. **End the turn.** Send no phase report. Do not go on until the owner answers, however long it takes: no timeout is consent.

## Park

For a criterion that needs a real device or account, in a conductor run, park it by the steps below. A close run never parks ([close-run.md](close-run.md)): a criterion that needs a device or account is a gap of its `Close check:`.

1. **Try the home devices.** Where the host lists a skill named `homepc`, also behind a plugin prefix such as `homepc:homepc`, load it and try to prove the criterion on a device, or with a signed-in app, that it offers. Proved: record the evidence and go on; nothing is parked. The criterion ran and failed because of the work: fix the work; that is not a reason to park. Only a device or account that is not there or cannot be reached goes to step 2. A host without the skill goes to step 2 at once.
2. **Ask,** by the steps of [Ask](#ask), with `<question>` starting with this line, which makes it the comment's fourth, then the question:

   ```text
   Parked: <reason>.
   ```

   `<reason>` is one line that says what is missing and what was tried, and the line ends with a full stop. Two whole lines as examples:

   ```text
   Parked: the T-Watch does not answer on the home PC.
   Parked: the criterion needs an Android phone, and this host has no homepc skill.
   ```

   The conductor reads this line and lists the task as parked. A pull request number that the question records comes after it.

The label, the mark, the wait and the [Answer](#answer) are those of any question. No later try of the device ends the wait: the owner's answer does.

## Answer

One thread runs per issue, so a question comment by the agent account on the issue is this thread's own. When the owner answers:

1. **Post the answer comment**, the answer quoted:

   ```bash
   printf '%s\n' '<answer>' | sed 's/^/> /' | { printf 'Answer from the task thread.\n'; cat; } > <work>/answer.md
   gh issue comment <issue> --repo <repo> --body-file <work>/answer.md
   ```

   A failed post is reported in the thread, and the run goes on.

2. **Decide on the label.** Read the mark. When its `handoff` is not `waiting` (a failed mark write in Ask step 5 leaves it so), its `question` starts with `(not posted to the issue) `, or the mark cannot be read, this prints `leave`: leave the labels alone, tell the owner that the label was not touched, so `blocked` stays as it is, and to remove it themselves if no conductor stop holds the issue, then go to step 4. It prints `read` otherwise:

   ```bash
   jq -r '(.handoff == "waiting") as $w | ((.question // "") | startswith("(not posted to the issue) ")) as $np | if $np or ($w | not) then "leave" else "read" end' "$(git rev-parse --git-dir)/agent-harness/conductor-run.json" 2>/dev/null | grep -qx read && echo read || echo leave
   ```

   When it printed `read`, read the agent's comments; `<agent>` is `gh api user --jq .login`. The newest one that starts with `Run stopped by the conductor.` or `Question from the task thread.` decides. It prints `remove`, `keep` or `read failed`:

   ```bash
   gh api repos/<repo>/issues/<issue>/comments --paginate > <work>/comments.json && jq -rs --arg a '<agent>' '[.[][] | select(.user.login == $a) | (.body | gsub("\r";"")) as $b | select($b | startswith("Run stopped by the conductor.") or startswith("Question from the task thread.")) | {at: .created_at, b: $b}] | sort_by(.at) | (last // {b: ""}).b as $b | if ($b | startswith("Question from the task thread.")) and ($b | split("\n") | index("Label blocked was already set.") == null) then "remove" else "keep" end' <work>/comments.json || echo "read failed"
   ```

3. **Remove or keep `blocked`.**
   - `remove`: `gh issue edit <issue> --repo <repo> --remove-label blocked`. A failed removal is reported in the thread, and the run goes on.
   - `keep`: leave the label and tell the owner: "`blocked` was already set, or could not be read, when the question was asked, or a conductor stop came later; remove it yourself if no conductor stop holds the issue."
   - `read failed`: leave the label and tell the owner that the issue's comments could not be read; remove it yourself if no conductor stop holds the issue.
4. **Reset the mark:**

   ```bash
   mark="$(git rev-parse --git-dir)/agent-harness/conductor-run.json"; jq '.handoff = null | .question = null' "$mark" > "$mark.tmp" && mv "$mark.tmp" "$mark" || { rm -f "$mark.tmp"; false; }
   ```

   When it fails, run it once more; when that fails too, tell the owner in this thread: a mark left at `waiting` turns off the turn-end hold, so the run must be ended or the mark fixed by hand. The run then goes on with the next steps: the brainstorm entry (step 5) and going on (step 6).
5. **Add the answer** to the question's brainstorm entry at the end of the change's `brainstorm.md`, the archived one once archived; from the arming line on, that entry is committed locally and pushed only with the next fix, never on its own. When no change folder exists yet, write the question and the answer together once the change is created. In an item run, write to the milestone's `00-plan.md` instead (carried into the full plan; before the folder exists, once it does).
6. **Continue the route.** In a marked run an owner's message enters [care-github.md#routing](care-github.md#routing): an answer that ends care writes the end first, then the answer handshake runs; every other message runs the handshake first only where it answers a question this thread recorded. After the handshake, go on by the route Routing selected from the pull request lookup and the entry line (route 1 or 4), not by the mark's `phase` alone, without waiting for a slot; in the plan phase, or with no route, go on at once in the mark's `phase`.
