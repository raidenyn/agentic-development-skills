## 1. Conductor: tests first

- [x] 1.1 In `tests/integrations/project-conductor/judge.test.mts`, add cases with "Run phase" and the report's phase and `seq` as parameters: an implement report from the "Run thread" for the current "Attempt" on `implement` → `check`; on `care` → `handled`; a wrong `seq` on `implement` still → `check` (design §6 `handled`, §7). Run `pnpm run test:integration` and confirm they pass against the unchanged Judge (they pin today's ranks).
- [x] 1.2 Add `tests/integrations/project-conductor/switch-care.test.mts` with the fence cases below. It is written to fail until group 2 lands, and it extracts the documented fences from `skills/project-conductor/references/run-github.md` with a copy of `fenceStartingWith` from `judge.test.mts` (a private function there), as that test does. New fences of group 2 must not repeat the strings `attempt-print.test.mts` requires once each (`"assignees=`, `"launch-key=`, `end)"' <work>/board.json`), since existing tests are not changed.
  - **Half-done fence with `<phase>`:**
    - an implement report finds an apply message with another `Head:` (→ `true`);
    - the start message alone does not match (→ `false`);
    - a plan report still needs its own `Head:` (→ `false` with another head);
    - Act step 3's read-back, passing the plan phase, still matches on `Head:`.
  - **Decision fence, first run:**
    - a wrong `seq` → `stop` with no head given;
    - phase `care` on `implement` → `stop`;
    - a match → `read-head`.
  - **Decision fence, second run:**
    - a moved head → `stop`;
    - a match → `care`;
    - a matching report for a phase after implement (for example `closeout`, `seq` 3, on "Run phase" `closeout`) → `report-only not handled in M1`;
    - a plan report's match → `wait`, and its head mismatch → `stop`.
  - **Care write fence:**
    - a stub `gh` on `PATH` records its arguments and answers `reread()` in its raw GraphQL shape, `data.repository.issue.projectItems{totalCount,nodes[{project{id},…}]}`, with the `<project id>` placeholder filled and "Run phase" `care`;
    - the test supplies the blocks the fence uses (`reread()` with `<work>/reread.graphql` and `fragments.graphql`, Claim's state print) and a `<work>/fields.json` fixture with the `care` option;
    - it checks the `item-edit` arguments and the `run-phase=care` read-back.
  - **`phase-unknown.txt` check:**
    - a listed item's later `stop foreign-sender` report → `phase-unknown`, and no stop comment is written;
    - an item not listed → `answer`.
  - **Stop's phase:** run Stop's `printf` fence with `<Run phase>` filled as 2.2 defines it (the phase read back after a same-wake `finish-switch`) and check the comment's "Resume in phase: implement" line.

  It tests the conductor-wake requirements "Switch decision fence", "Care on a matching implement report", "Half-done switch found for an implement report" and "Answer order".

## 2. Conductor: run-github.md and SKILL.md

- [x] 2.1 `skills/project-conductor/references/run-github.md` › Switch step 1: the half-done fence gains `<phase>`. For an implement report it matches the apply message by its `Launch key:` and `Phase: implement` lines, with any `Head:`; a plan report keeps `Launch key:` and `Head:`, and Act step 3's read-back passes the plan phase. The Switch table's row 1 ("holds the apply message for this launch key and the report's `head`") gets the same split. A failed `finish-switch` write or read-back appends the item's id to `<work>/phase-unknown.txt` (2.4). On `finish-switch` for an implement report, the same report is judged again in the same wake against "Run phase" implement (design §6, Half-done switch).
- [x] 2.2 `run-github.md` › Stop: `<Run phase>` becomes the "Run phase" last read back for the item in this wake, falling back to the board read's value only when none was read back. So a stop after a same-wake `finish-switch` records "Resume in phase: implement" (spec "Half-done switch found for an implement report").
- [x] 2.3 `run-github.md` › Switch steps 2–3: write the documented `jq` decision fence. Its first run checks phase and `seq` → `read-head` or a stop. Its second run, after the head read, gives a head stop, `wait`, `care`, or `report-only not handled in M1`. Route the Switch table to it with `care` after `act` and before `not-idle`, renumber the intro's answer list ("answers 2, 3 and 7"), and make `report-only` name "a matching report for a phase after implement" (design §6 Switch).
- [x] 2.4 `run-github.md`: add the Care step and the `phase-unknown.txt` check (design §6).
  - **Care step:** write "Run phase" `care` with `item-edit` and read it back with its fence. A failed write or read-back is reported like a failed Act step with the answer `care`, and the report is judged again next wake.
  - **`phase-unknown.txt` check:** the item id is appended at a failed Care write or read-back and at a failed `finish-switch` write or read-back (2.1); a missing file means no item is listed. Advance's one-at-a-time rule runs it before every answer of an item whose `finish-switch` or `care` write failed in the wake. It answers `phase-unknown`, before `earlier-attempt`.
  - Act step 4's write stays out.
- [x] 2.5 `run-github.md` › Instructions: the apply instruction's `Launch key:`, `Phase:` and `Head:` lines keep the exact form Switch looks up; name `Phase:` there (spec "Apply instruction: leading command").
- [x] 2.6 `skills/project-conductor/SKILL.md`:
  - **Advance:** the answer order with `care` and the `phase-unknown` pre-check; item 7's `report-only` wording "a phase after implement".
  - **Wake report:** Report answers gain `care` with the thread id and `phase-unknown` with the failed answer; a report that gets `finish-switch` and then `care` lists both answers.

  Then run `pnpm run test:integration` (the whole suite; one file runs with `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test <file>`): 1.2 now passes.

## 3. Decision policy row

- [x] 3.1 Update `tests/integrations/superspec-setup/reminder.test.mts` first: 17 decision rows (16 today), six conductor rows, the new row's phrase, and the template's table rows equal to those of `openspec/decision-policy.md`. Confirm it fails.
- [x] 3.2 Copy the bounded-fixing row exactly as design §5 gives it into `skills/superspec-setup/references/decision-policy.md` and `openspec/decision-policy.md`, after the existing conductor rows. Keep every earlier row unchanged. Then run the test of 3.1; it passes.

## 4. task-run

- [x] 4.1 Create `skills/task-run/references/care-github.md` with its title and the section **Care entry**:
  - the four line forms and the ended form;
  - the PR lookup: open first, a merged or closed PR only with this attempt's line, `body` in `--json`;
  - the arming sha from `headRefOid`, written right before finalize's arming call;
  - the hand-off, the watch with `until: "merged"`, the report and the completion.

  Keep the file a pointer document that restates no schema rule (design §2; spec "Care entry after arming", "Care report line").
- [x] 4.2 `care-github.md` › **Failures in the entry turn:**
  - retries;
  - the send lookup, with its `t3_thread_read` arguments and the thread's own id;
  - when "end care" may be offered;
  - writing the end before the handshake;
  - every entry question records the PR number and what the turn did and saw, including whether a send call was made;
  - the answer turn makes exactly the calls allowed, in order (design §2; spec "Care calls made once by the thread").
- [x] 4.3 `care-github.md` › **Routing** (design "Routing a turn in a conductor run"; specs "Messages told apart in a conductor run", "Routing a turn in a conductor run", "Turn routed by the entry line", "Hand-offs recorded in the mark"):
  - the message classes, host notices included;
  - the `launchKey` title check;
  - step 0, routes 1–4 and the route-3 note;
  - the hand-off at the end of a turn;
  - a route-1 turn held once by the stop hook says the run's work has ended and ends again;
  - a re-sent apply instruction that finds the line past the arming part follows the line's route.
- [x] 4.4 `care-github.md` › **A care turn:**
  - items 1–4;
  - the `head-review` check exception;
  - the no-op wake;
  - rereading `finalize` in `openspec/schemas/superspec/schema.yaml`;
  - step 9's draft clauses read as "the PR stays ready and auto-merge stays as it is" (design §3; specs "Care turn", "Pull request kept ready in care").
- [x] 4.5 `care-github.md` › **Fix attempts** (design §4; specs "Fix attempts counted in the pull request body", "Bounded fixing in a conductor run"):
  - the ledger line form;
  - what is listed, and that a merge made only for a conflict is not;
  - the count per root cause on the newest line;
  - the bound before a fix and before a push;
  - the "go on" and "take over" answers.
- [x] 4.6 `skills/task-run/SKILL.md`:
  - **Description:** add the trigger "a pull request wake or an owner's answer in a task thread whose worktree has the conductor run mark", still starting with "Use when" and under 1024 characters. Make the same change to the `task-run` entry's description in `.claude-plugin/marketplace.json`, and to its line in `README.md` if that line names the triggers.
  - **Rules › "Only the report line…":** widen it to the two report lines.
  - **Rules › Waiting:** add the care exception (no `until: "checks"` watch in care).
  - **Hand-offs › Apply:** point to `care-github.md` for the fix count before every push of a fix from the draft PR on, and for the arming line before finalize's arming call. Replace its ending "record `pr-armed` and end the turn. No phase report." with the care entry after `pr-armed`. A re-sent apply instruction follows the line's route.
  - **Hand-offs › Care:** a short paragraph covering the entry after `pr-armed`, `pr-armed` restored after an answer on an open PR, route 1, and ending care.

  Then run `tests/integrations/hooked-rules/delivery.test.mts` with the single-file command of 2.6: at most 85 lines, Waiting phrases kept.
- [x] 4.7 `skills/task-run/references/ask-owner-github.md` (spec "Questions in care recorded in the archived brainstorm"):
  - **Ask step 6 and Answer step 5:** write to "the change's `brainstorm.md`, the archived one once archived". From the arming line on, that entry is committed locally and pushed only with the next fix.
  - A question asked in the entry or in care records the PR number in its issue comment and its brainstorm entry, so the answer turn reads it before the PR lookup.
  - **Answer step 6:** for a run in care, go on by `care-github.md` › Routing (route 1 or the entry line decides), not by the mark's phase alone.
- [x] 4.8 Read the changed task-run files against every ADDED and MODIFIED scenario of `specs/task-run-thread/spec.md`, including "Hand-started sessions do not report care" (without a mark, nothing changes). Fix the text where a scenario is not covered, then read again.

## 5. Checks

- [x] 5.1 Run `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check`; fix what fails without changing existing tests to pass.
- [x] 5.2 Note for the PR body:
  - each acceptance criterion with its evidence;
  - the risks listed for #44: the stale head after a same-turn fix push, `care` after take-over, care ended before the report, and the old thread's watch after a restart;
  - real-run evidence left to #165.

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
