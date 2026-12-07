# Retrospective: park-device-tasks

## Wins

- The normal path needed no rework: the Park section, the decision-row change, the conductor's three fences and the skill step all arrived as the plan wrote them, and the spec's scenario list is pinned by 65 integration tests that run the documented fences with a stub `gh`.
- The task-scoped reviews did their job on the parts that matter most: the task-2 review found three fail-open reads in the fences (a marker anywhere in a message, an empty success treated as no data, an unreadable Ready filter), and the task-3 review found the skill's new step disagreeing with the reference it points at.
- Every fence change came with a regression fixture, and the RED/GREEN output is in the task reports and the fix-wave report.

## Misses

- The whole-branch review spent rounds 1 to 5 on one fence: the `Parked reported:` scan has to decide whether a `## Wake: board` heading sits inside a Markdown code fence, and "inside a fence" needs a block parser (closing-fence indentation, list-item content indent, lazy continuation, quotes). Each round fixed one shape and surfaced another. It ended with one high open: a marker inside a closed code fence can claim the next fence.
- The plan said to copy the fences "as they are" because they had been run while planning. They had been run against the fixtures, but the fixtures did not cover malformed or empty reads, so the reviews found real fail-open holes in code the plan had declared final.

## Plan deviations

- The `set reported last` fence no longer matches the plan's version: it takes only the first non-empty line under an unfenced heading, honours the trailing newline for `cut`, tracks fence ownership, and routes a failed parse to `unknown`. The ruling is that `specs/conductor-wake/spec.md` is the authority and the plan's "copy them as they are" yields to it.
- The Read fence validates the comment shape and exits non-zero on a board it cannot extract, and the Decide fence holds on an unreadable Ready filter or parked list.
- The skill's `### 6. Parked` and `### After Start` text was reworded twice to match the reference on parked detection, the `send <questions>` decision and the marker's omission. The brief's text for those items is not what shipped.

## Skill/workflow compliance

- `task-run` and `openspec-apply-change` were followed: the run mark was written in the implement phase, one branch, one change folder, one pull request.
- `subagent-driven-development`: a fresh implementer per task, a task review after each, a single fix-window per task, then one whole-branch review with one fix subagent per round. Task 2 used the full five rounds and parked two findings at the breaker; the whole-branch loop reached its cap with one open.
- Reviewers: `opencode/openai/gpt-6.2-sol#medium` through the OpenCode read-only recipe for every round, as the owner's instruction and the run mark say.
- TDD was followed in every fence change (RED before the fix), and the RED/GREEN output is recorded.

## Surprises

- The most productive review findings were not about the new behaviour but about how the fences fail: an empty but successful `gh` answer, a `[{}]` page, a missing filter file. The plan's design named the unreadable cases but the fences did not implement them all.
- Markdown fence tracking is a parser problem in disguise. Round 5 of the whole-branch loop was still trading one exotic shape for another.

## Promote candidates

- Give the conductor's fences an explicit "unreadable read" contract and test it for every fence that reads `gh` output: non-empty page stream, expected entry shape, and a non-zero exit on a bad local file.
- For a documented fence whose prose claims Markdown semantics, either test the shapes that matter or state a simpler rule the prose can hold; "inside a fence" is not a one-line rule.
- A plan that says "copy the fences as they are" should say which fixtures pinned them, so a reviewer can tell "tested" from "thought through".
