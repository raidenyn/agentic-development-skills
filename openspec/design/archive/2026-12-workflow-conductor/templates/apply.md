{{c}}openspec-apply-change {{change}} within {{c}}task-run{{applyReviewSentence}}

Issue: https://github.com/{{repo}}/issues/{{issue}}
Launch key: {{repo}}#{{issue}} attempt {{attempt}}
Phase: implement
Branch: {{branch}}
Head: {{head}}
Board: {{boardUrl}}
Run: {{runId}}
Review model: {{reviewModel}}
Review rounds: {{reviewRounds}}
Change folder: {{changeFolder}}

Load the task-run skill before the first write: it checks the worktree and writes the run mark.

Start from these files; nothing from earlier turns is available.
This worktree is on the branch {{branch}}, at {{head}} or later. Read the change folder, implement it with the skill on the first line through to its pull request, and push with `git push -u origin HEAD`. The implement phase is done when the pull request is ready and auto-merge is armed, or cannot be armed.

{{resultRules}}
