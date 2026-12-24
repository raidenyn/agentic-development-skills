# A planning item in unattended mode

How `rfc-breakdown` runs a planning item when no person sits at the session, as [SKILL.md](../SKILL.md#unattended-mode) says. The run runs the item's Steps by Continue, with each breakdown skill's "Unattended mode" section, and ends when its planning item is closed. These sections win over any owner wait written in the item's own Steps or "Done when", so items published by an earlier version run too.

The runner gives the item and the board, the attempt and, from attempt 2, the earlier worktree, the review model, the number of review rounds, a way to ask the owner that waits for the answer, which accounts' text it trusts, and a worktree at the default branch's head.

## Tasks folder

Keep it in the worktree and out of commits through `$(git rev-parse --git-path info/exclude)`, so `git status --porcelain` stays empty. When it is not in the worktree, first add its path to that exclude file, then copy it from the earlier worktree the runner names ([A later attempt](#a-later-attempt)), else restore it with `task-publishing` Restore. The default path is `openspec/design/<rfc-slug>/tasks/`, `<rfc-slug>` from the item's key, such as `openspec/design/saved-searches/tasks/`. The exclude file lives in the clone's common directory, so the line covers every worktree and is left in place. A tasks folder that `git ls-files` shows as tracked is asked about before the first write.

Every item restored from the tracker is checked against the accounts the runner trusts, or, when it names none, the account the run writes with and the owner of the item's repository: its author and every editor of its body (`userContentEdits` with `totalCount`) are among them, and the edit history is complete. An item that fails is asked about and is never used as written.

## The review

The independent review's reviewer is the reviewer selection operation's choice (`openspec/schemas/superspec/entrypoints/reviewer-selection.md` when present, else the Review rule in `openspec/schemas/superspec/rules/review.md`): the runner's review model, else a separate child on the session's model. Run it as a separate child for the number of rounds the runner gives. Its records (reviewer, rounds, outcome and open findings) go into the milestone plan's checks (`00-plan.md`) and the run's last message.

## Questions

Only the session the runner started asks and publishes. A child session or a reviewer in the same worktree returns its questions and findings to that session.

Every stop or question of the three skills that is for the person, for example `milestone-breakdown` › Before you start, the "Stop and ask the person" list of Continue, and `task-publishing` › Input and Publish steps 2 and 3, a spike too large to run during the breakdown included, is asked through the runner and waited for, never a plain stop.

- Copy the question and the answer to `conductor-questions.md` beside the milestone's `00-plan.md` in the tasks folder, as `### <YYYY-MM-DD>: <title>` entries, in place of a brainstorm file. A question asked before the folder exists is written there once it does. The file is the run's own record and is published nowhere; `00-plan.md` holds only what an answer decided, as part of the plan.
- The tasks that wait on a question are not written, and nothing is published, until it is answered.

## No repository work

Make no commit, no push and no pull request. The only board and issue writes are those of `task-publishing` (Publish, Publish a breakdown), the close of this run's own planning item as the last one, and the dry-run comment on that item, as often as the run needs. A question is never one of them.

## The item's state

Read it before the first tracker write of Publish and of Publish a breakdown, and after the last step of Publish a breakdown, which closes the item: `gh issue view <issue> --json state,stateReason`. A run whose item is closed ends.

- A read that fails before a tracker write is retried once, then asked: no tracker write and no end of the run.
- Closed before the run's own close of it, whatever the reason: no further tracker write, say that the item was closed before the run finished, and end.
- Closed as completed after the run's own close (`CLOSED` and `COMPLETED`): retire the file as Continue step 7 says, and end.
- Closed for another reason after the run's own close: say that the owner closed the item for that reason, and end.
- A failed read after the run's own close, or the item still open after it: the run does not end. Repeat Publish a breakdown, which continues at the first step not yet true, and ask the owner when the close fails again.

## A later attempt

Attempt 2 or more runs in a new worktree. When the tasks folder is not in it, copy the folder from the earlier worktree the runner names, `conductor-questions.md` included, and never restore over it; restore only when neither worktree holds it. A folder that is in neither while the tracker shows the milestone partly published (new tasks published while its planning item is still open) is a question, never a new slicing. When the copied folder holds the full plan and the task files the earlier attempt wrote, do not break the milestone down again: a second slicing gives new keys to tasks that may be published already. Check that every published task of the milestone has its file with the same key, then run Continue step 4 on the files as they are, with its independent review, because nothing in the folder proves that the earlier attempt finished them: a check can be repeated, a slicing cannot. A finding is fixed in the file that has it, under its key. Then go on at step 6. When it is unclear whether the files are the finished breakdown (a short plan next to task files, a key on the board with no file), that is a question. `task-publishing` runs are repeatable and continue at the first step not yet true.

Its dry run is not a question when it shows only creations, the breakdown's own changes (Publish a breakdown from its second step on), and the earlier attempts' own work: items carrying keys this breakdown wrote, with the bodies it wrote, as the earlier dry-run comments on the item list them. Anything else is a question. "An earlier run stopped half-way and it is unclear what was written" stays a question.
