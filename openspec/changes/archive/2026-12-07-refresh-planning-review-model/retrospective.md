# Retrospective: refresh-planning-review-model

Evidence first: seven implementation commits (`f076dc2a` … `782e76b6`), four task reviews and one
whole-branch review on `claudeAgent/claude-fable-5-2#medium`, one task fix round and one whole-branch
fix wave, `pnpm run check` 1225/1225 passing on the head that shipped.

## Wins

- The fences live in the Markdown and the tests extract them (`tests/integrations/project-conductor/refresh.test.mts`),
  so a doc-only change is executable: the 26 case rows run the shipped `jq` program, not a copy.
- Every review round found something real and cheap: the thread-wait arm (task 2), the pending-request
  read (whole-branch). Both were fixed in one round each.

## Misses

- `plan.md` Task 2's fence text tested only `pendingRequestCount`, while Stuck on the same page reads
  `t3_pending_request` as well; the plan's own spec says "no pending request". The whole-branch review
  caught it, not the plan.
- `plan.md` Task 3 Step 5 located the "Every `gap` line" and "No `board read` line" sentences in
  `Read again`; they are not there, so the step was followed by intent only.
- The verbatim `## Review refresh` section broke a hard repository test (`task-run stays at most 85
  lines`) that the plan never checked.

## Plan deviations

- The Refresh fence counts `blockedOnThreadWait` as work (ruled at task 2's review, listed in
  `brainstorm.md`).
- The fence also reads `<work>/pending-<f>.json` (whole-branch review fix).
- The `## Review refresh` section was compressed to one paragraph to fit the 85-line pin.
- Task 4 added a second commit for that compression.

## Skill/workflow compliance

- Both test tasks followed test-driven development with RED and GREEN evidence in their reports.
- Task reviews were scoped to the task diff; the whole-branch review received one package and the
  deferred-minor list, and its single fix wave got one scoped re-review. No reviewer ran in-session.

## Surprises

- A skill's section length is pinned by a test in this repository (`tests/integrations/hooked-rules/delivery.test.mts`),
  so "a few lines over 500 is accepted" in `AGENTS.md` is not the binding rule for `task-run`.
- On T3, a delegated background reviewer appears as a thread wait (`blockedOnThreadWait`), not as a
  pending background task.

## Promote candidates

- A skill's line budget belongs in the plan's Global Constraints whenever a task pastes a verbatim
  section into `skills/task-run/SKILL.md`.
- A plan that documents a shell fence should also record the sibling fence it must agree with (here,
  Stuck's pending-request read), so the reviewer does not have to find the divergence.
