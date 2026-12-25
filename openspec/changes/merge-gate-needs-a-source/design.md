## Context

See "Design Summary" in `brainstorm.md`. The schema's auto-merge rule arms once the ready gate holds; `task-run` settles auto-merge before the first hand-off; the policy row "a gate in the plan stops for the owner's decision" makes any gate in a plan binding, also an invented one.

## Goals / Non-Goals

**Goals:**
- A pull request that nothing outside the run holds merges without the owner.
- A run that does wait for the owner says so as a question.

**Non-Goals:**
- Any change to stops for a changed direction, a changed contract or a new dependency.
- Any change to the schema copy, the conductor tool or the hooks.

## Decisions

- The rule's home is the decision policy, since it says when to decide or ask. `task-run` names the two moments where it applies: writing the plan, and settling auto-merge.
- The row on a gate in the plan keeps its wording, so no policy in another repository needs a rewording. The new row is about one kind of gate and says that planning files are no source for it.
- The new row is the last of the shipped rows, because onboarding pairs the two earlier wordings with their rows by position.
- The check belongs to item 4 of a care turn, the only place where auto-merge is turned on. The hand-off comes later, when a merge may already have happened.
- A gate of the task holds also when the base branch requires an approval: the branch accepts any writer's review, the task asks for the owner's.
- The question is the turn's last message, not a question tool call: an open tool call keeps the turn open, and an approval on GitHub would wake nobody.
- The question is asked before auto-merge is armed, when the ready gate holds and the head is covered, so the owner decides on a finished pull request.
- The planning skills already say that an accepted RFC is never edited. They now name the "Amendments" section, because older RFCs still have one and tasks kept using it.

## Risks / Trade-offs

- [A clarification merges before the owner read it] → It is listed in the pull request, it changes no decision, and a change of direction still asks.
- [While the question is open the conductor's tick sees an unarmed pull request, and sends one "continue" and later one notice] → Each comes once per state, and without a yes the thread arms nothing. The tool stays unchanged.
- [A repository's policy lacks the row] → `task-run` states the rule itself in `care-github.md`; the row arrives with the next onboarding.
