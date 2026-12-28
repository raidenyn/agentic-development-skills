## Context

`readClaimed` (`lib/items.mts`) returns the board's claims with their threads, twice per tick: before Repair and after Settle. It starts one `t3 thread show` per claim, all at once. A claim is an open item of the agent, or an item closed in the last 7 days with a thread or an attempt. Repair and the thread table skip closed items, so only Settle looks at them.

`readProjectEntry` (`lib/projects.mts`) verifies the stored folder with `git` and `t3 thread list --project <folder>` and throws the listing away. `foreignReason`, `searchIn` (`lib/items.mts`) and `repoProject` (`lib/switch.mts`) then run the same listing again for the project id. `readClaim` (`lib/thread-facts.mts`) runs it a third time through `workOf`.

`listBoards` (`lib/boards.mts`) awaits one GraphQL query after another.

## Goals / Non-Goals

**Goals:**
- A tick over a board with only finished closed items makes no `t3 thread show`, pull request or issue read for them.
- One listing per item check, and a bound on simultaneous calls.

**Non-Goals:**
- Conducting several boards at once, or changing the tick's order, lock or pace.
- Merging the preflight's board read with the one after it.
- Caching anything between steps or ticks.

## Decisions

1. **The project read returns its listing.** `readProject(deps, store, repo)` in `lib/projects.mts` returns `{ folder, threads }` or null, where `threads` are the rows of the listing that verified the folder. `readProjectEntry` stays as its folder, for the callers that need no thread. `folderIsProject` becomes a view on `projectThreads`, which returns the rows or null. A failed listing still throws.
2. **The project id and the launch-key search read those rows.** `projectIdOf(threads)` and the exact-title filter become pure functions, so `foreignReason`, `searchIn` and `repoProject` make one listing. The restart read (`lib/restart-read.mts`) hands its project to `foreignReason` too. `readClaim` reads the project at most once and hands it to both of its users. The searches of Claim, Start, Restart and the launch keep their own fresh listing, because a write follows them.
3. **A finished item is dropped in `readClaimed`.** It takes the store, reads the project of each repository that has a closed claim with a "Run thread", and drops an item when the listing holds that thread, settled, and `ownThread` accepts its title for the current attempt. `ownThread` takes only the fields it reads; a listed row counts as not archived, since T3 lists no archived thread. Any doubt keeps the item, a failed project read included, so Settle still reports it as today.
   - Alternative: a skip inside Settle. It keeps the reads of 55 threads, twice.
4. **One helper bounds simultaneous calls.** `mapLimit(items, limit, run)` in `lib/limit.mts` keeps the order of the results, starts nothing new after a failure and rejects with it. `readClaimed` and `listBoards` use it with a limit of four.
5. **Discovery keeps its order.** Results are added to the map in the order they are added today, so the board that wins a duplicate is the same one.

## Risks / Trade-offs

- [An issue reopened between the two board reads of a tick] → the second read returns it as an open claim, and the thread table may judge it in that tick, where today Settle has marked it handled. The window is the time between the reads, and from the next tick on Settle covers it as today.
- [A settled thread on another branch than the claimed one is no longer reported] → nothing could be settled for it; every unsettled foreign thread is still reported.
- [T3 shortens its listing some day] → an absent thread keeps the item a claim, which costs time and loses nothing.
- [GitHub's secondary rate limit] → four queries at once is far below it, and a failed listing ends the tick with no write, as today.
