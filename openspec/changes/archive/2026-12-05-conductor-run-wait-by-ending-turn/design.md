## Context

A conductor task thread runs `task-run` around `openspec-ff-change` (plan) and `openspec-apply-change`
(implement). The hooked-rules handler's `conductor-phase-open` predicate blocks a main-context turn end
once per phase while the run mark has `handoff: null`, and puts `.agents/hooked-rules/repo-conductor-run.md`
in the block. It already lets a turn end pass when `background` is above 0: `background` is the number of
the ending agent's subagents still running (Claude Code's `background_tasks`, OpenCode's child
lifecycle). It counts only host subagents (the Claude Code Agent tool, OpenCode task children): a
background command or a T3 pull request watch leaves `background` at 0, so such a wait meets the phase's
one conductor stop, which the next turn end passes. So the hook never held a waiting thread more than
once; the thread held itself, reading "hand off the phase before you stop" and, probably, a host tool
text "don't sit idle" as "never end the turn".

Which waits wake an idle thread, by evidence:

- **Host subagent**: issue #152 (OpenCode: each hand-started session went idle 18–26 times and was woken
  by the subagent's result); Claude Code reports a finished subagent to the parent.
- **Background command on Claude Code**: the Bash tool's `run_in_background` re-invokes the session when
  the command exits (seen while planning this change: the background `claude -p` review woke the session
  with a task notification).
- **Pull request watched by T3**: T3 Code's `watch_pull_request` tool, by its own description in the
  session, wakes the thread on failed or passed required checks, comments, reviews, conflicts and merge,
  and takes `until: "checks"` or `"merged"`; T3 has no version pinned in this repository.
- **Background command on OpenCode**: cannot confirm (`openspec/schemas/superspec/INTEGRATION.md`, Failed
  round, Timeout). Such work runs in the foreground with the host's longest timeout.

## Goals / Non-Goals

**Goals:**
- Tell a task thread, in `task-run` and in the conductor rule, that ending the turn is how it waits for
  work whose end the host reports (the list above), that the stop hook does not hold a turn while host
  subagents run, and that for other waits it ends the turn again after the phase's one stop.
- Send any other wait to the foreground with the host's longest timeout.
- Tell it how to wait on the pull request: T3's `watch_pull_request` where it exists, else a foreground
  `gh pr checks --watch --required` once the Ready gate's required checks are reported; only required
  checks are waited for, and with none required there is nothing to wait for.
- Forbid polling loops (`sleep`, `git log`, repeated `gh pr checks`), while keeping the schema's Ready
  gate's own waits (required checks reported, `mergeable` re-read while
  `UNKNOWN`), which the schema requires and which are not polling; while it waits for the required checks
  to be reported, the thread may run a foreground `sleep 60` between reads and no faster.

**Non-Goals:**
- No change to the hook, the predicate, the run mark or its `handoff` values.
- No change to the phase report, which still requires that no background command runs.
- Finding or overriding the host text that says "don't sit idle".

## Decisions

- **Text only (over a new hand-off value or a polling detector).** The hook already passes a turn with
  running subagents; what is missing is the instruction. A `pr-watching` hand-off would change the run
  mark contract for a block that happens at most once per phase, and a command-pattern detector would be
  brittle and still not say what to do.
- **End the turn only for waits whose end the host reports.** A turn ended on a wait nothing reports
  would leave an unattended run asleep for good, so the text lists the reported kinds and sends the rest
  to the foreground. A turn that ends on a background command or a watched pull request has
  `background` 0 and is blocked once; the rule text says that is a correct reason to end the turn, so
  the agent ends it again instead of polling. The predicate's own line ("The next stop in this phase is not blocked.") already guarantees the
  second end passes.
- **`gh pr checks --watch --required` as the fallback.** It blocks in the foreground and returns by itself when the
  checks finish; it is one command, not a loop the agent writes. It runs with the host's longest timeout,
  and only once the Ready gate's required checks are reported for the head, since it fails at once with
  `no required checks reported on the '<branch>' branch` before then. `watch_pull_request` is called once with `until: "checks"`.
- **Waiting belongs in `task-run`.** The schema leaves it to the host ("How to watch is the host's
  business"), and `task-run` is the protocol for a conductor run on T3. The **Waiting.** bullet is a rule
  of the protocol, like **One branch.**, not a phase walkthrough; it adds no hand-off point, so the
  requirement "Skill holds only the protocol" (which says only when to hand off for the phases) still
  holds unchanged.
- **One bullet in `task-run`'s Rules.** The skill must stay at most 85 lines (now 77); a single
  **Waiting.** bullet fits and keeps the skill a protocol, not a walkthrough.
- **Keep the example copy in step.** `skills/agent-harness-hooked-rules/SKILL.md` shows this repository's
  rule as the model for other repositories; it gets the same text.
- **Pin the text with a test.** The existing integration test that loads `repo-conductor-run.md` also
  asserts its body says the turn may end while a subagent runs and names no polling.

## Risks / Trade-offs

- [A host's own text still says "don't sit idle"] → The rule and `task-run` state the contrary plainly
  and give the reason (the result wakes the thread); the stop block repeats it at the moment of doubt.
- [The rule's sentence goes stale if the predicate changes] → The test pins the sentence, and the
  conductor-phase-stop spec's "turn ends that pass" requirement is the source; a change there must
  update both.
- [The conductor's `not-idle` check sees pending background tasks] → It only matters at the plan
  report, after which no subagent may run; the phase report step is unchanged.
- [A wait with `background` 0 uses the phase's only conductor stop, so a later turn end without a
  hand-off in the same phase is not caught] → Accepted: the predicate already releases after one stop
  per phase; the rule asks the agent to say what it waits for, which leaves a trace in the thread.
- [At such a wait the verify gate or the finalize stop may block as well] → Those blocks carry their own
  text and are unchanged; the conductor rule speaks only for the conductor stop ("this stop").
- [The watch wakes only on required checks, or never when none is required] → Only required checks
  gate the PR (owner's decision at the head review): the schema's Ready gate reads
  `gh pr checks <n> --required` and, with none required, reads no checks; a check that is not required
  is not waited for. `watch_pull_request` is called once per wait.

## Migration Plan

None. Text changes take effect on the next turn of any task thread.

## Open Questions

None.
