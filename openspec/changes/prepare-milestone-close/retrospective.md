# Retrospective

## Wins

- The plan's per-task test-first steps made every conductor test land with its procedure change; the whole
  integration suite stayed green at each task's commit.
- The task briefs carried the exact fence text and expected outputs, so implementers never had to guess the
  `firstline` expression or the close instruction wording.
- The whole-branch review found no critical or high issue; the close run's owner gate (question → yes → close,
  plan item last) read correctly on every path.

## Misses

- The plan text for the follow-up sub-issue read-back was copied from the design unpaginated; the task review
  caught it, and the design, close-run reference and plan were corrected together.
- Task 1's `tasks.md` tick was missed and had to ride in Task 2's commit.
- The fix-wave implementer's turn-end verify kept the writable-child guard's writer entry open long enough to
  delay the scoped re-review; the wait had to target the verify process, not a timeout.

## Plan deviations

- The sub-issue read-back is paginated (`--paginate`, `?per_page=100`) in `close-run.md`, design D7 and
  `plan.md`, where the plan as written used the unpaginated form.
- The plan-item test builder keeps helper functions duplicated from `planning-item.test.mts`, as the plan
  allowed ("copied into the new file or moved to `tests/support/`").

## Skill / workflow compliance

- `openspec-apply-change` through `subagent-driven-development`: one implementer per plan task, a task review
  after each on `claudeAgent/claude-fable-5-2#medium`, a fix round and scoped re-review for the one high
  finding, and one whole-branch review followed by one fix wave and one scoped re-review.
- Every review round was started read-only (`claude -p --permission-mode plan`), as the Apply reviews rule says.

## Surprises

- The harness's writable-child guard treats a backgrounded `claude` review as a `review` child, so a still-open
  writer entry denies the next review; the child's own turn-end verify has to finish first.

## Promote candidates

- When a review fix corrects a command copied from a design, update the design and the plan text in the same
  fix, so the artifacts do not drift from the implementation.
