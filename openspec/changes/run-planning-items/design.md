## Context

The conductor (`skills/project-conductor`, procedure in `references/run-github.md`) starts Ready tasks of a
board, each in a task thread that runs `task-run` around an OpenSpec skill. Planning items, the one keyed issue
per not-yet-broken-down milestone with Phase Planning, are skipped by the Ready filter (`skip planning`), so a
person still runs `rfc-breakdown` Continue and approves every step. The RFC's M4 task 1 (issue #47) makes the
conductor run them. `brainstorm.md` holds the reconcile with the code and the decisions; this file says how each
part is built.

Constraints from the task: the Settings contract is frozen (no new key, field, option or name; no
`repo-unattended-run.md`); the Run record and the Decision policy are provisional and only gain additive parts;
the run mark gains only the hand-off value `item-closed`; `skills/project-conductor/SKILL.md` stays at about 500
lines; a hand-started breakdown keeps every owner point; outlines and plan items are not started.

## Goals / Non-Goals

**Goals:**
- A Ready, trusted, untaken Phase Planning item prints `start`, is claimed like a task with a `chore/` branch and
  launched on the plan model with the planning instruction.
- The item run breaks the milestone down, publishes the tasks, replaces the outlines and closes its item with no
  owner review, asking only where the Decision policy says.
- The conductor never switches an item run to the implement model, settles its thread once the item is closed,
  and repairs, unsticks and restarts it in "Run phase" `plan`.
- The run mark accepts `item-closed`, and the turn-end stop check passes it.

**Non-Goals:**
- Plan items and milestone close (task 2 of M4): a plan item still prints `skip plan-item`.
- Outlines are never started.
- No change to a hand-started breakdown.
- No deletion of an item run's branch.
- No new Settings key, field, option or name.

## Decisions

### D1. One Ready filter; Phase decides the item kind where it matters

`not_ready` in the Ready filter fence loses its `elif (.phase | val) == "Planning" then "planning"` branch.
A Phase Planning item then goes through the blocker and Status checks, the project check and the guards
(overflow, taken, trust) like a task. `outline` and `plan-item` stay. The reasons table drops `planning` from the
`planning`, `outline` row ("Phase Outline: an outline is never started") and keeps `plan-item` ("not handled
yet"). Everything that must tell an item run from a task reads `.phase` of the board item: the branch fence
(D2), Claim's choice of instruction (D3), the Judge (D4), Settle (D5) and Restart (D6).

Alternative rejected: a second filter for planning items (two Ready rules, a second candidate list for Slots).

### D2. Branch type `chore` for Phase Planning

The branch fence of Claim › Writes maps `Planning` to `chore` next to `Spike`:
`elif $p == "Spike" or $p == "Planning" then "chore"`. The prose line above the fence names it. Restart reuses
the claimed branch, so it needs nothing.

### D3. The planning instruction

A new `### Planning` subsection under Instructions, after `### Start`. Claim write 6 and Restart's launch send it
in place of the Start instruction when the item's Phase is Planning. Its text, with the placeholders of Start:

```text
<c>rfc-breakdown within <c>task-run: run the planning item of the issue below by its Steps, in a conductor run; the item's Ready status is the confirmation of its conditions.<start review sentence>

Issue: https://github.com/<repo>/issues/<issue>
Launch key: <repo>#<issue> attempt <attempt>
Attempt: <attempt>
Branch: <branch>
Board: <board URL>
Conductor thread: <conductor id>
Review model: <model.review cell, or none>
Review rounds: <reviewRounds>

<restart sentences>Load the task-run skill before the first write: it checks the worktree and writes the run mark.

This worktree is on the branch <branch>. Work only on it. This run sends no phase report: it ends when it has closed its planning item as completed, and records that in the run mark as task-run says.
```

`<c>` is the plan model's command character, as for Start: the Instructions preamble's "`.model.plan` for
Start" becomes "for Start and Planning". The field lines are byte-identical to Start's. `<restart sentences>` in this text is its own paragraph, empty
for attempt 1 and, for attempt 2 or more, this paragraph and a blank line:

```text
This is attempt <attempt>; the worktree's tasks folder and the tracker hold the earlier attempts' work. Continue from the folder when it is there, restore it only when it is gone, and continue: task-publishing continues at the first step not yet true.
```

A fixture test fills both templates and compares the field lines. The first line names the skill; where the
host does not expand `<c>rfc-breakdown` (the skill installed only as `rfc-breakdown:rfc-breakdown`), the thread
loads it by its name or plugin form, as `task-run`'s skills check (D8 step 2) does; the first live launch on the
scratch board proves it.

### D4. Judge: item-run reports are report-only

`route($i)` gains, right after the `$i == null or …not-task…` check, the line
`elif ($i.phase | val) == "Planning" then "report-only item-run"`. The not-a-task verdict list drops
`planning` (the filter no longer prints it). The routes table adds `report-only item-run`: "an item run sends no
phase report; the line is answered `report-only` and nothing is switched". Switch row 8 names it. So a stray
`phase-done` line from an item-run thread is never `act`, `care`, `stop` or `finish-switch`. Stuck's "Reports
come first" awk pattern lets only `recorded|superseded|earlier-attempt|handled` pass; it gains
`report-only item-run`, so a stray report, which is never recorded, does not exempt an item run from Stuck
at every wake.

### D5. Settle: a closed item run

Settle › Per item step 2 keeps its lookups. When it prints `none` and the board item's Phase is Planning, the
issue is read again and a new fence decides; any other Phase keeps `none` with no extra call:

```bash
gh issue view <issue> --repo <repo> --json state,stateReason > <work>/settle-issue-<f>.json; echo "exit $?"
jq -r --arg phase '<Phase>' 'if $phase != "Planning" then "none"
  elif .state == "CLOSED" then "item-closed \(.stateReason // "")"
  else "none" end' <work>/settle-issue-<f>.json
```

`<Phase>` is `.phase.name` of the item in `<work>/board.json`. A failed read is `unknown`. `item-closed …` goes
to step 4 (settle, or `already-settled`), with the detail "item run closed without a pull request
(<reason>)"; step 3's open-issue stop does not apply, since there is no merge. Any close reason settles:
`COMPLETED` is the run's own end, any other reason means the owner ended the run; either way the thread's work
is over. `none` stays as today. The item run's `chore/` branch is not
deleted: Settle writes nothing but the settle, and an empty branch is harmless.

### D6. Restart of an item run

Restart preconditions: the forbidden verdicts become `not-task`, `closed`, `plan-item` and `outline`, so a
claimed Planning item (whose filter line reads `skip not-ready` or `skip taken:…`) is not rejected as not a task.
Resume phase: the fence reads the Phase from the snapshot it already has, with no new placeholder, and puts the
rule first:
`(.[0].phase.name // "") as $kind | … | if $kind == "Planning" then (if $p == "" or $p == "plan" then "plan" else "stop an item run resumes only in plan, not \($p)" end) elif $p == "" or $p == "plan" then "plan" elif …`,
so the existing `restart-recovery.test.mts` fixtures stay as they are. A `plan` resume of a Planning item uses
the plan model and the planning instruction (D3); Restart's launch picks the text by Phase as Claim does, and the
sentence of Restart write 11 that names the Start instruction for `plan` adds "or the planning instruction for a
Phase Planning item". Repair's dead path and Stuck reach Restart through Automatic restart, so they inherit this.

### D7. Run mark `item-closed`

`HANDOFFS` in `src/hooked-rules/lib/run-mark.mts` becomes `['plan-reported', 'waiting', 'pr-armed',
'item-closed']`, `Handoff` in `run-mark.types.mts` gains `'item-closed'`, and the doc comment of
`readRunMarkWithId` lists it. The predicate already passes any non-null hand-off (`src/hooked-rules/handler.mts`), so no predicate code
changes; `conductor-stop.test.mts` "handed off passes" and `run-mark.test.mts` "each handoff value parses" add
`item-closed`, and the invalid-handoff case (`done`) stays. `tool.json` 0.10.0 to 0.11.0, then
`pnpm run harness:update` rebuilds `skills/agent-harness-hooked-rules/assets/` and `.agents/harness/`.
`skills/agent-harness-hooked-rules/SKILL.md` and `skills/task-run/references/run-mark.md` list the value.

### D8. task-run: the item run

- Description: "Use when a message invokes openspec-ff-change, openspec-apply-change or rfc-breakdown within
  task-run (the project-conductor's start instruction, its apply instruction after the model switch, or its
  planning instruction for a planning item) …" (still under 1024 characters, starts "Use when").
- Rules › Reviewer: the planning instruction's review sentence covers the breakdown's independent review.
- `SKILL.md` (85 lines; the `task-run-thread` requirement "Skill holds only the protocol" caps it at about 80
  and names each reference, so it is modified to name `item-run.md`): edits in place with no net growth. The
  field table's Start column applies to the planning instruction too (one sentence); a
  `**Item.**` paragraph in Hand-offs links `references/item-run.md`; Rules › "Only the two report lines…" adds
  the item run's exception: the publishing writes of `task-publishing` (Publish, Replace outlines, Restore reads)
  and the close of its own item.
- `references/item-run.md` (new), in order:
  1. Branch check (`git branch --show-current` prints `Branch`).
  2. Skills check: `rfc-breakdown`, `milestone-breakdown` and `task-publishing` can be loaded, also behind a
     plugin prefix such as `rfc-breakdown:rfc-breakdown`, and each holds its "In a conductor run" section. A
     missing skill or an old copy without the section is a plain stop, before the mark, naming the skill to
     update. Accepted cost: the thread then sits idle, and Stuck restarts it until `maxAttempts`, after which
     the item is stopped and reported; the owner updates the skill.
  3. Write the mark with phase `plan` (run-mark.md command), read the issue.
  4. Bring the worktree to the current default branch (`<default>` from
     `gh repo view <repo> --json defaultBranchRef --jq .defaultBranchRef.name`): `git fetch origin <default>` and
     `git merge --ff-only origin/<default>`. Local only: the `chore/` branch has no commits of its own, and a
     restarted attempt would otherwise read the code as it was at the claim.
  5. Tasks folder: when it is not in the worktree, first add its path to
     `$(git rev-parse --git-path info/exclude)`, then restore it with `task-publishing` Restore. The default path
     is `openspec/design/<rfc-slug>/tasks/`, `<rfc-slug>` from the item's key (e.g.
     `openspec/design/unattended-task-runs/tasks/`). The exclude file lives in the clone's common directory, so
     the line covers every worktree and is left in place. A tasks folder that `git ls-files` shows as tracked is a
     question before the first write. Every restored item is checked by the conductor's trust rule
     (`skills/project-conductor/references/onboarding-github.md#trust`, not `task-run`'s comment rule): its author
     and every editor of its body (`userContentEdits` with `totalCount`, as the conductor's re-read query reads
     them) are the agent (`gh api user --jq .login`) or its repository's owner, and the history is complete; an
     untrusted one is a question and is never used as written.
  6. Run the planning item's Steps by `rfc-breakdown` Continue with each skill's "In a conductor run" section.
     With the run mark, `item-run.md` and those sections win over any owner wait written in the item's own Steps
     or "Done when", so items published before this change run too. The independent review's reviewer is the
     Review rule's choice (the sentence, else the mark's cell, else the session's model), run as a separate
     child for `Review rounds` rounds; its records (reviewer, rounds, outcome, open findings) go into the
     milestone plan's checks (`00-plan.md`) and the thread's last message. Only the session that owns the run
     (the one that wrote the mark) asks the owner and publishes; a breakdown subagent or a reviewer in the same
     worktree returns its questions and findings to it, as `milestone-breakdown` already has a child do.
  7. After the mark, every stop or question of the three skills that is for the person (for example
     `milestone-breakdown` › Before you start, `rfc-breakdown` › Continue's "Stop and ask the person" list,
     `task-publishing` › Input and Publish steps 2 and 3) is asked by Ask the owner with the item-run variant
     below, never a plain stop, so the thread does not sit idle without a hand-off.
  8. No commit, no push, no pull request, no phase report.
  9. The item's state (`gh issue view <issue> --json state,stateReason`) is read before the first tracker write
     of Publish and of Replace outlines, and after Replace outlines step 7. Any closed state read before the run's
     own step 7, whatever the reason: no more tracker writes, record `item-closed`, say in the thread that the
     item was closed before the run finished. Closed as completed after step 7: retire the files (`rfc-breakdown` Continue step 7),
     record `item-closed` (run-mark.md) and end the turn.
  10. A restarted attempt (attempt 2+) continues from the worktree's tasks folder, which Restart's reused
     worktree keeps, and restores it only when it is gone; a folder that is gone while the tracker shows the
     milestone partly replaced (new tasks published, the plan item without the replacement table) is a
     question, never a new slicing. `task-publishing` runs are repeatable and continue at the first step not yet
     true. Its dry run is not a question when it shows only creations, the replacement's own changes, and the
     earlier attempts' own work (items carrying keys this breakdown wrote, with the bodies it wrote, as the
     earlier dry-run comments on the item list them); anything else is. `rfc-breakdown`'s "an earlier run
     stopped half-way and it is unclear what was written" stays a question.
  11. A review refresh (task-run › Review refresh) sets `reviewModel` by the refresh command; the next review
     round of the breakdown runs on it; it is recorded in the thread only. The stop text's "schema's steps"
     sentence is kept: for an item run the steps are the planning item's.
- `references/care-github.md` › Routing, "Told apart" and "Its own run": "a start or apply instruction" becomes "a start, apply or planning instruction" (followed by Hand-offs, never routed).
- `references/run-mark.md`: `handoff` lists `item-closed`; the hand-off command's choice adds it.
- `references/ask-owner-github.md`: in an item run, Ask step 6 and Answer step 5 write to the milestone's
  `00-plan.md` (its questions and answers) instead of a brainstorm file. When `milestone-breakdown` replaces the
  outline plan with the full plan, the entries are carried into it; a question asked before the folder exists is
  written once it does; until then the issue comments are the record.
- The phase-stop text already says "record the hand-off in the run mark as task-run says", which covers it.

### D9. Breakdown owner points

Each skill gets a section `## In a conductor run` (a session whose worktree has
`<git dir>/agent-harness/conductor-run.json`; without it, nothing in the section applies):

- `task-publishing`: Rules "approved" and "Dry run first" are not waited for in Publish and Replace outlines;
  the dry run is prepared, posted as an issue comment on the planning item (`Dry run of the unasked publish.`)
  before the first write, and repeated in the thread's last message; anything other than creations and the
  replacement's own changes (Replace outlines steps 2 to 7) is asked under the Decision policy. Status
  "Ask … once whether the board has automation": not asked. A board cannot show outside automation, so it is read
  from the item's repository: yes when a workflow under `.github/workflows/` runs `scripts/project-ready.mts` and
  the variable `PROJECT_NUMBERS` of the environment that workflow names
  (`gh api repos/<repo>/environments/<env>/variables/PROJECT_NUMBERS --jq .value`) lists this board's number;
  no when either is missing or unreadable, or when the board's owner is not the repository's owner (the workflow
  passes `PROJECT_OWNER: github.repository_owner`). A workflow with no `environment:` reads the repository variable
  `repos/<repo>/actions/variables/PROJECT_NUMBERS`; the repository is the planning item's own, and one without
  `scripts/project-ready.mts` reads as no. With yes, a conditioned item in Ready counts as confirmed (as the
  run's own item does). In a conductor run the Ready check of Status moves no Status at all: an item that fails
  either half (an open condition, or a blocker closed for another reason than completed, which the conductor's
  Ready rule counts as closed) is only reported, in the dry run and the thread's last message. Creations get
  Status by the rule as always. Each section names only the owner that runs it: the session that owns the run;
  a child in the same worktree returns its questions and findings. This differs from the task's wording "answered from the board": a board cannot
  show outside automation, so it is read from the repository; the pull request lists the difference. With no, the offered refresh is declined, not made, and the dry run
  says so: an unasked publish writes nothing beyond creations and the replacement. The project questions of
  `references/github-project.md` › "Before the first write" (new or existing project, its title) are answered
  by the instruction's `Board`, which the person named and so confirmed; a project or milestone found only by its
  title ("Markers") is a question. Those lines of the reference point to the section.
- `milestone-breakdown`: Settings "Independent review model" is the instruction's `Review model` (the Review
  rule's choice: the sentence, else the mark's cell, else a separate child on the session's model, so
  `Review model: none` still reviews), never asked; the review follows the Superspec Review rule, `Review
  rounds` rounds in place of "at most 2", findings classed critical, high or low; a review that cannot start for good, or that ends with a
  critical or high finding open, is a question, and nothing is published before the answer; step 2 "how a task is started" comes from the repository's instructions, and a
  repository that does not say is a question; steps 3 and 5 questions and any follow-up RFC finding are asked
  under the Decision policy, the waiting tasks unwritten; step 8 "Review the list with the person" is replaced by
  the independent review on the review model, whatever the task count; step 9 "where they keep tasks" is the
  tracker the item is on, through `task-publishing`. (Step numbers follow the task's list; the section names
  each point by its heading so a renumbering does not break it.)
- `rfc-breakdown`: "Nothing is published before the person approves", Continue "the person confirmed every
  condition" (the Ready status is the confirmation), Continue step 1 "If there is neither, ask the person" (a
  question), and step 5's review: as above.
- `rfc-breakdown/references/outline-template.md`: the planning item's Steps 2, 4, 5 and "Done when" each add
  one sentence for a conductor run (Ready is the confirmation; the independent review replaces the person's
  review; the tasks publish unasked and the run closes this item). Already published items are not rewritten.

### D10. Decision policy rows

Three rows go into `skills/superspec-setup/references/decision-policy.md` and `openspec/decision-policy.md`,
after the last "In a conductor run" row and before "No row fits", identical in both files (Key Decision 13 of
`brainstorm.md`). The breakdown row says that an item run copies its question and answer to the issue and the
milestone's `00-plan.md`, since it has no brainstorm file. The `superspec-onboarding` spec's "six rows"
becomes "nine rows". No row moves from Ask to
Decide.

### D11. Tests

New `tests/integrations/project-conductor/planning-item.test.mts`, using `tests/support/doc-fence.mts`:
- Ready filter: a board with a Ready trusted untaken Planning item, a Ready Outline, a Ready plan item and an
  untrusted Ready Planning item prints `start`, `skip outline`, `skip plan-item`, `skip untrusted`.
- Branch fence: Phase Planning gives `chore/<n>-<slug>`; Spike still `chore`; Feature still `feat`.
- Instructions: the planning text's field lines equal the Start text's; its first line starts
  `<c>rfc-breakdown within <c>task-run`.
- Judge: a `phase-done` report from a Planning item's run thread routes `report-only item-run`.
- Settle fence: Planning closed → `item-closed COMPLETED`; Planning closed as not planned →
  `item-closed NOT_PLANNED`; Planning open → `none`; a Feature item closed → `none`.
- Resume phase fence: Planning with `plan` → `plan`; Planning with `implement` → `stop …`.
- Stuck's report filter: a `report-only item-run` line prints `judge`.
- Restart preconditions: the filter prints `skip not-ready` for a claimed Planning item, and the precondition's
  forbidden list in the doc no longer holds `planning`.
`src/hooked-rules` unit tests as in D7.

## Risks / Trade-offs

- [A reader of the filter verdict still treats a claimed planning item as a task] → every such reader is listed
  (Judge, Restart, Settle, Switch via Judge) and gets a fixture test; Repair/Stuck/Refresh treat it as a plan-phase
  run on purpose.
- [The item run publishes something wrong with no owner check] → the independent review on the review model,
  the dry run posted to the item before the first write, and a question for anything beyond creations and the
  replacement.
- [`SKILL.md` of project-conductor at 501 lines] → in-place edits with no net growth (Ready paragraph, Settle
  step 3, Advance answer 8, Start step 4, the Restart paragraph); procedure in `run-github.md`. `README.md`'s
  `task-run` row names the item run.
- [A planning item closed by the owner mid-run] → Settle settles the thread; the run's work is over.

## Migration Plan

The three new policy rows reach the template and this repository; a board repository with an older
`openspec/decision-policy.md` is updated through `superspec-setup`, and until then the skills' "In a conductor
run" sections stand without the rows (their questions fall under "No row fits", an Ask). Installed copies of
the three breakdown skills must be updated with this change; an item run with an old copy
stops plainly before the mark, naming the skill. The conductor picks up the new procedure on its next wake after the skills update; `hooked-rules` is
updated by `pnpm run harness:update`. Rollback is reverting the pull request.

## Open Questions

None.
