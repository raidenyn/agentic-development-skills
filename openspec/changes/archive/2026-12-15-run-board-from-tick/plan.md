# Run the board from the tick Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development
> to implement this plan task-by-task.

**Goal:** A second T3 workflow, `project-conductor-tick`, conducts every board that names this server from a 10 minute timer and a GitHub webhook, in code, and the task run gains admission, owner questions, takeover, stop codes and restarts.

**Architecture:** The tick is a pure generator of operations (`src/conductor/tick.mts`), driven by the same adapter as the task run (`engine.mts`), so every test runs on the fake driver in `tests/support/conductor/`. Each concern is a module of plain functions over the injected `Deps` under `src/conductor/lib/`. All state that decides who conducts a board stays on the board; the server store holds only per-run and per-repository records.

**Tech Stack:** Strict erasable TypeScript (`.mts`), Node built-ins only, T3 0.1.15 workflow engine, `gh` and `t3` through the injected callers, Biome.

**Spec:** `openspec/changes/run-board-from-tick/specs/conductor-tick/spec.md`, `specs/conductor-workflow/spec.md`, `specs/task-run-thread/spec.md`, with `design.md` (D1 to D13) and `tasks.md`. Each plan task names the `tasks.md` items it covers; tick them there as they are done.

## Global Constraints

- Test first: every code step starts with the failing tests named after the spec scenarios. Tests use the fake driver, injected `Deps` and the injected clock (`tests/support/clock.mts`); none starts an outside program or reads wall-clock time.
- Run one file with `node scripts/unit-tests.mts "src/conductor/lib/<name>.test.mts"`; the fast loop is `pnpm run test:unit`; the full gate is `pnpm run check`.
- Biome limits: a function has at most 80 lines and cognitive complexity 15. Never raise a limit or add a suppression.
- Erasable syntax only; type-only declarations go into `src/conductor/lib/conductor.types.mts` or inside a type.
- Never edit `skills/project-conductor/assets/` by hand: run `pnpm run build`. `src/conductor/` has no `tool.json` and gets no version bump; the workflow's own `version` in `conductor.mts` goes up once.
- No new dependency.
- The webhook secret never appears in a journaled step value, a log, a notice, a thread or command output. The hook URL is redacted everywhere but `register-hook`'s own output.
- The tick never writes to a board whose `conductor` value is not `server:<this server's id>`. Every write is its own step after a fresh read that the board names this server.
- Store entries, all under `project-conductor/`: `claim/<run id>`, `cancel/<run id>`, `keeper`, `project/<repo>`, `run/<run id>`, `notice/<run id>`, `restart/<restart comment id>`, `webhook/refused/<time>`, `webhook/repo/<repo>`, `webhook/hook/<hook id>`, `webhook/origin`, `triggers/<repo>`.
- Lock pool: `project-conductor/board/<canonical board URL>`, limit 1. Canonical URL: `https://github.com/users/<login>/projects/<n>` or `https://github.com/orgs/<login>/projects/<n>`, login lowercased, plain number.
- Fixed values: timer `every("10 minutes")`; webhook name `github`; delivery age 10 minutes; coalescing 120 seconds; idle limit 60 minutes; pause limit 60 minutes after the last failed attempt once the retries are used up; hold bound 24 hours; wait for a cancelled run 10 minutes; restart command wait 10 minutes.
- Commits follow Conventional Commits (`feat(project-conductor): …`), one per plan task, after its tests pass.

## Review Focus

- A board URL typed with a view suffix, another letter case or leading zeroes must use the same lock (Task 2 tests).
- A webhook delivery with a missing or malformed `closed_at`, or a signature header of another length, must be refused without an exception (Task 9 tests).
- A thread whose state cannot be read must count as in use, never as free (Task 12 tests).
- A cancel whose reason does not match the stored nonce must be read as the owner's, also when a stale entry is left over (Task 5 tests).
- A label event list that cannot be read must keep `blocked`, never remove it (Tasks 7 and 8 tests).

---

## Task 1: Probes (tasks.md 1.1)

The engine probes and both spikes ran before this plan (2026-12-14, T3 0.1.15); design D2, D4, D9, D9a and D10 hold what they found, and no stop condition fired. Facts every later task builds on:

- `start(definition, payload, { key, subject })`, `runs(query)`, `cancel(runId, reason)` and `signal(address, value)` run only inside a `step`; `start` has no tag option and takes the definition object.
- A step returns a JSON value; a step that returns nothing pauses the run. Map `cancel` and store updates to `null`.
- `runs` returns `id, workflow, key, title, status, detail, tags, subject, startedAt, endedAt` and no pause time. A queued run is `waiting` with detail `queue <pool>`; a paused run is `paused` with detail `<step>: <error>`. `pauses`, `resumesAt` and `updatedAt` come from `t3 workflow show <id> --json`.
- A paused run leaves its pool and queues again on resume.
- `onEnd(payload, { id, outcome, reason })`: `reason` is the text given to `cancel`.
- The webhook payload's `body` is the raw text; a GET on the hook also starts a run.
- No code route archives or settles a thread or lists projects: Task 10's helper turn does.

- [ ] **Step 1:** Copy the facts above and design D2's list into the pull request report.

## Task 2: Keys and the canonical board (tasks.md 2.1)

**Files:** Modify `src/conductor/lib/run-key.mts`, `src/conductor/lib/run-key.test.mts`.

**Interfaces (produces):**
- `canonicalBoard(url: string): { kind: 'users' | 'orgs'; login: string; number: number; url: string } | null`
- `boardPool(url: string): string` returning `project-conductor/board/<canonical url>`
- `runKey(i, tryNumber?: number): string`: plain key for try 1, `<key> try <k>` from 2
- `restartKey(repo: string, issue: number, attempt: number, commentId: number, tryNumber: number): string` returning `<repo>#<issue> attempt <n> restart <id> try <k>`
- `runNaming` uses `canonicalBoard(...).url` as the tag.

- [ ] **Step 1:** Write failing tests: `…/projects/6/views/1/` and `…/Projects/006` of one owner give one pool; a non-board URL gives `null`; `runKey` with try 2 ends in ` try 2`; `restartKey('o/r', 7, 2, 123, 2)` is `o/r#7 attempt 2 restart 123 try 2` ("Restart started again by the owner"); "Board URL with a view" gives the plain tag.
- [ ] **Step 2:** Run the file; expect failures for the missing exports.
- [ ] **Step 3:** Implement the four functions.
- [ ] **Step 4:** Run the file; expect a pass. Commit.

## Task 3: Operations and the fake engine (tasks.md 2.2)

**Files:** Modify `src/conductor/lib/conductor.types.mts` (`Op`, `T3Api` with `within`, `start`, `runs`, `cancel`, `signal`, `skip`, `store.entries` and the `every` and `webhook` trigger constructors; `RunEnd` gains `{ outcome: 'skipped'; reason: string }`), `src/conductor/lib/ops.mts`, `src/conductor/engine.mts`, `src/conductor/conductor.mts`, `tests/support/conductor/fake-driver.mts`, `tests/support/conductor/fakes.mts`; create `src/conductor/lib/store.mts`; test `src/conductor/lib/ops.test.mts`, `src/conductor/lib/store.test.mts`.

**How code reaches the store and the run list (one contract for every later task):**
- `Store = { get(key), put(key, value), delete(key), update(key, fn), entries(prefix) }` and `RunsReader = (q: { workflow: string; tag?: string; keyPrefix?: string; statuses: string[] }) => Promise<RunInfo[]>`.
- The engine binds both per step with the step's context, generalising today's `withStore`: a step's closure is `run: (io: { store: Store; runs: RunsReader }) => Promise<T>`. `endRun` binds the same pair for `onEnd`.
- A promise function that needs them takes `io` as an argument beside `deps` (`readInUse(deps, io, …)`, `proveRestart(deps, io, …)`); it never reaches for a global.
- The command line gets a second `Store` in `lib/store.mts` over `t3 workflow store list|set|delete` and a `RunsReader` over `t3 workflow list` (status, tag and subject only). Command-line code never uses `update` or `keyPrefix`: a command that needs either starts a tick.

**Interfaces (produces), each a generator helper in `ops.mts` yielding a new `Op` variant:**
- `within<T>(pool: string, body: () => Generator<Op, T, unknown>): Generator<Op, T, unknown>` (limit 1)
- `startRun(op: { workflow: string; payload: unknown; key: string; subject: string }): Generator<Op, { runId: string } | { failed: string }, unknown>`
- `listRuns(op: { workflow: string; tag?: string; keyPrefix?: string; statuses: string[] }): Generator<Op, RunInfo[] | { failed: string }, unknown>` with `RunInfo = { id, key, title, status, detail?: string, tags: string[], startedAt: string, endedAt?: string }`, the fields the engine returns; `detail` is `queue <pool>` for a queued run and `<step>: <error>` for a paused one. The pause times are not in it: `pauseOf(deps, runId): Promise<{ pauses: number; resumesAt: string | null; failedAt: string } | null>` in `lib/server.mts` reads them from `t3 workflow show <id> --json` (`updatedAt` is the failure time). If a hold wait cannot be told from a turn's wait, the run marks `holding` in its run record and the tick reads that.
- Every helper below that runs in a step takes a `name: string` as its first argument, before the argument shown (`startRun(name, op)`, `listRuns(name, op)`, `cancelRun(name, op)`, `signalRun(name, op)`, `awaitEnd(name, op)`) (the journal key; the tick numbers names inside its loops). `awaitEnd` is a generator in `ops.mts` over `listRuns` and `sleep` with numbered names, not a primitive. `skip` is mapped like today's stop
- `cancelRun(op: { runId: string; reason: string }): Generator<Op, boolean | { failed: string }, unknown>`
- `signalRun(op: { workflow: string; channel: string; value: unknown }): Generator<Op, { failed: string } | null, unknown>`: `null` on success, since a step that resolves to nothing pauses the run.
- Every helper below resolves to its value or to `{ failed: string }`; no caller may ignore the failure variant.
- `awaitEnd(op: { runId: string; minutes: number }): Generator<Op, boolean, unknown>`
- `skip(reason: string): Generator<Op, RunEnd, unknown>`

- [ ] **Step 1:** Write failing tests on the fake driver: two generators interleaved on one pool run one after the other; `startRun` is listed by `listRuns`, as `waiting` with detail `queue <pool>`, before it executes; a generator that pauses inside a pool lets the next one in; `cancelRun` hands its reason to the cancelled run's end; a `runs` call that fails inside a `within` ends the board's part with a value and leaves no run paused; `update` is atomic for two writers.
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Add the `Op` variants and helpers; map them in `engine.mts` (`within` to `T3.within(pool, { limit: 1 }, drive(sub))`, the others to their primitives inside a `step` with a catch-all that turns a failure into `{ failed: string }`); give every helper a failure variant (`listRuns`, `startRun`, `cancelRun`, `signalRun` and the store calls); extend the fake driver with a scheduler that interleaves generators (`driveBoard(world, scripts[])`) and a switch that makes one primitive fail.
- [ ] **Step 4:** Run; expect a pass. Commit.

## Task 3a: Board-wide reads and the fake GitHub

**Files:** Modify `src/conductor/lib/board.mts`, `src/conductor/lib/board.test.mts`, `src/conductor/lib/github.mts`, `src/conductor/lib/conductor.types.mts`, `tests/support/conductor/fake-github.mts`, `fake-github.test.mts`.

**Interfaces (produces):**
- `BoardRef = { url: string; id: string; owner: string; number: number }`
- `BoardRead = { ref: BoardRef; readme: string; fields: BoardFields; items: BoardItem[]; milestones: { title: string; open: boolean }[]; truncated: boolean }`
- `ItemRead = { item: BoardItem; comments: IssueComment[] | null; labelEvents: LabelEvent[] | null; runs: RunInfo[]; records: { runId: string; record: RunRecord }[]; thread: ThreadShow | 'missing' | 'archived' | 'unknown' | null }`
- `ThreadShow` gains `settled: boolean`, `status: string`, `worktreePath: string | null` and `projectId: string`, decoded by `threadShow` in `lib/server.mts`, which today decodes neither; the slot count, Settle's read-back and the restart's wait for `running` use them, with a test.
- `IssueComment = { id: number; author: string; body: string; createdAt: string }`; `LabelEvent = { actor: string; label: string; action: 'labeled' | 'unlabeled'; createdAt: string }`
- `readBoardItems(deps: Deps, board: string): Promise<BoardRead>` (one paged query, conductor-wake's "Board read in one query")
- `readComments(deps, repo, issue): Promise<IssueComment[] | null>`; `readLabelEvents(deps, repo, issue): Promise<LabelEvent[] | null>` (`null` when unreadable or a full page)
- `postComment(deps, repo, issue, body): Promise<number>`; `addLabel`, `removeLabel`, `createLabel(deps, repo, …): Promise<void>`
- `readHooks(deps, repo): Promise<Hook[] | 'forbidden'>`; `writeHook(deps, repo, hook): Promise<'ok' | 'forbidden'>`
- `boardWorld()` in the fake driver: threads by id with the states live, settled, archived and unreadable, `thread send`, `thread archive` and `workflow hooks --json`; `state.item` stays the first item, so the #187 tests are unchanged.
- Fake state: several boards and items, comments, label events, hooks, milestones, and a `competing(call, change)` hook that applies a change just before a named call.

- [ ] **Step 1:** Write failing tests: a board of 120 items is read over two pages and named once each; an unreadable label event list gives `null`; each write is recorded by the fake; `competing` changes the state between a read and a write.
- [ ] **Step 2:** Run both test files; expect failures.
- [ ] **Step 3:** Implement the reads and writes and extend the fake.
- [ ] **Step 4:** Run; expect a pass. Commit.

## Task 4: Payload variants, run record, stop codes (tasks.md 2.3 to 2.5)

**Files:** Modify `src/conductor/lib/conductor.types.mts` (`SchemaApi` gains `Union`), `src/conductor/lib/result.mts` (`payloadSchema`) and its test, `src/conductor/conductor.mts` (`version`), `src/conductor/task-run.mts`, `src/conductor/lib/ledger.mts`, `src/conductor/engine.mts` (`endRun` writes the run's end), `src/conductor/lib/claim.mts` (`runOwned`), `tests/support/conductor/fake-driver.mts`; create `src/conductor/lib/run-record.mts`, `src/conductor/lib/run-record.test.mts`, `src/conductor/task-run-stops.test.mts`.

**Interfaces (produces):**
- `RunInput` becomes `OrdinaryInput | RestartInput`; `RestartInput = { board, repo, issue, attempt, project, resume: 'plan' | 'implement' | 'care', restart: number, branch: string, worktree?: string, takeoversSeen?: number[], admittedBy?: string }`; `isRestart(i: RunInput): i is RestartInput`.
- `type StopCode = 'takeover' | 'owner-stop' | 'guard' | 'before-claim' | 'turn-failed' | 'thread-stopped' | 'question-withdrawn' | 'pr-closed' | 'switch-failed' | 'check-failed'`; `stopRun(runId: string, reason: string, code: StopCode)`, whose record step is named `stop-record`.
- `RunRecord = { board, repo, issue, attempt, ready?: string, restart?: number, launchKey, facts?: ClaimFacts, acquired: string[], threadId?: string, isRestart: boolean, claim: 'none' | 'partial' | 'complete', outcome?: string, stopCode?: StopCode, cancelPurpose?: string, ownerCancel?: boolean, ownerStop?: boolean, takeover?: boolean, labelDecision?: 'removed' | 'kept', release?: ReleaseProgress }`
- Ledger fields used by later tasks, added here: `question?`, `restartLabel?: 'held' | 'foreign'`, `established: string[]`, `labelDecision?: 'removed' | 'kept'` (their meaning is in Tasks 7 and 8).
- `recordKey(runId: string): string`; `readRecord(store, runId)`; `patchRecord(store, runId, patch)`; `recordDeletable(record, item, superseded: boolean): boolean`.

- [ ] **Step 1:** Write failing tests: the schema refuses `ready` with attempt 2, `resume` without `restart`, a payload with neither; "Stopped run, ledger gone", "Record during a leftover release" ("Cancelled for release" and "Owner's cancel" are written in Task 5, which builds the purposes); `task-run-stops.test.mts` drives the run to every stopped exit and asserts one code of the list per exit ("Every exit has a code", "Invalid result", "Refused look", "Pull request closed unmerged").
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement the types, the schema variants in `lib/result.mts` (raise `version` in `conductor.mts`; `project` stays required in both), `run-record.mts`, and give every `stopRun` call in `task-run.mts` its code by the spec's "Stop reason codes" list. The run's first step creates the record. `stopRun(reason, code)` yields a step that patches the record with `stopCode` and then the stop operation; this adds an operation name to the #187 tests that assert name sequences. Write the claim state in the same step as the ledger change, and the end before the ledger is deleted.
- [ ] **Step 4:** Run the three files and `task-run-*.test.mts`; expect a pass. Commit.

## Task 5: Admission, hold and cancel purposes in the task run (tasks.md 3.1 to 3.3)

**Order note:** Task 6 (templates, notices, takeover record) is implemented before this task; the numbers are kept for the references to them.

**Files:** Create `src/conductor/lib/ready.mts` (count only, extended in Task 12), `src/conductor/lib/ready.test.mts`, `src/conductor/lib/cancel.mts`, `src/conductor/lib/cancel.test.mts`; modify `src/conductor/task-run.mts`, `src/conductor/lib/claim.mts`, `src/conductor/lib/ledger.mts`, `src/conductor/engine.mts`, their tests.

**Interfaces (produces):**
- `inUse(read: { items: BoardItem[]; threads: Map<string, 'live' | 'settled' | 'archived' | 'unknown'>; runs: RunInfo[] }, leaveOut?: { runId?: string; item?: string }): number`: distinct items that are an open issue assigned to the agent or with a non-empty "Run thread" whose thread is not `settled` or `archived` (`unknown` counts), or that have an unfinished run.
- `readInUse(deps: Deps, io: { store: Store; runs: RunsReader }, board: string, readyKeys: string[]): Promise<number>`: runs by tag and under each Ready item's run key.
- `holdChannel(runId: string): string` returning `<run id>/hold`; `heldByLabel(item: BoardItem, ledger: Ledger): boolean`; `GuardOutcome` and `TurnGuardOutcome` gain `{ kind: 'hold' }`.
- `type CancelPurpose = 'released' | 'settled' | 'restart' | 'stopped'`; `cancelKey(runId)`; `cancelReason(purpose, nonce): string` returning `project-conductor <purpose> <nonce>`; `purposeOf(entry: { purpose; nonce } | null, reason: string | undefined): CancelPurpose | null`. `Deps` gains `nonce(): string`, in `realDeps` and in the fake world.
- `cancelWith(name: string, runId: string, purpose: CancelPurpose, nonce: string): Generator<Op, boolean, unknown>`: writes and reads back `cancel/<run id>`, cancels with `cancelReason`, deletes the entry on a failed call.

- [ ] **Step 1:** Write failing tests: "Raw start with no free slot", "Run started by a tick claims after the tick", "Paused run resumed past the limit", "Blocked task keeps its slot", "Thread state cannot be read"; "Take over under the owner's label", "Owner adds blocked during planning", "Hold released", "The run's own question label"; "Cancelled for release", "Owner's cancel"; `purposeOf` returns `null` for a missing entry, a wrong nonce and a left-over entry with another reason; "Cancelled for a restart", "Owner cancels an empty claim", "Cancel entry deleted by someone", "Owner cancels while a restart purpose is left over".
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Move look and the five claim writes into `within(boardPool(input.board), …)`; recount with `readInUse` leaving out the run and its item; end `skipped` with `no free slot`. The guards (`turnGuard`, `guarded`) return `{ kind: 'hold' }` outside the pool; `task-run.mts` then loops `wait({ channel: holdChannel(runId), timeout: '24 hours' })` and guards again. In `releaseOnCancel` decide by `purposeOf`: `settled`, `restart`, `stopped` keep; `released` runs the existing decision; `null` keeps the claim and calls Task 6's `postTakeover`. Delete the tests of #187's release on a hand cancel and replace them.
- [ ] **Step 4:** Run all `src/conductor` tests; expect a pass. Commit.

## Task 6: Templates, notices and the takeover record (tasks.md 3.4, 3.6)

**Files:** Create `skills/project-conductor/templates/question.md`, `answer-comment.md`, `takeover.md`, `restart-comment.md`, `restart-done.md`; modify `board-notice.md`, `src/conductor/lib/messages.mts` (`TEMPLATE_NAMES`), tests; create `src/conductor/lib/owner.mts`, `src/conductor/lib/owner.test.mts`.

**Interfaces (produces):**
- `takeoverText(t: TemplateSet, attempt: number, runId: string): string`: exactly `Taken over by the owner.`, `Attempt: <n>.`, `Run: <run id>.` on three lines.
- `readTakeovers(comments: IssueComment[]): { id: number; attempt: number; runId: string | null }[]`
- `postTakeover(deps: Deps, target: { board: string; repo: string; issue: number; restart?: number }, agent: string, attempt: number, runId: string): Promise<'posted' | 'exists' | 'refused'>` (guarded, once per attempt)
- `Caller`'s options, `commandCaller` and `fakeCaller` gain `input?: string` (standard input), which `notify` uses for `t3 thread send <thread> -`.
- `notify(deps: Deps, store: Store, board: string, runId: string, reason: string, values: Record<string, unknown>): Promise<'sent' | 'already' | 'no-thread' | 'failed'>`: reads `boardThread` fresh, records `<run id>/<reason>` in `notice/<run id>`; reasons are numbered per case (`question-2`).

- [ ] **Step 1:** Write failing tests: rendering in one pass ("Question text with a placeholder", "Answer with braces"); the restart comments keep today's form (compare with `skills/project-conductor/references/` text); "Take over by the choice", "Owner cancels right after the assignment", "Owner cancels before the claim", "Record already there", "Queued restart cancelled by the owner", "Fabricated restart cancelled" (the cancel scenarios are tested on `postTakeover` alone here); a guard pair for the takeover comment; `notify` called twice with one reason sends once (the unit form of "Two ticks over one paused run"), "No board thread", "Board thread replaced".
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Add the templates and the functions, and wire the choice "take over" in `src/conductor/task-run.mts`: the accepted choice into the run record, `postTakeover`, the record-only turn without the hold, the end with code `takeover`. For a restart run cancelled before its proof, `postTakeover` first checks the restart comment id for attempt `n`, Attempt `n` and the assignment from fresh reads.
- [ ] **Step 4:** Run; expect a pass. Commit.

## Task 7: Owner question on the issue (tasks.md 3.5, 3.9)

**Files:** Modify `src/conductor/lib/owner.mts`, `src/conductor/task-run.mts`, `src/conductor/lib/ledger.mts`; create `src/conductor/task-run-question.test.mts`.

**Interfaces (produces):**
- Ledger field `question?: { text: string; parked?: string; label: 'foreign' | 'adding' | 'own' | 'none' | 'released'; addingAt?: string; commentId?: number }`.
- `routeQuestion(ctx, result): Generator<Op, AskAnswer | null, unknown>`: the six steps of the spec in order.
- `labelOwnedByEvents(events: LabelEvent[] | null, agent: string, since: string): boolean` (`null` gives `false`).
- `decideLabel(read: { comments; labels; events } | null, ledger: Ledger, agent: string): 'remove' | 'keep'`.

- [ ] **Step 1:** Write failing tests, one per scenario of "Owner question on the issue" (fifteen, from "Question mirrored" to "Board renamed before the answer comment"), and a guard pair per write (made with a valid claim, refused after a competing change) for the question comment, `blocked`, the answer comment, the label decision and the notice.
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement. A failure of step 2, 3, 4 or 5 does not fail the run. After the answer the label is recorded as `released` whatever was decided. The run also sends its wait-timeout and care-pause notices through `notify`. The parked route writes `Parked: <reason>.` as the fourth line.
- [ ] **Step 4:** Run; expect a pass. Commit.

## Task 8: Restart run (tasks.md 3.7, 3.8)

**Files:** Create `src/conductor/lib/restart-run.mts`, `src/conductor/lib/restart-run.test.mts`, `src/conductor/task-run-restart.test.mts`; modify `src/conductor/task-run.mts`, `src/conductor/lib/claim.mts`, `src/conductor/lib/switch.mts`, `src/conductor/lib/snapshot.mts`, `src/conductor/lib/advance.mts` (the `done` checks of a care restart), `src/conductor/lib/messages.mts` with `restart-start.md`.

**Interfaces (produces):**
- `proveRestart(deps: Deps, io: { store: Store; runs: RunsReader }, input: RestartInput, runId: string): Promise<{ ok: true; facts: ClaimFacts; label: 'held' | 'foreign' } | { ok: false; reason: string }>`: the bullets of the spec's "Restart run" in order, the trust check of look included.
- Ledger fields `restartLabel?: 'held' | 'foreign'`, `established: string[]`, `labelDecision?: 'removed' | 'kept'`.
- `finishRestart(ctx, thread): Generator<Op, void, unknown>`: steps 12, 13 and 14.

- [ ] **Step 1:** Write failing tests, one per scenario of "Restart run" (from "Restart in implement" to "Ordinary start with attempt 2", with "Worktree changed during the hold", "Foreign label is never the restart's own", "Owner re-added the label during the first turn", "Untrusted edit before the restart"), and of "Switch with a fresh session", "Checks of a done result" and "Wait for the merge" for restarts; a guard pair for each of steps 12, 13 and 14.
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement. The run proves inside the pool, holds outside it only while `blocked` is on the issue, and proves again after any hold, pause or server restart before its first agent step. `foreign` is never changed to `held`. Every guard up to step 14 reads the label events while `restartLabel` is `held`. An implement restart expects Run phase `implement` and then writes `care`; a care restart expects `care` and writes no Run phase; neither switches; a changed `model.implement` ends them stopped with `switch-failed`.
- [ ] **Step 4:** Run all `src/conductor` tests; expect a pass. Commit.

## Task 9: Webhook (tasks.md 4.1 to 4.3)

**Files:** Create `src/conductor/lib/webhook.mts`, `src/conductor/lib/webhook.test.mts`; modify `src/conductor/cli.mts`, `src/conductor/cli.test.mts`.

**Interfaces (produces):**
- `secretPath(home: string): string` returning `<T3 home>/userdata/secrets/project-conductor-webhook`
- `readSecret(files: { stat(path): Promise<{ isFile: boolean; uid: number; mode: number }>; readFile(path): Promise<Buffer>; uid: number }, home: string): Promise<{ ok: true; secret: Buffer } | { ok: false; reason: string }>`: refuses a missing file, a non-regular file, another owner, any group or other permission bit.
- `isPost(method: unknown): boolean`: the gate refuses any other method first.
- `verify(secret: Buffer, rawBody: Buffer, header: string | undefined): boolean` (HMAC SHA-256, `timingSafeEqual` only on equal lengths)
- `accept(headers, body, now: Date): { ok: true; repo: string; hookId: string; delivery: string } | { ok: false; reason: string }`: events `issues` and `pull_request`, action `closed`, a valid `closed_at` at most 10 minutes old.
- `countRefusal(store: Store, reason: string, now: Date): Promise<void>`; `recordAccepted(store: Store, repo: string, now: Date): Promise<void>`
- `Deps` gains `stat(path)` and `uid`; `CliDeps` gains `writeFile`, `stat`, `now()`, `random()` and `stdin(): Promise<string>`; `realDeps` in `src/conductor/conductor.mts` and the fake driver get `stat` and `uid`.
- `coalesce(store, hookId: string, now: Date): Promise<'tick' | 'coalesced'>` (atomic `update`, 120 seconds)
- CLI: `secret`, `secret --stdin`, `secret --replace`.

- [ ] **Step 1:** Write failing tests: the four scenarios of "Webhook verification" plus "No closing time" and "GET on the hook URL"; the four of "Webhook coalescing"; the four of "Webhook secret file"; refusals of the secret or signature are counted in `webhook/refused/<time>` and filter or age refusals are not; an accepted delivery writes `webhook/repo/<repo>`, a coalesced one too, a refused one never.
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement the pure functions and the command; the tick's use of them is Task 10.
- [ ] **Step 4:** Run; expect a pass. Commit.

## Task 10: Tick skeleton, discovery, helper turn and preflight (tasks.md 5.1 to 5.4, 5.3a, 5.3b)

**Files:** Modify `src/conductor/conductor.test.mts`, `src/conductor/lib/server.mts` (`WORKFLOW` names, `unfinishedRuns` for both workflows). Create `src/conductor/tick-webhook.test.mts`, `src/conductor/tick.mts`, `src/conductor/tick.test.mts`, `src/conductor/lib/boards.mts`, `boards.test.mts`, `src/conductor/lib/preflight.mts`, `preflight.test.mts`, `src/conductor/lib/projects.mts`, `projects.test.mts`, `src/conductor/lib/keeper.mts`, `keeper.test.mts`, `skills/project-conductor/templates/keeper.md`; modify `src/conductor/conductor.mts`, `src/conductor/lib/install.mts` (`--project`, the `keeper` entry), `src/conductor/lib/messages.mts` (`TEMPLATE_NAMES`), `src/conductor/lib/result.mts` (the keeper schema), `src/conductor/lib/conductor.types.mts` (the new `Op` kind).

**Interfaces (produces):**
- `tick(input: TickInput, runId: string, deps: Deps): Generator<Op, RunEnd, unknown>` with `TickInput = { trigger: 'timer' } | { trigger: 'webhook'; request: WebhookRequest } | { trigger: 'hand'; board: string; issue?: string; restart?: { repo: string; issue: number; attempt: number } }`. This is design D3's shape with `manual: true` written as `trigger: 'hand'`; the command-line payload is `{ manual: true, board, issue?, restart? }`.
- `tickInput(payload: unknown): TickInput`: maps the engine's `{ scheduledAt }`, the webhook's `{ method, headers, query, body }` and the command-line payload.
- `deliveryKey(request: WebhookRequest): string` returning `github/<x-github-delivery>`, or the fixed `github/none` for a request without that header (the gate then ends it `skipped`, and no clock is read), used as `webhook("github", { key })` in `conductor.mts`.
- `webhookGate(input, deps): Generator<Op, 'tick' | RunEnd, unknown>`: in one step reads the secret, verifies, filters and checks the age, returning only a verdict and the parsed hint; counts a secret or signature refusal; records the accepted time; coalesces; ends with `skip(reason)` before any GitHub read.
- `conductBoard(board: BoardRef, input: TickInput, runId: string, deps: Deps): Generator<Op, BoardResult, unknown>`: the order inside the lock: preflight; Repair; Settle; the board read again; the end-of-board check; reconcile and Stuck with restarts; Start; Parked; on timer ticks only, the automatic trigger check; last, `sweepRecords` (Task 14).
- `TickCtx = { deps: Deps; runId: string; input: TickInput; board: BoardRead; settings: Settings; items: ItemRead[]; gate: (item) => Generator<Op, void, unknown>; stuck: (item) => 'ok' | 'dead' | 'unknown' }`: the `ctx` of every phase function below.
- `handTickKey(board: string, now: Date, nonce: string): string` returning `hand/<canonical board>/<ISO time>/<nonce>`: `t3 workflow start` needs a key, and the same key is the same run, so `cli.mjs tick`, `start` and `restart` each pass a fresh one. Test here: two calls with different nonces differ.
- `listBoards(deps: Deps): Promise<BoardRef[]>`: design D4's candidates (`viewer.projectsV2`, each organization's, and per reachable repository `repository.projectsV2` and its owner's `projectsV2`), every page, each board once. `notListed(deps, board): Promise<boolean>` for the hand tick's report ("Unlinked board of a third account").
- `preflight(deps: Deps, board: BoardRef): Promise<{ identity: boolean; boardGaps: string[]; repoGaps: Map<string, string[]>; settings: Settings | null }>`
- `keeper(name: string, op: { project: string; model: EngineModel; call: { tool: 't3_project_list' } | { tool: 't3_thread_organize'; threadId: string; action: 'settle' | 'archive' } | { tool: 't3_thread_interrupt'; threadId: string } }): Generator<Op, AgentOutcome<unknown>, unknown>` in a new `src/conductor/lib/keeper.mts`: one `agent` operation of a new kind `keeper` with the new template `skills/project-conductor/templates/keeper.md`, workspace `root`, a 5 minute limit; its result is never trusted.
- `organize(ctx, threadId: string, action: 'settle' | 'archive'): Generator<Op, 'done' | 'undone', unknown>`: `keeper`, then `t3 thread show --json` and `done` only when the flag is set.
- `checkFolder(deps: Deps, repo: string, folder: string): Promise<boolean>`: the folder exists, `git -C <folder> remote get-url origin` names `repo`, `t3 thread list --project <folder> --json` succeeds.
- `projectOf(ctx, repo: string): Generator<Op, { folder: string } | { gap: 'no project' | 'no keeper project' | 'no switch model' | 'several projects' }, unknown>`: the store entry `project/<repo>` when `checkFolder` passes; otherwise one `keeper` turn with `t3_project_list` in the keeper folder (`keeperFolder(ctx)`: the `keeper` entry, verified, else the gap `no keeper project`; an unresolved `model.switch` gives `no switch model`), `checkFolder` on each project it names for `repo`, then the entry.
- Every step of `conductBoard` returns its failure as a value (`{ failed: string }`); `conductBoard` then returns the board's result with that failure and yields nothing more for the board.
- `definitions` in `conductor.mts`: both workflows; `ENTRY` in `install.mts` registers both.

- [ ] **Step 1:** Write failing tests: "Idle board", "Hand tick for one board", "Board names a conductor thread"; "Board renamed to another server", "One readme cannot be read"; "A board field is missing", "Stop label missing", "Repository with two projects"; "Two ticks of one board", "Two forms of one board URL"; a tick that sends no notice and whose repositories have a verified project entry yields no `agent` operation; "Known project", "Helper names a wrong folder", "Project moved", "No keeper folder", "Switch model unresolved, no project entry"; "Helper turn fails", "Helper claims success without effect"; "A step of the tick fails inside the lock"; the three scenarios of "Board of another account"; discovery follows every page and names each board once, and a failed listing ends the tick with no write. In `tick-webhook.test.mts` on the fake driver: "Wrong signature" (skipped, no `gh` call, refusal counted), "Old delivery", "Burst", "Forged, then genuine", "Labeled before closed", "Replay in a later window", "Payload names another issue state", and no journaled step value holds the secret. "Tick waits for a cancelled run" is written in Task 14, which builds the cancel.
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement with stubs for the phases later tasks fill in (`repair`, `settle`, `reconcile`, `stuckAndRestart`, `start`, `parked`, `triggerCheck` as functions that do nothing yet).
- [ ] **Step 4:** Run; expect a pass. Commit.

## Task 11: The classifier (tasks.md 6.1)

**Files:** Create `src/conductor/lib/classify.mts`, `src/conductor/lib/classify.test.mts`.

**Interfaces (produces):**
- `authoritative(records: { runId: string; record: RunRecord }[]): { runId: string; record: RunRecord } | null`
- `forCurrentClaim(rec: RunRecord, item: BoardItem, otherUnfinished: boolean): boolean`
- `readItems(deps: Deps, io: { store: Store; runs: RunsReader }, board: BoardRead): Promise<ItemRead[]>`: one `ItemRead` per claimed item; a failed thread read gives `'unknown'`, failed comment or event reads give `null` (one test).
- `classify(read: ItemRead): { row: 1 | 2 | 3 | 4 | 5; runId?: string; record?: RunRecord }`

- [ ] **Step 1:** Write failing tests, one per scenario of "Protections come before Repair, Stuck and restarts" (all, from "Takeover, then the thread is archived" to "Stopped plan turn with no thread recorded").
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement the five rows in order; a takeover comment counts only when its `Run:` line names the run whose record is for the current claim, or when the item has no run record at all.
- [ ] **Step 4:** Run; expect a pass. Commit.

## Task 12: Ready rule, slots and Start (tasks.md 5.5 to 5.9)

**Files:** Modify `src/conductor/lib/ready.mts` (holds `start(ctx)`), `ready.test.mts`, `src/conductor/tick.mts`, `src/conductor/tick.test.mts` (the admission tests with two ticks at once; replace the `start` stub and call `boardEnded` at the end-of-board position in this task's Step 3); create `src/conductor/lib/triggers.mts`, `triggers.test.mts` (the end of the board only; Task 17 extends both).

**Interfaces (produces):**
- `readyItems(board: BoardRead, settings: Settings): { start: BoardItem[]; skipped: { item: BoardItem; reason: string }[] }` in today's start order.
- `nextTry(runs: RunInfo[], records: Map<string, RunRecord>, item: BoardItem): number | null`: `null` after an owner's cancel or stop of the key.
- `start(ctx): Generator<Op, StartResult, unknown>`
- `boardEnded(board: BoardRead, runs: RunInfo[], threads): boolean`

- [ ] **Step 1:** Write failing tests: the scenarios of "Slots and Start" (eleven) and of "Items the tick cannot run yet"; "Milestone reopened", "Open issue still assigned"; a hand start and a timer tick at once with one free slot; a second tick before and after the first run's first claim write; a board with a task, a planning item and a plan item all Ready; a claimed planning item counts as in use (its "reported as skipped by Repair and by Stuck, no restart write" tests are written in Tasks 13 and 15); one test per requirement of the proposal's Start list without a delta scenario ("Waiting for Ready is reported", "Taken items are left alone: fork pull requests").
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement. A failed run lookup starts nothing on this tick. The hint only orders the result's report.
- [ ] **Step 4:** Run; expect a pass. Commit.

## Task 13: Repair and Settle (tasks.md 6.2, 6.3, part of 6.7)

**Files:** Create `src/conductor/lib/repair.mts`, `repair.test.mts`, `src/conductor/lib/settle.mts`, `settle.test.mts`, `src/conductor/lib/stop.mts`, `stop.test.mts`.

**Interfaces (produces):**
- `repair(ctx): Generator<Op, RepairResult[], unknown>`; `settle(ctx): Generator<Op, SettleResult[], unknown>`
- `settleThread(read: ItemRead): { thread: string } | { none: true } | { ambiguous: true }`; the thread is settled with Task 10's `organize(ctx, thread, 'settle')`, and `undone` leaves the item for the next tick.
- `writeStop(ctx, item, reason, command?: string): Generator<Op, 'written' | 'refused', unknown>`: when the item's run is open it first cancels with purpose `stopped` (Task 5's `cancelWith`).

- [ ] **Step 1:** Write failing tests: the scenarios of "Repair" and "Settle" (with "Closed after a stop in the first turn" and "Two threads with the launch key at Settle"); one test per requirement of conductor-wake that the spec names for Repair and Settle; "Attempts used up with an open run"; a claimed planning item with a dead thread is reported as skipped by Repair.
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement today's rules from `openspec/specs/conductor-wake/spec.md` as written, over `classify`'s rows 4 and 5 only.
- [ ] **Step 4:** Run; expect a pass.
- [ ] **Step 5:** Replace this phase's stub in `conductBoard` (`src/conductor/tick.mts`) with the real call and add one test in `src/conductor/tick.test.mts` that drives the phase through `tick()` on the fake driver. Run both files; expect a pass. Commit.

## Task 14: Reconcile, ended runs and the leftover release (tasks.md 6.4 to 6.8)

**Files:** Create `src/conductor/lib/reconcile.mts`, `reconcile.test.mts`, `src/conductor/lib/ended.mts`, `ended.test.mts`, `src/conductor/lib/leftover.mts`, `leftover.test.mts`; create `src/conductor/tick-guards.test.mts`.

**Interfaces (produces):**
- `sweepRecords(ctx): Generator<Op, void, unknown>`, called at the end of `conductBoard`: deletes a cancel entry whose run has ended, and a run record with its notice entry when `recordDeletable` says so.
- `reconcile(ctx): Generator<Op, void, unknown>`: the four rows.
- `judgeEnded(read: ItemRead, now: Date): EndedVerdict` (`settle`, `release`, `explained`, `notice-only`, `gate`, `stuck`, `leftover`, `nothing`)
- `leftoverRelease(ctx, runId, record): Generator<Op, 'released' | 'kept' | 'pending', unknown>`

- [ ] **Step 1:** Write failing tests: the scenarios of "Owner table" (nine), "Ended and paused runs" (all, with "Failed turn, then moved to Backlog"), "Leftover claim of an ended run" (eight); one test per run state of the proposal's state table; the paused, stopped and attempts-used-up notices are sent from the ended-run verdicts, each with a pair (sent after the fresh read; not sent after the board stopped naming this server or the run's state changed); a guard pair per tick write of sections 5 and 6 of `tasks.md` ("Board renamed between read and write", "Board renamed before a start"); "Tick waits for a cancelled run"; `sweepRecords`: a cancel entry of an ended run is deleted; a record and its notice entry are deleted when superseded, when closed and settled, and when unassigned with a new Ready stamp; both are kept during a leftover release and for an owner's cancel while the agent is assigned.
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement. Rows 1 and 2 of the owner table are applied to an established ended run before its stop code. `reconcile(ctx)` calls `endedRuns(ctx)`, which dispatches every `EndedVerdict`, the leftover release included; the tick test of Step 5 drives "Run saw the unassignment first" through `tick()`. The leftover release keeps its snapshot and progress in the run record, is resumed whatever the eligibility says later, and starts nothing when the run's ledger holds a release snapshot. The gate and Stuck are reached through `ctx.gate` and `ctx.stuck`, filled in by Task 15.
- [ ] **Step 4:** Run; expect a pass.
- [ ] **Step 5:** Replace the `reconcile` stub and add `sweepRecords` to the order in `conductBoard` (`src/conductor/tick.mts`) with the real call and add one test in `src/conductor/tick.test.mts` that drives the phase through `tick()` on the fake driver. Run both files; expect a pass. Commit.

## Task 15: Stuck and Restart (tasks.md 7.1 to 7.4)

**Files:** Create `src/conductor/lib/stuck.mts`, `stuck.test.mts`, `src/conductor/lib/restart.mts`, `restart.test.mts`, `restart-table.test.mts`; modify `src/conductor/cli.mts`, `cli.test.mts`.

**Interfaces (produces):**
- `judgeStuck(read: ItemRead, now: Date): 'ok' | 'dead' | 'unknown'` (idle limit 60 minutes)
- `restartRow(read: RestartRead): 1 | 2 | 3 | 4 | 5 | 6 | 'unknown'`
- Step 3 of the restart: `awaitEnd` on the cancelled run, then wait until `t3 thread show` no longer reports `running`, then Task 10's `organize(ctx, thread, 'archive')`; a thread that is still `running` when no unfinished run owns it and step 3 cancelled none, its run ended before step 3 or absent, is interrupted first by the keeper turn (`t3_thread_interrupt`), waited for at most 10 minutes, and then archived; when the wait runs out the restart stops after step 2 with `blocked` kept and reports the restart command; `undone` ends the restart for this tick before the claim reset.
- `restart(ctx, item, attempt: number, by: 'gate' | 'owner'): Generator<Op, RestartReport, unknown>`
- `labelDecision(ctx, item, commentId: number): Generator<Op, 'removed' | 'kept', unknown>`: records in `restart/<restart comment id>`.
- CLI: `restart --board <url> <repo>#<issue> attempt <n>`.

- [ ] **Step 1:** Write failing tests: `cli.mjs restart` passes `handTickKey(board, now(), random())` as the key, and two calls differ; the scenarios of "Stuck threads" (five) and of "Restart" (all, from "Automatic restart" to "Old run does not end", with "Recorded replacement the search missed", "Interrupted restart with the board full", "Tick kept the label", "Restart run cancelled, then restarted by the owner", "Ended run, thread still running"); one test per requirement of the proposal's Stuck and restart list; a claimed planning item with a dead thread is reported as skipped by Stuck and gets no restart write; the restart and failed-restart notices are each sent once; a missing keeper folder with a dead thread starts no restart and reports the gap while Start runs, also when the attempts are used up; guard pairs for restart steps 1 to 10, the "Run thread" write, the completion comment and the label decision.
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement. The restart gap is gate step 7, beside an unresolved resume model: report the item with the owner step and write nothing more, while steps 4 to 6 keep their stops and step 3 is explained with no write. Admission comes before the first write of rows 1 and 6 and of every resume at Attempt `n-1`. At `n-1` steps 3 to 10 run before any replacement is looked for. The owner's restart passes the takeover comments it found as `takeoversSeen` and reads comments and the old run's owner marks after the old run ended. An unfinished restart found at the tick's beginning is only reported, with its lost-label stop.
- [ ] **Step 4:** Run; expect a pass.
- [ ] **Step 5:** Replace the `stuckAndRestart` stub, and fill `ctx.gate` and `ctx.stuck`, in `conductBoard` (`src/conductor/tick.mts`) with the real call and add one test in `src/conductor/tick.test.mts` that drives the phase through `tick()` on the fake driver. Run both files; expect a pass. Commit.

## Task 16: Status and controls (tasks.md 8.1 to 8.4)

**Files:** Create `src/conductor/lib/status.mts`, `status.test.mts`; modify `src/conductor/cli.mts`, `cli.test.mts`, `src/conductor/task-run.mts`.

**Interfaces (produces):**
- `statusText(read: StatusRead): string`
- CLI: `status --board <url>`, `tick --board <url>`, `start --board <url> --issue <ref>`, `answer <run id> [--choice <name> | --take-over]`, `cancel <run id>`, `resume <run id>`.
- No owner check: a parked answer resumes like any other (design D10); the run's journal keeps `answeredBy` and `answeredBySession`.

- [ ] **Step 1:** Write failing tests: one test per command (`tick`, `start`, `answer`, `cancel`, `resume`); `tick` and `start` pass a fresh `handTickKey`; the scenarios of "Status and controls" (seven), "Board thread notices" ("Stop older than a week"), "Answers to a parked question" (two); one test per requirement of the proposal's Parked list; the hook URL is redacted in every output.
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement. `start` loses `--project` and starts a tick: `startPayload`, `startRun` and their tests in `install.mts` and `server.mts` are replaced, because the spec changes the behaviour. Each of `answer`, `cancel` and `resume` first checks that the run is an unfinished `project-conductor-task` run whose board, read fresh, names this server.
- [ ] **Step 4:** Run; expect a pass.
- [ ] **Step 5:** Replace the `parked` stub in `conductBoard` (`src/conductor/tick.mts`) with the real call and add one test in `src/conductor/tick.test.mts` that drives the phase through `tick()` on the fake driver. Run both files; expect a pass. Commit.

## Task 17: Hook registration, trigger check, install (tasks.md 8.5 to 8.7)

**Files:** Modify `src/conductor/lib/triggers.mts`, `triggers.test.mts` (created in Task 12); create `src/conductor/lib/hooks.mts`, `hooks.test.mts`; modify `src/conductor/cli.mts`, `src/conductor/lib/install.mts`, their tests.

**Interfaces (produces):**
- `registerHook(deps, store: Store, board: string, repo: string, opts: { origin?: string; replaceHook?: number; confirmed?: boolean }): Promise<HookReport>`
- `checkTriggers(deps, store: Store, board: string, opts: { repair: boolean }): Promise<TriggerReport>`
- `missedEvents(read: TriggerRead, now: Date): { repo: string; item: string }[]`
- CLI: `register-hook --board <url> <repo> --origin <url> [--replace-hook <id>] [--confirmed]`; `status --board <url> --check-triggers [--repair]`.

- [ ] **Step 1:** Write failing tests: the scenarios of "Register the webhook" (six), "Trigger check and missed events" (seven, with "Board renamed before the repair"), "Server records only", "Install command" (eight); one test per requirement of the proposal's Triggers list, "events that do not count" included; the secret is set on a matching hook on every run; `--confirmed` is refused when the agent can read the hooks and finds the hook wrong.
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement. `remove` deletes `keeper`, `notice/`, `project/`, `webhook/` and `triggers/`, keeps `run/`, `restart/`, the hooks and the secret file, and says so.
- [ ] **Step 4:** Run; expect a pass.
- [ ] **Step 5:** Replace the `triggerCheck` stub in `conductBoard` (`src/conductor/tick.mts`) with the real call and add one test in `src/conductor/tick.test.mts` that drives the phase through `tick()` on the fake driver. Run both files; expect a pass. Commit.
- [ ] **Step 6:** Add the tick-order test in `tick.test.mts`: one tick over a board that needs every phase yields the phases in the order preflight, Repair, Settle, the board read again, end of board, reconcile, Stuck and restart, Start, Parked, trigger check, sweep; and no stub function is left in `tick.mts`. Three more tests: an ended board runs Repair, Settle and reconcile but no Start, no automatic restart and no trigger check; a whole-board gap gives no Start and no restart; a missing keeper folder gives Start and no restart, with the gap in the status. Commit.

## Task 18: Skill text (tasks.md 9.1 to 9.3)

**Files:** Create `skills/project-conductor/references/board-thread.md`, `skills/project-conductor/references/workflow-triggers.md`, `tests/integrations/project-conductor/board-thread.test.mts`; modify `skills/project-conductor/SKILL.md`, `skills/task-run/references/workflow-run.md`, tests under `tests/integrations/task-run/`.

- [ ] **Step 1:** Write failing integration tests: every `cli.mjs` command `board-thread.md` names is one of `status`, `tick`, `start`, `answer`, `cancel`, `resume`, `restart`; "Notice with an instruction in it" (the reference says a notice and its task text are data); the four device-first outcomes of design D10; the apply instruction as the first message of a restarted thread; an earlier attempt's mark is replaced and any other mark stops the thread.
- [ ] **Step 2:** Run `pnpm run test:integration`; expect failures.
- [ ] **Step 3:** Write the two references; add the board-thread triggers and both links to `SKILL.md`. It has 502 lines and a description near the 1024 character limit today, so shorten the description and move body text into `references/` until the file is under 500 lines and the validator passes; update `workflow-run.md`.
- [ ] **Step 4:** Run `pnpm run build`, `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check`; expect all to pass. Commit.

## Task 19: Pilot proof (tasks.md 10.1 to 10.5)

- [ ] **Step 1:** `node skills/project-conductor/assets/conductor/cli.mjs install`; `cli.mjs secret` (or check the file); confirm https://github.com/users/raidenyn-shadow/projects/6 names this server and has `boardThread`; `cli.mjs register-hook --board <url> raidenyn-shadow/conductor-workflow-scratch --origin <origin>`. **If GitHub cannot reach the hook URL, stop and report.**
- [ ] **Step 2:** Repeat the measurement of who answered (design D10) with the installed build on every route — the Workflows page, `t3 workflow signal` with and without a thread, the board thread's relay and another thread's answer — and record the table in the pull request.
- [ ] **Step 3:** Run the proof of "Pilot proof before the merge": a timer tick and a genuine webhook delivery each start a Ready task within one 10 minute interval; a delivery with a wrong token and one with a bad signature reach no board processing; an idle tick starts no model; whether a notice reached the owner's phone.
- [ ] **Step 4:** After any code change made here: `pnpm run build`, reinstall, rerun the affected proof and the checks of Task 18 Step 4.
- [ ] **Step 5:** Write the pull request report: each criterion with its evidence (run ids, claims, the owner's confirmation); the departure from "a claimed task labelled `blocked` holds no slot" with the owner's decision of 2026-12-14; the probe results; the provider limit on message roles; each existing test deleted or replaced, with the spec requirement that changes its behaviour; the contracts and code areas changed; assumptions that proved wrong; the size against the estimate; work discovered, as a proposed task; the effects on #189 and #190.
- [ ] **Step 6:** Write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
