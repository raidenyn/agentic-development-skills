{{c}}task-publishing within {{c}}task-run: run the outline item of the issue below as an outline run, in a conductor run: finish its part of Replace outlines from its milestone's replacement table, or ask the owner; an outline is never implemented.

Issue: https://github.com/{{repo}}/issues/{{issue}}
Launch key: {{repo}}#{{issue}} attempt {{attempt}}
Attempt: {{attempt}}
Branch: {{branch}}
Board: {{boardUrl}}
Run: {{runId}}
Review model: {{reviewModel}}
Review rounds: {{reviewRounds}}

{{restartParagraph}}Load the task-run skill before the first write: it checks the worktree and writes the run mark.

This worktree is on the branch {{branch}}. Work only on it. This run changes no code, and commits and pushes nothing. Read the outline and its milestone's plan. When the plan's replacement table names the tasks that replace this outline, move the outline's blocker links to them, detach the outline from the plan item, and close the outline as not planned with a comment that links them. When the milestone is not broken down yet, or the table leaves this outline out, ask the owner as a question result. This run is done when it has closed the outline and has recorded that in the run mark as task-run says.

{{resultRules}}
