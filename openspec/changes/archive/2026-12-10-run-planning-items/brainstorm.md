## Design Summary

Input: the task of [#47](https://github.com/raidenyn/agentic-development-skills/issues/47)
(`unattended-task-runs/m4-planning-items/1`), "Run a Ready planning item and publish its tasks unasked". The
task file is the design approval (conductor run); this file settles only what it leaves open, by
`openspec/decision-policy.md`.

The conductor starts a Ready planning item (a keyed issue with Phase Planning) like a task: the same Ready
conditions and start guards, the same seven claim writes with a `chore/<issue>-<slug>` branch, the plan model,
a slot. Its thread gets a **planning instruction** whose field lines are those of the start instruction and
whose first line runs `rfc-breakdown` within `task-run`. The thread, an **item run**, runs the milestone's
breakdown (`rfc-breakdown` Continue, which uses `milestone-breakdown` and `task-publishing`) with no owner
review: each owner point of those skills has a conductor-run action. It publishes the tasks unasked, replaces
the outlines and closes its own planning item; then it records the run-mark hand-off `item-closed` and ends.
It sends no phase report, is never switched to the implement model, and "Run phase" stays `plan`. A later
wake's Settle settles the thread of the closed item that has no pull request.

Reconcile with the code on `origin/main` (7c44d43f), facts filled in, nothing that changes the task:

- Ready filter (`skills/project-conductor/references/run-github.md` › Ready filter): `not_ready` returns
  `planning` for Phase Planning before the blocker and Status checks, so a planning item never starts today.
  Outline and plan item are separate branches (`outline`, `plan-item`).
- Claim › Writes: the branch-type fence has no type for Phase Planning and errors (`no branch type for Phase
  Planning`).
- Judge (`judge.jq`) and Restart preconditions treat the filter verdicts `planning`, `outline`, `plan-item`
  as "not a task". Once the filter no longer says `planning`, a claimed planning item would read
  `skip not-ready` and be judged as a task, so the Judge needs its own item-run route.
- Settle settles only on a merged pull request; a closed item without one prints `none`.
- Repair scope, Stuck and Refresh already cover any keyed issue in "Run phase" `plan`, planning items
  included; no change needed there beyond what Restart launches.
- Restart › Resume phase prints `plan` for "Run phase" plan and launches the Start instruction.
- Run mark: `src/hooked-rules/lib/run-mark.mts` `HANDOFFS` = `plan-reported`, `waiting`, `pr-armed`; the
  same list is in `run-mark.types.mts`, the tests, `skills/agent-harness-hooked-rules/SKILL.md`,
  `skills/task-run/references/run-mark.md`, and the specs `conductor-phase-stop` and `task-run-thread`.
  `src/hooked-rules/tool.json` is at 0.10.0.
- `skills/project-conductor/SKILL.md` is 501 lines; its Ready paragraph says "whose Phase is not Planning or
  Outline".
- The decision policy template (`skills/superspec-setup/references/decision-policy.md`) and this repo's
  `openspec/decision-policy.md` are identical; the spec `superspec-onboarding` pins "the six rows starting
  In a conductor run". Adding rows therefore also changes that spec (a fourth capability).
- Board automation: this repository runs `scripts/project-ready.mts` from `.github/workflows/project-ready.yml`
  (Backlog to Ready when blockers close; a conditioned item stays in Backlog).
- Dependencies: none (Blocked by: none); the Run record, the Decision policy and the run mark are in the code.
  "Ready to start when: no conditions".

## Alternatives Considered

### Alternative A: A separate item-run skill
- **Approach**: a new skill (e.g. `item-run`) holds the item-run protocol; `task-run` stays task-only.
- **Pros**: `task-run` stays shorter.
- **Cons**: duplicates the run mark, Ask the owner and the answer handshake; the task names `task-run` as the
  protocol home ("`task-run`: the protocol of an item run"); a new skill name is not in the frozen Settings
  (`skills: project-conductor, task-run`).
- **Why not chosen**: it contradicts the task's scope and the frozen Settings contract.

### Alternative B: Keep `planning` in the filter and start it on a separate path
- **Approach**: the filter keeps printing `skip planning`; Start reads planning items from a second filter.
- **Pros**: the Judge and Restart keep their "not a task" list unchanged.
- **Cons**: two filters for one Ready rule; the acceptance criterion asks the Ready filter itself to print
  `start` for the planning item; Slots and Claim order would need a second candidate list.
- **Why not chosen**: fails the acceptance criterion and duplicates the Ready rule.

### Alternative C (chosen): One filter, item kind read from Phase where it matters
- **Approach**: the filter drops `planning` from `not_ready`, so a planning item meets the same Ready rule and
  guards as a task; the places that must tell an item run from a task (branch type, instruction, Judge,
  Restart, Settle) read the item's Phase Planning directly.
- **Pros**: one Ready rule, one claim path, one slot count; small, local edits; outlines and plan items stay
  out.
- **Cons**: every reader that must not treat a planning item as a task must check Phase; missed readers are a
  risk.
- **Why chosen**: it meets the criteria with the fewest new paths; the risk is covered by fixture tests of
  each reader (filter, branch rule, instruction, Judge, Settle).

## Agreed Approach

Alternative C. The task file is the approval of the scope; the decisions below settle its open choices.

## Key Decisions

1. **Ready filter.** `not_ready` no longer returns `planning`; `outline` and `plan-item` stay. A Phase
   Planning item is judged Ready, then by project, overflow, taken and trust, as a task. The reason table drops
   the `planning` row and keeps `outline` ("never started") and `plan-item` ("not handled yet").
2. **Branch type.** Phase Planning gives `chore`, next to Spike.
3. **Planning instruction.** A new `### Planning` text under Instructions, sent by Claim and by Restart for a
   Phase Planning item, with the start instruction's field lines in the same order (`Issue`, `Launch key`,
   `Attempt`, `Branch`, `Board`, `Conductor thread`, `Review model`, `Review rounds`), the same
   `<start review sentence>` and `<restart sentences>`. First line:
   `<c>rfc-breakdown within <c>task-run: run the planning item of the issue below by its Steps, in a conductor run; the item's Ready status is the confirmation of its conditions.<start review sentence>`
   Its last paragraph says the run sends no phase report and ends when it has closed its item. The skill named
   is `rfc-breakdown` (Continue), as the planning item's Steps call for.
4. **Judge.** A report whose board item has Phase Planning is routed `report-only item-run` before any other
   item route, so an item run's report is never acted on, stopped or switched.
5. **Settle.** When the merged lookup prints `none`, the item has Phase Planning and its issue is closed, Settle
   settles the thread (action `settled`, detail "item run closed without a pull request", or
   `already-settled`), whatever the close reason: closed as completed is the run's end, closed otherwise means
   the owner ended the run. A closed task without a merged pull request keeps today's `none`. Settle deletes no
   branch: the item run's empty `chore/` branch stays (deleting is a write Settle never makes; it is harmless,
   and the owner can delete it).
6. **Restart.** The preconditions no longer reject the verdict `planning` (the filter no longer prints it).
   For a Phase Planning item, Resume phase allows only `plan` (an empty "Run phase" counts as plan); any other
   "Run phase" stops with "an item run resumes only in plan". The launch uses the plan model and the planning
   instruction.
7. **Run mark.** `item-closed` joins `HANDOFFS` and the `Handoff` type; the stop check passes a turn end with
   it, and any other unknown value is still invalid. `hooked-rules` 0.10.0 to 0.11.0, then
   `pnpm run harness:update`.
8. **task-run.** The description also triggers on a message that invokes `rfc-breakdown` within task-run. The
   item-run protocol goes in a new reference, `skills/task-run/references/item-run.md`, linked from a short
   `Hand-offs › Item` paragraph: branch check, mark with phase `plan`, read the issue, restore the tasks folder
   with `task-publishing` Restore into the worktree and exclude it from commits, run the planning item's Steps
   with the conductor-run actions, ask by Ask the owner, never send a phase report, never commit or push
   unless a breakdown step needs it (it does not), and once `gh issue view` reads the item `CLOSED` with
   reason `COMPLETED`, record `item-closed` and end the turn. The Rules gain the item run's exceptions: the
   publishing writes of `task-publishing` and the close of its own item are allowed.
9. **Questions without a brainstorm file.** An item run asks by Ask the owner with steps 6 and Answer step 5
   replaced: the question and the answer are copied to the issue (as today) and recorded in the milestone's
   plan (`00-plan.md`) where `milestone-breakdown` records answers; there is no brainstorm file.
10. **Dry run of an unasked publish.** Prepared as always, posted as one comment on the planning item before the
    first write (`Dry run of the unasked publish.` then the dry run), and repeated in the thread's last
    message. Anything other than creations and the replacement's own changes (Replace outlines steps 2 to 7)
    is a question by the policy.
11. **Board automation, answered without asking.** A board cannot show its outside automation, so the answer is
    read from the item's repository: yes when a workflow under `.github/workflows/` runs
    `scripts/project-ready.mts` and the variable `PROJECT_NUMBERS` of the environment it uses (read with
    `gh api repos/<repo>/environments/<env>/variables/PROJECT_NUMBERS`) lists this board's number; no when either
    is missing or cannot be read. A workflow with no `environment:` reads the repository variable
    (`repos/<repo>/actions/variables/PROJECT_NUMBERS`). The repository read is the planning item's own; a
    repository without `scripts/project-ready.mts` (any other repository of a published skill's user) reads as
    no. With no, the refresh the rule offers is declined, not made, and the dry run says so: an unasked publish
    writes nothing beyond creations and the replacement. With yes, a conditioned item in Ready counts as confirmed
    (the "Ready is the confirmation" assumption). In a conductor run the Status check moves no Status: an item that
    fails either half (open condition, or a blocker closed for another reason) is only reported, in the dry run
    and the thread's last message. Yes also needs the board's
    owner to be the repository's owner (the workflow passes `PROJECT_OWNER: github.repository_owner`); otherwise
    no. The project questions of `task-publishing`'s GitHub reference ("Before the first write": new or existing
    project, its title) are answered by the instruction's `Board`, which the person named and so confirmed; a
    project or milestone found only by its title is a question.
12. **Breakdown skills.** `task-publishing`, `rfc-breakdown` and `milestone-breakdown` each get a short
    "In a conductor run" section that names its owner points (the task's list) and the action for each; the
    run is a conductor run when the worktree has the run mark, as the policy defines it. A session without the
    mark keeps every owner point. `rfc-breakdown/references/outline-template.md` gives the planning item's
    Steps 2, 4, 5 and "Done when" a conductor-run sentence, for planning items published from now on;
    published items are not rewritten.
13. **Decision policy rows.** Added to the template and to `openspec/decision-policy.md`, identical, before
    "No row fits", none moving a row from Ask to Decide:
    - "In a conductor run: a breakdown's owner point that its skill's conductor-run section names" — act as
      that section says.
    - "In a conductor run: an unasked publish's dry run shows anything other than creations and the
      replacement's own changes" — Ask.
    - "In a conductor run: a breakdown needs the owner: a blocking question, the overrun choice, a finding for a
      follow-up RFC, a repository that does not say how a task is started, neither a tasks folder nor a tracker,
      an independent review that cannot run or ends with a finding open, or an untrusted restored item" — Ask in
      the item's T3 thread as `task-run` says; the question and the answer are copied to the issue and the
      milestone's plan, since an item run has no brainstorm file; the tasks that wait on it are not written and
      nothing is published until it is answered.
14. **project-conductor SKILL.md.** Edited in place with no net growth: the Ready paragraph ("whose Phase is not
    Outline"), Settle step 3, Advance answer 8, Start step 4 and the Restart paragraph (which instruction).
15. **Independent review always runs.** In a conductor run the breakdown's independent review runs whatever the
    task count, by the Superspec Review rule (`Review rounds` rounds, in place of `milestone-breakdown`'s "at
    most 2"; findings classed critical, high or low), on the Review rule's reviewer (the instruction's sentence, else the mark's cell, else a separate
    child on the session's model; `Review model: none` gives the last). A review that cannot start for good, or
    that ends with a critical or high finding open, is a question; nothing is published before the answer. The
    Review rule's records (reviewer, rounds, outcome, open findings) go into the milestone plan's checks
    (`00-plan.md`) and the thread's last message, since an item run has no brainstorm file.
16. **Restarted item run.** The planning instruction has its own restart sentence: the worktree's tasks folder and
    the tracker hold the earlier attempts' work. Restart reuses the worktree, so the folder normally survives:
    continue from it and never restore over it. Restore only when it is gone; a folder that is gone while the
    tracker shows the milestone partly replaced (new tasks published, the plan item without the replacement
    table) is `rfc-breakdown`'s "unclear what was written" question, never a new slicing. `task-publishing` runs
    continue at the first step not yet true. The folder is kept out of commits through
    `$(git rev-parse --git-path info/exclude)`, written before Restore writes its first file, so
    `git status --porcelain` stays empty for the restart checks. A tasks folder that `git ls-files` shows as
    tracked is a question before the first write. A dry run that shows the earlier attempts' own work (items carrying keys this breakdown
    wrote, with the bodies it wrote; the dry-run comments of earlier attempts on the item say what they were) is not
    a question; anything else is. `rfc-breakdown`'s "an earlier run stopped half-way and it is unclear what was
    written" stays a question.
17. **Trusted restored bodies.** Every item restored from the tracker is checked by the Trusted input rule of the
    conductor (author and every editor are the agent or the repository's owner, full edit history); an
    untrusted one is a question and is not used as written.
18. **Review refresh in an item run.** Set the mark's `reviewModel` by the refresh command; the next review round
    of the breakdown runs on it; recorded in the thread only (no brainstorm file).
19. **Stuck.** `report-only item-run` joins the routes that do not hold an item back in Stuck.
20. **Skills present.** The item run checks that `rfc-breakdown`, `milestone-breakdown` and `task-publishing`
    can be loaded before it writes the mark; a missing one is a plain stop.
21. **Stop text.** The conductor stop text and `repo-conductor-run.md` stay as they are; "the schema's steps" is
    generic, and `item-run.md` says the item run's steps are the planning item's.
22. **Item closed otherwise.** An item run that finds its item closed for another reason than completed stops
    every tracker write, records `item-closed` (its run is over) and says in the thread that the owner closed
    it.
23. **Older planning items.** With the run mark, `item-run.md` and the conductor-run sections win over any owner
    wait written in the item's Steps or "Done when" ("A Ready status on a board is not that confirmation", "After
    the person approves", "The person approved the list"), so items published before this change run too.
24. **task-run SKILL.md size.** The `task-run-thread` requirement that `SKILL.md` stays under about 80 lines and
    names each reference is modified to name `item-run.md`; `SKILL.md` (85 lines) is edited in place with no net
    growth, the protocol going into the reference.

## Review mode

Mode: per-artifact
Source: criteria
- Scope (2 or fewer capabilities): fails — four capabilities: conductor-wake, task-run-thread, conductor-phase-stop, superspec-onboarding
- No breaking spec change: holds — additive; the "Planning item" scenario changes from not handled to started, which no user relies on
- No migration: holds — no data, config or install migration; the hooked-rules bump is the normal tool update
- Small work (8 or fewer checkboxes): fails — about 15 tasks expected
- No sensitive area: unsure — publishing issues and closing items without approval is an irreversible tracker write by design

## Decided without you

- Review mode: per-artifact (criteria: scope and size fail).
- Reviewer: claudeAgent/claude-fable-5-2#medium for planning reviews (owner instruction: "Use claudeAgent/claude-fable-5-2#medium for review.")
- Planning instruction wording and its skill: `rfc-breakdown` within `task-run` (Key Decision 3).
- Dry run of an unasked publish: issue comment before the first write, repeated in the thread's last message (Key Decision 10).
- Item-run questions without a brainstorm file: issue comments and the milestone's `00-plan.md` (Key Decision 9).
- Settle does not delete an item run's empty branch (Key Decision 5).
- Board automation answered from the repository's `project-ready` workflow and its `PROJECT_NUMBERS` variable; no or unreadable declines the refresh (Key Decision 11).
- Settle settles a closed item run whatever the close reason (Key Decision 5).
- Conductor stop text kept as it is (Key Decision 21).
- Contract extension (additive): run-mark hand-off `item-closed`; decision policy rows added (Key Decisions 7, 13).

- Proposal review: 3 rounds, clean (claudeAgent/claude-fable-5-2#medium). Round 3's low findings were fixed: project questions answered by `Board`, exclude before Restore, tracked tasks folder a question, review records in `00-plan.md`, board owner check, older planning items, task-run SKILL.md size (KD11, KD15, KD16, KD23, KD24).
- Design review: 2 rounds, clean (claudeAgent/claude-fable-5-2#medium). Round 1's high (Status moves under automation) fixed by moving no Status; lows of both rounds fixed in design.md.
- Status check in a conductor run moves no Status of an existing item; failures are only reported (design D9).
- Specs review: 2 rounds, clean (claudeAgent/claude-fable-5-2#medium); round 1's highs (board-edit exceptions, planning instruction told apart, restart resume phase) fixed by modifying those requirements; lows of both rounds fixed.
- Tasks review: 2 rounds, clean (claudeAgent/claude-fable-5-2#medium); round 1's highs (item-run rules in 4.1, the owner-point table for the PR in 7.2) fixed; lows fixed.
- Plan review: 4 rounds, clean (claudeAgent/claude-fable-5-2#medium); highs of rounds 1–3 (fence selectors and column-0 fences, the hooked-rules version pins in `cli.test.mts`) fixed; round 4 lows fixed (isolate-home test command, attempt-1 assertion, `boardItem` claim fields, Settle selector wording).

### Owner points of a breakdown run and where each is handled

| Owner point | Skill section | `task-run-thread` requirement |
|---|---|---|
| `task-publishing` › Rules "The person approved the tasks" and "Dry run first" | `task-publishing/SKILL.md` › "In a conductor run" › "Approval and the dry run" | "Breakdown owner points in a conductor run" |
| `task-publishing` › Status "Ask the person once whether the board has automation" | `task-publishing/SKILL.md` › "In a conductor run" › "Board automation" | "Breakdown owner points in a conductor run" |
| `milestone-breakdown` › Settings "Independent review model" | `milestone-breakdown/SKILL.md` › "In a conductor run" › "Independent review model" | "Breakdown owner points in a conductor run" |
| `milestone-breakdown` step 2 "How a task is started … ask the person once" | `milestone-breakdown/SKILL.md` › "In a conductor run" › "How a task is started" | "Breakdown owner points in a conductor run" |
| `milestone-breakdown` step 3 blocking questions | `milestone-breakdown/SKILL.md` › "In a conductor run" › "Blocking questions and follow-up findings" | "Breakdown owner points in a conductor run" |
| `milestone-breakdown` step 5 the overrun choice | `milestone-breakdown/SKILL.md` › "In a conductor run" › "Blocking questions and follow-up findings" | "Breakdown owner points in a conductor run" |
| Any finding for a follow-up RFC | `milestone-breakdown/SKILL.md` › "In a conductor run" › "Blocking questions and follow-up findings" | "Breakdown owner points in a conductor run" |
| `milestone-breakdown` step 8 "Review the list with the person" | `milestone-breakdown/SKILL.md` › "In a conductor run" › "The review" | "Breakdown owner points in a conductor run" |
| `milestone-breakdown` step 9 "ask where they keep tasks" | `milestone-breakdown/SKILL.md` › "In a conductor run" › "Where tasks are kept" | "Breakdown owner points in a conductor run" |
| `rfc-breakdown` › "Nothing is published before the person approves" | `rfc-breakdown/SKILL.md` › "In a conductor run" › "Approval" | "Breakdown owner points in a conductor run" |
| `rfc-breakdown` Continue "the person confirmed every condition" | `rfc-breakdown/SKILL.md` › "In a conductor run" › "Ready is the confirmation" | "Breakdown owner points in a conductor run" |
| `rfc-breakdown` Continue step 1 "If there is neither, ask the person" | `rfc-breakdown/SKILL.md` › "In a conductor run" › "Continue step 1" | "Breakdown owner points in a conductor run" |
| `rfc-breakdown` Continue step 5 review | `rfc-breakdown/SKILL.md` › "In a conductor run" › "Step 5's review" | "Breakdown owner points in a conductor run" |
| `rfc-breakdown/references/outline-template.md`, Steps 2, 4, 5 and "Done when" | `rfc-breakdown/references/outline-template.md` › Steps 2, 4, 5 and "Done when" (lines 83, 85, 86, 95), each saying what a conductor run does instead | "Breakdown owner points in a conductor run" |

The requirement is `openspec/changes/run-planning-items/specs/task-run-thread/spec.md` › "Breakdown owner points in a conductor run".

Board automation is read from the repository's `project-ready` workflow, not from the board as the task words it: a board cannot show outside automation.

- Head review: 1 round, clean (claudeAgent/claude-fable-5-2#medium, head `6917fa68`). 0 critical, 0 high, 7 low; none fixed.
  - The planning instruction's first line is unproven where `rfc-breakdown` is plugin-only; prove it with the first live launch.
  - `task-run/references/item-run.md` step 4 has no rule for a failed fetch or fast-forward; add "a failed fetch or merge is asked by Ask the owner".
  - The conductor-run gate is the mark's existence, not its hand-off, so a hand-started breakdown in a reused run worktree would take the sections (design D9's definition; accepted).
  - The `task-run-thread` "Item run: end" spec lacks the closed-for-another-reason-after-step-7 case the procedure has.
  - `task-run/SKILL.md` "instead of the rest of Start" does not say whether the attempt-2 clean check applies.
  - Test gaps: no Stuck negative control in `planning-item.test.mts`; Settle's failed read and a null `stateReason` are prose only.
  - `project-conductor/SKILL.md` answer 8 has a doubled "or".

## Open Questions

None.
