Planning: detailed

# Speed up the conductor tick: implementation plan

**Goal:** a tick spends no time on items whose issue is closed and whose thread is settled, and fewer, bounded calls on the others.

**Architecture:** the check that verifies a repository's T3 project returns the thread listing it made, so its callers need no second one. `readClaimed` uses that listing to leave finished items out. One helper bounds the calls that run at once.

**Tech Stack:** strict erasable TypeScript, `node:test`, Node built-ins only.

**Spec:** `specs/conductor-rules/spec.md`, `specs/conductor-tick/spec.md` and `design.md` in this change.

## Global constraints

- All paths below are under `modules/execution/src/conductor/`. Never edit `dist/` or `.agents/harness/`; the conductor has no `tool.json`.
- Type-only declarations go in `lib/conductor.types.mts`. A function stays under a complexity of 15 and 80 lines.
- Unit tests start no program and assert on no wall-clock time. Test one file with `node --disable-warning=ExperimentalWarning --import ./tests/support/unit-preload.mts --test <file>` from the repository root.
- The limit of calls at once is 4. Step names of the tick do not change, so a run that is replayed finds its steps.

## Review focus

- The listing fails or the project is not verified: closed items are read as before, and the tick does not fail (3.1).
- "Run thread" names a settled thread of an earlier attempt: not finished (3.1).
- "Run thread" is empty: not finished, no listing needed (3.1).
- A call fails while others run: the result is the failure, and nothing new starts (1.1).
- An open issue with a settled thread: the notice is still sent (3.2).

## Order

Task 1 stands alone. Task 2 adds `readProject`, which task 3 needs together with `mapLimit` of task 1. After each task the tree is green; a tick between tasks 2 and 3 is only a little faster.

## Task 1: bounded calls

**Files:** create `lib/limit.mts`, `lib/limit.test.mts`; modify `lib/boards.mts`, `lib/boards.test.mts`.

**Produces:** `CALLS_AT_ONCE = 4` and `mapLimit<T, R>(items: readonly T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]>`.

- [ ] Write `lib/limit.test.mts`, with runs held open by promises the test resolves: results come in the order of the items although they finish in another; of 12 items never more than 4 run at once and all run; an empty list gives `[]`; when the first of 6 items rejects at limit 2, the call rejects with that error and no item starts after it. Run it: it fails, the module is missing.
- [ ] Write `mapLimit`: `min(limit, items.length)` workers take the next index until none is left or one has failed. Run the test: it passes.
- [ ] In `lib/boards.test.mts` add: with nine reachable repositories, never more than four `gh` calls run at once and more than one does; the boards equal those of the same world asked before. A world with one repository is what `fakeGitHub` offers, so the test wraps `w.deps.gh` and answers `viewer.repositories` with nine names itself. A failure of one repository's query rejects the listing.
- [ ] In `listBoards` and its helpers, replace the three loops over organizations, repositories and owners by `mapLimit`, then add the answers to the map in the order of the loops. Run both test files.
- [ ] Commit `perf(execution): ask about several repositories at once in the board discovery`.

## Task 2: one listing per check

**Files:** modify `lib/keeper.mts`, `lib/projects.mts`, `lib/items.mts`, `lib/switch.mts`, `lib/thread-facts.mts`, `lib/restart-read.mts`, `lib/server.mts`, `lib/conductor.types.mts` and their tests.

**Produces:**
- type `ListedThread = { id: string; title: string; projectId: string; settled: boolean }` and `RepoProject = { folder: string; threads: ListedThread[] }`;
- `lib/server.mts`: `listedThreads(body: unknown): ListedThread[]`, which throws a `CommandError` when the body is not a list;
- `lib/keeper.mts`: `projectThreads(t3, folder): Promise<ListedThread[] | null>`, null for T3's own "no project matches"; `folderIsProject` is whether it is not null;
- `lib/projects.mts`: `readProject(deps, store, repo): Promise<RepoProject | null>`, with the store failure thrown as today; `readProjectEntry` returns its folder; `checkFolder` keeps its signature;
- `lib/items.mts`: `projectIdOf(threads: ListedThread[]): string | null`; `foreignReason(item, thread, project: RepoProject | null): string | null`, which throws `no verified T3 project for <repo>` for null.

- [ ] Change the test of `projectIdOf` to rows. Add to `lib/items.test.mts`: `itemThread` for a live thread makes exactly one `thread list` call, and so does the search by launch key. Add to `lib/threads.test.mts`: the facts of one open claim make exactly one. Run: they fail with two and three.
- [ ] Implement the functions above. `searchIn` filters the rows by exact title. `readClaim` reads the project once, on first use, and hands it to `foreignReason` and `workOf`; it still lists nothing when neither needs it. `readSwitch`'s `repoProject` uses `readProject`. `readPlace` in `lib/restart-read.mts` reads the project with `readProject` and hands it on to `foreignReason`; its `checkOther` keeps a fresh listing.
- [ ] Keep `threadsTitled` and `launchKeyThreads` as they are: a write follows their callers, which need a fresh listing.
- [ ] Run the unit tests of the module; they pass. Commit `perf(execution): list the threads of a project once per check`.

## Task 3: finished items

**Files:** modify `lib/items.mts`, `tick.mts`, `tests/support/conductor/tick-ctx.mts` and `tests/support/conductor/fake-driver.mts` (both under `modules/execution/`), and the tests of items, settle and tick.

**Consumes:** `mapLimit`, `readProject`, `ownThread`.

**Produces:** `readClaimed(deps: Deps, store: Store, board: BoardRead, agent: string): Promise<ClaimedItem[]>`.

- [ ] Let the fake `thread list` print `settled` for each thread, and `tickCtx` pass `w.store`.
- [ ] Tests in `lib/items.test.mts`, on a closed issue whose thread is settled: it is no claim and no `thread show` runs. It stays a claim when the thread is not settled; is titled `o/r#7 attempt 1` with "Attempt" 2; is titled `o/r#9 attempt 1`; is not listed because it is archived; when "Run thread" is empty; when `thread list` exits 1; and when the store holds no project. An open issue with a settled thread stays a claim. Of twelve unsettled claims at most four `thread show` run at once. Run: they fail.
- [ ] Implement: take the claims as today; for each repository with a closed claim that has a "Run thread", read the project, a failure counting as null; leave out each item the listing shows finished, by `ownThread`, whose first parameter narrows to `Pick<ThreadShow, 'id' | 'title' | 'branch' | 'projectId' | 'archived'>`, with the thread's own project id, a null branch and `archived: false`; read the threads of the rest with `mapLimit`. The two steps of `tick.mts` pass `io.store`.
- [ ] In `lib/settle.test.mts`, replace the test of the settled thread by two: closed with a settled thread gives no result, no step and no GitHub call of Settle; open, merged ten minutes ago, with a settled thread gives one notice, the detail `merged without closing its issue`, action `already-settled` and no `organize` step.
- [ ] In `tick.test.mts` add a whole timer tick over a closed, settled item: no `thread show`, no `issue view` and no `pulls?state=closed` call runs, and the phases are those of the idle board.
- [ ] Run the unit tests of the module; they pass. Commit `perf(execution): leave finished items out of the claims a tick reads`.

## Task 4: checks

- [ ] Run `node scripts/skills.mts validate`, `openspec validate speed-up-conductor-tick` and `pnpm run check`; all exit 0.
- [ ] From the source tree, with real callers and a store read from T3's state, time `listBoards` and `readClaimed` once on `https://github.com/users/raidenyn/projects/4`. Both only read. Compare with 13 s and 37 s and record the figures in `apply.md`.
