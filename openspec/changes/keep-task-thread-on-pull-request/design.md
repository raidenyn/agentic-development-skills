## Context

Task #43 (`unattended-task-runs/m3-pr-care/1`) starts milestone M3 of the RFC "Run the tasks of a
project board unattended", partly superseded by "Own the Superspec schema in a fork" (the fork wins).
Today:

- `skills/task-run/SKILL.md`, Hand-offs › Apply: when the ship flow arms auto-merge, or reports it
  cannot, the thread records `pr-armed` and ends the turn, with no phase report. The rule "Only the
  report line…" allows one message to the conductor, the plan report.
- The schema's finalize (`openspec/schemas/superspec/schema.yaml`, steps 8–11 and "Rules for steps 7
  to 11") already says how to fix failed required checks, conflicts and write-access comments, the
  ready gate, the head review, and re-arming auto-merge for a new head. It says "How to watch is the
  host's business".
- The conductor (`skills/project-conductor/references/run-github.md`) collects `phase-done` lines.
  The regex and the Judge's `rank` already know `implement` (2) and `care` (4). Switch step 3 answers
  any non-plan report that passes the `seq` and head checks `report-only`, "not handled in M1".
- The board's "Run phase" field already has the option `care` (onboarding creates it).
- The decision policy has five rows starting "In a conductor run"; the template in
  `skills/superspec-setup/references/decision-policy.md` and this repository's
  `openspec/decision-policy.md` have the same table. `superspec-onboarding` requires those five rows
  and `tests/integrations/superspec-setup/reminder.test.mts` checks them.
- The ADR "Archive before the pull request is ready, and let the task thread watch it" records that
  T3's PR watch did not wake the thread for the PR's own account's comments, nor when checks passed
  with none required; a review by the owner, a conflict and the merge were not tested.

## Goals / Non-Goals

**Goals:**
- In a conductor run, the task thread reports the armed pull request once (the care report), holds
  T3's PR watch until merge or close, and fixes what wakes it by the schema's rules.
- Fixing is bounded: 5 fix attempts per root cause, then Ask.
- The conductor answers a matching care report by writing "Run phase" `care`.
- Hand-started sessions behave as today.

**Non-Goals:**
- Restating the fixes or the ready gate in `task-run` (they live in the schema).
- Restarting a dead thread in `care` (#44), parking (#45), the value `closeout`.
- A new run-mark `handoff` value, a new Settings key, a new dependency, a file named
  `repo-unattended-run.md`, a change to the apply instruction.

## Decisions

### 1. Where the care steps live

`skills/task-run/SKILL.md` must stay at most 85 lines and say only when to hand off (requirement "Skill
holds only the protocol", checked by `tests/integrations/hooked-rules/delivery.test.mts`). It gets a
short Hand-offs › Care paragraph, the widened rules, and a pointer; the steps below go to a new
`skills/task-run/references/care-github.md`, beside `ask-owner-github.md`.

### 2. Care entry

The entry line in the PR body's `## Conductor run` section (created at the end of the body when
missing) moves through these states, each written by reading the body (`gh pr view <n> --json body`),
editing that line and `gh pr edit <n> --body-file`, keeping the rest of the body. The thread finds its
PR by its branch (`git branch --show-current`, which the worktree check pins to `Branch`):
`gh pr list --repo <repo> --head <branch> --state all --json number,state,isDraft,isCrossRepository,closingIssuesReferences,body`,
keeping the PRs that are not cross-repository and whose closing references hold the task's issue. The
one open PR among them is the task's PR (one task, one pull request; a restarted attempt reuses the
branch, and finalize counts only an open PR). With none open, a merged or closed PR is the task's PR
only when its body holds a line of the current attempt (`Care: attempt <n>,` or `Care: attempt <n>;`); a PR of an earlier
attempt never is. Otherwise there is no PR yet. A failed lookup is retried once; a second failure, or
several open matching PRs, asks the owner by `task-run`'s ask handshake ("look it up
again"), so a wake that needed a fix is never dropped silently: the question holds the issue as
`blocked` and the owner's answer starts a turn that looks the PR up again.

1. **Arming.** When finalize first reaches its arming point in this attempt (step 10's or step 11's
   Auto-merge rule, whether it then makes the `gh pr merge --auto` call or finds auto-merge already on)
   and the line of this attempt is absent or is the bare arming line (anything after `on <UTC time>` (`; handed off.`, `; handed off; watched.`, the completed line or `; ended by the owner.`) protects it), `task-run` writes (or rewrites)
   `Care: attempt <n>, arming <sha> on <UTC time>.` (`<sha>` the full head the ready gate holds for at
   this arming point, the `--match-head-commit` sha, read with `gh pr view <n> --json headRefOid`,
   never `git rev-parse HEAD`, which may hold an unpushed brainstorm commit; `<UTC time>` from `date -u +%Y-%m-%dT%H:%M:%SZ`).
   So when a resumed finalize arms another head, the line names the head actually armed. A failed
   write means no arming call yet (retry the write as below). Once the line holds anything after the arming part,
   later arming points of the attempt (a care turn re-arming for a new head) never touch it. GitHub's `autoMergeRequest` alone never counts as
   this attempt's arming (it may be an earlier attempt's on a reused PR).
2. **Hand-off.** When the flow has armed auto-merge or reports it cannot (the PR merged at once counts
   as armed), record `pr-armed` in the run mark, as today, then add `; handed off.` to the line. The line has
   exactly four forms, each replacing the one before:
   `Care: attempt <n>, arming <sha> on <UTC time>.`,
   `Care: attempt <n>, arming <sha> on <UTC time>; handed off.`,
   `Care: attempt <n>, arming <sha> on <UTC time>; handed off; watched.` and
   `Care: attempt <n>, arming <sha> on <UTC time>; handed off; watched and reported.`; or it ends in
   `; ended by the owner.`.
3. **Watch.** `watch_pull_request` once with `until: "merged"`. In a conductor run T3 is the host, so
   the tool exists. For a PR that arming already merged or closed, a refusal by the tool is not a
   failure: the call was made once. Then the line gets `; watched.` The call sets the thread's one
   watch of that PR to `until: "merged"` (the tool keeps one watch per thread and PR, and its `until`
   is "how long this thread stays working"), so a second call with the same value changes nothing:
   recovery may repeat it when the record of the first is lost. The criterion's "once" holds for every
   entry that keeps its records.
4. **Care report.** No background command, then one `t3_thread_send` to `Conductor thread`, queue
   mode, fresh context:

   ```text
   phase-done <repo>#<issue> attempt=<n> phase=implement seq=2 head=<sha>
   Run one wake of the project-conductor skill for this board.
   ```

   `<repo>#<issue>` and `<n>` come from the `Launch key` (`<repo>#<issue> attempt <n>`); the apply
   instruction has no `Attempt` field, and the conductor's instructions stay unchanged. `<sha>` is the
   arming line's head, never looked up again, so a branch GitHub deleted on an immediate merge does
   not matter. It is sent also when arming merged the PR at once (the schema counts that as
   auto-merge); the conductor then answers `report-only`, the issue being closed.
5. **Complete:** the line becomes
   `Care: attempt <n>, arming <sha> on <UTC time>; handed off; watched and reported.`

The watch comes before the report (the task lists report, then watch; the order of the two calls is
in no contract), so the conductor writes `care` only for a thread that holds a watch.

**Failures in the entry turn.** Separate rules:

- **The body write** is retried once; a second failure asks the owner by `task-run`'s ask handshake.
  The answers offered depend on the step that failed: for the arming line, "retry the write and go on
  in finalize" (nothing was called yet) or "end care", whose line is then
  `Care: attempt <n>; ended by the owner.`; for `; handed off.` or `; watched.`, "retry the
  write and go on"; for the completion after a confirmed report, only "retry the write".
- **The watch call** is idempotent (above): a failed call is retried once; a second failure asks the
  owner ("call the watch again and go on", or "end care"). A report is never sent without a
  confirmed watch call.
- **The send** is never repeated without a lookup: a failed or unanswered send is looked up in the
  conductor thread's activity (`t3_thread_read` with `threadId` `<Conductor thread>`,
  `view: "activity"`, `limit` 100, `runLimit` 50, `maxCharsPerItem` 20000, paging with `beforePosition` set to
  `earlierPosition` until it is null or the page's oldest item is older than the arming line's
  `<UTC time>`) for a `user_message` whose `senderThreadId` is this thread's id (from `t3_thread_configure`
  with no arguments, as the conductor learns its own) and whose text holds the
  exact report line; found means sent. Not found asks the owner ("send it again" or "look it up
  again"). A second send is safe: once "Run phase" is `care` the Judge answers a repeated report
  `handled`, and two copies queued for one wake get `superseded` (the older) and `care`.
- **Ending care** is offered only while no send call was made in the attempt (the question's record
  says whether one was). After a send call, however unclear, care cannot be ended from the entry:
  the report may still reach the conductor, which would move the board to `care` for a thread that no
  longer cares.
- **Writing the end.** The answer turn writes `; ended by the owner.` (or the whole line above when
  there is no line) before its answer handshake, while the mark still reads `waiting`; a failed write
  is retried once; a second failure tells the owner in the thread that the end could not be written
  and that their next answer retries it, and ends the turn. It is no new question: it posts no issue
  comment, touches no label and leaves the mark exactly as it is (`waiting`, the first question's
  `question` with any `(not posted to the issue) ` prefix). So the one answer handshake, run once the
  end is written, decides on `blocked` from the same mark and the same comments as it would have for
  the first question; a conductor stop whose label came without its comment is the handshake's
  existing case, unchanged by this design.
- Every entry question records the PR number and what the turn did and saw, and the answer turn acts on that record and
  on the line, not on memory.

So the thread sends the report once per attempt, a second send only on the owner's answer, and
calls the watch once except when the record of a call was lost. A repeated report is answered `superseded` or `handled` by the Judge,
so "Run phase" is written `care` once either way.

*Alternative:* a care line in the apply instruction for the thread to copy. Rejected: it changes the
conductor's instruction texts (and their tests) for no gain; the line's form is fixed by the task.

### Routing a turn in a conductor run

A PR wake or an owner's message arrives as a plain message, so `task-run` routes such a turn by the
issue, the mark, the PR and the PR body, never by `handoff` alone (the answer handshake resets it to
`null` in every phase). Every routed turn, a PR wake or an owner's message alike, first checks that
the mark is its own run's: the mark's `launchKey` equals the thread's title (`t3_thread_read` with
`threadId` from `t3_thread_configure` with no arguments and `limit` 1, `thread.title`, as the
conductor's Identity step reads it). When it does not, the turn is not routed: a PR wake changes
nothing and ends the turn. A start or apply instruction follows Hand-offs as today. In phase `plan`
routing adds nothing: the turn follows Hand-offs as today, so an owner's reply to a plain stop there
(a failed worktree check, a stop before the mark) is handled as today. In `implement`, an owner's
reply to a plain stop (a failed follow-up write) routes by the entry line like any message; with no
line it resumes the implement phase, which retries the follow-up write.

0. **Before the PR lookup.** A PR wake while `handoff` is `waiting` changes nothing, the mark
   included, and asks nothing; the thread ends the turn. An owner's message that answers a question
   of this thread runs the answer handshake first (`ask-owner-github.md` Answer already handles a
   mark that Ask step 5 failed to set to `waiting`), so a lookup failure asked about after it never
   lands on top of a pending question. Then the routes below, with the PR lookup. One exception: an
   answer that ends care ("end care" of an entry question, "take over" of the bounded-fixing Ask)
   first writes the end, on the PR whose number the question records (every question asked in the
   entry or in care records it), then runs the handshake; a failed write, or a failed read of that PR,
   is retried once and then told to the owner as in "Writing the end", the mark left `waiting`.
   An owner's go-on after a route-3 hold (the thread's last note in its thread is that hold) answers
   no recorded question, so no handshake runs for it.

   A PR wake is the host's watch notice (T3's message for the watched pull request, sent by no thread
   and no user); a message from another thread is neither a wake nor the owner's; a host notice of
   the thread's own waited work (a subagent or a background command it started) continues that
   turn's work and is neither; every other message is the owner's. An owner's message in a thread whose title does not match the mark follows
   Hand-offs as today.
1. **The task's PR is merged or closed** (the PR lookup of Care entry, which counts a merged or closed
   PR only when it holds this attempt's line; with no PR yet this route does not apply), a wake or an
   owner's message alike: the run's work ends: nothing more is written, sent or called after the
   answer handshake (when there is one), and the mark is left as that handshake leaves it (`handoff`
   null); `pr-armed` is not restored, since this route wins over the hand-off rule below. Only the
   arming turn itself, whose arming merged the PR at once, still makes steps 2 to 5 of the entry
   within that turn; a later turn that finds the PR merged ends here even when the entry was not
   finished, and the conductor's Settle step handles the merged work.
2. **After an owner's answer:** it goes on at once by route 4, as the requirement "Go on after the
   owner's answer" says: route 3 never holds an owner's message.
3. **A PR wake while `blocked` is on the issue** (labels read with `gh issue view <n> --repo <repo> --json labels`; a failed read is retried once, and a second
   failure counts as `blocked`, the safe side, as Ask step 1 takes it, the note then saying the labels
   could not be read)
   and the mark is not `waiting`: a conductor stop (its label may come without its comment) or the
   owner holds the issue, so the wake changes nothing on GitHub; the thread says in its thread "This
   pull request wake was not handled because `blocked` holds the issue; tell this thread to go on once
   the hold is lifted." and ends the turn. The owner's go-on is an owner's message: it goes on by
   route 4 (a care turn, which handles the PR's state as it is then). This runs before any other
   GitHub write of a care turn.
4. **The mark's phase.** `plan`: go on in planning, as today. `implement`, by the entry line of the
   current attempt:
   - **No line:** go on in the implement phase as today: the OpenSpec skill resumes at its first step
     that is not done (tasks, verify, or finalize from the archived change's files), by the schema's
     own Done checks; finalize writes the arming line at its arming point.
   - **`arming <sha>` only:** the hand-off was not recorded. Armed on GitHub (the PR still open, route
     1 having taken a merged one): the hand-off is due, go on from entry step 2. Open and unarmed: the arming call's outcome is unknown (it may
     not have run), so go on in finalize: the schema's Auto-merge rule decides whether to try again
     (a fresh context has tried no head), and the hand-off follows when the flow arms or reports it
     cannot.
   - **`; handed off.` without `; watched.`:** the watch may or may not have been called; calling it
     again changes nothing (above), so the turn calls it, writes `; watched.` and goes on from entry
     step 4. When the turn is a PR wake, it then also handles that wake as a care turn (below), so a
     failed check that woke it is not dropped.
   - **`; watched.` without completion:** the watch was made. Look up the report as in "Failures in
     the entry turn": found, complete the line; not found, ask the owner as for a send not found. When the turn is a PR wake and the line is then complete, it also handles that wake as a
     care turn.
   - **`; ended by the owner.`:** the owner took the PR over: every turn of this attempt changes
     nothing.
   - **Complete:** a care turn (below).
   An owner's answer to an entry question makes exactly the calls the answer allows, in the entry's
   order, records each on the line, and completes it only when both are confirmed.

**Hand-off at the end of a turn.** A turn that asks the owner ends with `waiting`, which wins over
everything below. Otherwise, after an answer handshake on an open PR (route 1 leaves the mark as the handshake leaves
it), when the entry line is complete, the thread
records `pr-armed` again, also when the turn then changes nothing on GitHub (the mark is local). A
turn that writes `; ended by the owner.` also records `pr-armed`: the thread's work for the attempt
is handed off, and the conductor-run stop hook does not hold it. A
turn of routes 1 to 3 that ran no handshake leaves the mark as it is.

A thread that died mid-turn (no turn ends, no wake comes) is a dead thread: restarting it is #44's.

### 3. A care turn

The thread is in care when the PR body holds the completed entry line of its current attempt. While the mark's
`handoff` is `waiting`, a PR wake changes nothing: the thread ends the turn and keeps waiting for the
owner's answer. Otherwise a care turn (a PR wake, or the go-on after the answer handshake, which
first finishes an unfinished entry) sends no report and calls no watch; it never calls
`watch_pull_request` with `until: "checks"` (that would lower the standing watch). It rereads
`finalize` in `openspec/schemas/superspec/schema.yaml` (the change is archived by then, so
`openspec instructions finalize --change <name>` no longer resolves it) and runs, in this order (step
11 says to apply the Review and Auto-merge rules whenever the ready gate holds; in care they are held
back to item 4, after the head review):

1. **Step 9's guard.** A `Head review stopped` line without `, cleared` stops for the owner (Ask)
   before any write; a cleared one resumes by step 9's own clear rules first.
2. **Step 11's Monitoring, Push and Ready gate rules only**; fixes are counted as in Decision 4 (Fix attempts). The Review
   and Auto-merge rules wait for item 4.
3. **Head review.** When the ready gate holds and no `Head review: ` line names the PR's current head,
   step 9's review of that head. The repository's `head-review` check (the hooked-rules check, which
   fails a ready PR whose head no `Head review:` line covers, and which its guidance asks owners to
   make required) is not counted for this gate while no `Head review:` line names the head: its
   failure there is the expected state before this item, not a fix to make in item 2 and not a fix
   attempt; writing the line re-runs it (`edited`). In care, every step 9 path that ends with a push (a review that
   ends, or a cleared stop's resume in step 1) writes its `Head review:` line right after that push,
   naming the pushed head, not after the ready gate holds again, so the checks wake for that push
   finds the line and repeats no work. This holds only when the push was a plain fast-forward of the
   reviewed commits: when the Push rule had to pull and merge a remote change first, no line is
   written, a cleared `Head review stopped` line that this push resumed is removed from the PR body
   (its resume is done), and the same turn goes back to item 2 for the merged head: when the ready
   gate holds (with no required check it holds at once), item 3 reviews it now; otherwise the
   standing watch wakes the thread when its checks finish. A turn that dies between the push and the line runs the review
   again on the next wake (costly, never wrong).
   A wake with nothing to act on (for example the `edited` events of the thread's own body writes, or
   a check that passed) runs items 1 to 4, finds nothing to do and ends the turn: a no-op.
4. **Review and Auto-merge rules.** Auto-merge is armed for a head only after a `Head review: ` line
   names it and the ready gate holds; retries of a head that failed to arm are the Auto-merge rule's (a
   fresh context has tried no head).

Step 11 has no head review and step 9 counts as done once the PR is ready, so this order is the one
pointer `task-run` adds (the task's "head review before ready again"); it restates no fix. Step 9's
draft-only clauses ("keep the PR a draft" on a stop) read in care as "the PR stays ready and
auto-merge stays as it is": the ADR puts disarming and back-to-draft out of scope and accepts that the
owner's approval may merge a fix before the agent's review of it ends. Trusted input is as today. A
wake for the merge or the close ends the run's work: nothing is sent, nothing is called. Every turn in
care ends with `handoff` `pr-armed`, except a turn that asks the owner (a bounded-fixing Ask, a head
review stop, a failed entry step), which ends with `waiting` as the ask handshake writes it; after the
answer handshake (which sets `handoff` back to `null`), the thread records `pr-armed` again before
ending the turn, so the conductor-run stop hook does not hold it. No new `handoff` value. The existing
Waiting rule ("call `watch_pull_request` with `until: \"checks\"` to wait on checks") gets the
exception "except in care, where the standing `until: \"merged\"` watch covers every wait".

**Reaching the care steps.** A PR wake or an owner's answer arrives as a plain message, not as a
conductor instruction, so `task-run`'s description gains a trigger: a pull request wake or an owner's
answer in a task thread whose worktree has the conductor run mark. `SKILL.md`'s Hand-offs › Care then
points to `references/care-github.md`. Questions and answers asked in care are written to the archived
`brainstorm.md` (the change is archived by then); `ask-owner-github.md` step 6 says "the change's
`brainstorm.md`, the archived one once archived". From the arming line on, the entry is committed locally and rides
with the next fix push; it is never pushed on its own (that would move the head the report or the
`Head review:` line names); a PR that merges with no later fix keeps the question and the answer in
the issue's comments.

### 4. Fix attempts counted in the pull request body

`SKILL.md`'s Hand-offs › Apply says: in a conductor run, from the draft pull request on, count fixes
and check the bound by `references/care-github.md` › Fix attempts before every push of a fix,
including a push the schema's Push rule retries, and write the arming line by
`references/care-github.md` › Care entry right before finalize's arming call. So the rule loads with the apply instruction, not
only at care entry.

The ledger counts fix attempts, not the commits that land them. Under the `## Conductor run`
section, one line per attempt and root cause lists one sha per fix:
`- attempt <n>, <root cause>: <sha> <sha> …`. A fix is the commit that changes the code for a failing
required check's root cause, or a merge of the base that is that fix; a merge made only to resolve
a conflict is not a fix for this bound (the policy row is about a failing required check) and is
never listed. Before
opening a line the thread reads the lines of its attempt and reuses the newest one whose root cause is the
same failure (the same check and the same failing test or error), so a reworded cause opens no
fresh count. Before its
first push the thread lists the fix's full sha, unless already listed; a failed body write means no
push (retry the write). A merge commit that the Push rule makes only to land a rejected push is not a
fix and is never listed. After `git fetch origin <branch>`, the count is the number of distinct listed
shas that are ancestors of `origin/<branch>` (`git merge-base --is-ancestor`): a fix whose push was
rejected counts nothing until a retry lands it, then counts once; a landed push is never lost. A wake
that pushes nothing counts nothing. The bound is checked before every push of a fix, on the count the
push would reach: the distinct listed shas for that root cause that are ancestors of the local
`HEAD` about to be pushed (the landed ones plus the fixes in this push). When it would exceed 5, the
thread pushes nothing: it is the Ask of the new policy row. The same count is checked before a fix is
made: when the root cause already has 5 landed fixes and its check fails again, the thread makes no
sixth fix and asks at once. A fix commit made but not pushed (a lost turn) stays local and listed; the
push check above keeps it from landing, and the owner's answer decides it. The Ask offers: "go on",
which writes a new ledger line for the same root cause, `- attempt <n>, <root cause> (go-on <k>):`,
whose count starts at 0 (the earlier line stays as the record), so up to 5 more fixes may land.
The bound reads only the newest line of a root cause; shas listed on the earlier line that have not
landed move to the new line when it is written; or
"take over", which writes `; ended by the owner.` on the entry line, or the whole line
`Care: attempt <n>; ended by the owner.` when there is none yet (the Ask may come before arming), so
the thread changes nothing for the rest of the attempt (the answer order of Routing › step 0). After
the care report, "Run phase" stays `care` for a thread that no longer acts: the owner chose to take
the PR over, which the bounded Ask exists for; listed in the PR as input for #44, which reads `care`. Ended before the report, "Run phase"
stays `implement` with a `pr-armed` thread that acts on nothing; also listed for #44. So when a required check fails again
after five landed fixes, no sixth lands. A restarted attempt reuses the pull request but writes its own lines. The count
covers every fix of a failing required check in a conductor run from the draft pull request on
(finalize steps 8–11, before and after arming), as the policy row's "counted across pushes for the
run" says. A failure that looks unrelated to the change keeps its existing row ("An unrelated failing
check").

*Alternatives:* the archived `brainstorm.md` (each count is a commit: it moves the head, forcing a new
head review and re-arm) and a new run-mark field (invisible to the owner, a shipped-tool change to
`src/hooked-rules/lib/run-mark.mts`; the task allows it only if neither other place works).

### 5. The policy row

Added after the existing "In a conductor run" rows, before "No row fits", identically in the template
and in `openspec/decision-policy.md`:

```text
| In a conductor run: a required check still fails after 5 fix attempts for the same root cause, counted across pushes for the run | Ask in the task's T3 thread as `task-run` says; `task-run` keeps the count |
```

Every earlier row stays unchanged. `superspec-onboarding`'s conductor-row requirement counts six rows.

### 6. Conductor: the answer `care`

- **Switch step 3** changes its last paragraph: after the head matches, a plan report goes on to step
  4 (wait) as today; an implement report, which reaches here only with "Run phase" `implement` and
  `seq` 2, goes to a new step **Care**; any later phase stays `report-only`, "not handled in M1".
- **Step Care** (after Act): write "Run phase" `care` with `gh project item-edit`, the field and option
  ids from `<work>/fields.json` as in Act step 4, and read it back with
  `reread <owner> <name> <issue> <work>/after-<owner>-<name>-<issue>.json` and the state print of
  Claim: `run-phase=care`. Answer `care`. No idle wait, no change folder, no switch, no send. A failed
  write or read-back is reported like a failed Act step, with the answer `care` and the failed
  write as its detail: nothing more is written, and the report is
  judged again at the next wake (it is still the newest kept report).
- **Wake report.** The Report answers line's answer list gains `care`, with the item's thread id as
  its detail, and `phase-unknown` for a later report of an item whose write failed, with the item's
  failed answer as its detail. The requirement "Apply instruction: leading command" of
  `conductor-wake` names the lines Switch looks up; the implementation adds `Phase:` to that list in
  the main spec with the other spec updates of this change.
- **Half-done switch with an implement report.** If Act sent the apply instruction but its "Run phase"
  write failed, the thread can ship and send its care report while "Run phase" still reads `plan`.
  The Judge routes that report `check` (implement ranks above plan), and today's half-done check
  looks for an apply message holding the report's `head`, which is the care head, not the plan head
  the apply message names, so it would fail and step 2 would stop the report as a later phase. Switch
  step 1 (`run-github.md`'s Switch text, which today names `Launch key:` and `Head:`, gains `Phase:`)
  therefore matches, for an implement report, the apply message by its `Launch key:` line and
  its `Phase: implement` line (the start instruction holds the same `Launch key:` but no `Phase:`
  line), with any `Head:`; for a plan report it keeps matching `Launch key:` and `Head:`. On `true` it answers
  `finish-switch` (write "Run phase" implement and read it back), then, for an implement report only,
  goes on with steps 2 and 3 for the same report in the same wake, now against "Run phase" implement, so a matching care report also
  gets `care`; a stop in that continuation records "Resume in phase: implement", the phase read back,
  not the board read's `plan`. Every later stop for that item in the same wake records the "Run
  phase" last read back for it, never the board read's snapshot. When a "Run phase" write of that wake for the item,
  the `finish-switch` write of `implement` or the `care` write, or its read-back fails, the phase is
  unknown: the wake appends the item's id to `<work>/phase-unknown.txt`. Advance's one-at-a-time rule
  checks that file before it answers any further report of a listed item, whatever its route
  (`stop foreign-sender` and `stop wrong-attempt` from `judged.tsv` included, not only the decision
  fence's stops): a listed item gets no continuation and no stop in that wake, and its report is
  answered `phase-unknown`; the next wake judges its reports again. Act step 4's write of
  `implement` is left out on purpose: its failure keeps today's handling. The half-done check's fence gains a `<phase>` argument; its plan behaviour is
  unchanged.
- **Answer order** (Advance step 3 and the Switch table): `care` goes right after `act`, before
  `not-idle`. `phase-unknown` is a pre-check, worded as `earlier-attempt` is: a report of an item
  listed in `phase-unknown.txt` is answered `phase-unknown` before this order applies. `report-only` names "a matching report for a phase after implement".
- **`handled`**: nothing to change. The Judge ranks `implement` (2) below `care` (4), so an implement
  report from the "Run thread" for the current "Attempt" on an item in `care` is routed `handled`
  before Switch reads its `seq` or head. The `seq` and head checks govern only the move from
  `implement` to `care`.
- **Decision fence.** Steps 2 and 3 get one documented `jq -n` fence (`<work>/next.jq`), run twice in
  today's order. Step 2 runs it with `<phase>`, `<Run phase>` and `<seq>` and no remote head: it prints
  `stop <reason>` for a later phase or a wrong `seq`, else `read-head`; nothing is read from GitHub
  before that. Step 3 reads the remote head (a 404 stops, any other failure is `report-only`, as
  today) and only on success runs the fence again with `<head>` and `<remote head>`: `stop <reason>`
  for a head mismatch, else `wait` (plan), `care` (implement) or `report-only not handled in M1` (a
  later phase). The reasons are the Stop table's. The prose remains the rule; the fence implements
  its comparisons so fixtures can run them.

### 7. Tests

- The half-done fence: an implement report finds an apply message with another `Head:` (→ `true`);
  the start message alone does not match an implement report (→ `false`); a plan report still needs
  its own `Head:` (→ `false` with another head).
- `tests/integrations/project-conductor/judge.test.mts`: cases with "Run phase" and the report's
  phase and `seq` as parameters: an implement report on `implement` → `check`; on `care` → `handled`;
  wrong `seq` still → `check` (the Judge leaves `seq` to Switch).
- A new `tests/integrations/project-conductor/switch-care.test.mts`: runs the decision fence for an
  implement report (first run: wrong `seq` → `stop` with no head given, phase care on implement →
  `stop`, match → `read-head`; second run: moved head → `stop`, match → `care`) and for a plan report
  (match → `wait`); runs the Care write fence with a stub
  `gh` on `PATH` that records its arguments and returns an item with `runPhase` `care` for `reread`,
  checking the `item-edit` arguments and the `run-phase=care` read-back. The `phase-unknown.txt`
  check is a small fence of its own (`<work>/phase-unknown.txt`, item id → `answer` or
  `phase-unknown`), run before every answer of Advance: its test lists an item whose `care` read-back
  failed and checks that a later `stop foreign-sender` report of that item gets `phase-unknown` and
  no stop comment.
- `tests/integrations/superspec-setup/reminder.test.mts`: 17 decision rows in all (16 today), six
  conductor rows, the new row's phrase,
  and the template's table rows equal to those of `openspec/decision-policy.md`.
- `task-run` text is proved by spec scenarios and reviewed in the PR (the task's criterion); the
  existing `delivery.test.mts` keeps `SKILL.md` at most 85 lines and its Waiting phrases.

## Risks / Trade-offs

- [A fix is pushed before the conductor reads the head] → the care report's head is stale and the
  task file routes it as a head stop ("Every other mismatch routes as today"): the stop is recorded,
  "Run phase" stays `implement`, and removing `blocked` does not replay the report. Changing the
  conductor's head rule would change the Phase report's logic, which the task routes to a stop and a
  follow-up, so it is not done here. The report is answered within one wake, and a fix needs a failed
  check first, so the window is small, except when the thread itself sends the report and pushes a
  fix in the same turn (a PR wake handled right after finishing an entry), where it causes the stop
  itself and route 3 then holds later wakes; listed in the PR as input for #44 (which reads `care`) and the
  real runs of #165.
- [The PR merges and GitHub deletes the branch before the wake, while the issue is still open] →
  "no remote head" stop. GitHub closes the issue with the merge, and a closed issue routes
  `report-only not-a-task`; listed in the PR.
- [Restart archives the old thread but leaves its `until: "merged"` watch] → a woken old thread in
  the reused worktree would read the new attempt's mark; its title no longer matches the mark's
  `launchKey`, so routing does not apply and it acts on nothing. Releasing the old watch belongs to
  #44's restart; listed in the PR.
- [The watch does not wake for some events (ADR Consequences)] → the thread misses them until the
  next wake; the owner still sees the PR. Real-run evidence is #165's.
- [The owner edits the PR body while the thread writes the `## Conductor run` section] → the thread reads the
  body just before writing and keeps every other section.
- [`report-only not handled in M1` wording ages] → kept on purpose: the reason string is what wake
  reports already show; changing it is not needed for this task.

## Migration Plan

None. The `care` option exists on onboarded boards; a conductor without this change answers a care
report `report-only`, so there is no guard. Repositories onboarded earlier keep their policy file
(onboard never overwrites it); they get the row when they update their copy by hand.

## Open Questions

None.
