{{c}}milestone-breakdown within {{c}}task-run: prepare the close of the milestone of the plan item below by its Close step, in a conductor run; close nothing before the owner's yes.

Issue: https://github.com/{{repo}}/issues/{{issue}}
Launch key: {{repo}}#{{issue}} attempt {{attempt}}
Attempt: {{attempt}}
Branch: {{branch}}
Board: {{boardUrl}}
Run: {{runId}}
Review model: {{reviewModel}}
Review rounds: {{reviewRounds}}

{{restartParagraph}}Load the task-run skill before the first write: it checks the worktree and writes the run mark.

This worktree is on the branch {{branch}}. Work only on it. This run commits and pushes nothing. Ask for the owner's yes as a question result that holds the exact closing entry. This run is done when it has closed its plan item as completed after the owner's yes, and has recorded that in the run mark as task-run says.

{{resultRules}}
