# Retrospective: restart-dead-or-stuck-thread

## Wins

- The dead and stuck restarts share the existing Restart writes, so only the trigger, reason and resume phase changed.
- The restart, stuck, gate, verdict and Slots decision fences are run by table-driven integration cases. The harness gives per-call `gh` answers; the suite covers the remote-head and tree read, a two-wake replay and a two-wake success where wake two derives the attempt from wake one's `restart 2`, both the live-thread and Stuck fences return `ok` on that same attempt-2 thread, and no gate or write is reached, a legacy three-line restart comment, the stop-path gate `stop` whose why comes from the same attempt's Stuck verdict, followed by that thread archived at the recheck, which returns `ok`, branch overflow and several branches before any dead classification with branch names read inside jq, the stuck liveness guard, the stop reservation in Slots, the main-checkout and snapshot-eligibility checks, and the early replacement search that runs before the resume model and any launch-only check. The main spec and the archived delta count a search-found replacement like one named in "Run thread" for the resume-phase, head and change-folder checks, keep a failed search blocked, and writes 5 and 10 skip their launch-only reads for a search-found replacement. The resume cleanliness check is asserted to live on the write 11 launch path after the search finds no live replacement. The bare-arming reply is asserted to run the `Head review stopped` guard before the hand-off, watch and report; a cleared review that pushes a new head writes the `Head review:` line and, only when the arming line is absent or bare, that line in one PR-body edit, and a completed or owner-ended entry is never rewritten; an interrupted turn reconciles the bare arming head on retry; a bare arming line with an unreviewed current head is a retry path through Monitoring/Push/Ready gate and Head review even when the stop line is gone; a merge push whose Ready gate holds is reviewed in the same turn, and only a gate that does not hold installs the watch; the cleared-stop guard runs on an open, ready pull request armed or not, an unarmed one resumes finalize's Auto-merge after the review before the hand-off, and a replacement with no line on an open, ready pull request, whatever auto-merge shows, runs the stop guard before Monitoring and then items 2 to 4 rather than finalize's step 9; and the apply shortcut writes or reconciles the bare line before resuming either stop, never takes the earlier-attempt shortcut while that line is absent or names another head, and never rewrites an entry already past arming.
- The whole-branch review found four real recovery edge cases that the task reviews did not, before any PR was opened.

## Misses

- The first apply review rounds missed stale-snapshot and archived-thread paths; the whole-branch review caught them.
- The head review found six high and two low findings across two rounds, mostly decision paths that only had wording assertions. The executable coverage above addresses the fence-level paths; the care route (including the arming line written before asking, the draft/finalize split, the cleared-stop handling, the bare-arming guard, the one-edit/reconcile rule, the interrupted-recovery retry path, the same-turn merged-head review, the shared after-review past-arming guard, the Ready-gate condition, the unarmed guard path, the no-line stop guard, the armed-or-unarmed replacement no-line path, the early-search spec sync and the write 5/10 step-body skip) and the stop-write ordering remain prose, asserted by text and the fence verdicts, not executed.

## Plan deviations

- Task 4 used the plan's Settle wording "Repair handles an open item for it" over tasks.md's "stops", because Repair now restarts when attempts remain.
- Task 3 also fixed the existing-worktree lookup for a non-reusable replacement thread, which the Task 2 review surfaced.
- Final whole-branch fixes added the live-thread predicate at every restart step, the stop-path Stuck recheck, and care entry for an already armed pull request.
- The head-review fixes moved the resume cleanliness check to the write 11 launch path after the search, added branch overflow and several-branch checks before dead classification, read branch names inside the Repair jq fence, restricted the archived care route to ready PRs and wrote the arming line before asking on an uncleared stop, and extended the fence harness and fixtures for the two-wake success, the stop-path recheck and the branch-overflow path.

## Skill/workflow compliance

- Each task used TDD or the plan's checks, a task review, and a scoped re-review after fixes.
- `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .` pass on the final head; the only warning is the pre-existing baseline warning for `skills/harness-audit/SKILL.md` (length), which does not block this change.

## Surprises

- The most dangerous failures were not in the new decision fences but at the seams: stale rereads, archived replacement threads, and a lost care watch.

## Promote candidates

- Move the `harness-audit` detail into `references/` in a separate change.
- Consider a shared attempt-normalization helper if another consumer needs `1.0`-safe attempt lookups.
