# Retrospective

## Wins

- The cause of each of the six complaints was found in the text before anything was rewritten: a size rule stated as counts (task-sizing), outlines written for work that a later breakdown writes again (rfc-breakdown), a title that named the document and not the outcome, a Status rule that read "blocked means Backlog" while the runner already reads blocker links, a spike phase that existed as a task kind, and contracts carrying a stability level that made every detail a promise.
- A text test (`planning-texts.test.mts`) was written first and failed 0 of 6 on the old texts.

## Misses

- The review of the finished work needed all 8 rounds and found a high finding in each (9, 7, 4, 3, 4, 2, 1, 1). Most were second-order effects of the new rules on paths the first rewrite had not walked: restarted unattended runs, older boards, work moved between milestones, a condition confirmed while a blocker is open.
- The round 8 finding was fixed after the cap and is not reviewed by a further round.
- Review rounds were given the range `bd1d2ad9..HEAD`, the merge base with a stale local `main`. The true base is `dfd20834`. The reviewers were pointed at the planning skills, so the extra commits in that range did not change what they read.

## Plan deviations

- Three rules were added by the review and are in the specs and skills, not in `design.md`: a release of an older board on the owner's request, a milestone already broken down keeps its files when the RFC is broken down again, and a task that must be verified or rolled back alone may stand alone.

## Skill/workflow compliance

- Planning was reviewed in batch mode, 3 rounds, clean. Apply ran direct. The owner named the reviewer and the cap for the finished work.
- The round 8 fix was made after the cap, where the procedure says to change nothing and list the finding as open. It is listed, with the reason, under "Decided without you".

## Surprises

- "Ready" was safe all along: the runner skips a Ready item with an open blocker. The old texts held items in Backlog for a reason the code had already removed.

## Promote candidates

- When a rule about item state changes, walk every path that writes that state (first publish, later publish, restart, unattended run, older board) before the first review, as a checklist in the plan.
- Give reviewers the merge base with `origin/main`, not with a local `main`.
