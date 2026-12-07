## Context

A task thread in a conductor run asks the owner by `skills/task-run/references/ask-owner-github.md`: a question comment by the agent account, the label `blocked`, the run mark at `waiting`, then the question in the thread. A `blocked` item is out of Repair, Advance, Stuck and the slot count. The wake keeps no state between runs: it reads the board, the issues and the threads each time. The decision policy already has a Park row, without a mechanism.

The wake's `jq` and shell fences in `skills/project-conductor/references/run-github.md` are run by integration tests through `tests/support/doc-fence.mts`, with a stub `gh`.

## Goals / Non-Goals

**Goals:**
- A criterion that needs a device or account is tried on the home devices before the task is parked.
- A parked question can be told from another question by a machine.
- The owner gets one message when tasks are parked and no item is Ready, and a new one only when the parked set changes.
- Every wake report lists the parked items.

**Non-Goals:**
- Unparking by itself when a device comes back: the owner answers, as with any question.
- Restarts and the stuck test (#44). New labels, fields, Settings keys or dependencies.
- Messages about ordinary questions or conductor stops.

## Decisions

### 1. Parking is the ask handshake with one more line

The question passed to Ask step 2 starts with the line `Parked: <reason>.`. No command of the handshake changes, so the label rule, the mark, the brainstorm entry, the answer and the restart's check on open questions work as before. The comment then reads:

```text
Question from the task thread.
Resume in phase: implement.
<empty, or "Label blocked was already set.">
Parked: the T-Watch is not reachable from the home PC.
<question>
```

A separate comment or label was rejected: a second write can fail on its own, and the task rules out a new label.

### 2. What trying the home devices means

Where the host lists a skill `homepc`, under any plugin prefix (Claude Code lists `homepc:homepc`), the thread loads it and tries to prove the criterion on a device or signed-in app it offers. Three ends:

- the criterion is proved: no parking, the evidence goes where the criterion's evidence goes;
- the criterion runs and fails because of the work: that is a defect to fix, not a reason to park;
- the device or account cannot be reached or is not there: park, the reason naming what is missing.

Without the skill, the thread parks at once and the reason says that the host has no `homepc` skill.

### 3. Which items are parked

From `<work>/board.json`: open issues, not archived on the board, with a label `blocked` in any case, or with more labels than the board read returned; those labels are then read whole, also when the part already read shows `blocked`, and the label must be among them. For each, the agent's comments are read. The newest comment that starts with a question, an answer, a conductor stop or `Run restarted by the conductor.` decides: parked only when it is a question whose fourth line is `Parked: <reason>.`; such a line further down is the question's text. Order is by comment id. `Run restart complete.` is left out on purpose: a restarted thread can ask before that comment is posted, and its question still waits.

The phase is the item's "Run phase", empty meaning `plan`, as Restart resumes it.

### 4. When the message is sent

All must hold: the Start step ran; no item is Ready; every blocked item's comments, and every label list that overflowed, could be read whole; at least one item is parked; the set differs from the one reported last. Ready is the filter's own rule, read from `<work>/filter.txt`: a `start` line, or a `skip` with a reason the filter gives only to a Ready item (`no-project:`, `gap:projects:`, `overflow:`, `taken:`, `untrusted`). So a candidate held back by the slots or by a guard holds the message. A task running in another slot does not hold it: the task file's rule is "starts nothing because no item is Ready".

### 5. The wake report carries the set reported last

Every wake report has the line `Parked reported: <questions>.` directly under its heading: the ids of the question comments in the last parked message, or `none`. A wake that sends puts the new set there; every other wake copies the line. This is how the onboarding and trigger check reports already carry `Webhook owner steps:`. The next wake reads it back from this thread with `t3_thread_read`, `view` `"messages"` and a small `maxCharsPerItem`. Checked on this board's conductor thread on 2026-12-07: a wake report comes back as one `assistant_message` whose text starts `## Wake: board <board URL>`, and 12 messages hold the last three wakes. So one page is enough however long a task is parked. `runLimit` does not bound the scan: on the same thread, `runLimit` 1 and 2 with `beforePosition` gave messages of runs far older than that, down to position 0, and `earlierPosition` was null only there. The scan is bounded at 5 pages, 100 messages or about 25 wakes, because a long thread without the line would otherwise need over a hundred reads in one wake, again on each wake until one finished. No line in those pages counts as `none`.

The line is board-wide, since a board has one conductor; it does not depend on which issues are parked now, and nothing is written on GitHub, where a private task could show on a public issue. A wake that could not read the line leaves it out, and the next wake finds the older one. A read that ends before the first line under the heading is complete, also inside the marker's words or before the heading, is read on (with `maxCharsPerItem` 20000), never replaced by an older report. Only assistant messages with the report's heading count (one real report had a sentence before it), so a task thread's message cannot set it.

The set is question ids, not issue numbers: a wake that did not see the answer in between must still report a task parked again, because the owner has not seen the new question.

The message goes through T3's `send_to_user`, which shows it as a message of its own, as the last tool call before the report. When the tool is missing or refuses it, its first line stands above the report's Parked list instead, so it is told once. A wake that dies between the message and its report repeats the message; a message is never lost.

### 6. Place in the wake

Parked is step 6, after Start and before the automatic trigger check; it reads and decides. The message goes out after that check, right before the report, so that as little as possible lies between the two. The listing needs only the board read whole, so it also runs with a settings gap; the message does not, because Start did not run.

## Risks / Trade-offs

- [The wake dies between the message and its report] → the next wake sends it once more; the window is the writing of one report.
- [25 wakes in a row leave the line out] → the set counts as `none`, and the message is sent once more.
- [A wake's report leaves the line out or changes its wording] → the scan takes the next older line; at worst one message is sent again.
- [A parked item with more than 20 labels keeps its slot] → existing rule of the requirement Parallel limit, not changed here.
- [A Ready item that never starts, such as an untrusted one or one in a repository without push, holds the message] → the wake report lists the parked items and the gap with its owner step in every wake.
- [One more comments read per blocked item in every wake] → blocked items are few, and it is one `gh` call each.
- [The wake skips the step, since an agent runs it from text] → the step is numbered, the report has a Parked list that must be printed, and the fences are tested.

## Migration Plan

None. Questions asked before this change have no `Parked:` line and are ordinary questions. The first wake after the change finds no line and reads at most 5 pages, once. Reverting leaves report lines that nothing reads.

## Open Questions

None.
