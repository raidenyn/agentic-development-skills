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

In the turn that records `pr-armed`, in this order:

1. **Entry line.** In the PR body's `## Conductor run` section (created at the end of the body when
   missing), `Care: attempt <n>, entered at <sha> on <UTC time>.`, written by reading the body
   (`gh pr view <n> --json body`), editing it and `gh pr edit <n> --body-file`, keeping the rest of
   the body. `<sha>` is the head the ready gate held for (the `--match-head-commit` sha of the
   Auto-merge rule, also the PR's `headRefOid`); `<UTC time>` is `date -u +%Y-%m-%dT%H:%M:%SZ`.
2. **Watch.** `watch_pull_request` once for the PR with `until: "merged"`. In a conductor run T3 is
   the host, so the tool exists; for a PR that arming already merged or closed, a refusal by the tool
   is not a failure and the step is done.
3. **Care report.** No background command, then `t3_thread_send` to `Conductor thread`, queue mode,
   fresh context:

   ```text
   phase-done <repo>#<issue> attempt=<n> phase=implement seq=2 head=<sha>
   Run one wake of the project-conductor skill for this board.
   ```

   `<repo>#<issue>` and `<n>` come from the `Launch key` (`<repo>#<issue> attempt <n>`); the apply
   instruction has no `Attempt` field, and the conductor's instructions stay unchanged. `<sha>` is the
   entry line's head, all 40 characters, the head the push check confirmed before arming; it is not
   looked up again, so a branch GitHub deleted on an immediate merge does not matter. It is sent also
   when arming merged the PR at once (the schema counts that as auto-merge); the conductor then
   answers `report-only`, the issue being closed.
4. **Complete the line.** `Care: attempt <n>, entered at <sha> on <UTC time>; watched and reported.`

The watch comes before the report (the task lists report, then watch; the order of the two calls is
not part of any contract), so by the time the conductor writes "Run phase" `care`, the watch exists:
the board never shows `care` for a thread without a watch, unless the thread also asked the owner and
the issue carries `blocked`, which #44 can read.

**Finishing an unfinished entry.** The completed line means the entry is done: a turn that finds it
sends nothing and calls nothing. A turn whose mark reads `pr-armed` (or `null` right after the answer
handshake) and finds the entry line without its completion (or no line at all) finishes the entry:
it calls the watch (a repeated call keeps the same watch), then looks for the report in the conductor
thread's activity: `t3_thread_read` with `threadId` `<Conductor thread>`, `view: "activity"`,
`limit` 100 and `runLimit` 50 (the host's maximum, as Collect needs), paging with `beforePosition`
set to `earlierPosition` until it is null or the page's oldest item is older than the entry line's
`<UTC time>`, for a `user_message` whose `senderThreadId` is this thread and whose text holds the exact
report line. It sends the report only when none is there, then completes the line. A failed send is
never retried without that check. A send that T3 accepted but that is not yet visible in the activity
could still be sent twice; that duplicate is harmless (the Judge answers the older one `superseded`
while both are pending, and a later one `handled` once "Run phase" is `care`), so the conductor still
writes `care` once. A step that still fails after one retry (the body write, the watch, the send) asks
the owner by `task-run`'s ask handshake; the owner's answer wakes the thread, which finishes the entry
first. A turn that dies before `pr-armed` is recovery's case (#44). A ready PR alone is not the
signal: a restarted attempt reuses a ready PR, and `gh pr ready` runs before the hand-off. Without a
run mark none of this runs (a hand-started session waits on its PR as today).

*Alternative:* a care line in the apply instruction for the thread to copy. Rejected: it changes the
conductor's instruction texts (and their tests) for no gain; the line's form is fixed by the task.

### 3. A care turn

The thread is in care when the PR body holds the completed entry line of its current attempt. While the mark's
`handoff` is `waiting`, a PR wake changes nothing: the thread ends the turn and keeps waiting for the
owner's answer. Otherwise a care turn (a PR wake, or the go-on after the answer handshake, which
first finishes an unfinished entry) sends no report and calls no watch; it never calls
`watch_pull_request` with `until: "checks"` (that would lower the standing watch). It rereads
`finalize` in `openspec/schemas/superspec/schema.yaml` (the change is archived by then, so
`openspec instructions finalize --change <name>` no longer resolves it) and runs, in this order:

1. **Step 9's guard.** A `Head review stopped` line without `, cleared` stops for the owner (Ask)
   before any write; a cleared one resumes by step 9's own clear rules first.
2. **Step 11** with its Monitoring, Push and Ready gate rules; fixes are counted as in 4.
3. **Head review.** When the ready gate holds and no `Head review: ` line names the PR's current head,
   step 9's review of that head. In care, every step 9 path that ends with a push (a review that
   ends, or a cleared stop's resume in step 1) writes its `Head review:` line right after that push,
   naming the pushed head, not after the ready gate holds again, so the checks wake for that push
   finds the line and repeats no work. A turn that dies between the push and the line runs the review
   again on the next wake (costly, never wrong).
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
`brainstorm.md`, the archived one once archived".

### 4. Fix attempts counted in the pull request body

The count covers every fix of a failing required check in a conductor run from the draft pull request
on (finalize steps 8–11, before and after arming), as the policy row's "counted across pushes for the
run" says. Under the `## Conductor run` section, one line per attempt and root cause lists the fixes'
full shas: `- attempt <n>, <root cause>: <sha> <sha> …`. Before pushing a fix (a commit, or a merge of
the base) for a failing required check's root cause, the thread adds the fix's full sha to that line
unless it is listed already; a failed body write means no push (retry the write). After
`git fetch origin <branch>`, the count is the number of distinct listed shas that are ancestors of
`origin/<branch>` (`git merge-base --is-ancestor`), so a rejected or interrupted push counts nothing, a
landed push is never lost, and a retried commit counts once. A wake that pushes nothing counts
nothing. When a required check fails for a root cause whose count is already 5, the thread pushes no
sixth fix: it is the Ask of the new policy row. A restarted attempt reuses the pull request but writes
its own lines. A failure that looks unrelated to the change keeps its existing row ("An unrelated
failing check").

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
  write or read-back is reported like a failed Act step: nothing more is written, and the report is
  judged again at the next wake (it is still the newest kept report).
- **Wake report.** The Report answers line's answer list gains `care`, with the item's thread id as
  its detail.
- **Half-done switch with an implement report.** If Act sent the apply instruction but its "Run phase"
  write failed, the thread can ship and send its care report while "Run phase" still reads `plan`.
  The Judge routes that report `check` (implement ranks above plan), and today's half-done check
  looks for an apply message holding the report's `head`, which is the care head, not the plan head
  the apply message names, so it would fail and step 2 would stop the report as a later phase. Switch
  step 1 therefore matches, for an implement report, the apply message by its `Launch key:` line
  alone (any `Head:`); for a plan report it keeps matching both lines. On `true` it answers
  `finish-switch` (write "Run phase" implement and read it back), then goes on with steps 2 and 3 for
  the same report in the same wake, now against "Run phase" implement, so a matching care report also
  gets `care`. The half-done check's fence gains a `<phase>` argument; its plan behaviour is
  unchanged.
- **Answer order** (Advance step 3 and the Switch table): `care` goes right after `act`, before
  `not-idle`. `report-only` names "a matching report for a phase after implement".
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
  a plan report still needs its own `Head:` (→ `false` with another head).
- `tests/integrations/project-conductor/judge.test.mts`: cases with "Run phase" and the report's
  phase and `seq` as parameters: an implement report on `implement` → `check`; on `care` → `handled`;
  wrong `seq` still → `check` (the Judge leaves `seq` to Switch).
- A new `tests/integrations/project-conductor/switch-care.test.mts`: runs the decision fence for an
  implement report (first run: wrong `seq` → `stop` with no head given, phase care on implement →
  `stop`, match → `read-head`; second run: moved head → `stop`, match → `care`) and for a plan report
  (match → `wait`); runs the Care write fence with a stub
  `gh` on `PATH` that records its arguments and returns an item with `runPhase` `care` for `reread`,
  checking the `item-edit` arguments and the `run-phase=care` read-back.
- `tests/integrations/superspec-setup/reminder.test.mts`: six conductor rows, the new row's phrase,
  and the template's table rows equal to those of `openspec/decision-policy.md`.
- `task-run` text is proved by spec scenarios and reviewed in the PR (the task's criterion); the
  existing `delivery.test.mts` keeps `SKILL.md` at most 85 lines and its Waiting phrases.

## Risks / Trade-offs

- [A fix is pushed before the conductor reads the head] → the care report's head is stale and the
  task file routes it as a head stop (`blocked`). The report is answered within one wake, and a fix
  needs a failed check first, so the window is small; left to #44 and the real runs of #165, listed in
  the PR.
- [The PR merges and GitHub deletes the branch before the wake, while the issue is still open] →
  "no remote head" stop. GitHub closes the issue with the merge, and a closed issue routes
  `report-only not-a-task`; listed in the PR.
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
