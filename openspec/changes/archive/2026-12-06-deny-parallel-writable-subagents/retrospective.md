# Retrospective: deny-parallel-writable-subagents

## Wins

- The spike (Task 1) ran first, as the design asked, and caught five assumptions before any code:
  - Claude Code 2.1.332 has no task-output tool.
  - `Agent` has no `name` input.
  - OpenCode's `<background-result>` never reaches the prompt hook; it arrives as a `session.inbox.enqueued` item.
  - Claude Code sends interim "waiting on its own background work" notices.
  - An OpenCode blocked child's resume can arrive after the root's next turn end.

  Each one went into the spec, design and plan before Task 2 started (f02e1db7).
- The guard was checked live in this session:
  - The Task 6 reviewer, a background `claude -p … --permission-mode plan`, was recorded as a `review` entry with its task id.
  - Its completion notice closed the entry (`ended: [{ id, by: 'notice' }]`).
  - The implementer whose start came before the install got the fail-open notice the spec prescribes.
- Every task review came back with 0 critical and 0 high findings. The whole-branch loop ended at round 2 of 5.

## Misses

- Implementers repeatedly ran `pnpm run harness:update` and committed generated assets inside their tasks, although the plan left both to Task 7. The verify gate's vendored test forces the installed copy to stay in sync on every turn end, so the plan's split could not hold. It was accepted by ruling.
- `main` moved on (#155–#158) during apply. Merging it needed a manual reset of the installed tools to resolve the `lock.json` conflict, and hooked-rules is now bumped to 0.10.0 instead of the 0.9.0 the plan assumed.

## Plan deviations

- Owner decisions after the spike:
  - A: the late OpenCode resume is a listed limit.
  - B: a new `waitingIds` field handles interim notices.
- Rule 4b is `TaskStop` only, with no way-out sentence in the deny text. Continuations match by id only.
- Rule 3a is narrowed to shell and id-less entries.
- A low-finding fix after the whole-branch review: the per-root cap on OpenCode pending ids.

## Skill/workflow compliance

- Reviews ran as separate read-only CLI children on the session model, as `rules/review.md` "Apply reviews" requires. No reviewer ran as an in-session subagent.
- The D7 stop-and-report gates were honoured: apply paused for the owner's answer.

## Surprises

- The Claude Code interim notice uses `<status>completed</status>` for an agent that is still alive.
- A plan that keeps generated assets for a final task conflicts with a verify gate that checks them on every turn end.

## Promote candidates

- The plan template could say that tasks touching a shipped tool run `harness:update` and commit the generated copies in the same task, while the version bump stays once per PR.
