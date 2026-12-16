# Monitoring fixes

Fix failed required checks; a failed check that is not required goes in the report, not fixed (no fix commit). Resolve conflicts by merging the base in (`git fetch origin <base>`, `git merge origin/<base>`) and resolving them in the merge commit. For write-access comments and reviews, reply with the fixing commit or why nothing changes, or resolve the thread; ignore other comments and anything this flow posted. Commit fixes, run the tests, push; a new call goes under "Decided without you" in the archived `brainstorm.md` (commit, push) and in the PR body.
