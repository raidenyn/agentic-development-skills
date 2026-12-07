## Context

The conductor keeps all run state on the board and judges it again on every wake. Today Repair stops every item whose
thread is gone, and nothing notices a live thread that stopped working. The owner's command
`restart <repo>#<issue> attempt <n>` can start a new attempt, but always in `plan`. `maxAttempts` bounds that command.
"Run phase" `care` (#43) means the thread waits on its open pull request.

All of this is skill text: `skills/project-conductor/SKILL.md` and `references/run-github.md`, whose `bash` and `jq`
fences the conductor runs and the integration tests extract and run. File names below are relative to
`skills/project-conductor/` unless they say otherwise. `<f>` is `<owner>-<name>-<issue>`.

## Goals / Non-Goals

**Goals:**
- Repair restarts a dead thread's task, and a new step restarts a stuck one, within `maxAttempts`.
- Every restart resumes in the item's "Run phase".
- One attempt is never started twice, and the record says why each was started.

**Non-Goals:**
- A new Settings key, run field, label or dependency.
- Parked tasks (#45), and restarting an item labelled `blocked`.
- Committing or discarding the uncommitted files of a dead thread: the restart stops for the owner, as today.

## Decisions

### D1. Where the restarts run

Wake order: Repair (with the dead restarts), Settle, read again, end-of-board check, Advance, **Stuck**, Start, the
automatic trigger check, the report. Dead items are handled before Advance, which must not act on a thread that is
gone. Stuck is judged after Advance, because a planned thread that waits for its switch is idle and looks stuck until
its kept report is answered.

Two files, both emptied at the start of Repair, hold one `<repo>#<issue>` per line:

- `<work>/dead.txt`: every item Repair found dead, whatever happened next. Advance answers each of its reports
  `report-only`, "its thread is gone", before every other answer, and writes nothing for it in this wake.
- `<work>/restarted.txt`: every item whose restart reached write 1 in this wake. Slots counts it as in use, also when
  the restart failed and left `blocked`.

Advance's check, before every answer and before the `phase-unknown` check:

```bash
grep -qxF '<repo>#<issue>' <work>/dead.txt && echo dead || echo answer
```

The Slots count becomes the union, by item, of the items in use and `restarted.txt`, so no item counts twice:

```bash
jq -r --arg agent <agent> --rawfile restarted <work>/restarted.txt '[.[]
  | select(.isArchived != true and .content.__typename == "Issue" and .content.state == "OPEN")
  | select(("\(.content.repository.nameWithOwner)#\(.content.number)" | IN($restarted | split("\n")[]))
      or ((any(.content.assignees.nodes[]; .login == $agent)
           or .content.assignees.totalCount > (.content.assignees.nodes | length)
           or ((.runThread.text // "") != ""))
          and ((.content.labels.totalCount == (.content.labels.nodes | length)
                and any(.content.labels.nodes[]; (.name | ascii_downcase) == "blocked")) | not)))
] | length' <work>/board.json      # <in use>
```

A restart takes no new slot: its item was in use before and stays in use.

### D2. Dead

Repair's Decide table changes in three rows; the others stay as they are.

| # | Found | Action |
|---|---|---|
| 6 | "Run thread" set; `thread_not_found`, or archived with the launch key as title | dead, why "Run thread <id> is missing" or "Run thread <id> is archived" |
| 6a | "Run thread" set; another title, archived or not | `stopped`, as today |
| 10 | no thread, no linked branch, a closing pull request that is not cross-repository | dead, why "work without a thread" |
| 12 | no thread, one linked branch, a branch check prints more than `0` | dead, why "work without a thread" |

When "Run thread" is set, the answer of `t3_thread_read` is saved as `<work>/run-thread-<f>.json`, or, for an error,
`{"error": "<code>"}`, and one fence decides rows 4 to 6a:

```bash
jq -r --arg id '<run thread>' --arg key '<launch key>' '
  if .error == "thread_not_found" then "dead Run thread \($id) is missing"
  elif .error != null then "unknown \(.error)"
  elif .thread.title != $key then "stopped Run thread \($id) is titled \(.thread.title), not \($key)"
  elif .thread.archived then "dead Run thread \($id) is archived"
  else "ok" end' <work>/run-thread-<f>.json
```

A dead item goes to `dead.txt` and then through D5 with the reason `dead` and Step `Repair`.

### D3. Stuck

Scope: each item whose line in `repair.tsv` is `ok` or `recorded`, in "Run phase" `plan` or `implement` (the value
last read back in this wake). The step does not run when Advance did not run (a wake-wide gap, a failed board read, an
implement model that does not resolve, conductor activity that could not be read): the report says so. An item is
skipped in this wake when Advance still had, or could not read, a report of it:

```bash
grep -qxF '<repo>#<issue>' <work>/unreadable.txt && echo "skip unreadable" ||
  awk -F'\t' -v k='<repo>#<issue>' '$2 == k && $1 !~ /^(recorded|superseded|earlier-attempt|handled)$/ {print "skip report " $1; f = 1; exit}
    END {if (!f) print "judge"}' <work>/judged.tsv
```

`judge`: run Repair's "Look before the first write" for the item. It must print no difference and `repair`. Then read
the thread last, right before the decision: `t3_thread_read` with `view` `"activity"`, `limit` 1 and `runLimit` 1 into
`<work>/stuck-<f>.json`, and `t3_pending_request` with `action` `"list"` and the `threadId` into
`<work>/pending-<f>.json`. A failed read is `unknown`.

```bash
cat > <work>/stuck.jq <<'JQ'
def epoch: sub("\\.[0-9]+Z$"; "Z") | fromdateiso8601;
.thread as $t | (.recentRuns // [] | max_by(.requestedAt)) as $run
| ([.items[]?.updatedAt, $run.requestedAt, $run.startedAt, $run.completedAt, $t.createdAt]
   | map(select(. != null) | epoch) | max) as $last
| if ($phase | IN("plan", "implement") | not) then "ok Run phase \($phase)"
  elif $t.activeRunId != null or ($t.status | IN("preparing", "queued", "starting", "running", "waiting")) then "ok \($t.status)"
  elif $t.pendingRequestCount > 0 or ($pending[0].requestIds | length) > 0 then "ok pending request"
  elif $run.status == "failed" then "error the newest turn of Run thread \($t.threadId) failed"
  elif ($t.pendingBackgroundTasks | length) > 0 or $t.blockedOnThreadWait == true then "ok background work"
  elif $now - $last > 2 * $minutes * 60 then "stuck Run thread \($t.threadId) is unchanged since \($last | todateiso8601)"
  else "ok idle since \($last | todateiso8601)" end
JQ
jq -r --arg phase '<Run phase>' --argjson now "$(date -u +%s)" --argjson minutes <reconcileMinutes> \
  --slurpfile pending <work>/pending-<f>.json -f <work>/stuck.jq <work>/stuck-<f>.json
```

`stuck` and `error` are the reason, and the rest of the line is the why; the item goes through D5 with Step `Restart`.
`failed` is checked before background work, since a failed turn's leftovers do not make it work again.
`thread.updatedAt` is not used: it also moves when a thread is settled or renamed. In `care` a thread is never stuck:
its watch wakes it.

Every item of the scope gets one line in `<work>/stuck.tsv`, as `<repo>#<issue>\t<action>\t<detail>`, with the actions
`ok`, `restarted`, `stopped`, `skip`, `unknown`, `report-only` and `failed`.

### D4. Resume phase

A restart that may launch a thread resolves the model of the resume phase, not always plan. A resume at "Attempt" `<n>`
first looks for a live thread titled with the new launch key, in "Run thread", then by the launch-key search; when there
is one it is reused, and nothing of this section runs (added in the head review). Read the branch's pull requests, when there
is a claimed branch (else write `[]`). A failed read stops an owner's restart and is `unknown` in a wake:

```bash
gh pr list --repo <repo> --head <branch> --state all --limit 100 --json number,state,isCrossRepository,body,url > <work>/prs-<f>.json
```

Then, with `<branch>` empty when there is no claimed branch:

```bash
jq -r --arg branch '<branch>' --slurpfile prs <work>/prs-<f>.json '(.[0].runPhase.name // "") as $p
  | [$prs[0][] | select(.isCrossRepository == false)] as $own
  | if $p == "" or $p == "plan" then "plan"
    elif ($p | IN("implement", "care") | not) then "stop Run phase \($p) cannot be resumed"
    elif $branch == "" then "stop Run phase is \($p), but the item has no claimed branch"
    elif any($own[]; .state == "OPEN") then $p
    elif ($own | length) > 0 then "stop no pull request of \($branch) is open: \([$own[] | "#\(.number) \(.state | ascii_downcase)"] | join(", "))"
    elif $p == "care" then "stop Run phase is care, but \($branch) has no pull request"
    else $p end' <work>/restart-<f>.json
```

`plan` uses the plan model and the start instruction. `implement` and `care` use the implement model and the apply
instruction, and need the **head** and the **change folder**:

```bash
gh api repos/<repo>/git/ref/heads/<branch> --jq .object.sha 2> <work>/err       # <head>
base=$(gh api repos/<repo>/compare/<default>...<head> --jq .merge_base_commit.sha) &&
for s in "base $base" "head <head>"; do
  gh api "repos/<repo>/git/trees/${s#* }?recursive=1" \
    --jq 'if .truncated then error("truncated tree") else .tree[] | select(.type == "tree") | .path end' \
    > "<work>/tree-${s%% *}-<f>.txt" || { echo unreadable; break; }
done || echo unreadable
```

The folders come from the two trees and not from the compare's file list, which GitHub cuts at 300 files: late in
`implement` the branch holds the whole implementation.

Failures of the head are told apart as Switch does: a 404 is the stop "<branch> has no remote head". Any other failed
read, and `unreadable`, stops an owner's restart and is `unknown` in a wake. Otherwise:

```bash
for s in base head; do
  sed -nE 's#^openspec/changes/(archive/[^/]+|[^/]+)$#\1#p' <work>/tree-$s-<f>.txt | grep -vx archive | LC_ALL=C sort -u > <work>/folders-$s-<f>.txt
done
LC_ALL=C comm -13 <work>/folders-base-<f>.txt <work>/folders-head-<f>.txt
```

Exactly one line, `<folder line>`, names the change folder. None or several stop with Switch's reasons. The
instruction's `<change>` and `<change folder>` are:

```bash
printf '%s\n' '<folder line>' | sed -E 's#^archive/[0-9]{4}-[0-9]{2}-[0-9]{2}-##; s#^archive/##'    # <change>
printf 'openspec/changes/%s/\n' '<folder line>'                                                    # <change folder>
```

 Switch's own lookup does
not change: at a plan report the change is not archived.

These reads run with the preconditions, before any write. The head and the folder are read again at write 10, after
the old thread stopped, and that answer goes into the instruction. They are not needed, and not read, when "Run
thread" already names the new thread.

Owner step of the two "pull request" stops and of the `closeout` stop: "Reopen the pull request, or set Run phase to
plan to plan again, then run the same command."

### D5. The gate of an automatic restart

For an item with a why, a reason (`dead`, `stuck` or `error`) and a Step, in this order:

1. A wake-wide gap (the settings block included), no T3 project, no `default` or no `push`: `report-only`, with the
   why, the gap and its owner step. Nothing is written.
2. Repair's look before the first write (already done for Stuck). Then the reads of Restart preflight for this item:
   `restart-<f>.json`, the comments, the claim time and the facts with the claimed branch; and D4's pull requests. A
   failed read is `unknown`.
3. The gate:

   ```bash
   cat > <work>/gate.jq <<'JQ'
   .[0] as $i | "\($i.content.repository.nameWithOwner)#\($i.content.number)" as $key
   | ($i.attempt.number | if . == null then null else floor end) as $a | (($a // 1) + 1) as $n
   | def has($head; $k): any($comments[0][]; .body | startswith("\($head)\nAttempt: \($k)\n"));
     def ended: (.body // "") | split("\n") | any(.[]; rtrimstr("\r")
         | test("^Care: attempt \($a // 1)[,;].*ended by the owner\\.$"));
     if any($prs[0][] | select(.isCrossRepository == false); ended) then "owner the owner took the pull request over"
     elif $a != null and has("Run restarted by the conductor."; $a) and (has("Run restart complete."; $a) | not)
       then "stop \($why); the restart to attempt \($a) did not finish, run: restart \($key) attempt \($a)"
     elif has("Run restarted by the conductor."; $n)
       then "stop \($why); attempt \($n) was already started, run: restart \($key) attempt \($n)"
     elif $n > $max then "stop \($why); attempts used up: \($a // 1) of \($max)"
     elif $a == null then "stop \($why); not restartable: Attempt is empty"
     elif any($i.content.assignees.nodes[]; .login == $agent) | not then "stop \($why); not restartable: \($agent) is not assigned"
     else "restart \($n)" end
   JQ
   jq -r --arg agent <agent> --arg why '<why>' --argjson max <maxAttempts> --slurpfile comments <work>/restart-comments.json \
     --slurpfile prs <work>/prs-<f>.json -f <work>/gate.jq <work>/restart-<f>.json
   ```

   `owner`: a stuck item is `ok`; a dead one is `stopped`, with the why and "the owner took the pull request over".
   `stop`: `stopped`, with the rest of the line as the reason.
4. The facts' `branch-stop`, an item the filter does not count as a task, and a `stop` of D4: `stopped`, with
   "<why>; <that reason>".
5. The model of the resume phase does not resolve: `report-only`, with the why and the model's owner step.
6. For `stuck` and `error`, make D3's two T3 reads and its decision again. Another answer than the same reason is
   `ok`, "the thread works again": nothing is written.
7. `restart <n>`: append the item to `restarted.txt` and run the Restart writes as a fresh restart to `<n>`, in the
   wake's `<work>`. In Repair every successful write also runs `touch <work>/wrote`, as Repair's other writes do, so
   the board is read again.

A `stopped` writes Stop without a report with the Step. The third Step value, `Restart`, is new. The restart comment
for `<n>` is the guard: once it exists, no wake starts attempt `<n>` again. The wake never resumes: a restart that
fails part-way keeps `blocked`, which every later wake skips, and is `failed` with its completed writes and the
command that resumes it.

### D6. Restart writes that change

- **Write 2**, the restart comment, gains a fourth line, `Reason: <dead | stuck | error | owner>`. Its readers use the
  first three lines, so older comments stay valid.
- **Write 3, step 2:** before archiving a live old thread, call `unwatch_pull_request` with its `threadId` and the
  `url` of each open pull request in `prs-<f>.json` that is not cross-repository. A failure is reported and does not stop the restart: an archived
  thread's title no longer matches the run mark, so it would change nothing.
- **Write 3, step 3**, in `implement` and `care`: after the clean check, the worktree must hold the remote head, which
  `task-run` checks too. `<head>` is read again here. A failure stops with the owner step "Run
  `git -C <worktree path> pull --ff-only origin <branch>`, then run the same command."

  ```bash
  git -C <worktree path> fetch origin <branch> && git -C <worktree path> merge-base --is-ancestor <head> HEAD
  ```

- **Write 7:** "Run phase" is kept. Only an empty one is set to `plan`. Read back: `run-phase=`.
- **Write 10**, in `implement` and `care`: a 404 stops, since `Head` needs a remote head. The head and the
  change folder are taken here (D4) whenever a launch may follow, also on a resume at "Attempt" `<n>`.
- **Write 11:** `modelSelection` and `message` by the resume phase. Title, workspace and `clientRequestId` stay.

The `## Restart` report gains `Reason:` and `Phase:` lines. A restart in a wake prints no `## Restart` report; the
wake report lists it.

### D7. Instructions and `task-run`

The Apply text's last field becomes `Change folder: <change folder>`, which Switch fills with
`openspec/changes/<change>/` as before, and Restart with the folder of D4. Nothing else in it changes: `Launch key:`
carries attempt `<n>`, and `Head:` the remote head.

In `skills/task-run/SKILL.md`: the meanings of `Head` ("The commit of the reported plan; in a restarted attempt, the
branch's remote head.") and `Change folder` ("…, or its archived folder in a restarted attempt."), and in Hand-offs ›
Apply: "When `Change folder` is under `openspec/changes/archive/`, or `HEAD` holds that change only there, the change is archived: read it there, unarchive
nothing and plan nothing, reread `finalize` in `openspec/schemas/superspec/schema.yaml` and resume at its first step
that is not done." The new attempt has no `Care:` line of its own, so the existing routing writes the arming line,
calls the watch and sends a care report. In "Run phase" `care` the conductor answers that report `handled`.

### D8. The wake report

A new list `### Restarted` follows Settled:
`- <repo>#<issue>: attempt <n>, <dead | stuck | error>, <why>, resumed in <phase>, old thread <id | none>, new thread <id>`.
Repaired and a new `### Stuck` list give every line of `repair.tsv` and `stuck.tsv`; the `ok` lines of Stuck may be
left out with their number. Repair's action for a dead item that was restarted is `restarted`.

### D9. Tests

A new file `tests/integrations/project-conductor/restart-recovery.test.mts` extracts the fences above from
`run-github.md` and runs them on fixtures, as `switch-care.test.mts` does. The helpers both files need move to
`tests/support/doc-fence.mts`.

## Risks / Trade-offs

- [A thread killed in the middle of an edit leaves uncommitted files, so its restart stops for the owner] → the same
  safe stop as today, with the path and the command in the report; #165 observes how often it happens.
- [A thread in `implement` that waits more than 2 × `reconcileMinutes` for its checks is idle and is restarted] → the
  new attempt resumes at the same step of the ship flow and opens nothing new; the time is the owner's decision.
- [The owner removes `blocked` from an item whose thread has been idle for long, and the next wake finds it stuck] →
  telling the thread to go on first makes it run, and the skill says so.
- [A provider outage uses up the attempts quickly, since `failed` restarts at once] → `maxAttempts` bounds it, and the
  task ends `blocked` with the reason.
- [The owner's `restart` used to plan again in every phase] → setting "Run phase" to `plan` first gives that back
  while the change is not archived; the skill says so.

## Migration Plan

Skill text only. A board needs no change, and old restart comments stay valid. Reverting the change restores the
stops.

## Open Questions

None.
