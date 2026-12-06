# Retrospective: keep-task-thread-on-pull-request

## Wins

- Task reviews caught real defects before the branch review: two test-helper contract breaks in Task 2, a success/failure path ambiguity in the Care step in Task 4, five routing/recovery contradictions in `care-github.md` in Task 6, and three conflicting top-level directions in Task 7. Every finding was fixed and re-reviewed to 0 critical/high.
- The documented fences are executable proof: `switch-care.test.mts` runs the half-done fence, the decision fence, the Care write and the `phase-unknown` check against a stub `gh`; `judge.test.mts` pins the implement-report ranks. `pnpm run check` is green on the final head (1007 unit + 1000 integration tests).
- The whole-branch review agreed across files: the care report, the watch, the answer order, the fix bound and the `phase-unknown` handling cohere. It returned 0 critical/high.

## Misses

- The first whole-branch review attempts ran on the run mark's cell (`opencode/openai/gpt-6.2-sol#medium`) and failed twice on a provider usage limit; the owner then named Opus, which completed the review. The switch cost time and one wasted fallback launch.
- Two Opus invocations overlapped on one output directory, deleting the first answer; the second was kept. Only one launch should have run.
- Task 6's first commit lost the attribution trailer; the implementer amended it later. The trailer should be checked at commit time.

## Plan deviations

- Task 5's main-spec sync is deferred to finalize step 6 (archive), which is what design §6 calls "the main spec at implementation".
- The fix wave also fixed two deferred minors (`run-github.md:1306` wording and the full `item-edit` assertion), as the whole-branch reviewer recommended.
- Two residual low notes after the re-review were ruled on and parked (the `SKILL.md` re-sent-apply summary omission and the reply-instruction placement), because the final-review rule allows no second fix wave; both are recorded under "Decided without you" in `brainstorm.md`.

## Skill/workflow compliance

- One branch, one change folder, no force-push, Conventional Commits with the session trailer.
- Subagent-driven development with a task review and a fix loop per task; the Review rule's apply section for reviewers, including the owner's Opus instruction.
- No background command was left running across a hand-off; the reviewer runs were the only background work, and each ended before the next step.

## Surprises

- The ChatGPT-backed reviewer hit a hard usage limit mid-branch, which is invisible until the first round of the whole-branch review.
- `runFence` initially interpreted JavaScript replacement tokens (`$&`); the fix used a replacement callback. A small helper detail with a large blast radius for later tasks.

## Promote candidates

- Add a commit-message trailer check to the task-run fix loop, so an amended commit is caught before the review.
- Give each reviewer run its own output directory by construction, so an accidental re-launch cannot overwrite a completed answer.
