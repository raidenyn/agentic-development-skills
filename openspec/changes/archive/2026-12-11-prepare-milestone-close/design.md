## Context

The conductor (`skills/project-conductor`, procedure in `references/run-github.md`) starts Ready tasks of a board,
and since #47 (PR #177) Ready planning items too, as **item runs**: claimed like a task with a `chore/` branch, on
the plan model, with the planning instruction; "Run phase" stays `plan`; no phase report; the run ends when it
closes its own item and records the run-mark hand-off `item-closed`; Settle settles the thread of the closed item;
Restart resumes it only in `plan`. Plan items, the one issue per milestone whose first line is
`<!-- plan: <rfc-slug>/<milestone-slug> -->`, still print `skip plan-item`. This change (task #48, M4 part 2)
starts them as item runs that prepare the milestone close and ask the owner. `brainstorm.md` holds the reconcile
and the decisions; this file says how each part is built.

Constraints from the task: reuse #47's Item run and do not change its shape; no new Settings key, field, option or
name; no new dependency; no close without the owner's yes; `skills/project-conductor/SKILL.md` (501 lines) stays
at about 500 lines; `skills/task-run/SKILL.md` (85 lines, capped by "Skill holds only the protocol") does not grow.

The fact this design turns on: a plan item has **no Phase** (`task-publishing` sets only Status on a plan issue),
and it becomes Ready through the board automation when all its children are closed as completed. Every test #47
made on `Phase == "Planning"` must also recognise a plan item, by its first line.

## Goals / Non-Goals

**Goals:**
- A Ready, trusted, untaken plan item prints `start` (`skip untrusted` when untrusted), is claimed with the seven
  writes and a `chore/` branch, and its thread gets the close instruction.
- The close run checks the milestone by `milestone-breakdown` › Close the milestone, asks the owner with the
  proposed closing entry, and closes (tracker milestone, then plan item) only on the owner's yes.
- Repair, Stuck, Refresh, Judge, Settle and Restart treat a claimed plan item as they treat a planning item.

**Non-Goals:**
- Any change to planning items, Publish unasked, or the item run's mechanics.
- Closing a milestone without the owner's yes; creating follow-up tasks the owner did not ask for.
- A Phase value for plan items (a new option, forbidden), or a migration of existing plan items.
- Any change to `openspec/decision-policy.md` or its template.

## Decisions

### D1. Item kind: the plan marker or Phase Planning

A plan item is recognised by its first line, matched whole with the regex the filter already uses,
`^<!-- plan: [a-z0-9-]+/[a-z0-9-]+ -->$`, the first line being the body up to the first `\n` with one `\r` removed,
written in every fence exactly as the filter's `firstline` does: `(.body // "") | (split("\n")[0] // "") |
rtrimstr("\r")`. The `// ""` after `split` matters: an empty body gives `null` there, and `rtrimstr` on `null`
fails; an item with no `content` or no body is then simply not a plan item. The plan marker wins over any Phase, except in the Ready filter, where an item with Phase Outline still prints
`skip outline` before anything else is judged (an outline is never started, whatever its first line). Every reader below tests "Phase is
Planning **or** the first line is a plan marker" where #47 tested Phase alone; the words "item run" keep covering
both kinds. Alternative rejected: a Phase option for plan items (a new option, and existing items lack it).

### D2. Ready filter and reasons

In `not_ready` the line `elif ($c | firstline | test("^<!-- plan: … -->$")) then "plan-item"` is removed, and the
key check becomes
`elif ($c | firstline | (test("^<!-- task: [a-z0-9-]+/[a-z0-9-]+/[0-9]+ -->$") or test("^<!-- plan: [a-z0-9-]+/[a-z0-9-]+ -->$")) | not) then "not-task"`.
A plan item then goes through the Outline, blocker and Status checks, the project check and the guards (overflow,
taken, trust), like any item. The reasons table loses the `plan-item` row; `not-task`'s text says "an issue without
a task key or plan marker". `SKILL.md`'s "Ready is exactly three conditions" sentence names "a task key or a plan
marker" in place of "a task key" (in place, same line).

### D3. Repair scope

The scope fence's key test becomes the same `test(task) or test(plan)` on the first line, and the prose "whose
whole first line is a task key" and "An issue without a key is never touched" name the plan marker too. So a
claimed plan item is repaired, listed `skip blocked` while it waits for the owner, and reaches Stuck, Refresh and
Automatic restart through `repair.tsv`. `SKILL.md`'s Repair step 1 names "a task key or plan marker". The existing
fixture `board-repair.json` keeps its output (no plan item in it).

### D4. Claim: branch and instruction

The branch fence keeps its first line, which `planning-item.test.mts` finds it by, and binds the plan test on the
next one:

```bash
jq -r '.[0] | ((.phase.name // "") as $p
    | ((.content.body // "") | (split("\n")[0] // "") | rtrimstr("\r") | test("^<!-- plan: [a-z0-9-]+/[a-z0-9-]+ -->$")) as $planitem
    | if $planitem then "chore"
      elif $p == "Refactor" then "refactor" elif $p == "Hardening" then "fix" elif $p == "Spike" or $p == "Planning" then "chore"
      elif …'
```

(the rest unchanged; `.[0]` stays the input of the slug part, since the new binding does not change `.`); the prose names "`chore` for Spike, Planning or a plan item". Write 6's `message` is "the close
instruction for a plan item; else the planning instruction when Phase is Planning; else the start instruction".
Restart's launch `message` is "the resume phase's instruction; in plan, the close instruction for a plan item, else
the planning instruction when Phase is Planning", and its `plan` sentence names the close instruction too. The
`### Planning` intro adds "and it is not a plan item". `SKILL.md`'s Claim step 4 adds "or the close instruction for a plan item" in place.
The other prose that lists the instructions says "start, planning or close instruction" in place: Claim's "The
start or planning instruction is in Instructions", Refresh's "the start or planning instruction or a later refresh
message" (its fence is unchanged), and the Instructions preamble's `<attempt>` sentence; the preamble's sentence "`<restart sentences>` in the
start instruction…" stays as written (`planning-item.test.mts` asserts it), and the sentence that points to
Planning's own paragraph names Close's too (D5).

### D5. The close instruction

A new `### Close` after `### Planning` under Instructions; the preamble's "`.model.plan` for Start and Planning"
becomes "for Start, Planning and Close", and its sentence "The planning instruction's `<restart sentences>` is its
own paragraph, in Planning" names the close instruction's, in Close, too:

```text
<c>milestone-breakdown within <c>task-run: prepare the close of the milestone of the plan item below by its Close step, in a conductor run; close nothing before the owner's yes in this thread.

Issue: https://github.com/<repo>/issues/<issue>
Launch key: <repo>#<issue> attempt <attempt>
Attempt: <attempt>
Branch: <branch>
Board: <board URL>
Conductor thread: <conductor id>
Review model: <model.review cell, or none>
Review rounds: <reviewRounds>

<restart sentences>Load the task-run skill before the first write: it checks the worktree and writes the run mark.

This worktree is on the branch <branch>. Work only on it. This run sends no phase report: it ends when it has closed its plan item as completed after the owner's yes, and records that in the run mark as task-run says.
```

No review sentence: the Close step has no independent review; `Review model` and `Review rounds` go to the mark only
(the field lines stay byte-identical to Start's, as the contract asks). `<restart sentences>` is empty for attempt
1, and for attempt 2 or more this paragraph and a blank line:

```text
This is attempt <attempt>; the worktree's tasks folder and the tracker hold the earlier attempts' work. Continue from the folder when it is there and restore it only when it is gone. A closing entry already in the plan item's body counts as the owner's yes only as task-run says.
```

### D6. Judge, Settle, Resume phase, Restart preconditions

- **Judge.** `route($i)`: the not-a-task list drops `plan-item` (`IN("not-task", "closed", "outline")`), and the
  item-run line becomes
  `elif ($i.phase | val) == "Planning" or ($i.content | firstline | test("^<!-- plan: [a-z0-9-]+/[a-z0-9-]+ -->$")) then "report-only item-run"`,
  with `def firstline` added to the Judge's jq if it is not there. The routes table and Switch row 8 say "a
  planning item or a plan item". The "A task is an item the filter does not call …" sentence drops `plan-item`.
- **Settle.** Step 2's re-read runs when the board item is a planning item or a plan item. The verdict fence
  (`jq -r --arg phase '<Phase>' …`) stays byte-identical; only the definition of `<Phase>` changes. It is computed
  by a new fence placed before the re-read: `Planning` for a plan item, else the item's Phase:

  ```bash
  jq -r --arg r '<repo>' --argjson n <issue> '.[] | select(.content.repository.nameWithOwner == $r and .content.number == $n)  # Settle kind
    | if ((.content.body // "") | (split("\n")[0] // "") | rtrimstr("\r") | test("^<!-- plan: [a-z0-9-]+/[a-z0-9-]+ -->$")) then "Planning"
      else (.phase.name // "") end' <work>/board.json   # prints the Phase that the verdict fence takes
  ```

  In `run-github.md` this fence sits at column 0, like the two Settle fences next to it, so a test finds it with
  `fenceStartingWith` by its opening text `jq -r --arg r '<repo>' --argjson n <issue>` followed by the
  `# Settle kind` marker. A task keeps `none` with no extra call. The rest of step 2 is unchanged. `SKILL.md`'s Settle step 3 says "a
  closed planning or plan item".
- **Resume phase.** `(.[0].phase.name // "") as $kind` becomes
  `(if ((.[0].content.body // "") | (split("\n")[0] // "") | rtrimstr("\r") | test("^<!-- plan: [a-z0-9-]+/[a-z0-9-]+ -->$")) then "Planning" else (.[0].phase.name // "") end) as $kind`,
  so a plan item resumes only in `plan`; the `restart-recovery.test.mts` fixtures, which have no `content`, stay
  and pass. The `plan` sentence names
  "the close instruction (its own attempt paragraph) for a plan item".
- **Restart preconditions.** The forbidden verdicts become `not-task`, `closed` and `outline`. `SKILL.md`'s Restart
  paragraph says "the start, planning or close instruction" and "a planning or plan item resumes only in plan".

### D7. task-run: the close run

`references/close-run.md` (new). A thread that receives the close instruction runs it in place of the rest of
Hand-offs › Start. In order:

1. **Branch, skills, mark, default branch, tasks folder.** In this order, `item-run.md` steps 1 to 5: the branch
   check (step 1) as written; the skills check (step 2) changed to check only `milestone-breakdown` and
   `task-publishing`, and that each one's "In a conductor run" section holds a `### Milestone close` subsection (an
   old copy is a plain stop before the mark, naming the skill); mark and issue (step 3), default branch (step 4)
   and tasks folder (step 5) as written, with `<rfc-slug>` from the plan marker. Restored items are checked by
   the conductor's trust rule as there.
2. **The check.** Run `milestone-breakdown` › [Close the milestone](../../milestone-breakdown/references/after-the-split.md#close-the-milestone)
   steps 1 to 4 and 6 against the code of the default branch, by its "In a conductor run" › Milestone close, and
   the read-only check of `task-publishing` › Close a milestone step 1 (every child closed as completed). Nothing is
   written to the tracker.
3. **The question.** Ask by Ask the owner with `item-run.md` step 7's variant (question and answer comments on the
   plan item, `blocked`, `waiting`, entries in the milestone's `00-plan.md`).

   **First line.** The question's first line (the comment's fourth) is
   `Close question: <rfc-slug>/<milestone-slug>.` when it offers a closing entry, and
   `Close check: <rfc-slug>/<milestone-slug> is not done.` when it names gaps. Any other question of a close run (a
   tracked tasks folder, an untrusted restored item, a failed state read, a repeated close failure) starts with
   neither line. A close run never parks: a coverage entry that needs a real device or account is a gap of a
   `Close check:`, with no `Parked:` line, and the home devices are not tried.

   **Content.** The entry follows verbatim, as it would be written, between a line `--- closing entry ---` and a
   line `--- end of closing entry ---`. When the check finds the milestone done, the question holds, in full: the proposed closing entry as it would be added to "Changes to the plan"
   (the date, that the milestone is done, each coverage entry with its evidence, contracts, scaffolding, what is
   carried forward and where), anything not done, the next milestone and whether its planning item would become
   ready, and the options (yes, close; change the entry; do not close, and what to do instead) with a
   recommendation. When the check finds it not done, the question names each gap and the options (a follow-up task
   the owner asks for, a follow-up RFC the owner approves, wait) with no entry to agree to.
4. **The answer.** After the answer handshake:
   - **Yes** to the entry as shown, unambiguous: go to step 5.
   - **A change to the entry:** apply it, check again where it touches the check, and ask again with the revised
     entry in full.
   - **Anything else:** follow it under `openspec/decision-policy.md` (a carry-forward of work the RFC requires
     still needs an approved follow-up RFC), then check and ask again. A follow-up task the owner asks for is
     created by `follow-up-github.md` with the close-run variant below, and the run then asks again with a
     `Close check:` question saying the milestone waits for it; the owner answers once it has merged.
   - **Reads two ways:** ask again.
   The run never closes on its own; no timeout is consent.
5. **The close.** Run `task-publishing` › Close a milestone step 1 (children) again first; when it fails, ask, and
   write nothing. The entry's date is the day the question was asked and is not changed. Then add the closing entry to `00-plan.md`'s "Changes to the plan" section, unless that section
   already holds the entry verbatim (a restarted attempt; a question record elsewhere in the file does not count);
   an earlier, different closing entry of this run in that section is replaced. Before the body write, compare the
   plan item's current body with `00-plan.md` as it was before this close's entry was added: a difference other than this run's own entries (question and
   answer records, the closing entry) is a question, never overwritten. Read the plan item's state
   (`gh issue view <issue> --json state,stateReason`; a failed read is retried once, then asked, with no write).
   Then `task-publishing` › Close a milestone by its "In a conductor run" › Milestone close: step 2
   (plan body), step 4 (tracker milestone), step 3 (plan item, last), step 5 (report only, no Status move).
6. **The end.** Read the state again. Closed as completed after the run's own close: record `item-closed` by
   `run-mark.md` and end the turn, the thread's last message naming what was closed and the planning items that
   became ready or still wait. Closed before the run's own close, for any reason: no further write, record
   `item-closed`, say so. Closed for another reason after its own close: record `item-closed`, say the reason,
   end the turn. A failed read, or the item still open after its close: no `item-closed`; repeat the close
   from its first step not yet true, and ask when it fails again.
7. **A restarted attempt.** Continue from the worktree's folder, or restore it. The yes is taken as given only when
   all hold: the agent account's newest `Question from the task thread.` comment on the plan item is a
   `Close question:`; an agent `Answer from the task thread.` comment is newer than it and is the newest answer; and
   the plan item's body holds that question's entry verbatim under "Changes to the plan" (the body is written only
   after a yes). Then step 5 continues at its first step not yet true. Otherwise (also when a newer question of any
   other kind exists) check and ask again. Attempt 1 never reads an existing entry as a yes.
8. **No report, no repository work.** No phase report, commit, push or pull request. The board and issue writes
   are: the plan item's body, the tracker milestone's close, the plan item's close, question and answer comments,
   the label `blocked`, and follow-up writes the owner asked for.
9. **A review refresh** sets `reviewModel` by the refresh command and changes nothing else: a close run has no
   review.

After the numbered steps, `close-run.md` has its own section `## Follow-up in a close run`, which the one-line
pointer in `follow-up-github.md` links to. **Follow-up, close-run variant** (`follow-up-github.md` in its Order,
changed so): the key's prefix is the plan
marker's `<rfc-slug>/<milestone-slug>`; the follow-up is added as a sub-issue of the plan item and the plan item
is blocked by it (never the follow-up by the plan item); step 4's "block it by the current task" and step 6's
pull request are skipped, and so is step 4's second half (only the plan item is linked), and step 4's read-back checks instead that the plan item is blocked by
the follow-up and is its parent; step 2's design constraints are the milestone plan's (the RFC link and the
milestone); step 3 copies no Phase
or Area (the plan item has none); the sub-issue link is
`gh issue edit <plan issue> --repo <repo> --add-sub-issue <follow-up>`, read back with
`gh api --paginate "repos/<repo>/issues/<plan issue>/sub_issues?per_page=100" --jq '.[].number'`; the follow-up is recorded in `00-plan.md`
and in the next question. Before step 2 the run looks for an issue that already holds the follow-up's title
under the prefix (a restarted attempt) and reuses it, so a restart never creates it twice. A failed write is a
plain stop, as for any follow-up write. The `Close check:` question that follows says the follow-up is in
Backlog and starts when the board automation or the owner sets it Ready.

`item-run.md` gets one line at its top: "A thread that receives the close instruction runs
[close-run.md](close-run.md) instead." `SKILL.md` (in place, no net growth): the description's trigger list adds
"milestone-breakdown" and "its close instruction for a plan item" (under 1024 characters, starts "Use when"); the
field sentence says "the planning and close instructions have the Start fields"; Rules › Reviewer is unchanged (no
sentence in the close instruction); Rules › "Only the two report lines…" exception adds "in a close run, the writes
of `task-publishing` Close a milestone"; the `**Item.**` paragraph adds "A close instruction follows
[close-run.md](references/close-run.md): it ends with `item-closed` after the owner's yes and the close." Trimmed
words elsewhere keep the line count at 85. `README.md`'s `task-run` row adds "closing a milestone with the owner's yes".
`follow-up-github.md` gets one line pointing a close run to its variant in `close-run.md`. `references/run-mark.md` lines 5 and 9 name the close instruction;
`references/care-github.md` "Told apart" and "Its own run" say "a start, apply, planning or close instruction".

### D8. Breakdown skills

- `milestone-breakdown` › In a conductor run, new `### Milestone close`: Close step 5's "Tell the person the
  result. When they agree" is the close run's question in its thread and the owner's yes there, recorded on the
  plan item and in `00-plan.md`; a "not checked" entry of step 1 and a carry-forward of RFC-required work without an
  approved follow-up RFC (step 4) are gaps named in the question; step 6's next milestone goes into the question
  and the thread's last message; the session that owns the run checks and asks, a child returns findings.
- `task-publishing` › In a conductor run, new `### Milestone close` (not "Close a milestone", which would clash
  with the anchor of the operation's own section): "the person agreed" is the owner's yes in the
  close run's thread, and that yes to the entry shown in full is also the agreement Rules › "Dry run first" asks for,
  with no second wait (the body comparison of `close-run.md` step 5 stands in for showing a body diff); the order is steps 1, 2, 4, then 3, so the plan item's close, which ends the run, comes last;
  a child that fails step 1 is a question, never a close; step 5 moves no Status (Status moves); "Board automation"
  is read from the plan item's repository. The section intro's "These win over owner waits written in a planning
  item's Steps" stays.
- `task-publishing/references/github-project.md` › Closing a milestone: after the fence, "In a conductor run, run
  the writes in this order, each only if the one before it succeeded: the body edit, the milestone `PATCH`, then
  `gh issue close <plan issue number> --repo <repo> --reason completed` on its own." A hand-started close keeps
  the fence as it is.

### D9. Specs

`conductor-wake`: modify "Ready rule" (a task key or a plan marker), "Claim order" (`chore` for Spike, Planning or
a plan item whatever its Phase; a plan-item case in "Branch types"), "Other mismatches and report only" (a planning
or plan item), "Restart a task: resume phase" (the close instruction; a planning or plan item resumes only in
`plan`), "Items that are not tasks" (plan items leave
the list; a scenario for a Ready plan item), "Repair half-made claims", "Instructions load task-run first",
"Planning items are started as item runs" (outline only is never started; the mixed-board scenario prints `start`
for the plan item), "Item run reports are reported only", "Settle a closed item run", "Restart an item run", and the
requirements that list instructions or key tests (the Claim launch, the command character, Repair's scope); add
"Plan items are started as close runs" and "Close instruction". `task-run-thread`: modify "Skill exists", "Skill
holds only the protocol", "Run mark", "Run mark: fields", "Hand-offs recorded in the mark" (`item-closed` from a
close run too), "Board edits only for the follow-up", "Work that does not fit becomes a follow-up task: placement
and links" and "…: key check and pull request" (they hold for a task's follow-up; a close run's follow-up is placed
as "Close run: answers" says, with no pull request), "Messages told apart in a conductor run", "Item run" and "Item run: review
refresh" (planning items);  add "Close run", "Close run: the question", "Close run: answers", "Close run: the close
and its end", "Close run: restart", "Close run: review refresh" and "Breakdown owner points of a close in a conductor run". The exact
requirement texts are in the delta specs; a MODIFIED requirement carries its full text.

### D10. Tests

`tests/integrations/project-conductor/plan-item.test.mts` (new), with `tests/support/doc-fence.mts` as
`planning-item.test.mts` uses it:
- Ready filter: a Ready, trusted, untaken plan item prints `start`; an untrusted one `skip untrusted`; a plan item
  in Backlog `skip not-ready`; a plan item with an open child (blocker) `skip blocker-open`.
- Ready filter: a keyless issue still prints `skip not-task`; a plan item with Phase Outline prints `skip outline`.
- Repair scope: a claimed plan item prints `repair`, one labelled `blocked` `skip blocked`; a keyless assigned issue
  is outside the scope.
- Branch fence: a plan item with no Phase gives `chore/<n>-<slug>`; an item with an empty body and Phase Feature
  still gives `feat/…`.
- Close instruction: its field lines equal Start's; its first line starts `/milestone-breakdown within /task-run`
  for `claudeAgent`, ends with `owner's yes in this thread.` with and without a review cell (no review sentence);
  attempt 1 has no restart paragraph, attempt 2 has it and `Attempt: 2`; no `phase-done` line.
- Judge: a `phase-done` line for a claimed plan item routes `report-only item-run`.
- Settle: the `<Phase>` fence prints `Planning` for a plan item with no Phase, `Planning` for a Planning item,
  `Feature` for a Feature item, and `` for an item with an empty body and no Phase; the verdict fence with that
  `<Phase>` gives `item-closed COMPLETED` for a closed plan item.
- Resume phase: a plan item with `plan` → `plan`, with `implement` → `stop an item run resumes only in plan, not implement`;
  an item with no `content` keeps today's results.
- Restart preconditions: the doc's forbidden list is `not-task`, `closed`, `outline`.

`planning-item.test.mts`: the mixed-board case expects `start` for the plan item (was `skip plan-item`), and the
preconditions case drops `plan-item` from its expected list; both change because the requirement changes. Its
branch and Settle fence lookups keep working, because D4 and D6 keep those fences' first lines.

**Contract check.** The pull request lists, for each part of the Item run contract (Items, Ready and guards, Claim,
Instruction, Phases, End, Waiting) and for both kinds, the section that holds it, starting from `brainstorm.md` ›
Reconcile and updated with D2 to D7.

## Risks / Trade-offs

- [A reader of the item kind still tests Phase alone] → D2 to D6 list every reader found by grepping `Planning` and the
  key regex in `run-github.md` and `SKILL.md`; each gets a fixture test (D10).
- [A close the owner did not agree to] → the yes must answer an entry shown in full; a changed entry is asked
  again; a restart takes a yes only from the written body plus the answer comment; the plan item closes last.
- [The run dies between closing the milestone and the plan item] → each write is repeatable; the plan item stays
  open, so Repair/Stuck restart the run, which continues at the first step not yet true.
- [A close question waits forever] → it holds no slot (`blocked`, freed slot), as any question.
- [`SKILL.md` at 501 lines] → in-place wording only (D2, D3, D4, D6).

## Migration Plan

Update the installed `project-conductor`, `task-run`, `milestone-breakdown` and `task-publishing` together. A close
run with an old breakdown skill stops plainly before the mark, naming the skill; Stuck restarts it until
`maxAttempts`, then it is stopped and reported. A thread with an old `task-run` has no close-run procedure for the
close instruction it receives: the instruction's first line, "close nothing before the owner's yes in this thread",
limits the harm until `task-run` is updated. Existing plan items need no change. Rollback is reverting the pull
request; a plan item then prints `skip plan-item` again, and a plan item claimed by a close run is outside Repair's
scope again and keeps its claim: the owner releases it by hand (assignee, run fields, branch) and closes its
thread.

## Open Questions

None.
