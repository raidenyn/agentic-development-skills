## Why

In a conductor run the task thread stops caring for its pull request once auto-merge is armed: a
failed check, a conflict or a review comment after that waits for the owner, and the board cannot
tell a thread waiting on its PR from a stuck one. Milestone M3 (PR care and recovery) needs the thread
to fix those itself until merge, within a bound, and needs the run record `care` that recovery (#44)
relies on. Task #43 is its first part.

## What Changes

**`task-run` after arming**
- From: the thread records `pr-armed` and ends its turn; it does nothing more with the pull request.
- To: in a conductor run, whether auto-merge was armed or the flow reported it cannot be, the thread,
  having written an arming line with the head in the PR body right before arming, records `pr-armed`, calls
  `watch_pull_request` with `until: "merged"` once, sends one care report
  (`phase-done <repo>#<issue> attempt=<n> phase=implement seq=2 head=<sha>` with the wake sentence,
  queue mode, fresh context), completes the line and ends the turn. A step whose outcome is unclear is
  looked up or asked of the owner, never repeated blind; an entry question can end care only
  before any send, and the bounded-fixing Ask's "take over" ends it at any time. On each later PR wake it follows the
  schema's finalize step 11 and its rules and does not call the watch again, except to repair a
  watch whose record was lost (the call with `until: "merged"` is idempotent); a head that no
  `Head review:` line names gets step 9's head review before auto-merge is re-armed for it, with the
  PR kept ready. A PR wake while the thread waits for the owner, or while a conductor stop holds the
  issue, changes nothing. A merge or close wake ends the run's work. `task-run`'s description gains a
  trigger for a PR wake in a conductor run. A turn that ends in care leaves `handoff` `pr-armed`,
  unless it asks the owner.
- Reason: PR care until merge (RFC PR flow; ADR "the thread holds the watch").
- Impact: non-breaking; hand-started sessions are unchanged.

**Bounded fixing**
- From: no bound on fix attempts in a conductor run.
- To: a decision-policy row, in the `superspec-setup` template and in `openspec/decision-policy.md`:
  in a conductor run, a required check that still fails after 5 fix attempts for the same root
  cause, counted across pushes for the run, is an Ask. The thread keeps the count in the pull
  request body under `## Conductor run`, per attempt, from the draft pull request on, as the
  distinct fix shas that reached the remote.
- Reason: unattended spend (RFC Drawbacks and risks).
- Impact: additive row; every earlier row unchanged.

**Conductor Advance**
- From: a matching implement report is answered `report-only`, "not handled in M1".
- To: a report `phase=implement seq=2` from the "Run thread" for the current "Attempt", on an item in
  "Run phase" `implement`, whose `head` is the remote head of the claimed branch, gets the answer
  `care`: "Run phase" is written `care` and read back; nothing is switched or sent. While "Run
  phase" is `implement`, a wrong `seq`, a wrong head, a later phase and a foreign sender stop as
  today. A care report that arrives while "Run phase" still reads `plan` because an earlier
  wake's write failed after the apply instruction finds that instruction by its launch key and its `Phase: implement` line, finishes
  the switch, and is then judged as above. Once it is `care`, an implement report from the "Run thread" for the current "Attempt" is
  `handled` before `seq` or head are read, as the existing Judge already ranks it. Plan reports are
  unchanged.
- Reason: the board shows the run as `care`; #44 reads it as "the thread waits on its open PR".
- Impact: additive handling of the Phase report; writes the existing Run record option `care`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `task-run-thread`: the care report and the watch after arming, PR wakes handled by the schema's
  step 11, the hand-off kept at `pr-armed` in care, the count of fix attempts, the conductor message
  rule widened to the two report lines, and the skill's reference files (care steps in
  `references/care-github.md`, and the archived `brainstorm.md` for questions asked in care), and
  the Waiting rule's care exception.
- `conductor-wake`: the answer `care` for a matching implement report and in the wake report, its place in the answer order,
  the pre-check answer `phase-unknown` for an item whose "Run phase" write failed earlier in the wake,
  and the `report-only` fallback for a matching report narrowed to phases after implement (malformed,
  unreadable, non-task and incomplete-claim reports keep their routes).
- `superspec-onboarding`: the template's conductor-run rows include the bounded-fixing row (six rows).

## Impact

- `skills/task-run/references/ask-owner-github.md` (step 6: the archived `brainstorm.md`).
- `skills/task-run/SKILL.md` (Rules, Hand-offs; kept within its 85-line cap and "say only when to
  hand off") and a new `skills/task-run/references/care-github.md` with the care steps.
- `skills/project-conductor/SKILL.md` (Advance) and `skills/project-conductor/references/run-github.md`
  (Judge routes table, Switch, a new Care step, the Wake report's answers listing `care`).
- `skills/superspec-setup/references/decision-policy.md` and `openspec/decision-policy.md`.
- Tests: `tests/integrations/project-conductor/judge.test.mts`, a new Switch/Care fixture test in
  `tests/integrations/project-conductor/`, and `tests/integrations/superspec-setup/reminder.test.mts`.
- Evidence: the `task-run-thread` scenarios (one care report and one watch, after arming and when
  auto-merge cannot be armed; hand-started sessions unchanged) and the instruction text reviewed in the PR; `pnpm run check`,
  `node scripts/skills.mts validate` and `claude plugin validate .`. Real-run evidence (a fix after
  arming, the board showing `care`) belongs to #165.
- Contracts: Phase report (provisional) handled additively; Run record (provisional) writes `care`;
  Decision policy (provisional) gains one row; Settings (frozen) untouched. No new dependency, no new
  run-mark `handoff` value, no shipped-tool change.
