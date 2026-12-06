## 1. Conductor: tests first

- [ ] 1.1 In `tests/integrations/project-conductor/judge.test.mts`, add cases with "Run phase" and the report's phase and `seq` as parameters: an implement report from the "Run thread" for the current "Attempt" on `implement` → `check`; on `care` → `handled`; a wrong `seq` on `implement` still → `check` (design §6 `handled`, §7). Run `pnpm run test:integration` and confirm they pass against the unchanged Judge (they pin today's ranks).
- [ ] 1.2 Add `tests/integrations/project-conductor/switch-care.test.mts`, written to fail until group 2 lands. It extracts the documented fences from `skills/project-conductor/references/run-github.md` the way the existing tests extract theirs and checks:
  - the half-done fence with its `<phase>` argument: an implement report finds an apply message with another `Head:` (→ `true`); the start message alone does not match (→ `false`); a plan report still needs its own `Head:` (→ `false` with another head);
  - the decision fence, first run: a wrong `seq` → `stop` with no head given; phase `care` on `implement` → `stop`; a match → `read-head`. Second run: a moved head → `stop`; a match → `care`. A plan report's match → `wait`;
  - the Care write fence with a stub `gh` on `PATH` that records its arguments and returns an item with `runPhase` `care` for `reread`: the `item-edit` arguments and the `run-phase=care` read-back;
  - the `phase-unknown.txt` check: a listed item's later `stop foreign-sender` report → `phase-unknown`, and no stop comment is written; an item not listed → `answer`.
  (specs: conductor-wake "Switch decision fence", "Care on a matching implement report", "Half-done switch found for an implement report", "Answer order").

## 2. Conductor: run-github.md and SKILL.md

- [ ] 2.1 `skills/project-conductor/references/run-github.md` › Switch step 1: the half-done fence gains `<phase>`. For an implement report it matches the apply message by its `Launch key:` and `Phase: implement` lines, with any `Head:`; a plan report keeps `Launch key:` and `Head:`. On `finish-switch` for an implement report, the same report is judged again in the same wake against "Run phase" implement (design §6, Half-done switch).
- [ ] 2.2 `run-github.md` › Switch steps 2–3: write the documented `jq` decision fence (run twice: phase and `seq` → `read-head` or a stop; after the head read → a head stop, `wait`, `care`, or `report-only not handled in M1`), and route the Switch table to it, with `care` after `act` and before `not-idle`; `report-only` names "a matching report for a phase after implement" (design §6 Switch).
- [ ] 2.3 `run-github.md`: add the Care step (write "Run phase" `care` with `item-edit`, read it back with its fence; a failed write or read-back is reported like a failed Act step with the answer `care`, and the report is judged again next wake). Add the `phase-unknown.txt` check, run by Advance's one-at-a-time rule before every answer of an item whose `finish-switch` or `care` write failed in the wake, answering `phase-unknown` before `earlier-attempt`. Act step 4's write stays out (design §6).
- [ ] 2.4 `run-github.md` › Instructions: the apply instruction's `Launch key:`, `Phase:` and `Head:` lines keep the exact form Switch looks up; name `Phase:` there (spec "Apply instruction: leading command").
- [ ] 2.5 `skills/project-conductor/SKILL.md` › Advance (answer order with `care` and the `phase-unknown` pre-check) and › Wake report (Report answers gain `care` with the thread id and `phase-unknown` with the failed answer; both answers listed for `finish-switch` then `care`). Run `pnpm run test:integration`; 1.2 now passes.

## 3. Decision policy row

- [ ] 3.1 Update `tests/integrations/superspec-setup/reminder.test.mts` first: 17 decision rows (16 today), six conductor rows, the new row's phrase, and the template's table rows equal to those of `openspec/decision-policy.md`. Confirm it fails.
- [ ] 3.2 Add the row `| In a conductor run: a required check still fails after 5 fix attempts for the same root cause, counted across pushes for the run | Ask in the task's T3 thread as \`task-run\` says; \`task-run\` keeps the count |` to `skills/superspec-setup/references/decision-policy.md` and `openspec/decision-policy.md`, after the existing conductor rows, every earlier row unchanged (design §5). The test of 3.1 passes.

## 4. task-run

- [ ] 4.1 Write `skills/task-run/references/care-github.md`. Keep it a pointer document that restates no schema rule (spec "Care turn"). Its sections:
  - **Care entry:** the four line forms and the ended form; the PR lookup (open first, a merged or closed PR only with this attempt's line, `body` in `--json`); the arming sha from `headRefOid`; the hand-off, the watch with `until: "merged"`, the report and the completion.
  - **Failures in the entry turn:** retries; the send lookup with its `t3_thread_read` arguments and the thread's own id; when "end care" may be offered; writing the end before the handshake.
  - **Routing:** message classes; the `launchKey` title check; step 0; routes 1–4; the route-3 note; the hand-off at the end of a turn.
  - **A care turn:** items 1–4, the `head-review` check exception, the no-op wake, rereading `finalize` in `openspec/schemas/superspec/schema.yaml`.
  - **Fix attempts:** the ledger line form, what is listed, the count, the bound before a fix and before a push, the go-on and take-over answers.
  (design §2–§4; specs task-run-thread ADDED requirements).
- [ ] 4.2 `skills/task-run/SKILL.md`. Run `pnpm run test:integration` for `tests/integrations/hooked-rules/delivery.test.mts`: at most 85 lines, Waiting phrases kept.
  - The description gains the trigger "a pull request wake or an owner's answer in a task thread whose worktree has the conductor run mark", still starting with "Use when" and under 1024 characters.
  - Rules › "Only the report line…": widen it to the two report lines.
  - Rules › Waiting: add the care exception (no `until: "checks"` watch in care).
  - Hand-offs › Apply: point to `care-github.md` for the fix count before every push of a fix from the draft PR on, and for the arming line before finalize's arming call.
  - A short Hand-offs › Care paragraph: the entry after `pr-armed`; `pr-armed` restored after an answer on an open PR; route 1 and ending care.
- [ ] 4.3 `skills/task-run/references/ask-owner-github.md` step 6: write to "the change's `brainstorm.md`, the archived one once archived". From the arming line on, that entry is committed locally and pushed only with the next fix. A question asked in the entry or in care records the PR number (spec "Questions in care recorded in the archived brainstorm").
- [ ] 4.4 Read the three changed task-run files against every ADDED and MODIFIED scenario of `specs/task-run-thread/spec.md`, and note any scenario the text does not cover. Include "Hand-started sessions do not report care": without a mark, nothing changes.

## 5. Checks

- [ ] 5.1 Run `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check`; fix what fails without changing existing tests to pass.
- [ ] 5.2 Note for the PR body: each acceptance criterion with its evidence; the risks listed for #44 (stale head after a same-turn fix push, `care` after take-over, ended before the report, the old thread's watch after a restart); real-run evidence left to #165.

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
