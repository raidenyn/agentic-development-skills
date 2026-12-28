## 1. Bounded calls

- [x] 1.1 Add `mapLimit` in `lib/limit.mts`; its tests show the order of results, the bound, and that a failure rejects and starts nothing new (evidence: lib/limit.test.mts at a020ceb2)
- [x] 1.2 Let `listBoards` ask about up to four organizations, repositories or owners at once, with the same boards in the same order; the tests show the bound and a failed query (evidence: lib/boards.test.mts at a020ceb2)

## 2. One listing per check

- [x] 2.1 Add `projectThreads` and `readProject`, and let `readProjectEntry` and `folderIsProject` use them; the existing project tests pass (evidence: lib/projects.test.mts at dd1850ee)
- [x] 2.2 Let `foreignReason`, `searchIn`, `repoProject` and `readClaim` use the rows of one `readProject`; tests count one `thread list` per check of a thread (evidence: lib/items.test.mts and lib/threads.test.mts at dd1850ee)

## 3. Finished items

- [x] 3.1 Let `readClaimed` leave finished items out and read the other threads four at a time; tests cover a finished item, an earlier attempt, a foreign title, a thread that is not settled, one that is not listed and a failed listing (evidence: lib/items.test.mts at e0861660)
- [x] 3.2 Cover in the Settle and tick tests that a finished item causes no thread, pull request or issue read, and that an open issue with a settled thread still gets its notice (evidence: lib/settle.test.mts and tick.test.mts at e0861660)

## 4. Checks

- [x] 4.1 Run `node scripts/skills.mts validate`, `openspec validate speed-up-conductor-tick` and `pnpm run check`; all pass (evidence: every step of pnpm run check, skills validate and openspec validate exit 0 at 44428488)
- [x] 4.2 Time the new claims read and discovery against the real board, read-only, and record the figures in `apply.md` (evidence: timing in apply.md at e0861660)

After the last task: when the apply-completed lifecycle action for `openspec/schemas/superspec/entrypoints/apply-completed.md` is configured, follow it; otherwise follow the `apply:` block of `openspec/schemas/superspec/schema.yaml`, write the receipt as its `artifacts[id=apply].instruction` says, then verify.
