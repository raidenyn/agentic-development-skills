## Design Summary

Issue #152: in #126's run of #108 the task thread would not end its turn while a subagent ran. It
filled about 3.3 hours with 76 `sleep` calls, polling subagents with `git log` and CI with
`gh pr checks`, and that waiting led to two more bugs (#145, #148). The only text this repository
controls on that path is the conductor rule, which says "hand off the phase before you stop"; nothing
says that ending the turn is how a run waits.

The fix is text only, in the two places a task thread reads:

- `skills/task-run/SKILL.md` gets a **Waiting** rule: end the turn to wait for work whose end the host
  reports to the thread (a subagent, a background command on Claude Code, a pull request T3's
  `watch_pull_request` watches), and run other work in the foreground with the host's longest timeout.
  The stop hook does not hold a turn while host subagents run; other waits meet the phase's one
  conductor stop, after which the thread ends the turn again. Wait on checks with `watch_pull_request`,
  else `gh pr checks --watch --required` once the Ready gate's required checks are reported. Never poll; the Ready
  gate's own waits are not polling.
- `.agents/hooked-rules/repo-conductor-run.md`, which the conductor stop block carries, says the same in
  short. The copy of this rule in
  `skills/agent-harness-hooked-rules/SKILL.md` is updated to match.

Observed behaviour backing the claim: `turn.end` carries `background`, the number of the ending agent's
subagents still running (`openspec/specs/agent-hook-runtime/spec.md`, from Claude Code's
`background_tasks` and OpenCode's child lifecycle), and `conductor-phase-open` lets a turn end with
`background` above 0 pass with nothing recorded (`openspec/specs/conductor-phase-stop/spec.md`, "turn ends
that pass"). No code changes.

## Alternatives Considered

### Alternative A: Text in task-run and the conductor rule (chosen)
- **Approach**: Say in `task-run` and in the conductor rule that ending the turn is how a run waits, and
  how to wait on the pull request.
- **Pros**: Exactly what the issue expects; no contract change; the hook already behaves this way.
- **Cons**: Cannot override a host's own tool text ("don't sit idle"), whose source was not found.
- **Why chosen**: It fixes the only line the repository controls and states the hook's real behaviour.

### Alternative B: A new hand-off value for waiting on the pull request
- **Approach**: Add `handoff: "pr-watching"` (or similar) to the run mark so a turn that ends while
  watching the pull request is never held.
- **Pros**: The implement phase would not see the one-time conductor block while it waits on checks.
- **Cons**: Changes the run mark contract and the predicate's validity rule; a current predicate fails
  open on an unknown value; much larger than the issue.
- **Why not chosen**: The block happens at most once per phase and its text already tells the agent to
  say it is waiting and end the turn; not worth a contract change.

### Alternative C: Make the stop hook detect polling
- **Approach**: A hooked rule that warns on `sleep` or repeated `gh pr checks` in a conductor run.
- **Pros**: Catches the behaviour directly.
- **Cons**: Pattern matching on commands is brittle, and a warning still does not tell the agent the
  right way to wait.
- **Why not chosen**: The missing piece is the instruction, not detection.

## Agreed Approach

Alternative A. Issue #152's "Expected" list is the approved design: the change implements exactly
those three points and adds the matching sentence to the conductor rule's copy in
`agent-harness-hooked-rules`.

## Key Decisions

- The conductor rule also names the watched pull request, not only subagents: in the implement phase a
  turn that ends while T3 watches the pull request has `background` 0 and is blocked once; the rule's
  text then tells the agent that waiting is a correct reason to end the turn again.
- `gh pr checks --watch --required` is the fallback because it blocks in the foreground and ends by itself; it is
  not a polling loop the agent writes.
- `task-run` stays under its 85-line limit: the Waiting rule is one bullet under Rules.
- No change to the phase report's "no background command" step: by the plan step the subagents have
  finished.

## Review mode

Mode: batch
Source: criteria
- Scope (2 or fewer capabilities): holds — `task-run-thread` and `hooked-rules-delivery`, both modified
- No breaking spec change: holds — six ADDED requirements, nothing MODIFIED, REMOVED or RENAMED
- No migration: holds — text only; no data, config or install change
- Small work (8 or fewer checkboxes): holds — about 5 checkboxes expected
- No sensitive area: holds — no security, permissions, money or data loss; no Ask or Stop row of the decision policy applies
Re-check: holds
Batched review: 2 rounds, clean (Fable re-review: 2 rounds, clean)

## Decided without you

- Review mode: batch (Source: criteria).
- Re-check: holds
- Batched review: 2 rounds, clean (Fable re-review: 2 rounds, clean)
- Reviewer: separate child agent on the session's own model (no run mark, no owner instruction); cap 5.
- Reviewer: fable for planning reviews (owner instruction: "Review with Fable. Max 5 times."); run as `claude -p --model fable --permission-mode plan`, without an effort flag; owner-requested re-review of the batched review, cap 5.
- Reviewer: opus for all reviews (owner instruction: "Use Opus for review"); run as `claude -p --model opus --permission-mode plan`, without an effort flag.
- Batched review round 1 low finding not taken: no clause for a wake after `pr-armed`, since "Implement from the saved files" already says the thread does nothing with the pull request after that point; round 2 agreed.
- Batched review low findings fixed: proposal wording brought in line with design and deltas; plan's test assertion formatted for Biome's 120-column width.
- Fable review round 1 (0 critical, 2 high, 5 low), all fixed: end the turn only for waits whose end the host reports (subagent, background command on Claude Code, pull request T3 watches), else foreground; "delegate" dropped; the Ready gate's bounded waits are not polling and `gh pr checks --watch` runs only once required checks are reported; "and reviews" dropped; evidence for each wake kind and for `watch_pull_request` cited in design.md; Review Focus reason corrected; why waiting belongs in `task-run` and two new risks added to design.md.
- Fable review round 2 (0 critical, 0 high, 4 low), ended clean; lows fixed: "bounded" dropped for the Ready gate's waits; `watch_pull_request` once per wait, with `gh pr checks --watch` after a wake that leaves a check unfinished or with no required check, plus a scenario and a risk; the once-per-phase clause added to the conductor rule requirement and pinned in the test; the Waiting rule marked as part of the conductor protocol, not a phase step.
- Unrelated failing check (apply 3.1): `pnpm run check` failed three times under a load average of 19-28 on 6 cores, each time in different timing-bound integration tests (`gate pattern has no backtracking blow-up`, `a timed-out handler (signal aborted) writes no pass record`, the telemetry `until` waits, a hanging git call, a looping handler); each failing file passes when run alone, build, typecheck, lint, unit tests and `contract:check` pass, and none of those tests reads the changed text. Retried twice, reported here. On the owner's "Rerun until it's passed", at a load average of about 9, the verify gate and `pnpm run check` both passed on the first rerun.
- Apply: task reviews on Opus were clean (task 1: 0 critical, 0 high, 2 low; task 2: 0 critical, 0 high, 2 low); whole-branch review round 1: 0 critical, 0 high, 4 low, whose fix wave (`task-run` bullet names `gh pr checks`, says "where it does not exist", and re-reads the checks at most once a minute while the Ready gate waits for them to be reported, with the matching sentence in the task-run-thread delta spec; two more test assertions) round 2 found clean.
- Apply task 3.1 (checks only) was run by the controller, not an implementer subagent, since it writes nothing to review.
- Reviewer for head: opus (owner instruction: "Use Opus for review"). Head review round 1 at 3cfb41b: 0 critical, 0 high, 3 low, so the review ended clean; lows fixed:
  the pace for the Ready gate's wait now says outright that only then a foreground `sleep 60` between reads is allowed (task-run bullet, synced and delta task-run-thread spec, plan, design Goals, proposal);
  `verify.md` notes that the passing rerun and CI superseded its `pnpm run check` warning;
  the test also pins "say what you wait for and end the turn again" and the task-run Waiting bullet's key phrases and its 85-line limit.
- Merged `main` into the branch (2b053aca) to clear a conflict in the two synced specs; both sides kept (each only added requirements). The new `head-review` check then failed, since the merge commit came after the reviewed head, so the PR went back to draft and the head review ran again.
- Head review round 1 at 2b053aca (opus): 0 critical, 1 high, 2 low. High fixed: with no required check, the Ready gate's two-minute wait after a push had no allowed form; the task-run bullet, the synced and delta task-run-thread spec (plus a "No check required" scenario), plan, design and proposal now allow one foreground `sleep 120` after the last push before `gh pr checks --watch`. Low fixed: `verify.md`'s drift warning notes design and proposal now mention the pace. Low not taken: "Skill holds only the protocol" says "under about 80 lines" while the new scenario allows at most 85; that requirement predates this change and "about 80" holds the 78-line file, so it is left as is.
- Head review round 2 at 5c6130da (opus): 0 critical, 0 high, 1 low, ended clean. Low fixed: the "No sleep loop" scenario now excepts the Ready gate's own waits.
- Owner's decision after round 2 ("Can you check only required checks and wait for them?", answered "Required only, change rule"): only required checks gate the PR. The task-run Waiting bullet and the task-run-thread spec use `gh pr checks --watch --required`, drop the `sleep 120` and the case of a wake with a check that is not required still running; the schema's Ready gate reads `gh pr checks <n> --required`, reads no checks when none is required (the two-minute wait after a push is gone), and Monitoring fixes failed required checks and reports others. The same change belongs in the raidenyn/superspec fork, or the next superspec-setup update will show it as a local edit.
- Head review round 3 at 0babca5d (opus): 0 critical, 0 high, 3 low, ended clean. Lows fixed: tasks 2.1, the brainstorm summary and rationale and the verify coverage row now say `gh pr checks --watch --required`; design quotes gh's `no required checks reported` error; the watched-PR requirement says that with no required check the thread does not end the turn to wait on checks.
- Filed raidenyn/superspec#14 to make the same Ready gate change in the fork (owner's request).
- Treated issue #152's "Expected" list as the approved design (the change was fast-forwarded from the issue); decided the rest by `openspec/decision-policy.md`.
- The conductor rule's text also covers waiting on a watched pull request, so the one-time conductor block in the implement phase reads as a reason to end the turn again.
- Updated the example copy of the conductor rule in `skills/agent-harness-hooked-rules/SKILL.md` to match the repository's rule.

## Open Questions

- Where "don't sit idle" comes from (probably OpenCode's own tool text) is still unknown; this change
  does not depend on it.
