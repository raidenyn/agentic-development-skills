Planning: detailed

# A merge gate needs a source: plan

**Goal:** a conductor run merges a finished pull request unless something outside its own planning files requires the owner.

**Specs:** the three delta specs of this change. The tasks are independent, except that 3.1 runs last. Each task changes its test first and sees it fail.

## Task 1.1

- `tests/unit/decision-policy.test.mts`: ten shipped rows; the template's count plus ten.
- `modules/execution/tests/integration/onboarding.test.mts`: ten missing rows, eleven lines; a new case: a policy that lacks only the new row gets one `missing` line.
- `modules/execution/skills/project-conductor/references/decision-policy-rows.md`, as the last row, and the same row in `openspec/decision-policy.md` before "No row fits":
  - Situation: "In a conductor run: the pull request would wait for the owner before its merge"
  - Action: "Wait only when the task's text, the owner's own message, the base branch or a written rule of the repository requires it; the change's own planning files and another task's precedent do not count. When none requires it, list the point in the PR and arm auto-merge; when only the base branch does, arm auto-merge, which waits for it; else keep auto-merge off and ask in the task's T3 thread as `task-run` says"
- As the last row it moves no other: "Earlier wording" and the script in `onboarding-github.md` (`sed -n '7,8p'`) name two rows by position.

## Task 1.2

- `SKILL.md`, "Request the switch": a plan holds a merge gate only with its source quoted, linking the section below. "Ask the owner": "a gate in the plan" excepts a merge gate without a source.
- `references/care-github.md`: section "What may hold the merge" after "A covered head". Item 4 of "A care turn" applies it before it arms auto-merge or leaves it on. "Before the first hand-off" item 3 says that a wait for the owner's answer is not `pr-armed`. The section also says how it is asked (last message, pull request watched, `waiting`) whose review counts, that the question offers a review only where it counts, and what a wake without a yes does. "Ask the owner" in `SKILL.md` names this exception to the question tool.
- Tests: the texts name the sources, the two non-sources, the owner's review as a yes, a yes that holds for later heads, arming without a question when only the base branch requires approval, asking when the task requires it too, the question as last message with the pull request watched, both sentences of `SKILL.md`, that item 4 names the section, and that a wait for the owner is not `pr-armed`.

## Task 2.1

- `milestone-breakdown/SKILL.md`: two checks under "Tasks" in step 7.
- `milestone-breakdown/references/task-list-template.md`: the Rule of Design constraints.
- `feature-rfc/references/after-acceptance.md`: a bullet under "Nothing else".

## Task 3.1

Run the checks the task names.
