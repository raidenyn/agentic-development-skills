## Context

`tests/integrations/verify-gate/telemetry.test.mts` runs the built OpenCode plugin in process against a
receiver that accepts requests and never answers. For a `patch` of three files the gate runs the verify
command once per file in one hook call. All three runs share the hook's deadline (`timeoutSeconds` + 10 s,
less a 1 s margin). The handler collects the records and reports once, after the last run; the plugin
posts them after a timer turn (`src/hook-runtime/lib/opencode-send.mts`), for at most 1 s.

The causes and measurements are in `brainstorm.md`.

## Goals / Non-Goals

**Goals:**
- The test passes 10 times in a row with every core busy.
- It still fails when one of the three files is not run, and when the context text differs.
- A contributor can run and repeat a timing test from the README and knows when to retry.

**Non-Goals:**
- Any change to the gate, the runtime or their deadlines; to other tests; a retry or a skip.

## Decisions

**D1: No sleep, and a limit of 60 s.** The sleeps existed only to leave little slack, so that a hook that
waited for the stalled receiver would run out of time. Removing them removes the race. 60 s rather than
the default of 900 s, so a hung command fails in about a minute. Alternative: a shorter sleep, which is
still a race and weaker evidence.

**D2: Assert the order directly.** When the first hook call returns, `verifyRecords(stalled)` must be
empty. A hook that waited for its send would return only after the receiver had the records. In the
correct order this cannot race: the send starts after a timer turn that follows the result. The sleep-free
test therefore still detects what the tight deadline was for.

**D3: Count only the patch's own records.** The control waits for 3 `harness.verify_run` records.
`stalled.seen()` is not used here, because the session start connects first.

**D4: Non-empty context text.** The command prints a line, and the gate adds a note for a passing edit run
with output. The test checks that the first text names `c.txt` and equals the second text.

**D5: README.** A section `## Timing tests` between "Adding a skill" and "Releasing". The commands use
bash and Node only (no `nproc` or `timeout`, which macOS lacks), and a subshell whose `EXIT` trap ends the
busy processes, also after a failure. Lines are at most 40 characters wide, since GitHub scrolls long
code lines sideways. The table follows the "unrelated failing check" row of `openspec/decision-policy.md`:
retry twice, then fix or report in the PR.

**D6: The iPhone check is a gate before the pull request.** It needs the pushed branch and a physical
iPhone with the GitHub app. The session that runs the task does it, not a subagent. Without a reachable
iPhone the task is parked by `task-run`; no substitute device counts.

## Risks / Trade-offs

- [The patch's report has 1 s to reach the receiver, and the control waits for it] → loopback in the same
  process; 10 of 10 passes with four busy processes per core. The plan repeats that run as evidence.
- [With about ten busy processes per core the gate may not start] → runtime behaviour, out of scope;
  listed in `brainstorm.md`.
- [The scenario heading "with little slack" no longer fits its body] → OpenSpec refuses a MODIFIED block
  that drops a scenario name, so the heading stays.
- [The spec scenario loses "close to the deadline"] → the requirement text is unchanged, and D2 asserts it.
- [The GitHub app may still cut text at 40 characters] → the check is on the device; narrow the lines and
  check again.
