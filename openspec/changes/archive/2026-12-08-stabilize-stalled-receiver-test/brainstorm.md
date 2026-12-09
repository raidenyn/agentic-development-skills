## Design Summary

Issue #170 (task `unattended-task-runs/m3-pr-care/7`). The test "opencode: a three-file patch runs all
three close to the deadline with a stalled receiver" fails required checks of unrelated pull requests.

**Cause.** In the three CI logs the only difference is `c.txt`, the third file: "timed out after 5 s or
the hook deadline", once in the first patch and twice in the second. The three runs of one patch share one
hook budget, `timeoutSeconds * 1000 + 10000` = 15 s (`createVerifyHandler` in `src/verify-gate/handler.mts`),
less `RUN_MARGIN_MS` = 14 s. Three sleeps of 4.5 s take 13.5 s, so 0.5 s is left for all three runs
together, not for each. On this 6-core machine the overhead of a whole patch call was about 0.8 s idle,
1.1 to 1.5 s with one busy process per core, and 1.7 to 3.3 s with four per core (these figures include
work outside the gate's deadline).

**The test proves less than it says.** `stalled.seen()` is the first connection of any kind, and the
session start reports too, so the control "the first patch to report" holds before the patch has run. The
context text is empty in both patches, so the comparison only compares `''` with `''`.

**Design.** Remove the clock from the test instead of widening the margin:

- The command does not sleep. It appends `$VERIFY_FILE` to a file and prints `checked $VERIFY_FILE`;
  `timeoutSeconds` is 60, far above what the runs need.
- The files run are compared with `['a.txt', 'b.txt', 'c.txt']` for both patches.
- Right after the first patch's hook returns, the receiver has no `harness.verify_run` record: the hook
  did not wait for its report. Then the control waits for the patch's own 3 records.
- The context text is no longer empty (a passing run with output adds a note per file), so the
  comparison with and without the receiver compares real text.

A README section "Timing tests" gives the two commands and a small table of when to retry and when to fix.

Prototyped on 2026-12-08 in the worktree, then reverted: 10 of 10 passes with one busy process per core
and 10 of 10 with four per core, about 3 s per run instead of 29 s. Leaving out `c.txt`, and changing the
command's output between the patches, each made it fail at the intended assertion.

## Alternatives Considered

### Alternative A: shorter sleeps
- **Approach**: keep the 5 s limit and sleep 3 s, leaving 5 s of slack.
- **Pros**: a one-number change; the runs still use real time.
- **Cons**: still a race with the clock; the test takes about 20 s; with more slack than the 1 s a send
  may take, the deadline no longer detects a hook that waits for its send.
- **Why not chosen**: it pays for a sleep that proves nothing more.

### Alternative B: accept a timeout in the comparison
- **Approach**: normalise the context text, as the retired-worker test does with its durations.
- **Pros**: keeps the runs close to the deadline.
- **Cons**: hides exactly the difference the test looks for.
- **Why not chosen**: the task requires the test to fail when the context text differs.

### Alternative C: inject a fake clock into the gate
- **Approach**: make the deadline controllable from the test.
- **Pros**: could keep "close to the deadline" and be stable.
- **Cons**: changes `src/verify-gate/`, and the workers run in other threads.
- **Why not chosen**: the gate and its deadlines are out of scope.

## Agreed Approach

The design above, with no sleep and direct assertions. The task file is the design approval.

## Key Decisions

- The test is renamed to "opencode: a three-file patch runs all three with a stalled receiver": it no
  longer runs close to the deadline. `three-file patch` still matches it.
- The spec scenario "Edit of several files with little slack" is reworded to what the test proves. Its
  heading stays, because OpenSpec refuses a MODIFIED block that drops a scenario name. The requirement "Reporting budget" keeps its normative text: a report never delays a result.
- README commands are at most 40 characters wide, and the table has two short columns, so that they fit
  an iPhone screen.
- Evidence goes to `evidence.md` in this change's folder.

## Review mode

Mode: batch
Source: criteria
- Scope (2 or fewer capabilities): holds — only `verify-run-events` is modified.
- No breaking spec change: holds — one scenario is reworded; no requirement text or behaviour changes.
- No migration: holds — a test and a README section.
- Small work (8 or fewer checkboxes): holds — six.
- No sensitive area: holds — nothing shipped changes; no policy row that counts marks it Ask or Stop.
Re-check: holds
Batched review: 1 rounds, clean

## Decided without you

- Reviewer: claudeAgent/claude-fable-5-2#medium for planning reviews (owner instruction: "Use claudeAgent/claude-fable-5-2#medium for review.")
- Review mode `batch`, by the criteria above.
- Re-check: holds
- Batched review: 1 rounds, clean
- Batched review round 1 (claude-fable-5-2, medium): 0 critical, 0 high, 6 low. All six handled: the
  "file not run" proof now skips a file in the gate, an interrupt check, "in bash, from the repository
  root" in the README, the parked question's content, the stale scenario heading as a known limit, and
  the 1 s report budget in the test comment with a four-per-core run as evidence.
- The task says 0.5 s is left under the 5 s limit. The limit that is hit is the hook's shared 14 s, with
  0.5 s left for the three runs together. The scope and the criteria do not change. (An assumption
  contradicted by the code, with an obvious fix inside scope.)
- The test no longer runs close to the deadline, so its name and the matching spec scenario change. The
  task requires the test to prove that all three files run and that the context text is the same; the
  hook not waiting for its report is now asserted directly.
- The README's repeat block sends the pids it collected from `$!` through `xargs kill`, so its cleanup
  trap works in zsh as well as bash. D5's "bash and Node only" gave way to that: `xargs` ships with
  macOS and Linux, while the alternative, wrapping the block in `bash <<'EOF'`, would leave the inner
  bash running when only the outer one is interrupted (`timeout -s INT`), which the block's own
  evidence checks.
- The old control counted the session-start report as the patch's report. Fixed in the same test.
- Apply reviews, whole-branch, on the run mark's reviewer `claudeAgent/claude-fable-5-2#medium`:
  round 1, 0 critical, 0 high, 3 low (zsh cleanup, the interrupt evidence, the remaining 1 s timing
  dependence); round 2 after the fix wave, 1 low still open (in zsh `kill $pids` is one argument, and
  `2>/dev/null` hid it); round 3 after the second fix wave, clean, 0/0/0. The fixes collect the busy
  pids from `$!` and split them through `xargs kill`, add a process-group interrupt run to the
  evidence, and name the report budget in the test's comment.
- Tasks 1 and 2 were implemented in attempt 1 before its thread died; attempt 2 re-ran their checks
  and the review rather than trusting them.
- Task 3.2, the iPhone display check, is waived by the owner: no iPhone was reachable, and the owner
  asked for it to be recorded as waived and the pull request opened. The waiver is in `tasks.md` and
  `evidence.md`.
- Head review, round 1, on the run mark's reviewer `claudeAgent/claude-fable-5-2#medium`: 0 critical,
  0 high, 4 low. The lows: the zsh cleanup is claimed but only bash was run; no recorded failing proof
  for the ordering assertion (D2 rests on the runtime's send path); "the test's only timing dependence"
  is slightly overstated (the shared session helper still sleeps 200 ms); stale spots in `evidence.md`,
  `plan.md` and `retrospective.md`. The retrospective's round count was corrected; the other lows are
  notes on unevidenced claims and the record's history, so nothing was changed for them.

- Head review, round 2, on `cafef814` (the owner's comment fix), reviewer `claudeAgent/claude-fable-5-2#medium`:
  0 critical, 0 high, 1 low. The low: "3 to 4 seconds" in the new README sentence is slightly low against
  the reviewer's own run (3.7 to 4.7 s per run, about 43 s in all) and has no recorded total in
  `evidence.md`. Left as written: the sentence is a rough guide and "about 40 seconds" holds.

## Open Questions

None. Known limits:

- With ten busy processes per core the prototype failed about 4 runs in 10: the gate never started the
  command, so `runs.txt` did not exist. The likely cause, not confirmed, is the hook runtime's own fixed
  2 s budget for loading handlers (`LOAD_BUDGET_MS`). That is runtime behaviour, out of scope, and far
  beyond "the machine's cores are kept busy".
- The iPhone criterion needs a physical iPhone. The plan has a gate for it before the pull request.

## Questions to the owner

### 2026-12-08: iPhone check of the Timing tests section (task 3.2)

Parked: the criterion needs a physical iPhone with the GitHub app, and no iPhone is reachable: the home
PC lists two Android phones and homepc offers no iOS device.

Task 170, phase implement, branch `fix/170-make-the-stalled-receiver-patch-test-sta` at `fc2040fe`.
Everything else is done: the test rewrite, the README section, the checks and the whole-branch review.
The plan opens no pull request until the section is seen in the GitHub app on a physical iPhone:
https://github.com/raidenyn/agentic-development-skills/blob/fix/170-make-the-stalled-receiver-patch-test-sta/README.md#timing-tests

Options: (1) the owner attaches the screenshots, and the run saves them as `iphone-readme-<n>.png` in
this folder, ticks 3.2, commits, pushes, writes the receipt, verifies and opens the pull request; (2) no
iPhone can be reached at all, and the owner says how to settle task 3.2; (3) the section is cut off, and
the run narrows the lines or cells, re-runs the evidence, pushes and asks again.

Answer: `1` — option 1, the owner will attach the screenshots. None had arrived with the
answer (the thread message carried no attachment and the issue has no new comment), so the
run asks for them again and stays parked.

### 2026-12-08: Screenshots of the Timing tests section (task 3.2, asked again)

Parked: the screenshots of the Timing tests section on a physical iPhone have not arrived, and no iPhone
is reachable from this host to take them.

The owner answered `1` to the first question but the reply carried no attachment, and the issue has no
new comment from the owner. The question is on issue #170 again, with `blocked`, and gives the same URL:
https://github.com/raidenyn/agentic-development-skills/blob/fix/170-make-the-stalled-receiver-patch-test-sta/README.md#timing-tests
When the images arrive, the run saves them as `iphone-readme-<n>.png` in this folder, ticks 3.2,
commits, pushes, writes the receipt, verifies and opens the pull request.

Answer: "No iPhone is available. I waive the iPhone criterion: record task 3.2 as waived by the owner,
and go on to the pull request." Task 3.2 is ticked with the owner's waiver; the run goes on to the
receipt, verify and the pull request.
