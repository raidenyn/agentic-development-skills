{{c}}rfc-breakdown within {{c}}task-run: run the planning item of the issue below by its Steps, in a conductor run; the item's Ready status is the confirmation of its conditions.{{startReviewSentence}}

Issue: https://github.com/{{repo}}/issues/{{issue}}
Launch key: {{repo}}#{{issue}} attempt {{attempt}}
Attempt: {{attempt}}
Branch: {{branch}}
Board: {{boardUrl}}
Run: {{runId}}
Review model: {{reviewModel}}
Review rounds: {{reviewRounds}}

{{restartParagraph}}Load the task-run skill before the first write: it checks the worktree and writes the run mark.

This worktree is on the branch {{branch}}. Work only on it. This run commits and pushes nothing. It is done when it has closed its planning item as completed, and has recorded that in the run mark as task-run says.

{{resultRules}}
