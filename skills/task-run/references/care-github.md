# Care for the pull request on GitHub

The care steps that `../SKILL.md` › Hand-offs › Care points to, for a GitHub pull request in a conductor run: the entry after finalize arms auto-merge, the routing of a woken turn, a care turn, and the count of fixes. Without the run mark, none of this applies: a hand-started session sends no care report, writes no `## Conductor run` section and waits on the pull request as before.

The fixes, the ready gate, the head review and auto-merge are the schema's: follow `openspec/schemas/superspec/entrypoints/ship-resume.md` when present, else reread `finalize` in `openspec/schemas/superspec/schema.yaml`, for the monitoring, head-review, ready and auto-merge operations. This file names those rules and adds only what a conductor run adds. `<repo>` is the `owner/name` and `<issue>` the number of `Issue`; `<branch>` is the branch of `Branch`; `<n>` is the pull request's number, and the attempt's number in a `Care:` line, a ledger line, the care report and the `Launch key`; `<work>` is a folder made by `mktemp -d`; `<sha>` is 40 characters. Read `<Conductor thread>`, `Issue`, `Launch key` and `Attempt` from the run mark, which already holds them as `conductorThread`, `issue`, `launchKey` and `attempt`, so a recovered entry in a compacted context takes them from there.

## Care entry

The entry is one line in the pull request body's `## Conductor run` section, created at the end of the body when it is missing. Read the body just before each write, keeping every other section, then write it back:

```bash
gh pr view <n> --json body --jq .body > <work>/body.md
# edit the section in <work>/body.md
gh pr edit <n> --body-file <work>/body.md
```

**The pull request.** The worktree check pins the branch to `Branch`, so `git branch --show-current` is the head filter. Look it up with:

```bash
gh pr list --repo <repo> --head <branch> --state all --json number,state,isDraft,isCrossRepository,closingIssuesReferences,body
```

Keep the pull requests that are not cross-repository and whose `closingIssuesReferences` hold the task's issue. The one open match is the task's pull request. With none open, a merged or closed match is the task's pull request only when its body holds a line of the current attempt, `Care: attempt <n>,` or `Care: attempt <n>;`; a pull request of an earlier attempt never is, since a restarted attempt reuses the branch and finalize opens its own pull request. A failed lookup is retried once; a second failure, or several open matches, asks the owner by [the ask handshake](ask-owner-github.md#ask) ("look it up again"), so a wake that needed a fix is never dropped silently: the question holds the issue as `blocked`, and the answer turn looks the pull request up again.

1. **Arming.** At each arming point of finalize while the attempt's line is absent or is the bare arming line, write it right before the arming call: the Auto-merge rule of the ready or monitor-to-merge operation, whether it then makes the `gh pr merge --auto` call or finds auto-merge already on. GitHub's `autoMergeRequest` alone never counts as this attempt's arming. `<sha>` is the full head the ready gate holds for at that arming point, the `--match-head-commit` head, read with `gh pr view <n> --json headRefOid`; never `git rev-parse HEAD`, which may hold an unpushed brainstorm commit. `<UTC time>` is from `date -u +%Y-%m-%dT%H:%M:%SZ`. A failed write means no arming call is made.

   The line has exactly four forms, each replacing the one before:

   ```text
   Care: attempt <n>, arming <sha> on <UTC time>.
   Care: attempt <n>, arming <sha> on <UTC time>; handed off.
   Care: attempt <n>, arming <sha> on <UTC time>; handed off; watched.
   Care: attempt <n>, arming <sha> on <UTC time>; handed off; watched and reported.
   ```

   Or the line ends in `; ended by the owner.`; with no arming part it is the whole line `Care: attempt <n>; ended by the owner.`. Once the line holds anything after the arming part, later arming points of the attempt — a care turn re-arming for a new head — never touch it. A resumed finalize that arms another head rewrites the bare arming line before its call, so the line names the head actually armed.

2. **Hand-off.** When the flow has armed auto-merge or reports it cannot (a pull request merged at once counts as armed), record `pr-armed` in the run mark as [run-mark.md](run-mark.md) says, then add `; handed off.`.
3. **Watch.** Call T3's `watch_pull_request` once with `until: "merged"`. The tool keeps one watch per thread and pull request, so a second call with the same value changes nothing: a lost record of the call may be repaired by calling again. For a pull request that arming already merged or closed, a refusal is not a failure: the call was made once. Then add `; watched.`.
4. **Report.** Make sure no command of the thread runs in the background, then send the care report once with `t3_thread_send`, queue mode, fresh context:

   ```json
   {"threadId": "<Conductor thread>",
    "message": "phase-done <repo>#<issue> attempt=<n> phase=implement seq=2 head=<sha>\nRun one wake of the project-conductor skill for this board.",
    "mode": "queue",
    "freshContext": true}
   ```

   `<repo>#<issue>` and the attempt come from the `Launch key` (`<repo>#<issue> attempt <n>`), the apply instruction having no `Attempt` field. `<sha>` is the arming line's head, never looked up again, so a branch GitHub deleted on an immediate merge does not matter. Send it also when arming merged the pull request at once: the conductor answers `report-only`, the issue being closed. The plan report and this one are the only messages the thread sends to the conductor.
5. **Complete.** Replace the line with `Care: attempt <n>, arming <sha> on <UTC time>; handed off; watched and reported.` Then end the turn; the exception is a PR wake that finished a recovered entry at [Routing](#routing)'s route 4, which handles itself as a care turn after completing the line.

The watch comes before the report, so `care` on the board implies a thread that holds a watch.

## Failures in the entry turn

A failed body write is retried once; a second failure asks the owner by the ask handshake. The answers offered depend on the step:

- **The arming line:** "retry the write and go on in finalize" (nothing was called yet) or "end care".
- **`; handed off.` or `; watched.`:** "retry the write and go on".
- **The completion after a confirmed report:** only "retry the write", the body write alone, with no lookup and no send.

**The watch call** is idempotent: a failed call is retried once; a second failure asks the owner, "call the watch again and go on" or "end care". A report is never sent without a confirmed watch call.

**The send** is never repeated without a lookup. A failed or unanswered send is looked up in the conductor thread's activity with `t3_thread_read`: `threadId` `<Conductor thread>`, `view: "activity"`, `limit` 100, `runLimit` 50, `maxCharsPerItem` 20000, and the next page with `beforePosition` set to the answer's `earlierPosition`, until it is null or the page's oldest item is older than the arming line's `<UTC time>`. The report is found when a `user_message` whose `senderThreadId` is this thread's own id — from `t3_thread_configure` with no arguments — holds the exact report line. Found means sent: complete the line. Not found asks the owner, "send it again" or "look it up again". A second send is safe: once "Run phase" is `care` the Judge answers a repeated report `handled`, and two copies queued for one wake get `superseded` (the older) and `care`.

**Ending care** is offered only while no send call was made in the attempt; the question's record says whether one was. After a send call, however unclear its outcome, care cannot be ended from the entry: the report may still reach the conductor, which would move the board to `care` for a thread that no longer cares. The answers offered after a send call whose report the lookup did not find are "send it again" and "look it up again", never "end care"; when the lookup found the report and only the completion failed, the only answer is to retry that body write.

**Writing the end.** The answer turn writes `; ended by the owner.` on the line, or the whole line `Care: attempt <n>; ended by the owner.` when there is none, before its answer handshake and while the mark still reads `waiting`. A failed write is retried once; a second failure tells the owner in the thread that the end could not be written and that their next answer retries it, and ends the turn. It is no new question: it posts no issue comment, touches no label and leaves the mark exactly as it is, `waiting`, the first question's `question` with any `(not posted to the issue) ` prefix. So the one answer handshake, run once the end is written, decides on `blocked` from the same mark and comments as it would have for the first question. An open pull request whose auto-merge reads `off` ([A care turn](#a-care-turn)'s read-back) stays so: say in the thread that auto-merge is off and that the merge is now the owner's.

**The record.** Every entry question records the pull request number and what the turn did and saw, including whether a send call was made and whether the lookup confirmed the report. The answer turn acts on that record and on the line, not on memory: it makes exactly the calls the answer allows, in the entry's order, records each on the line, and completes the line only when both the watch and the report are confirmed. A record that says the report was confirmed makes the answer turn perform only the completion's body write for the entry; it looks no report up and sends nothing.

## Routing

A PR wake or an owner's message arrives as a plain message, so a turn is routed by the issue, the mark, the pull request and its body, never by `handoff` alone: the answer handshake resets `handoff` to `null` in every phase.

**Told apart.** A **PR wake** is the host's watch notice for the watched pull request, T3's message for it, sent by no thread and no user. A message from **another thread** is neither a wake nor the owner's and changes nothing — unless it is a start, apply, planning or close instruction, which follows Hand-offs, or a refresh message, which follows [Review refresh](../SKILL.md#review-refresh). A **host notice of the thread's own waited work** (a subagent or a background command it started) continues that turn's work and is neither. Every other message is the **owner's**.

**Its own run.** Every routed turn, a wake or the owner's message alike, first checks that the mark is its own run's: the mark's `launchKey` equals the thread's title, read with `t3_thread_read` with the `threadId` from `t3_thread_configure` with no arguments, `limit` 1, `thread.title`. When it does not, the turn is not routed: a PR wake changes nothing and ends, and an owner's message follows Hand-offs as today. A start, apply, planning or close instruction or a refresh message is never routed, and in phase `plan` routing adds nothing: the turn follows Hand-offs as today.

**Step 0, before the pull request lookup.**

- A PR wake while `handoff` is `waiting` changes nothing, the mark included, and asks nothing; end the turn.
- An owner's message that answers a question this thread recorded runs the answer handshake first ([ask-owner-github.md](ask-owner-github.md#answer) Answer already handles a mark that Ask step 5 failed to set to `waiting`), so a lookup failure asked about after it never lands on top of a pending question. Then the routes below, with the pull request lookup.
- **The end-care exception.** An answer that ends care ("end care" of an entry question, "take over" of the bounded-fixing Ask) first writes the end, on the pull request whose number the question records — every question asked in the entry or in care records it — then runs the handshake. A failed write, or a failed read of that pull request, is retried once and then told to the owner as [Writing the end](#failures-in-the-entry-turn) says, the mark left `waiting`.
- An owner's go-on after a route-3 hold (the thread's last note in its thread is that hold), or a reply to a plain stop, answers no recorded question, so no handshake runs for it.

**Route 1: the task's pull request is merged or closed.** A wake or an owner's message alike: the run's work ends. After the answer handshake when there is one, nothing more is written, sent or called, and the mark is left as that handshake leaves it (`handoff` `null`); `pr-armed` is not restored, since this route wins over the hand-off below. Only the arming turn itself, whose arming merged the pull request at once, still makes entry steps 2 to 5 within that turn; a later turn that finds it merged ends here even when the entry was not finished, and the conductor's Settle step handles the merged work. When the conductor-run stop hook then holds such a turn once for a missing hand-off, say in the thread that the run's work has ended and end the turn again.

**Route 2: after an owner's message** the turn goes on at once by route 4, a go-on after a route-3 hold included; route 3 never holds an owner's message.

**Route 3: a PR wake while `blocked` is on the issue**, with the mark not `waiting`. Read the labels with `gh issue view <issue> --repo <repo> --json labels`; a failed read is retried once, and a second failure counts as `blocked`, the safe side, the note then saying the labels could not be read. A conductor stop (its label may come without its comment) or the owner holds the issue, so the wake changes nothing on GitHub, before any other GitHub write of a care turn. Say in the thread: "This pull request wake was not handled because `blocked` holds the issue; tell this thread to go on once the hold is lifted." Then end the turn. The owner's go-on is an owner's message, so route 4 handles it as a care turn on the pull request's state then.

**Route 4: the mark's phase.** `plan`: go on in planning as today. `implement`, by the entry line of the current attempt. An entry already past arming (`; handed off.`, `; watched.`, `; ended by the owner.`, or complete) is routed by its own bullet and is never rewritten as bare:

- **No line:** when the change is archived and the pull request is open and ready, whatever auto-merge shows, do not go back to finalize's head review operation, which the ready pull request already counts as done: make the auto-merge check and follow **Before the hand-off** below. Unless auto-merge is on for a covered head ([A covered head](#a-covered-head)), run [A care turn](#a-care-turn) item 1's `Head review stopped` guard, as the bare-arming branch does; an uncleared stop asks the owner, and a cleared one resumes the review before any push or Ready-gate wait. Then enter [A care turn](#a-care-turn) items 2 to 4 (Monitoring, Push and the Ready gate, Head review, then Auto-merge), write the `Head review:` line for the reviewed head unless it is a covered head ([A covered head](#a-covered-head)), and only then hand off, watch and report. When the change is not archived, or the pull request is not open and ready, go on in the implement phase as today, at the first step that is not done; finalize writes the arming line at its arming point.
- **`arming <sha>` only:** the hand-off was not recorded. For an open, ready pull request, armed or not: make the auto-merge check first and follow **Before the hand-off** below, so items 1 to 4 run unless auto-merge is on for a covered head ([A covered head](#a-covered-head)). Run [A care turn](#a-care-turn) item 1's `Head review stopped` guard on the current attempt's body before the hand-off. An uncleared stop asks the owner and writes no hand-off; a cleared one resumes the head review first. A review that ends with a fast-forward push writes the `Head review:` line and, only when this attempt's arming line is absent or bare, that line to the pushed head, in one PR-body edit. A bare arming line whose `<sha>` differs from the pull request's current head, or whose current head no `Head review:` line names and is not a covered head ([A covered head](#a-covered-head)), is an interrupted cleared-stop recovery even when no `Head review stopped` line remains: it must go on through [A care turn](#a-care-turn) items 2 and 3 (Monitoring, Push and the Ready gate, then Head review). When the push had to merge a remote change, go back to items 2 and 3 for the merged head: when the ready gate already holds, review that head now, write the `Head review:` line, and go on; only when the gate does not hold and nothing is left to fix, call entry step 3's `until: "merged"` watch, if it is not already held, leave the line at its bare arming form, and end the turn without entry step 4's report, so the next wake resumes the review. A merged head that is a covered head needs no new review and no new line ([A covered head](#a-covered-head)). Do not send the report until a `Head review:` line names the reviewed head or the reviewed head is a covered head ([A covered head](#a-covered-head)). An entry already past arming is routed by its own bullet and is never rewritten. Armed on GitHub for a covered head ([A covered head](#a-covered-head)) (the pull request still open, route 1 having taken a merged one): on every turn, before the hand-off, reconcile the arming line's `<sha>` with the pull request's current head only when it is absent or bare; then the hand-off is due, so go on from entry step 2. Open and unarmed: after the guard and its review, resume finalize's Auto-merge rule to arm, then go on from entry step 2; this is item 4, after items 1 to 3, not the Auto-merge rule alone; do not return to the head review operation, which the ready pull request already counts as done.
- **`; handed off.` without `; watched.`:** the watch may or may not have been called; calling it again changes nothing, so call it, write `; watched.` and go on from entry step 4. When the turn is a PR wake, it then also handles that wake as a care turn, so a failed check that woke it is not dropped.
- **`; watched.` without completion:** the watch was made. When the turn is an answer and its record says the report was confirmed, complete the line with that body write alone: no lookup and no send, a failed write following the body-write rule (retry once, then ask only to retry the write). Otherwise look the report up as [Failures in the entry turn](#failures-in-the-entry-turn) says: found, complete the line; not found, ask the owner as for a send not found. When the turn is a PR wake and the line is then complete, it also handles that wake as a care turn.
- **`; ended by the owner.`:** the owner took the pull request over; every turn of this attempt changes nothing.
- **Complete:** a care turn.

**Before the hand-off.** One order holds for an open, ready pull request whose entry line for this attempt is absent or bare, in the first two bullets above and in [Hand-offs](../SKILL.md#hand-offs) › Apply:

1. Make the auto-merge check of [A care turn](#a-care-turn) first, before the `Head review stopped` guard.
2. Auto-merge is on for a covered head ([A covered head](#a-covered-head)): the hand-off is due. An absent line is first written for that head (entry step 1).
3. Otherwise run items 1 to 4 of [A care turn](#a-care-turn), also when the bare line and a `Head review: ` line both name the current head, or a clean merge of the base covers the current head ([A covered head](#a-covered-head)). A failed check, a conflict or a comment that came meanwhile is then fixed by item 2.
4. Hand off only when auto-merge reads `on` for a covered head ([A covered head](#a-covered-head)), when this turn's arming merged the pull request at once, or when the Auto-merge rule says that it cannot be armed.
5. When nothing is left to fix and a required check is unfinished, leave the line at its bare arming form (write it for the current head when it is absent), hold the `until: "merged"` watch, send no report and end the turn. The next wake starts again at 1.

An owner's answer to an entry question makes exactly the calls the answer allows, in the entry's order, records each on the line, and completes it only when both are confirmed. `autoMergeRequest` alone never counts as this attempt's arming.

**The hand-off at the end of a turn.** A turn that asks the owner ends with `waiting`, which wins over everything below. Otherwise, after an answer handshake on an open pull request, a turn whose entry line is complete records `pr-armed` again, also when it then changes nothing on GitHub (the mark is local). A turn that writes `; ended by the owner.` also records `pr-armed`, since the attempt's work is handed off and the conductor-run stop hook does not hold it. A turn of routes 1 to 3 that ran no handshake leaves the mark as it is; route 1 leaves it as the handshake leaves it.

**A re-sent apply instruction.** It is not routed; it follows Hand-offs › Apply, and it checks route 1 first: a merged or closed pull request ends the run's work right there, nothing written, sent or called. When the pull request is open and it finds the attempt's line already past the arming part, it follows that line's route above instead of resuming finalize's arming points, and ends by the hand-off rule above: `pr-armed` when the line is complete or reads `; ended by the owner.`, `waiting` when it asks the owner.

## A care turn

The thread is in care when the pull request body holds the completed entry line of its current attempt and the pull request is open. A care turn is a PR wake or an owner's go-on, after an answer handshake or after a route-3 hold with none; it sends no care report and calls no watch, and never calls `watch_pull_request` with `until: "checks"`, which would lower the standing `until: "merged"` watch (the exception to [Waiting](../SKILL.md#rules)).

The change is archived by now, so `openspec instructions finalize --change <name>` no longer resolves it: follow `openspec/schemas/superspec/entrypoints/ship-resume.md` when present, else reread `finalize` in `openspec/schemas/superspec/schema.yaml`, and run the items below in this order, with the Review and Auto-merge rules after the head review (item 4), not with the other monitoring rules. Before item 1, make the auto-merge check: the first bullet of "Ready, and auto-merge off for an unreviewed head" below.

1. **Head review guard.** A `Head review stopped` line without `, cleared` stops for the owner (Ask) before any other care write; a cleared one resumes by the head review's own clear rules first. The Ask tells the owner to append `, cleared` to that line in the pull request body and then reply in the thread: the edit's own wake is ignored while the mark reads `waiting`, so the reply is what runs the answer handshake and goes on.
2. **Monitoring, Push and Ready gate rules only.** Fixes are counted as [Fix attempts](#fix-attempts) says. The Review and Auto-merge rules wait for item 4. Auto-merge is turned off and read back before every push.
3. **Head review.** When the ready gate holds and the pull request's current head is not covered ([A covered head](#a-covered-head)), the head review operation's review of that head. The repository's `head-review` check (the hooked-rules check its guidance asks owners to make required) is not counted for this gate while the head is not covered: its failure there is the expected state before this item, not a fix to make in item 2 and not a fix attempt; writing the line re-runs it (`edited`).
4. **Review and Auto-merge rules, after the head review.** Auto-merge is armed for a head only when the head is covered ([A covered head](#a-covered-head)) and the ready gate holds; retries of a head that failed to arm are the Auto-merge rule's. This is the only place where a care turn turns auto-merge on, and it reads the result back.

**The `Head review:` line in care.** Every `Head review:` line rule here is for a head that is not a covered head: a head reached only by clean merges of the base from a named head needs no new review and no new line ([A covered head](#a-covered-head)). Every head review path that ends with a push (a review that ends, or a cleared stop's resume in item 1) writes its `Head review:` line right after that push, naming the pushed head, not after the ready gate holds again, so the checks wake for that push finds the line and repeats no work. This holds only when the push was a plain fast-forward of the reviewed commits. A cleared stop's resume that pushes a new head writes the `Head review:` line right after that push and, only when the attempt's arming line is absent or bare, writes or reconciles that line to the pushed head in the same PR-body edit, since the care report takes its head from the arming line; a completed or owner-ended entry is never rewritten. An Apply turn that resumes an already cleared stop writes or reconciles the attempt's bare arming line to the current head before the review only when the entry is absent or bare, because a line past arming is routed by that entry and is never rewritten; a turn that wrote only one of them is reconciled by rewriting the bare arming line to the current head on the next turn. A replacement attempt with no line on an archived change with an open, ready pull request runs items 2 to 4 here rather than finalize's head review operation, which the ready pull request already counts as done, so the merged head is reviewed before any hand-off. Even when the cleared stop line is gone, a bare arming line whose current head no `Head review:` line names and is not a covered head ([A covered head](#a-covered-head)) is an interrupted recovery: the next turn runs items 2 and 3, watches only when the ready gate does not hold, and sends no report until the line names the reviewed head. When the Push rule had to pull and merge a remote change first, no line is written, a cleared `Head review stopped` line that this push resumed is removed from the body (its resume is done), and the same turn goes back to item 2 for the merged head: when the ready gate holds, item 3 reviews it now and writes the `Head review:` line unless it is a covered head ([A covered head](#a-covered-head)); only when the gate does not hold and nothing is left to fix, call the standing `until: "merged"` watch, if it is not already held, leave the line at its bare arming form, and end the turn without the care report, so the next wake reviews the merged head. A turn that dies between the push and the line runs the review again on the next wake: costly, never wrong.

**Ready, and auto-merge off for an unreviewed head.** In care the pull request stays ready, also on a head review stop. Auto-merge is on only for a covered head ([A covered head](#a-covered-head)), so an approval that comes early cannot merge an unreviewed fix. This holds for every turn that runs the items above, also before the entry line is complete:

- **The auto-merge check**, before item 1: read auto-merge with the second command below. When it is on and the pull request's current head is not covered ([A covered head](#a-covered-head)) (someone else pushed, or an earlier attempt armed it), turn it off now. A stopped head is not covered, so the stop's question never leaves it armed. A read that prints nothing counts as on for a head it cannot check, whatever the body says: turn auto-merge off, and hand nothing off on that read. `MERGED` or `CLOSED` is route 1.
- **Off before every push.** Turn it off before the first push of the turn, unless it already reads `off`; it then stays off through the fix, the head review and the push of its listings.
- **On only at item 4.** A head for which auto-merge was turned off counts as not tried, also when an earlier turn ended before its push and the head is the same.
- **On a head review stop** auto-merge stays off. The head review's draft-only clauses ("keep the PR a draft" on a stop) read in care as "the PR stays ready and auto-merge stays off".

Turn it off and read it back with:

```bash
gh pr merge <n> --disable-auto
gh pr view <n> --json state,autoMergeRequest --jq '"\(.state) \(if .autoMergeRequest == null then "off" else "on" end)"'
```

After arming, run the second command alone. What it prints decides, never an exit code:

| Printed | After turning off | After arming |
|---|---|---|
| `OPEN off` | go on | not armed: the Auto-merge rule's "cannot be armed" |
| `OPEN on` | failed | armed |
| `MERGED …` | route 1 | merged at once: route 1, with its exception for the arming turn |
| `CLOSED …` | route 1 | route 1 |
| nothing | failed | read once more, then ask the owner ("read it again") |

A failed turn-off is run once more. When it fails again, push nothing and ask the owner by [the ask handshake](ask-owner-github.md#ask): auto-merge could not be turned off, they can turn it off on the pull request page, and "go on" runs the step again. With an uncleared `Head review stopped` line, say it in that stop's question, so that there is one question.

**The no-op wake.** A wake with nothing to act on — the `edited` events of the thread's own body writes, or a check that passed while auto-merge is on for a reviewed head — runs items 1 to 4, finds nothing to do and ends the turn. With auto-merge off, a passed check is not such a wake: it may be the one that lets item 3 review the head or item 4 turn auto-merge on.

Trusted input is as today ([Rules](../SKILL.md#rules)). A wake for the merge or the close is route 1: the run's work ends, nothing sent, nothing called. The end-of-turn hand-off is [Routing](#routing)'s: `pr-armed`, or `waiting` when the turn asks the owner.

### A covered head

This holds in every conductor run, a run of the old conductor too. Where this file or `finalize` asks for a `Head review: ` line naming the current head before auto-merge is armed or kept on, a head is also covered when only clean merges of the base lie between it and a head that such a line names, along first parents, walking at most 50 commits back. A clean merge is a commit with two parents whose second parent is an ancestor of the base's tip and whose tree equals the tree `git merge-tree --write-tree` gives for those two parents without a conflict. Such a head needs no new review and no new `Head review:` line; auto-merge may be armed or kept on for it. A merge that resolved a conflict, and any other newer head that is not such a merge, is reviewed as before. A `Head review stopped` line without `, cleared` leaves every head uncovered.

Check the current head against a named head with, for each head a `Head review:` line names:

```bash
git fetch --no-tags origin "+refs/heads/<base>:refs/conductor/<base>" "+refs/heads/<branch>:refs/conductor/<head>"
base=$(git rev-parse refs/conductor/<base>)
commit=$(git rev-parse refs/conductor/<head>)
named=<named>
named=$(git rev-parse --verify "$named^{commit}")
covered=no
i=0
while [ "$i" -lt 50 ]; do
  if [ "$commit" = "$named" ]; then covered=yes; break; fi
  set -- $(git show -s --format=%P "$commit")
  if [ "$#" -ne 2 ]; then break; fi
  git merge-base --is-ancestor "$2" "$base" || break
  tree=$(git merge-tree --write-tree "$1" "$2") || break
  if [ "$(printf '%s\n' "$tree" | head -n 1)" != "$(git rev-parse "$commit^{tree}")" ]; then break; fi
  commit=$1
  i=$((i + 1))
done
git update-ref -d refs/conductor/<base> 2>/dev/null; git update-ref -d refs/conductor/<head> 2>/dev/null
echo "$covered"
```

`<named>` is the head a `Head review:` line names, written as a full commit id or any prefix of 7 to 40 characters; the snippet resolves it to the full commit id before comparing.

## Fix attempts

From the draft pull request on, finalize's monitoring, head-review, ready and auto-merge operations, in a conductor run, check the bound before every push of a fix (a push the schema's Push rule retries included) and before a fix is made. The bound is 5 fix attempts per root cause; the sixth is the Ask.

**The ledger.** Under the `## Conductor run` section, one line per attempt and root cause lists one sha per fix, written by the body read and edit of [Care entry](#care-entry); in the ledger, `<n>` is the attempt's number:

```text
- attempt <n>, <root cause>: <sha> …
```

After the owner says go on, the new line is `- attempt <n>, <root cause> (go-on <k>): …`.

**What is listed.** A fix is the commit that changes the code for a failing required check's root cause, or a merge of the base that is that fix. Before its first push, list the fix's full sha, unless already listed; a failed body write means no push, so retry the write once, and a second failure asks the owner and pushes nothing. Never list a merge made only to resolve a conflict (the policy row is about a failing required check), nor a merge commit the Push rule makes only to land a rejected push. A wake that pushes nothing counts nothing. Before opening a line, read the lines of the attempt and reuse the newest one whose root cause is the same failure (the same check and the same failing test or error), so a reworded cause opens no fresh count.

**The count.** After `git fetch origin <branch>`, the count for a root cause on the newest line for it is the number of its distinct listed shas that are ancestors of `origin/<branch>`, read with `git merge-base --is-ancestor <sha> origin/<branch>`. Read it from the body and the remote branch, never from memory. A fix whose push was rejected counts nothing until a retry lands it, then counts once; a landed push is never lost. The count covers every fix of a failing required check from the draft pull request on; a restarted attempt reuses the pull request but writes its own lines.

**The bound, checked twice.**

- Before a fix is made: when the root cause already has 5 landed fixes and its check fails again, make no sixth fix and ask at once.
- Before every push of a fix: take the count the push would reach, the distinct listed shas for that root cause that are ancestors of the local `HEAD` about to be pushed (the landed ones plus the fixes in this push). When it would exceed 5, push nothing and ask.

The Ask is the decision policy's bounded-fixing row, by [the ask handshake](ask-owner-github.md#ask); it records the pull request number and offers:

- **"go on"**: write a new ledger line for the same root cause, `- attempt <n>, <root cause> (go-on <k>):`, whose count starts at 0 (the earlier line stays as the record), so up to 5 more fixes may land. The bound reads only the newest line of a root cause; shas listed on the earlier line that have not landed move to the new line when it is written.
- **"take over"**: write `; ended by the owner.` on the entry line, or the whole line `Care: attempt <n>; ended by the owner.` when there is none (the Ask may come before arming), before the handshake. The thread then changes nothing for the rest of the attempt; "Run phase" stays `care` after the care report and `implement` before it.

A fix commit made but not pushed (a lost turn) stays local and listed until the answer; the push check above keeps it from landing. A failure that looks unrelated to the change keeps the policy's existing row.
