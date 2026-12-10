## Design Summary

**Why.** In a conductor run the task thread starts its implementer, reviewer and fixer subagents in the
background, so T3 shows nothing of their work until each one ends. In hand-started sessions the owner
sees the work, because T3 asks for Claude Code's `Agent` tool with `run_in_background: false` there.
The difference comes from #154: its Waiting rule tells a task thread to end the turn while a subagent
runs, which only a background subagent allows, and Claude Code's `Agent` tool runs in the background
unless told otherwise. #154 fixed polling (76 `sleep` calls over 3.3 hours); a foreground subagent
removes the polling too, because the turn simply waits on the call.

**What changes.**

1. **Text.** `skills/task-run/SKILL.md` Waiting, `.agents/hooked-rules/repo-conductor-run.md` and its
   example copy in `skills/agent-harness-hooked-rules/SKILL.md` say: start host subagents in the
   foreground (Claude Code: `Agent` with `run_in_background: false`), so the turn waits on the call and
   T3 shows the work. End the turn to wait for a subagent still running after its call (OpenCode, a
   `SendMessage` continuation, one started before the update), a background command on Claude Code (the
   `claude -p` reviewer, which can outlast the 10-minute foreground limit) or a pull request T3 watches.
   Never poll. (Wording settled at the batched review.)
2. **Hook.** The hooked-rules handler denies, at `tool.before`, a Claude Code in-session subagent call
   (`Agent` or `Task`, not `isolation` `worktree` or `remote`) of the main agent whose input does not
   have `run_in_background: false`, while the checkout has a conductor run mark this session does not
   lose to another owner and the config's `stops` lists `conductor-phase-open`. The deny text says to
   retry the same call with `run_in_background: false`. Everything else gets no foreground deny (the existing handling still decides it): OpenCode (its task
   children already block the turn), subagents' own calls, a session with no run mark, a run owned by
   another session, a repository without the conductor predicate. Reading the mark fails open.

**Goals.** The owner sees subagent work in conductor task threads, as in hand-started ones; no
return of polling.

**Non-goals.** Making `claude -p` reviewer commands visible (they are processes, not subagents);
changing hand-started sessions; OpenCode behaviour; `delegate_task` child threads.

**Anti-goals.** A deny that loops (the retry must pass); a deny outside a conductor run.

## Alternatives Considered

### Alternative A: Text only
- **Approach**: rewrite the Waiting rule and the conductor rule text; no hook.
- **Pros**: smallest change; no shipped-tool release.
- **Cons**: the tool's own description says subagents run in the background by default, so the
  default can still win in a long run.
- **Why not chosen**: the owner asked for enforcement as well ("Let's do both").

### Alternative B: Hook only
- **Approach**: deny background `Agent` calls; leave the text as it is.
- **Pros**: enforced.
- **Cons**: the text would still tell the thread to end its turn while a subagent runs, contradicting
  the deny; each run would hit the deny once before learning.
- **Why not chosen**: text and hook must agree.

### Alternative C: `delegate_task` child threads
- **Approach**: start implementers and reviewers as T3 child threads, which T3 shows as threads.
- **Pros**: visible even when running in the background.
- **Cons**: a T3-only tool; T3's own guidance reserves it for another provider, a separate checkout or
  a background agent; Superpowers' subagent-driven-development expects in-session subagents; the
  writable-child guard does not see child threads.
- **Why not chosen**: much larger change for the same visibility.

## Agreed Approach

Text and hook together (the owner's choice: "Let's do both"), with the hook in the hooked-rules
handler next to the writable-child guard, armed by the conductor predicate the repository already
switches on.

## Key Decisions

- The deny applies to the whole conductor run (plan and implement phases, any hand-off), because
  planning reviewers are subagents too. A run owned by another session gets no foreground deny. Superseded at the
  batched review: while no owner record matches the mark, a `claude -p` reviewer in the same worktree
  is denied too, and its foreground retry gets no foreground deny (design D4).
- A missing `run_in_background` counts as background: Claude Code's default is background, so only an
  explicit `false` passes.
- Search agents (`Explore`, `Plan`, …) and forks are covered as well: every in-session subagent of the
  main agent is visible only in the foreground.
- The deny is a fixed text in the handler, like the writable-child guard's ampersand deny, not a rule
  file, so every repository with the conductor predicate gets it with the tool update.
- The requirement lives in the `hooked-rules-delivery` capability, next to the conductor stop it shares
  its arming with. Superseded at the batched review: `writable-child-guard` is modified too, to scope its
  search, missing-call-id and finished-ids wording; three capabilities in all.
- On Claude Code the texts keep the end-the-turn wait for a subagent still running after its call
  (a `SendMessage` continuation, one started before the update) and for OpenCode subagents.
- Background shell commands keep "end the turn to wait"; a phase report still needs no background
  command running.

## Review mode

Mode: batch
Source: owner (brainstorm)
- Scope (2 or fewer capabilities): fails — `task-run-thread`, `hooked-rules-delivery` and `writable-child-guard` (the third added at the batched review); the owner source keeps `batch`
- No breaking spec change: holds — no requirement removed or renamed; the Waiting requirement is modified
- No migration: holds — a tool update through `harness:update`, no data or config migration
- Small work (8 or fewer checkboxes): unsure — handler code, tests, three texts, three spec deltas, a version bump and the harness update come close to 8
- No sensitive area: unsure — the change denies a host tool call, which is close to a permission
Batched review: 5 rounds, clean

## Decided without you

- Review mode: batch (Source: owner (brainstorm): "Fast forward to plans. Then review with Sol. Max 5 timea"). The criteria alone would give per-artifact (Small work and No sensitive area unsure).
- Reviewer: openai/gpt-6.2-sol for planning reviews (owner instruction: "Then review with Sol. Max 5 timea"); cap 5.
- Reviewer: opus (Claude Code `--model opus`) for all reviews (owner instruction: "use Opus for review").
- The deny covers both phases and every in-session subagent type of the main agent, and only Claude Code.
- A missing `run_in_background` counts as background.
- The new requirement goes into `hooked-rules-delivery`; `writable-child-guard` is modified too (batched review round 1).
- Batched review: 5 rounds, clean
- Reviewer for batched review: `opencode run --standalone -m openai/gpt-6.2-sol` (read-only agent), without a variant (session effort not exposed to OpenCode); every round exited 0 with a verdict.
- Batched review round 1 (1 critical, 5 high, 3 low): owner-read failure resolved by treating a missing, unreadable or invalid owner record as no owner (rejected a new reader, design D4); ownership made explicit; completion ids applied before a deny; writable-child-guard delta for searches; texts scoped to Claude Code; built-entry integration test; test commands, plan header. Rejected in part: a live T3 check in CI (the suite cannot drive T3), replaced by a manual acceptance check after merge.
- Batched review round 2 (0 critical, 3 high, 4 low): claim race accepted as a known gap; writable-child recording and host-report requirements scoped; Claude Code `SendMessage` continuations and pre-update background subagents kept as turn-ending waits; fixture, end-to-end test, reference doc, brainstorm fixed.
- Batched review round 3 (0 critical, 3 high, 4 low): both ownership gaps (racing claim, resumed session) described and accepted; "passes" wording replaced by "no foreground deny, existing handling decides"; completion update described as best effort; test expectations, acceptance hand-off aligned.
- Batched review round 4 (0 critical, 1 high, 6 low): guard decision and parallel-start scenario scoped to calls with no foreground deny; waitingIds and failed-update tests; delegating installed-entry test; runtime guide note qualified.
- Batched review round 5 (0 critical, 0 high, 5 low), low findings fixed: deadline scenario scoped to failures that settle before the deadline; exact ownership resume condition; mark-read failure wording; owned-elsewhere-after-hand-off test; runtime guide in tasks and impact.
- Acceptance after merge (manual): the first Claude Code conductor run whose worktree has this change's hooked-rules 0.11.0 and task-run text shows an implementer's work in T3 before its Agent call returns.
- Accepted ownership gaps (design D4): another session's main-context shell call can complete first and claim the run, and a task thread resumed under a new session id keeps the old session's matching record. In both cases the thread gets no foreground deny until no valid owner record matching the current mark names another session; the texts still ask for the foreground.
- Head review (Opus, 1 round, clean): fixed two low test gaps — the deny is now pinned to ignore a missing or empty call id, and the OpenCode case sets the event host as well as the context host.

## Open Questions

None.
