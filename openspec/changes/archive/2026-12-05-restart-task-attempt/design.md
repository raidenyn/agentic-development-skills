## Context

The conductor keeps all run state on the board: "Attempt", "Run phase", "Run thread", the assignee and the linked
branch (ADR keep-run-state-on-the-board). A wake's Advance step collects phase reports for every item in a run,
keeps only those not older than the item's claim time (the latest `assigned` event by the agent for the agent), and
routes them with `judge.jq` in `skills/project-conductor/references/run-github.md`:

- `stop foreign-sender` when the sender is not "Run thread";
- `stop wrong-attempt` when the report's attempt is not "Attempt";
- `superseded`, `handled`, `check` for the Run thread's own reports of the current attempt.

`maxAttempts` (default 2) is parsed from the settings block but nothing uses it. Claim always writes "Attempt" 1,
the start instruction hardcodes `attempt 1` in the launch key, the `Attempt:` line and the report line, and
`task-run` documents the attempt as "1 in this version".

Issue #151: #108 was moved to attempt 2 by hand. The agent stayed assigned, so the claim time was attempt 1's.
Attempt 1's plan report was newer than that claim time, came from the old thread, and was stopped as
`foreign-sender`.

## Goals / Non-Goals

**Goals:**
- A documented, resumable owner procedure that restarts a claimed task as attempt `<n>`, resetting the claim time.
- The Judge drops a report whose attempt is lower than the item's "Attempt", without stopping the task.
- The start instruction and `task-run` carry the real attempt.

**Non-Goals:**
- Automatic restarts by Repair when a thread dies (later change; this procedure is its building block).
- Restarting in a phase other than plan.
- Changing the report line format, the stop comment format or the Repair table.

## Decisions

### D1. Owner command, target attempt named

`restart <repo>#<issue> attempt <n>` in the conductor thread, documented in `SKILL.md` as "Restart a task" next to
"Check the triggers", with the commands in a new `## Restart` section of `run-github.md`. Naming `<n>` makes the
command idempotent: the same command after a failure resumes, and a typo cannot jump two attempts. Alternatives: a
bare `restart <repo>#<issue>` (not resumable without reading state to guess) or an automatic restart in Repair (see
brainstorm, Alternative A).

### D2. Preflight and preconditions

Run the wake's Identity, Board, Settings block, Repositories and Models (plan role only) as "Check the triggers"
does; an identity failure or a wake-wide gap stops the restart with the gap's owner step, writing nothing. Then read
the item again (`reread`) and the agent's comments on the issue, and require, else stop with a reason and write
nothing:

- the item is on the board, an open issue whose filter verdict (run the [Ready filter](#ready-filter) on
  `<work>/board.json` into `<work>/filter.txt` and read the item's line, as the Judge does) is a task (not
  `not-task`, `closed`, `plan-item`, `planning`, `outline`), in a repository with exactly one T3 project, a default
  branch and the agent's `push` permission (from Repositories);
- the plan model resolves (Models);
- `<n>` is an integer, 2 or more, and at most `maxAttempts` (owner step: raise `maxAttempts` in the board readme
  block);
- the claimed branch, by the Judge's rule: the one linked branch, else the single head branch of the
  same-repository closing pull requests (GitHub unlinks the branch once a pull request closes the issue). Several
  linked branches, two such heads, or an overflowing list stop here, before any write. The branch found here is the
  one write 3 and write 10 use; only an item with no claimed branch at all has write 3 look up no worktree and write
  10 create one;
- **fresh**: "Attempt" is `<n>` − 1 and the agent is assigned. "Run thread" may be set or empty: an empty one is
  the case of Repair's "work without a thread" stop; or
  **resume**: "Attempt" is `<n>` or `<n>` − 1, the issue has the agent's restart comment for `<n>` and no completion comment for `<n>` (D4). When the restart comment for `<n>` exists, the run is a resume,
  even if the fresh conditions also hold. `blocked` is not required: write 1 adds it again when the owner or an
  answered question removed it; or
  **finish**: a completion comment for `<n>`, `blocked` set, "Attempt" `<n>`, "Run thread" equal to the completion
  comment's `Thread:`, no agent comment newer than the completion comment that starts with `Run stopped by the
  conductor.`, and no unanswered `Question from the task thread.` newer than the claim time (one with no newer
  `Answer from the task thread.`; the same rule as write 14). The restart died between write 13 and write 14: only write 14 runs. With a
  completion comment otherwise, the answer is "not restartable: attempt `<n>` already restarted", naming the newer
  stop or question comment that holds `blocked`; only when it is a stop does it add "restart to `<n>` + 1". Anything else is "not restartable: <facts>". A restart
  that stopped before its comment was written meets the fresh conditions and runs as a fresh one.

The issue need not be `blocked` before a fresh restart; restart adds it (D3).

### D3. `blocked` is the lock

The first write adds `blocked`; the last write removes it. While it is there Repair skips the item whole, Advance
routes its reports `blocked` (except `earlier-attempt`, D7), and Slots does not count it, so no wake touches the
item halfway. A restart that dies part-way leaves `blocked` and its comment, which a resume finishes.

### D4. Write order

Each write is read back with `reread` and the claim's state print, as in Claim › Writes; a failed write or read-back
stops the restart, keeps `blocked`, and reports the completed writes and the resume command.

1. Label `blocked` (made sure to exist as in "The label `blocked`").
2. Agent comment, once per `<n>` (skipped on resume when present):
   ```text
   Run restarted by the conductor.
   Attempt: <n>
   Previous thread: <old Run thread, or none>
   ```
   Written with `--body-file` as Stop does. Comments are read (for the preconditions, for resume, and as this write's
   read-back) with
   ```bash
   set -o pipefail
   gh api repos/<repo>/issues/<issue>/comments --paginate \
     --jq '.[] | select(.user.login == "<agent>") | {at: .created_at, body: (.body | gsub("\r"; ""))}' \
     | jq -s '.' > <work>/restart-comments.json
   jq -r --arg n "<n>" '.[] | select(.body | startswith("Run restarted by the conductor.\nAttempt: \($n)\n")) | .body' <work>/restart-comments.json
   jq -r --arg n "<n>" '.[] | select(.body | startswith("Run restart complete.\nAttempt: \($n)\n")) | .body' <work>/restart-comments.json
   ```
   The second command prints the restart comment, the third the completion comment (write 13), when they exist. A
   non-zero exit of the first pipeline stops the restart: an empty list must never read as "no restart comment".
3. Old thread, then its worktree. The old thread is, on a fresh restart, the thread "Run thread" names (none when it
   is empty); on a resume, only the comment's `Previous thread:` (none when it says `none`). Never a thread whose
   title is the new launch key, so a resume never stops the new thread. On a resume with "Attempt" already `<n>`,
   only some steps run (Resume, below).
   1. **Find the worktree** of the branch, when there is a branch: `t3_worktree_list` with `threadId` the old
      thread, `refKind` `local` and `query` the branch; the ref whose `name` equals the branch gives `worktreePath`.
      T3 keeps a thread's worktree after the thread is archived, so this also answers on a resume. With no old
      thread, `thread_not_found` from that call, or no ref equal to the branch with a `worktreePath`, fall back to
      git: `t3_project_read` of the repository's T3
      project gives its workspace root, and
      `git -C <root> worktree list --porcelain` lists the worktrees; the one whose `branch` line is
      `refs/heads/<branch>` gives `worktreePath`. No match: none. When the match is the first entry (the project's
      main checkout), stop with the owner step "check out another branch in `<root>`, then run the same command".
   2. **Stop the old thread**, only when `t3_thread_read` gives it the title `<repo>#<issue> attempt <n − 1>` (or an
      earlier attempt of this issue): `t3_thread_interrupt` with `stop: true` (no effect when idle; read back with
      `t3_thread_read` until it is idle as Switch step 4 defines it: `activeRunId` null, `pendingBackgroundTasks`
      empty, `pendingRequestCount` 0, waiting at most 5 minutes with `t3_thread_wait` as Switch step 4 does; a thread
      still busy then stops the restart with `blocked` kept and the same command to resume, unarchived), then
      `t3_thread_organize` `archive`. `thread_not_found` counts as done. A
      thread with another title (Repair's "another title" stop) is left alone; when it is live and not archived, the
      restart stops here, before the clean check, with the owner step "archive thread `<id>` or clear Run thread,
      then run the same command", so no new thread shares its worktree.
      Archiving also hides the thread from the launch-key search of Repair and Look before claiming.
   3. **Check the worktree** found in 1, now that its thread is stopped: `git -C <worktreePath> status --porcelain`
      must print nothing. Otherwise stop with "the worktree <path> holds uncommitted changes of an earlier attempt";
      the owner cleans or commits them and runs the same command, which resumes.
4. Remove the agent from the assignees. Read back: not assigned.
5. Clear "Run thread".
6. "Attempt" `<n>`.
7. "Run phase" plan.
8. Status "In progress" (when it is not).
9. Assign the agent. This `assigned` event is the new claim time, so Collect leaves out every older report.
10. Branch: the branch of the preconditions is kept, with its commits and pull request; read back
    `gh api repos/<repo>/git/ref/heads/<branch> --jq .object.sha`. A 404 with no worktree found stops before the
    launch with the owner step "restore or push the branch `<branch>`, then run the same command". With no claimed
    branch, create and link one exactly as Claim write 5 does.
11. Thread: search the repository's T3 project for the launch key `<repo>#<issue> attempt <n>` as Look before
    claiming does. One exact live match (a resume) is reused; a full page, an error or several matches stop. With
    none, launch it as Claim write 6 does (title and `clientRequestId` the new launch key, the plan model, the start
    instruction for attempt `<n>`), except for the workspace: when write 3 found a `worktreePath`, pass
    `{"type": "existing_worktree", "worktreePath": "<path>"}`, because git refuses a second worktree on a branch
    that is checked out; otherwise Claim's `worktree` strategy on `origin/<branch>`. Read back with `t3_thread_read`:
    the title is the launch key and `branch` is the branch. A launch that fails because the branch is checked out
    elsewhere stops with the owner step "remove that worktree (`git worktree remove <path>`) or end the session that
    holds it, then run the same command".
12. "Run thread" set to the thread id.
13. Agent comment `Run restart complete.`, `Attempt: <n>`, `Thread: <thread id>`, read back by the third command of
    write 2. From now on the same command answers "already restarted".
14. Remove `blocked`, unless the new thread is already asking the owner: when the agent's newest comment that
    starts with `Question from the task thread.` is newer than the claim time (the newest `assigned` event of the
    agent, which is always after the old thread stopped) and no `Answer from the task
    thread.` comment is newer than that question, keep the label and say in the report that the new thread waits for
    the owner, with the owner step "after answering, run the same command, or remove `blocked`" (the thread asked
    under the lock, so it will not remove the label itself). When the question is already answered, the thread wrote its marker "Label blocked was already set." and
    will not remove the label itself, so write 14 removes it. Read back: the labels lack `blocked` (or keep it, as decided).

**Resume.** It decides by the board, not by the thread search, which is not exhaustive (Repair › Decide). No new
thread can exist while "Attempt" is `<n>` − 1, because the launch (write 11) comes after write 6.

- **"Attempt" still `<n>` − 1:** writes 3, 4, 5 and 9 run as on a fresh restart, each skipped by its read-back.
- **"Attempt" already `<n>`:** the claim was reset after the old thread stopped. Write 3 runs its step 2, and its
  step 1 only when "Run thread" is empty (a launch may still be needed); never its step 3, so the new thread's own
  uncommitted work is never checked. Write 4 is skipped. Write 5 is skipped when "Run thread" names a thread titled
  with the new launch key. Write 9 runs only when the agent is not assigned.

Writes 6–8 and 10 are skipped by their read-backs. Write 11's search reuses a found thread; "Run thread" naming the
new thread also counts as found. The claim time is thus reset exactly once, always after the old thread stopped,
and a plan report the new thread already sent stays collected. Writes 4 and 9 always run on a fresh restart.

A stop comment already on the issue stays; the `blocked` label of that earlier stop is the one write 1 finds, and
write 14 removes it. The new thread writes its own run mark over the earlier attempt's mark in a reused worktree
(the mark lives in the git directory, so `git status` does not see it).

The restart ends with a `## Restart` report: the item, the attempt, the old and new thread ids, the branch, the
writes made, and any stop with its resume command or owner step.

The T3 tool parameters used here (`t3_worktree_list` `threadId`/`refKind`/`query` → `refs[].worktreePath`,
`t3_thread_interrupt` `stop`, `t3_thread_organize` `archive`, `t3_thread_launch` `workspaceStrategy`
`existing_worktree` with `worktreePath`, `t3_project_read` `projectId`) were read from the live tool schemas on
2026-12-05; task 3.2 confirms them again, and confirms what `t3_project_read` returns as the workspace root and what
Claim's `worktree` strategy does when the local branch already exists.

### D5. Start instruction takes `<attempt>`

The Start template in Instructions replaces `attempt 1`, `Attempt: 1` and `attempt=1` with `<attempt>`, and gains a
placeholder `<restart sentences>` right before the "Load the task-run skill" paragraph: empty for attempt 1, and for
attempt 2 or more this fixed paragraph followed by a blank line:

```text
This is attempt <attempt>; the branch keeps the earlier attempts' work. When it already adds a folder under openspec/changes/, continue in that folder and never add a second one. When it already has an open pull request for this issue, that is the task's pull request: update it and open no other.
```

Claim keeps its literal `attempt 1` text (Look before claiming, write 6's JSON, "Attempt" 1) and fills the template
with 1; only Restart passes `<n>`. The Apply instruction needs no change: it already carries `<attempt>`, and by then
the thread follows `task-run`'s rules (D6).

### D6. `task-run` for a restarted attempt

`skills/task-run/SKILL.md` (at most 85 lines, today 77):

- the `Attempt` field: "The attempt of this run, from 1; the report line carries it.";
- the report example uses `attempt=<Attempt>`;
- **One branch**: "with no upstream" holds for attempt 1 only; from attempt 2 the branch may already have one, and
  `git push -u origin HEAD` works either way;
- **One task, one pull request**: an open pull request of the branch that closes the issue is the task's pull
  request: update it, open no other;
- **Start hand-off**: on attempt 2 or more, after the branch check and before the mark is written,
  `git status --porcelain` must print nothing, else a plain stop "the
  worktree holds uncommitted changes of an earlier attempt". The conductor already checked this before the launch
  (D4 write 3), so this is a backstop; the restart is complete by then, so the recovery is the owner cleaning the
  worktree and telling the thread to continue. The OpenSpec skill continues in a change folder the branch already
  adds.

The run mark already derives `attempt` from the launch key, and an owner record of the old session is replaced by
the new session's claim (conductor-phase-stop "Restarted task thread claims again"), so the mark needs no change.

### D7. Judge route `earlier-attempt`

In `judge.jq`'s `route`, after `report-only incomplete-claim` and before the label checks:

```jq
elif .attempt < ($i.attempt | val) then "earlier-attempt"
```

It applies whatever the sender, so a still-running old thread's report is dropped, not stopped, and it is decided
before `blocked` so such a report is not kept to stop the item later. `own` stays as it is (it requires the current
attempt), so an earlier-attempt report never takes part in `superseded`. `stop wrong-attempt` now fires only for a
later attempt. Text to update:

- `run-github.md` Judge: step 4 ("the reports from the Run thread with another attempt" becomes "with a later
  attempt") plus a sentence for earlier attempts; the routes table gains `earlier-attempt` ("A report for an earlier
  attempt than "Attempt". One report line, nothing else."); the `blocked` row notes that an earlier-attempt report is
  never kept for later.
- `run-github.md` Switch table row 2 ("its attempt is later than "Attempt"") and the Stop table's case "wrong
  attempt" renamed "later attempt" (its reason text stays).
- `SKILL.md` Advance step 2 (the Judge summary), answer 2 ("a foreign sender or a later attempt"), a line
  "`earlier-attempt`: a report from an earlier attempt; nothing is written or sent", and the wake report's Report
  answers list.

While a restart runs, "Run thread" is briefly empty, so an old-thread report then routes `report-only
incomplete-claim`, which is also harmless; after write 9, Collect leaves out every report older than the new claim.

### D8. Test the documented script

`tests/integrations/project-conductor/judge.test.mts` extracts the `judge.jq` heredoc from `run-github.md` (between
`cat > <work>/judge.jq <<'EOF'` and `EOF`), writes small `board.json`, `stops.json`, `claims.json`, `filter.txt`,
`unreadable.txt` and `reports.json` fixtures, runs `jq` as the document does, and asserts the route of: an
attempt-1 report from the old thread when "Attempt" is 2 (`earlier-attempt`); the same while `blocked`
(`earlier-attempt`); an attempt-1 report from the Run thread when "Attempt" is 2 (`earlier-attempt`); an attempt-3
report when "Attempt" is 2 (`stop wrong-attempt`); a current-attempt report from another thread
(`stop foreign-sender`); a current-attempt report from the Run thread (`check`); and a report sent before the claim
time (no line: Collect leaves it out). It follows
`launch-line.test.mts`: Node built-ins only, `execFile` of `bash` on the document's own `jq … > <work>/judged.tsv`
command, both lines of it with the backslash continuation, taken from the Judge section (the bash fence that writes
`judge.jq`), with `<work>` and `<agent>` replaced. Fixture shapes: `--slurpfile` wraps each file in an array, so `board.json` is the
board's item array (items with `id`, `isArchived`, `status`, `attempt.number`, `runThread.text`, `runPhase.name`, and
`content` with `__typename` `Issue`, `number`, `repository.nameWithOwner`, `assignees.nodes`, `labels` with
`totalCount` and `nodes`, `linkedBranches` with `totalCount` 1 and `nodes[0].ref.name`, and
`closedByPullRequestsReferences` with `totalCount` 0 and empty `nodes`); `stops.json` is `[]`;
`claims.json` is `{"<repo>#<issue>": "<time>"}` with a time no later than the `at` of every report but the seventh case's; `filter.txt` lines are
`<repo>#<issue> start` or `<repo>#<issue> skip <reason>` as the Ready filter prints them (the judge reads the third
word, else the second), e.g. `o/r#1 skip taken:assignee`, a reason outside the not-a-task list; an item with no line
routes `report-only not-a-task`; `unreadable.txt` is empty; `reports.json` is built by running the documented `reports.jq` on a fixture inbox of
`user_message` items (`messageId`, `position`, `updatedAt`, `senderThreadId`, `text`), so it carries `messageId`,
`position`, `index`, `at`, `sender`, `trigger` and `malformed`. The command needs `--arg agent`, so `<agent>` is replaced too. The test keeps to
Biome's limits (80 lines, complexity 15 per function): small helpers as in `launch-line.test.mts` and one `test()`
per case of a table. CI runs on `ubuntu-latest`, which ships `jq`; the test fails, not skips, when `jq` is missing.

## Risks / Trade-offs

- [The old thread's worktree still has the claimed branch checked out] → write 11 binds the new thread to that
  worktree with `existing_worktree`. If the launch still fails, the restart stops at write 11 with the error, keeps
  `blocked`, and the same command resumes after the owner's fix.
- [The reused worktree holds an earlier attempt's uncommitted edits] → the conductor checks it before the launch and
  stops with `blocked` kept, so the same command resumes after the owner cleans it; `task-run` checks again as a
  backstop (D6). Nothing is discarded automatically.
- [Slots does not count a `blocked` item, so a wake during a restart can start another Ready task] → accepted: the
  run is briefly one task over `maxParallel` until the next task finishes; restarts are rare owner commands.
- [A foreign thread sends a lower-attempt report to avoid a stop] → the route only drops: nothing is written or
  sent, so it gains nothing.
- [Unassign then assign briefly leaves the issue unassigned] → `blocked` keeps Repair and Start off the item; Repair
  scope also includes "Run thread", which is cleared only after the unassign is read back.
- [Interrupting a thread mid-push] → the branch keeps what was pushed; attempt `<n>` reconciles from the branch at
  its start, as `task-run` does.

## Migration Plan

None: no board field, settings key or tool changes. Boards already have "Attempt". Rollback is reverting the skill
text.

## Open Questions

None.
