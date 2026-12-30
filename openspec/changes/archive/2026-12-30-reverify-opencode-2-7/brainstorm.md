## Design Summary

OpenCode 2.7.0 keeps every hook, tool name and input field the adapter reads. `spike.md` holds the live runs. Three things follow:

1. The adapter is verified on 2.7.0, in its declaration, its header and the skill.
2. The child bookkeeping has one gap. A child that waits for its own background work is idle, and the adapter counts it as finished, while OpenCode still holds its job as running and will run it again. The adapter follows the host's subagent job: such a child stays in `backgroundIds` and its id is not delivered until the job ends.
3. Code Mode calls stay kind `other`. A handler sees each `execute` call with the script's source and can deny it. A single `fetch()` in the script has no hook, so the host's `webfetch` and `opencode_api` permissions are the only guard of one request. The adapter notes say so.

A compaction loses nothing of the adapter's record, so nothing changes there.

## Outcome

Outcome: ready
Authority: issue #253, which the owner's start instruction names as the design approval; its "Wanted" list asks for the three points and leaves the Code Mode choice to the change.
Assumptions:
- Tool kinds, deny, context, block and re-delivery work on 2.7.0 — observed, `spike.md` "Requirements the adapter declares".
- A waiting child is missing from `backgroundIds` — observed, `spike.md` "The mismatch".
- The subagent job is `running` for exactly the time the host still owes the root a notice — observed in every case of the table in `spike.md`.
- The plugin receives the job event — observed through the same `ctx.event.subscribe` stream the adapter reads.
- A single Code Mode request has no hook — observed, `spike.md` "Code Mode".
- A compaction keeps the record — observed with a running and a waiting child.
Constraints:
- Source in `modules/hook-runtime/src/hook-runtime/`, erasable TypeScript, types in `*.types.mts`; `version` in its `tool.json` is raised once; `dist/` and `.agents/harness/` are not edited (`AGENTS.md`).
- Functions stay under a complexity of 15 and 80 lines, with no suppression (`AGENTS.md`).
- Unit tests start no outside program and no test asserts on wall-clock time (`AGENTS.md`).
- The runtime's core names no host; host facts stay in the adapter and the skill's adapter section (`requirements.mts`, `agent-hook-runtime`).
- Existing hosts keep working: a host that sends no job event behaves as today.

## Approach and alternatives

Which signal says that an idle child is still waiting:

- Chosen: the host's subagent job, from `experimental.job.updated`. It is the host's own answer, it ends in every observed case, and without it nothing changes from today. Its name says experimental, so a later release may rename it; then the gap returns and nothing else breaks.
- Not chosen: hold every idle child until its notice arrives. It needs no new event, but a notice that never comes would keep the child listed for good and block every later writer.
- Not chosen: count the child's own background shells and subagents. It repeats the host's rule, including which shells are persistent.

How handlers see Code Mode:

- Chosen: leave `execute` as `other` and document it. Handlers that gate it can read the source already.
- Not chosen: a new tool kind or an event per request. The host offers no hook for one request before it is sent, so a kind could only promise what the source text already gives, and every handler contract would grow.

## Key Decisions

- A waiting child counts like a settling one: it is listed in `backgroundIds`, `launch.background` is true, and its id is withheld from `finishedIds`. The `background` count keeps its meaning, running executions only, because a root's turn-end block is held back while it is above zero and a child may wait for hours.
- A child's `session.execution.failed` or `interrupted` ends the wait too, so a missing job event cannot hold a child that failed.
- No new requirement id and no change of the event's fields.

## Work decisions

Design: inline — the state, its two transitions and its readers are settled here.
Planning: detailed — the opt-in row for tasks-only planning is absent.
Execution: direct — the three tasks depend on each other in order, and the edits share the same few files.

## Review mode

Mode: batch
Source: criteria
- Downstream cost: holds — the one signal choice is backed by live runs and touches one file's logic.
- Reversible: holds — no removed or renamed requirement, no migration, no stored state.
- No staged review required: holds — no Ask or Stop row of the decision policy covers the planned work, and the owner named a reviewer, not staged review.
Re-check: holds
Batched review: 2 rounds, clean
Re-check: holds (apply)

## Decided without you

- Review mode: batch, by the criteria.
- Re-check: holds
- Batched review: 2 rounds, clean
- Re-check: holds (apply)
- The batched review's findings were all accepted and fixed: one high (the expected live result of a blocked child) and five low.
- Reviewer: claudeAgent/claude-opus-5-6#medium for planning reviews (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- Reviewer: claudeAgent/claude-opus-5-6#medium for apply reviews, head review (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- The issue has no Start section, so there was no reconcile step to run; `main` at the branch point is what the issue describes.
- The issue assumed the bookkeeping might still match. It does not for a waiting child, so the change corrects it (policy: an assumption contradicted by the code, with an obvious fix inside scope).
- Code Mode `fetch` and `opencode_api` requests stay `other`, with the host permission as the only guard of a single request.
- The live checks used a scripted model instead of a real one, so that the order of calls is repeatable and no account is used.

## Open Questions

None.
- Apply: the live probe showed a continued child launching with `background: false`, because OpenCode runs the call's `tool.after` before the plugin receives the child's new `running` job. Fixed with a test first; the spec scenario and `design.md` were amended.
- Apply, whole-branch review (1 round, clean): 0 critical, 0 high, 4 low, all deferred: a child that goes idle during the continuing call itself can still launch with `background: false`; the malformed job event is tested at unit level only; no test for a denied or failed continuing call; a short wrapped line in a `handler.types.mts` comment.
- Head review: 0 critical, 0 high, 2 low, both stale wording and both fixed: "Running subagents" in the main spec, and a comment in `opencode-dispatch.mts`.
