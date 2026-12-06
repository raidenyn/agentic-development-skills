## Design Summary

Input: task #43, "Keep the task thread on its pull request until merge"
(`unattended-task-runs/m3-pr-care/1`). In a conductor run the task file is the design approval, so
nothing it settles is asked again; what it leaves open is decided by `openspec/decision-policy.md`.

In a conductor run, the task thread stays on its pull request from the moment the ship flow arms
auto-merge (or reports it cannot be armed) until the pull request merges or closes:

1. **Care entry.** When the ship flow has armed auto-merge (or reports it cannot), `task-run` (which wrote
   an arming line with the head in the PR body right before arming) records `pr-armed`, calls T3's
   `watch_pull_request` once with `until: "merged"`, sends one care report
   `phase-done <repo>#<issue> attempt=<attempt> phase=implement seq=2 head=<sha>` with the wake
   sentence (queue mode, fresh context, like the plan report) and completes the line. The exact
   sequence, its recovery and the routing of later turns are in design.md (Care entry, Failures in the entry
   turn, Routing a turn), which supersede earlier wording in this file.
2. **Watch.** On a wake the thread does not call the watch again, except to repair a lost record of it (design.md).
3. **On a PR wake** it follows the schema's finalize step 11 and its Monitoring, Ready gate, Review
   and Auto-merge rules (fix failed required checks, merge the base in for a conflict, address
   write-access comments and reviews, re-arm for a new head). Step 11 has no head review of its
   own, and step 9 ends once the PR is ready, so `task-run` adds one pointer: a head that no
   `Head review:` line names gets step 9's head review before auto-merge is re-armed for it (order
   in design.md, "A care turn"). The PR stays ready and an armed auto-merge stays armed (the ADR
   accepts that the owner's approval may merge a fix before that review ends); no back-to-draft and
   no disarming. `task-run` names those rules; it does not restate them. A wake for the merge or the
   close ends the run's work: nothing is sent.
4. **Bounded fixing.** A new conductor-run row in the decision policy (template and this
   repository's copy): a required check that still fails after 5 fix attempts for the same root
   cause, counted across pushes for the run, is an Ask. The thread keeps the count in the pull
   request body, per attempt, for every fix of a failing required check in the run, from the draft
   pull request on (finalize steps 8–11), not only in care: before pushing a fix (a commit or a merge
   of the base), the thread lists the fix's full sha under that root cause; the count is the number
   of distinct listed shas that reached the remote branch. A wake that pushes nothing counts
   nothing.
5. **Conductor.** A matching implement report (from the "Run thread", current "Attempt", "Run phase"
   `implement`, `seq` 2, `head` the remote head of the claimed branch) gets the new answer `care`:
   write "Run phase" `care` and read it back. Nothing is switched or sent, and there is no idle
   wait. The same report again is `handled` (the Judge already ranks `implement` below `care`). Every
   other mismatch routes as today.
6. **Hand-started sessions** are unchanged: without a run mark, no report is sent and waiting on the
   pull request is as today.

Reconcile findings (facts filled in, no scope change):

- The Judge script already ranks `plan < implement < closeout < care`, so an implement report on an
  item in `care` routes `handled` with no change to the Judge; only Switch step 3's "phase is not
  plan → report-only not handled in M1" needs the implement case.
- `superspec-onboarding` holds "Decision policy file from the template: conductor run rows", which
  counts five conductor rows; the new row makes six. Its test
  (`tests/integrations/superspec-setup/reminder.test.mts`) asserts the rows; it is updated with the
  requirement, not to make a failure pass.
- After the owner answers a question, `task-run` sets `handoff` back to `null`. In care that would
  make the conductor-run stop hook hold the next turn end once. The thread records `pr-armed` again
  before ending a turn in care. No new `handoff` value.
- `task-run-thread` says the thread "SHALL do nothing with the pull request after that point in this
  version"; that sentence is replaced.

## Alternatives Considered

### Alternative A: Count fix attempts in the archived `brainstorm.md`
- **Approach**: a "Fix attempts" list in the archived `brainstorm.md`, committed and pushed with
  each fix.
- **Pros**: the schema already records new calls there; it is in the repository history.
- **Cons**: every count change is a commit on the branch. A count written in its own commit moves
  the head, which needs a new head review and re-arming auto-merge; written in the fix commit, a
  count for a failure fixed by a merge of the base, or by no commit at all, has no commit to ride
  on.
- **Why not chosen**: it couples the count to the head, which the ready gate and head review key on.

### Alternative B: Count fix attempts in a new run-mark field
- **Approach**: an additive `fixAttempts` object in `conductor-run.json`.
- **Pros**: machine-readable, local, survives a context compaction.
- **Cons**: the mark is in the worktree's git dir: the owner cannot see it; a new field needs the
  run-mark reader (`src/hooked-rules/lib/run-mark.mts`) and its tests to accept it, a shipped-tool
  change. The task allows it only if neither other place works.
- **Why not chosen**: the pull request body works.

### Alternative C (chosen): Count fix attempts in the pull request body
- **Approach**: a `## Conductor run` section in the pull request body. It holds one line per
  attempt and root cause listing the full fix shas, `- attempt <a>, <root cause>: <sha> <sha> …`, and
  the care entry line (its format in design.md, Care entry). A sha is listed before its push, so a
  push that lands is never lost by a failed body write (a failed write means no push); the count is
  the number of distinct listed shas that are ancestors of the remote branch, so a rejected or
  interrupted push counts nothing and a retried commit counts once. Edited with `gh pr edit --body-file`. A restarted attempt reuses the pull request
  but writes its own lines, so an old count never carries over.
- **Pros**: no commit, so the head and the head review are untouched; the owner sees it; it survives
  a context compaction or a new session, since it is read back from GitHub; the body is already the
  run's live record (orientation, `Head review:` lines).
- **Cons**: free text; an edit races with the owner editing the body (low: the thread reads the body
  just before writing it).

### Conductor side: a new answer `care` vs. reusing `act`
- **Reuse `act`** for both phases: `act` means "switch the model and send the apply instruction";
  overloading it would make Switch's steps 4–5 branch on the phase.
- **New answer `care`** (chosen), placed right after `act` in the answer order: it needs no idle
  wait, no change folder, no switch and no send, only the field write and its read-back, as `act`'s
  step 4 does for `implement`.

## Agreed Approach

Alternative C for the count, and the new answer `care` on the conductor side, as in the Design
Summary. The task file fixes everything else (the report line, `until: "merged"`, the policy row and
its count of 5, the conductor's answers).

## Key Decisions

- **Care report source.** `<attempt>` comes from the apply instruction's `Launch key`
  (`<repo>#<issue> attempt <n>`), because the apply instruction has no `Attempt` field; the mark's
  `attempt` holds the same number. The report line is built by `task-run`; the conductor's apply
  instruction is unchanged.
- **Care entry, routing and care turns.** Decided in design.md (Care entry, Failures in the entry
  turn, Routing a turn in a conductor run, A care turn), which is the single source; earlier wording
  of these decisions in this file was dropped. In short: an arming line with the head is written
  in the PR body right before the arming call, then one watch call (`until: "merged"`) and one care report, then
  the line is completed; a failed watch call is retried once and a lost record is repaired by calling it again (idempotent), and a send is never repeated without a lookup; turns are routed
  by the wake, `blocked`, the mark and the entry line; a care turn runs step 9's guard, step 11's
  Monitoring, Push and Ready gate rules, step 9's review of an unreviewed head, then the Review and
  Auto-merge rules, with the PR kept ready.
- **Re-arming a head that failed to arm.** Kept as the schema's Auto-merge rule says (a fresh context
  has tried no head); `task-run` does not add a record of tried heads. The task keeps the rule in the
  schema.
- **Where the care steps live.** `skills/task-run/SKILL.md` must stay at most 85 lines (an existing
  requirement and test), so the care entry, the care turn and the count go to
  `skills/task-run/references/care-github.md`; `SKILL.md` gets a short "Care" hand-off pointing to it
  and the widened rules.
- **Rule "only the report line".** Widened to the two report lines: the plan report and the care
  report.
- **Switch decision as a fence.** Switch steps 2 and 3 get one documented `jq` decision fence, run
  twice in today's order: first with the phase, "Run phase" and `seq` (a later phase or a wrong
  `seq` stops before the head is read; otherwise it prints `read-head`), then, after a successful
  head read, with the head and the remote head too (a head mismatch stops; otherwise `wait` for plan,
  `care` for implement, `report-only` for a later phase). The 404 and transient-failure answers of the
  head read stay between the two runs, as today. The integration tests run it; the prose stays the
  rule.
- **Care write.** A new Switch step "Care": write "Run phase" `care` with `gh project item-edit` and
  read it back with `reread` and the state print of Claim (`run-phase=care`), as Act step 4 does.
  Tested with a stub `gh` on `PATH`.
- **Answer order.** `care` goes right after `act` (4b), before `not-idle`. The `report-only` reason
  "not handled in M1" stays for a matching report of a later phase than implement.
- **Policy row wording.** The exact row is in design.md › The policy row (single source); it goes
  after the other conductor rows, before "No row fits"; every earlier row stays unchanged, in the
  template and in this repository's copy alike.
- **Risks accepted (not changed here).** A fix pushed before the conductor's wake reads the head makes
  the care report's head stale, and the task file routes that as a head stop; a branch deleted
  after a fast merge, while the issue is still open, reads as "no remote head". Both are rare
  (the report is answered within one wake, a fix waits for a failed check) and are left for #44's
  recovery and #165's real runs, listed in the pull request.

## Review mode

Mode: per-artifact
Source: criteria
- Scope (2 or fewer capabilities): fails — three capabilities: `task-run-thread`, `conductor-wake`, `superspec-onboarding`
- No breaking spec change: holds — modified requirements only widen behaviour; no REMOVED or RENAMED requirement
- No migration: holds — no data, config or install migration; the board's `care` option already exists
- Small work (8 or fewer checkboxes): unsure — about 8 to 10 tasks expected
- No sensitive area: holds — no security, money or irreversible action; no Ask or Stop row describes the planned work

## Decided without you

- Review mode: per-artifact (criteria: Scope fails).
- Reviewer: opencode/openai/gpt-6.2-sol#medium for planning reviews (owner instruction: "Use opencode/openai/gpt-6.2-sol#medium for review.")
- Fix-attempt count kept in the pull request body (`## Conductor run`, per attempt, as the distinct full fix shas that reached the remote, from the draft PR on), not in `brainstorm.md` or the run mark (task's open choice); the same section's entry line marks care for the attempt.
- In care, step 9's head review runs for every head no `Head review: ` line names, before re-arming; the PR stays ready and no auto-merge is disarmed (schema step 11 has no head review of its own; assumption corrected inside scope).
- The care report is sent also when arming merged the PR at once, and the watch is called once there too (a refusal counts as the call); superseded wording that skipped the watch was dropped.
- Care entry recorded in one PR-body line written before `pr-armed` and completed after the watch and the report; the body write and the watch call are retried once, the send never without a lookup, an unclear send is looked up and anything else unclear is asked of the owner (design.md, Failures in the entry turn).
- In care, every step 9 path that ends with a fast-forward push writes its `Head review:` line right after the push, so a checks wake repeats no work; a push that merged a remote change writes none and the merged head is reviewed afresh; arming still waits for the ready gate.
- Care turns reread `finalize` in `openspec/schemas/superspec/schema.yaml`, since the change is archived.
- A PR wake while `handoff` is `waiting` changes nothing; `pr-armed` is restored only after the answer handshake.
- The care steps live in `skills/task-run/references/care-github.md`, so `SKILL.md` stays within its 85-line cap.
- Proposal review round 3, finding "no record of heads that failed to arm" (high): rejected; the schema's Auto-merge rule decides retries and the task keeps it there.
- New conductor answer `care` after `act`, not an overloaded `act`.
- Switch steps 2–3 get a documented `jq` decision fence so fixtures can prove the stops.
- After an owner's answer in care, `pr-armed` is recorded again (no new `handoff` value).
- `superspec-onboarding`'s conductor-row count changes from five to six with the new row (assumption contradicted by the code, obvious fix inside scope).
- Reviewer: opencode/openai/gpt-6.2-sol#medium for proposal review — 5 rounds and a check round.
- Proposal review stop list (round 5, the cap):
  - (H) Same-turn send retry could duplicate a report — fixed by you: brainstorm.md, proposal.md, design.md, specs/task-run-thread/spec.md (activity check before a resend). Owner's call (2026-12-06): kept (option A).
  - (H) Entry line meant care before the watch existed; failed steps had no waker — fixed by you: same files (two-part entry line; a step failing after one retry asks the owner). Owner's call (2026-12-06): kept (option A).
  - (H) Immediate-merge shortcut narrowed the criterion — fixed by you: same files (report sent on an immediate merge; watch skipped only for a PR no longer open, listed; superseded since: the watch is called there too, a refusal counting as the call). Owner's call (2026-12-06): kept (option A).
  - (H) Cleared-stop path re-entry in care — fixed by you: same files (every step 9 path that ends with a push writes its `Head review:` line right after the push). Owner's call (2026-12-06): kept (option A).
  - (H) `openspec instructions finalize` after archive — fixed by you: same files (reread finalize in the schema file). Owner's call (2026-12-06): kept (option A).
  - Low fixed after the cap, as context: the wake report lists `care`.
  - Reviewer in use: opencode/openai/gpt-6.2-sol#medium.
  - Check round, critical and high findings (owner's call, 2026-12-06: option A, resolve them in the design, specs and tasks; each resolution below):
    1. (H) The activity check lacks `runLimit`/pagination and treats absence as proof an ambiguous send did not land.
    2. (H) The board can show `care` without a watch when the watch call fails or the tool is missing.
    3. (H) Immediate merge: the push check resolves the branch after GitHub may have deleted it; skipping the watch narrows the criterion.
    4. (H) A care report can defeat half-done-switch recovery: with "Run phase" still plan, the half-done check looks for the care head in the apply message (which names the plan head) and stops the report as a later phase.
    5. (H) Waiting requirements conflict: an Ask in care must leave `waiting`, and the existing "Wait by ending the turn: pull request" requirement still demands `until: "checks"`, which care forbids.
    6. (H) A PR wake has no skill-loading trigger: `task-run`'s description names only the start and apply instructions.
  - Check round low: the ask handshake after archive should name the archived `brainstorm.md`.
- Proposal review record: open after check (send verification; care without a watch; immediate merge; half-done switch; waiting rules; PR wake trigger) in proposal, cleared by the owner on 2026-12-06 with option A; the findings are resolved in design.md and the specs (see "Check-round resolutions").
- Proposal review: 5 rounds, owner cleared
- Design review round 1, finding "a fix before the conductor's wake stops the care report" (high): rejected; the task routes a head mismatch to a stop as today, and changing it is a Phase report logic change; listed as a risk for #44.
- Check-round resolutions (owner's option A): (1) the activity check pages with `runLimit` 50 back to the entry line's time; an unclear send is asked of the owner, never repeated blind (as revised in design review round 1); (2) the watch is called before the report, so `care` on the board implies a watch, and a failed watch asks the owner (`blocked`); (3) the report's head is the entry line's (the head the ready gate held for), never looked up after the merge, and the watch is always called once, a refusal for a merged PR counting as done; (4) Switch's half-done check matches an implement report's apply message by `Launch key:` and `Phase: implement` (design review round 1), then judges the report again in the same wake; (5) the Waiting rule gains the care exception, and an Ask in care ends with `waiting`; (6) `task-run`'s description gains the PR-wake trigger. Low: `ask-owner-github.md` names the archived `brainstorm.md`.
- Reviewer: opencode/openai/gpt-6.2-sol#medium for design review — 5 rounds and a check round.
- Design review stop list (round 5, the cap):
  - (H) Recovery could not tell this attempt reached arming — fixed by you: design.md, specs/task-run-thread/spec.md (no entry line resumes the implement phase; `autoMergeRequest` alone never counts). Owner's call (2026-12-06): kept; "Make 5 more rounds".
  - (H) A partial owner answer could complete the entry without a watch — fixed by you: same files (completion needs both; a declined call ends the run's care). Owner's call (2026-12-06): kept; "Make 5 more rounds".
  - (H) A sixth fix could land in one push — fixed by you: same files (bound checked on the count the push would reach). Owner's call (2026-12-06): kept; "Make 5 more rounds".
  - Low fixed after the cap, as context: `pr-armed` restored after an answer; same-wake continuation only for implement reports.
  - Reviewer in use: opencode/openai/gpt-6.2-sol#medium.
  - Check round, critical and high findings (owner's call, 2026-12-06: "Make 5 more rounds" — fixed by you, then a second design review of up to 5 rounds):
    1. (H) If arming succeeds but both entry-line writes fail, the resumed finalize skips arming (`autoMergeRequest` set) and no route finishes the entry; a resume after ready but before arming may arm a changed head, so the newest `Head review:` sha is not a reliable report head.
    2. (H) An owner allowing the report but declining the watch still puts the board in `care` without a watch.
    3. (H) A close wake while `waiting` leaves later turns free to resume entry or monitoring on a closed PR.
    4. (H) Restoring `pr-armed` after an answer overwrites a new `waiting` when the same turn asks again.
- Design review record: open after check (arming proof; partial answer; closed PR on later turns; pr-armed vs new Ask) in design, cleared by the owner on 2026-12-06 ("Make 5 more rounds"). Resolutions: an `arming <sha>` line written right before `gh pr merge --auto` proves this attempt's arming and its head; an entry question offers only "make the missing calls, watch first" or "end care", so no report goes without a watch; every turn reads the PR state first and a merged or closed PR ends the run's work on any later turn; a new Ask in a turn wins over restoring `pr-armed`.
- Design review (first): 5 rounds, owner cleared
- Design review (second) stop list (round 5, the cap):
  - (H) Arming rewrite guard omitted the `; handed off; watched.` state — fixed by you: design.md, specs/task-run-thread/spec.md (commit b6418f37: the line is rewritten only while absent or bare; four exact forms; a scenario keeps `; handed off; watched.`). Owner's call (2026-12-06): kept; "B and use Fable for review".
  - (H) A retry question after a failed end write could lose an intervening conductor stop — fixed by you: design.md, specs/task-run-thread/spec.md (commit b6418f37: the retry is asked in the thread only, no issue comment, no label change). Owner's call (2026-12-06): kept; "B and use Fable for review".
  - Low fixed after the cap, as context: a test for a failed `care` read-back followed by a stop on the same item; the brainstorm's skipped-watch wording marked superseded.
  - Reviewer in use: opencode/openai/gpt-6.2-sol#medium.
  - Check round, critical and high findings (owner's call, 2026-12-06: "B and use Fable for review" — fixed by you, then a third design review of up to 5 rounds on Fable):
    1. (H) The thread-only retry replaces the mark's `question` without keeping a `(not posted to the issue) ` prefix, so an older question can authorize removing `blocked`; it also cannot tell its own label from a conductor stop whose label write succeeded but whose comment failed.
    2. (H) A failed PR lookup consumes the wake without a retry or a question, so a failed required check can stay unattended while the board shows `care`.
    3. (H) The same-wake stop guard covers an uncertain `care` write but not an uncertain `finish-switch` write: a later stop can record `Resume in phase: plan` while the board is in `implement`.
  - Check round low (listed, not awaiting the owner): the terminal-PR route leaves the mark as it is after the answer handshake, while the hand-off rule restores `pr-armed` after it; which wins is unstated.
- Design review (second) record: open after check (retry question loses the not-posted prefix; failed PR lookup drops a wake; uncertain finish-switch read-back) in design, cleared by the owner on 2026-12-06 ("B and use Fable for review"). Resolutions: a failed end write is told to the owner in the thread with no new question, the mark and labels untouched, so the one answer handshake decides on `blocked` as for the first question; a failed PR lookup is retried once and then asks the owner; a failed or unread "Run phase" write of a wake (`finish-switch` or `care`) gives the item no continuation and no later stop in that wake. Low: route 1 leaves the mark as the answer handshake leaves it, without restoring `pr-armed`.
- Design review (second): 5 rounds, owner cleared
- Reviewer: Fable (claude-fable-5-2) for the remaining planning reviews, from the third design review on (owner instruction in the thread, 2026-12-06: "B and use Fable for review"); it replaces opencode/openai/gpt-6.2-sol#medium for those reviews.
- Design review (third), on Fable: round 1 (3 high: routing held answers and instructions behind `blocked`; PR lookup on a reused branch; a required `head-review` check deadlocking care), round 2 (1 high: the `phase-unknown` skip not reaching foreign-sender stops), round 3 (1 high: the end-of-care write ordered after the handshake), all fixed by you; round 4 had no critical or high finding. Round 4 lows fixed: host notices of waited work are not owner messages; a failed label read is retried once; the arming sha read with `gh pr view --json headRefOid` and care brainstorm entries ride with the next fix push from the arming line on; the stale "end care" parenthetical dropped; ending before the report listed for #44; the newest ledger line is reused; the failed-write report's answer named; the route-3 go-on told apart by the thread's last note; `ask-owner-github.md` in the proposal's Impact; the `Phase:` line of "Apply instruction: leading command" updated in the main spec at implementation. Left: `openspec validate --strict` length warnings on long requirements (plain validation passes).
- Design review (third): 4 rounds, clean
- Specs review, on Fable: round 1 (2 high: the message classes missed the host notice of the thread's own waited work; no MODIFIED "Apply instruction: leading command" for the `Phase:` line), fixed by you; round 2 had no critical or high finding. Round 2 lows fixed: `phase-unknown` names the two writes and wins over `earlier-attempt`; the decision fence and the other tested fences named; both answers listed for a `finish-switch` then `care` report; scenarios moved under the requirements they test; another thread's message changes nothing unless it is an instruction; a re-sent apply instruction follows the line's route; the stop hook's hold after route 1; `handoff` exceptions after an answer; the arming sha from `headRefOid`; the count per root cause on the newest line, with a go-on scenario; a head-review stop scenario in care; the answer turn's call order. Left: `openspec validate --strict` length warnings.
- Specs review: 2 rounds, clean
- Tasks review, on Fable: round 1 (1 high: no task for Stop's "Resume in phase" after a same-wake `finish-switch`), fixed by you; round 2 had no critical or high finding. Round 2 lows fixed: the Stop case runs Stop's `printf` fence; `fenceStartingWith` copied and the `attempt-print` strings avoided; the `reread()` GraphQL shape; the later-phase input; Switch table row 1; where `phase-unknown.txt` is appended and a missing file; the single-file test command; Hand-offs › Apply's ending replaced; where questions record the PR number, and Answer step 6's pointer to Routing.
- Tasks review: 2 rounds, clean
- Plan review, on Fable: round 1 (4 high: `report-only` in the fence's first run; tokens instead of the Stop reasons; the `phase-unknown.txt` append limited to implement reports; the Stop test reaching the real `gh`), round 2 (1 high: `phase-unknown.txt` never reset between wakes), both fixed by you; round 3 had no critical or high finding. Round 3 lows fixed: the `runFence` name and return type; the duplicate bullet; `$` in the escape list and the Care, phase-unknown and items-in-a-run fence starts; Claim's state print used in the Care test; the unindented decision fence; `ghCalls` empty for a listed item; the `runFence` cleanup and the Care test's fills.
- Plan review: 3 rounds, clean
- Reviewer: Opus for apply reviews, head review (owner instruction in the thread, 2026-12-06: "Use Opus for review in the session"); it replaces opencode/openai/gpt-6.2-sol#medium, which failed the whole-branch review round and its retry (exit 1: Error: ChatGPT usage limit reached).
