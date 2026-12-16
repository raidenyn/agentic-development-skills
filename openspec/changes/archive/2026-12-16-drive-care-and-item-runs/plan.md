# Drive care and item runs Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development
> to implement this plan task-by-task.

**Goal:** The task run drives its pull request to the merge with a model turn only where one is needed, planning items and plan items run as item runs, and a changed review model reaches a planning thread.

**Architecture:** The run stays a generator of operations. `turns.mts` holds what every phase shares, `care-run.mts` the care loop and `item-run.mts` the item run. Decisions are pure functions in `src/conductor/lib/`; every GitHub write is its own guarded step. The tick only wakes a waiting run and sends the refresh.

**Tech Stack:** Strict erasable TypeScript (`.mts`), Node built-ins only, T3 0.1.15 workflow engine, `gh`, `git` and `t3` through the injected callers, Biome.

**Spec:** `specs/conductor-workflow/spec.md`, `specs/conductor-tick/spec.md` and `specs/task-run-thread/spec.md` in `openspec/changes/drive-care-and-item-runs/`, with `design.md` (D1 to D11) and `tasks.md`. Each plan task names the `tasks.md` items it covers; tick them there as they are done.

## Global Constraints

- Test first. A test is named after its spec scenario. Unit tests use the fake driver (`tests/support/conductor/fake-driver.mts`), the fake GitHub (`fake-github.mts`) and the injected clock; they start no outside program and read no wall-clock time. Real `git` runs only in `tests/integrations/`.
- Run one unit file with `node scripts/unit-tests.mts "src/conductor/<name>.test.mts"`, all with `pnpm run test:unit`, integration tests with `pnpm run test:integration`, everything with `pnpm run check`.
- Biome: a function has at most 80 lines and cognitive complexity 15. Never raise a limit or add a suppression.
- Type-only declarations go into `src/conductor/lib/conductor.types.mts`.
- Never edit `skills/project-conductor/assets/`; run `pnpm run build`. `src/conductor/` has no `tool.json` and needs no `harness:update`.
- No new dependency.
- Every GitHub or board write: guard, fresh read, write, read back, in one step. A failed read throws; it is never read as "nothing found".
- No text of a comment, a check or an answer is executed or scanned for placeholders. Errors go through `redact` before they enter a step value.
- Fixed values: checks wait 10 minutes; short care wait 2 minutes, at most 5 of them per head for pending checks; care and hold waits 24 hours; 30 idle looks one minute apart; merge walk 50 commits; question limit of an item run 60,000 characters.
- Channels: `<run id>/care`, `<run id>/hold`, `<run id>/turn-<t>`. Private refs: `refs/project-conductor/<run id>/base` and `…/head`.
- Runs of the old conductor keep their behaviour; only the clean-merge exception applies to them too.
- A restarted run makes its first guard live again on every replay, because its step name holds a fresh token. A pass that finds the thread already launched (`current !== null`) must not judge or write what belongs to the launch: Task 7 (its own accepted "take over"), Task 8 (model, and a merged pull request), Task 13 (closed issue) and Task 14 (`told`) each own their rule and a test that drives once, changes the world and drives again with `first.journal`, as `task-run-restart.test.mts` does.
- Clock reads happen only inside steps.
- One Conventional Commit per plan task, `feat(project-conductor): …`, or `refactor` for Task 1 and `docs` for text-only tasks.

## Review Focus

- A required check that was never reported: the run waits and neither spins nor reads the head as passed (Task 6 and Task 8 tests).
- A pull request with more than one page of comments, reviews or inline comments: a new comment on a later page is still found (Task 5 test).
- A question or closing entry that holds Markdown fences, `{{…}}` or CRLF: it reaches the issue unchanged (Task 11 test).
- A branch or repository name in another letter case than the board holds: the merge and the covered head are still recognised (Task 5 test).
- A server restart after a care write reached GitHub and before its step was recorded: the replay does not arm, update or ask a reviewer a second time (Task 8 test).

---

## Task 1: Split out the shared turns (tasks.md 1.1)

**Files:** Create `src/conductor/turns.mts`. Modify `src/conductor/task-run.mts`.

**Interfaces (produces), moved unchanged and exported:** `newState`, `transition`, `briefBase`, `guardOnce`, `guardTurn`, `guardStop`, `failReason`, `stoppedReason`, `settle`, `settled`, `turnResult`, `guardedTurn`, `nextTurn`, `questionRoute`, `acceptedTakeover`, `pauseNotice`, `goOnWaiting`, `pauseCode`, `routeResult`, `idleWait`, `pullNumber`, with the private helpers and constants each one needs. `task-run.mts` keeps claim, plan, switch, apply, restart and the care loop, and still exports `taskRun`.

- [ ] **Step 1:** Move the functions. `turns.mts` imports nothing from `task-run.mts`.
- [ ] **Step 2:** Run `pnpm run test:unit`. Expected: every test passes with no test edited.
- [ ] **Step 3:** Commit `refactor(project-conductor): move the shared turns out of the task run`.

## Task 2: Types, step result and recorded marks (tasks.md 1.2)

**Files:** Modify `src/conductor/lib/conductor.types.mts`, `lib/result.mts`, `lib/result.test.mts`, `engine.mts`, `conductor.test.mts`, `lib/run-record.test.mts`.

**Interfaces (produces):**
- `type Phase = 'plan' | 'implement' | 'care' | 'item'`; `type BoardPhase = 'plan' | 'implement' | 'care'` for what "Run phase" holds.
- `boardPhase(phase: Phase): BoardPhase` in `lib/result.mts`: `item` gives `plan`, every other phase itself.
- `type ItemKind = 'planning' | 'close'`; `ClaimFacts.item?: ItemKind`.
- `WaitingFor` gains `'care'`. `RunRecord` gains `told?: string` and `refreshing?: 'sending' | 'sent'`.
- `validateResult(value, phase)`: care needs a 40-character head; item ignores a head and returns `{ kind: 'done', phase: 'item' }`; an item question longer than `ITEM_QUESTION_LIMIT = 60_000` is invalid.
- `markWaiting` in `engine.mts` becomes two recorded steps per marked wait, named `<wait name>-mark` and `<wait name>-unmark`. The mark is stored as `{ kind, pr?, wait: '<wait name>', before?: <the mark it replaced> }` in one atomic update; a mark step that finds its own `wait` there keeps its `before`, so a retry is harmless. A prior mark whose `wait` starts with `hold-restart-` is abandoned, because the restart proof's token changes on every replay: when it is not this mark's own `wait`, the mark step carries over its own `before` instead of keeping it. The unmark step acts only when the stored `wait` is its own name: it puts `before` back, or leaves none; otherwise it changes nothing. The operations the generator yields do not change.

- [ ] **Step 1:** Failing tests in `result.test.mts`: "Item done without a head" gives exactly `{ ok: true, value: { kind: 'done', phase: 'item' } }`; "Care done without a head" and "Implement done from a care turn" are invalid; an item question of 60,000 characters passes and of 60,001 fails; the same 60,001 characters pass in the phase `plan`, where the route clips them.
- [ ] **Step 2:** Failing test in `conductor.test.mts`: "Replay after an earlier hold": drive a hold wait, then set the record's mark to `{ kind: 'care', pr: 9 }`, replay the body with the recorded steps, and assert that the mark is still `{ kind: 'care', pr: 9 }`. And: with that mark set, a hold wait that was not driven before writes `hold`, and after its release the mark is `{ kind: 'care', pr: 9 }` again, also when the mark step or the unmark step runs twice before it is recorded. An abandoned `hold-restart-<old>` mark is not kept by a later hold wait: with no `before` the record has no mark after the wait, and with `before: { kind: 'care', pr: 9 }` on it, that mark is restored.
- [ ] **Step 3:** Run both files. Expected: the new tests fail.
- [ ] **Step 4:** Implement the types, the validation and the recorded marks. `taskResultSchema` lists the four phases.
- [ ] **Step 5:** Run `pnpm run test:unit`. Expected: pass. Commit.

## Task 3: Templates and briefs (tasks.md 1.3)

**Files:** Modify `src/conductor/lib/messages.mts`, `lib/messages.test.mts`, `lib/claim.mts` (`briefOf`, `roleOf`), `lib/conductor.types.mts` (`TurnSpec`), `skills/project-conductor/templates/care.md` and `answer.md`.

**Interfaces (produces):**
- `careBrief(t, b, impl: Resolved, v: { head: string; pullRequest: string; reasons: string }): string`
- `planningBrief(t, b, plan: Resolved, s: Settings): string` and `closeBrief(…)` with the same parameters; attempt 2 or more renders `restart-planning` or `restart-close` as `restartParagraph`.
- `refreshMessage(t, b: Pick<BriefBase, 'repo' | 'issue' | 'attempt' | 'runId'>, cell: string | null): string`
- `answerBrief` takes `page: boolean` and renders `Answered on the Workflows page: yes` or `no` after `Answered by:`.
- `TurnSpec` gains `{ brief: 'care'; head: string; pullRequest: string; reasons: string }` and `{ brief: 'item'; item: ItemKind }`; its `answer` variant gains `page: boolean`.
- `roleOf`: `implement` for `apply`, `care` and the phases `implement` and `care`; `plan` for the rest.

- [ ] **Step 1:** Failing tests: the care brief holds `Phase: care`, the head, the pull request and the reasons unchanged when they hold `{{runId}}`, and its result rule is `{"kind":"done","phase":"care","head":"<the pushed sha, 40 characters>"}`; the planning and close briefs for attempt 1 have no restart paragraph and for attempt 2 have their own; the close brief has no `for review` sentence; the item result rule is `{"kind":"done","phase":"item"}`; the refresh holds `Run:`, `Launch key:`, `Phase: plan`, `Review model: none` and no reviewer sentence for `null`; "Answer without a session" holds `Answered on the Workflows page: no`.
- [ ] **Step 2:** Run `lib/messages.test.mts`. Expected: fail.
- [ ] **Step 3:** Implement. `care.md` gains the sentence: `Turn auto-merge off before your first push, and never turn it on: the run does that.`
- [ ] **Step 4:** Run the file and `claim-guard.test.mts`. Expected: pass. Commit.

## Task 4: The covered head (tasks.md 2.1)

**Files:** Create `src/conductor/lib/coverage.mts`, `lib/coverage.test.mts`, `tests/integrations/project-conductor/coverage.test.mts`. Modify `lib/pr.mts` (export `reviewedHeads`).

**Interfaces (produces):**
- `reviewedHeads(body: string): string[]`: the lowercase shas, 7 to 40 characters, of the `Head review:` lines; used by the old `namesHead` parser's rule.
- `stopUncleared(body: string): boolean`
- `covered(git: Caller, v: { project: string; branch: string; base: string; head: string; body: string; runId: string }): Promise<boolean>`

The walk: fetch `+refs/heads/<base>:…/base` and `+refs/heads/<branch>:…/head` into the private refs in `project`; for at most 50 commits from `head`: named is true; exactly two parents, `git merge-base --is-ancestor <p2> <base ref>` exits 0, and `git merge-tree --write-tree <p1> <p2>` exits 0 with a first line equal to `<commit>^{tree}` goes on with `p1`; anything else is false. Exit 1 of the two commands is an answer, any other non-zero exit throws. The refs are deleted in a `finally`.

- [ ] **Step 1:** Failing unit tests with a fake `git` caller: a named head needs no git call; a sha prefix in capitals names the head; an uncleared stop is false with no git call, a cleared one is not; a failed fetch throws and the refs are still deleted; 51 clean merges give false.
- [ ] **Step 2:** Failing integration tests on a real repository: "Branch update", "Conflict resolved by hand", "Merge with an extra change", "Merge of another branch"; after each, `git for-each-ref refs/project-conductor` prints nothing.
- [ ] **Step 3:** Run both. Expected: fail on the missing module.
- [ ] **Step 4:** Implement, run both. Expected: pass. Commit.

## Task 5: The care read (tasks.md 2.2)

**Files:** Modify `src/conductor/lib/pr.mts`, `lib/pr.test.mts`, `lib/conductor.types.mts`, `tests/support/conductor/fake-github.mts`.

**Interfaces (produces):**
```ts
interface CareCheck { name: string; bucket: string; link: string; completedAt: string | null }
interface CareRemark { key: string; url: string }            // comment/<id>, review/<id>, inline/<id>
interface CareRead {
  state: 'open'; number: number; url: string; head: string; baseTip: string; behindBy: number;
  draft: boolean; mergeable: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN'; mergeState: string; review: string;
  autoMerge: boolean; covered: boolean; reviewerAsked: boolean;
  required: string[]; checks: CareCheck[]; remarks: CareRemark[];
}
type CareRound = { state: 'merged' } | { state: 'closed' } | CareRead;
readCare(deps: Deps, v: { facts: ClaimFacts; url: string; cutoff: string; runId: string }): Promise<CareRound>
```
`required` joins the contexts of `repos/<repo>/branches/<base>` `.protection.required_status_checks.contexts` and the `required_status_checks` rules of `repos/<repo>/rules/branches/<base>`, each once. `checks` come from `gh pr checks <url> --required --json name,state,bucket,link,completedAt`. `behindBy` and `baseTip` come from `repos/<repo>/compare/<head>...<base>` (`ahead_by` and `commits` end) and `repos/<repo>/branches/<base>` `.commit.sha`. `reviewerAsked` is true with any review request or any review that is not the agent's. Comments, reviews and inline comments are read with `--paginate` from the REST lists, so every one has an id.

- [ ] **Step 1:** Extend the fake GitHub with branch protection, rules, compare, paged REST comments and reviews, merge state and review requests.
- [ ] **Step 2:** Failing tests: merged and closed decide before any other call; a required name from protection and one from a ruleset are both listed; "no required checks reported" gives an empty `checks`; a comment on page 2 is found; the agent's own comment, one before the cut-off, one without write access and an approval with an empty body are left out, an approval with text is kept; a failed permission read throws; a repository name and a branch name that GitHub returns in another letter case than the board still match, also in `mergedIdentity`.
- [ ] **Step 3:** Run. Expected: fail. Implement with one function per list. Keep `readRound` until Task 8 removes it.
- [ ] **Step 4:** Run the file. Expected: pass. Commit.

## Task 6: The care decision (tasks.md 2.3)

**Files:** Create `src/conductor/lib/care.mts`, `lib/care.test.mts`.

**Interfaces (produces):**
```ts
type CareKind = 'check' | 'conflict' | 'comment' | 'draft' | 'unreviewed';
interface CareItem { kind: CareKind; key: string; text: string }   // text: one line for the brief, name and link only
interface CareState {
  handled: Record<string, number>;   // key -> care turns that returned done
  armTried: string[]; updateTried: string[]; reviewerTried: boolean; notified: string[];
  shortWaits: Record<string, number>; instantWait: string[]; earlyChecks: string | null; lastTurnEnded: string | null;
}
newCareState(): CareState
seedTried(read: CareRead, s: CareState, head: string): void         // first round: arms `head` as tried only when it is covered
careItems(read: CareRead, s: CareState): CareItem[]                // every open case, handled or not
checksOf(read: CareRead, s: CareState): 'failed' | 'pending' | 'passed'
decideCare(read: CareRound, s: CareState): CareAction
type CareAction =
  | { kind: 'merged' } | { kind: 'closed' } | { kind: 'auto-off' }
  | { kind: 'turn'; cases: CareItem[] } | { kind: 'checks'; wait: 'engine' | 'short' | 'long' }
  | { kind: 'update' } | { kind: 'arm' } | { kind: 'reviewer' }
  | { kind: 'wait'; short: boolean; notify: CareItem[] }
```
Keys as in design D4. `updateTried` holds `<head>/<base tip>`. A key is handled at 1, for `draft` and `unreviewed` at 2. `checksOf`: a required name with no result is pending; `head-review` is left out while the head is not covered; on a covered head its failure with `completedAt` before `lastTurnEnded` is pending while `shortWaits[head]` is below 5; a care turn's `done` empties `shortWaits`. For `checks`, `engine` needs a reported pending check and a head that is not in `instantWait`; otherwise `short` below 5 short waits of the head, then `long`. A handled failed check does not hide another pending or unreported required check: the `checks` row uses its own predicate for any pending or unreported required check, with the same `head-review` rules.

- [ ] **Step 1:** One failing test per scenario of "Care decision", and per row of its table: each starts from one `ready()` read that gives `{ kind: 'wait', short: false, notify: [] }` and changes one field. Add: "Implement head not covered"; "Required check not reported" gives `checks` and no turn for a draft; a failed check and a pending one together give a turn; `mergeable: 'UNKNOWN'` gives a short wait and no arming; a base that requires nothing is passed; a `draft` case is given twice and then only notified; a handled conflict blocks the update and arming, a handled comment does not; `BLOCKED` gives no update.
- [ ] **Step 2:** Run. Expected: fail. Implement as a list of small row functions tried in order, so no function passes complexity 15.
- [ ] **Step 3:** Run. Expected: pass. Commit.

## Task 7: Takeover in the guard, and the care writes (tasks.md 3.1, 3.2)

**Files:** Modify `src/conductor/lib/claim.mts`, `lib/claim-guard.test.mts`, `lib/switch.mts`, `lib/switch.test.mts`, `lib/restart-run.mts`, `lib/care.mts`, `lib/care.test.mts`, `lib/conductor.types.mts`, `tests/support/conductor/fake-github.mts`, `turns.mts`, `task-run.mts`, `task-run-switch.test.mts`, `task-run-restart.test.mts`. Create `lib/care-writes.mts`, `lib/care-writes.test.mts`.

**Interfaces (produces):**
- `takenOver(deps: Deps, io: Io, facts: ClaimFacts, runId: string, seen: readonly number[] | null): Promise<boolean>` in `lib/claim.mts`: the record's `takeover` or `ownerCancel`, or an agent comment `readTakeovers` finds: with `seen` null (an ordinary run) one whose `runId` is this run, else one for `facts.attempt` whose id is not in `seen`. A comments read of `null` throws.
- `GuardOutcome` and `TurnGuardOutcome` gain `{ kind: 'taken-over' }`. `guardOnce` and `questionGuard` ask `takenOver` first, except for an answer turn with `takeover: true`. So do `switchGuardHeld` in each `guard-switch-<k>` step (`SwitchGuardOutcome` gains the kind too) and the guards of the owned writes after the claim: `phase-implement`, `phase-care`, `run-thread` and the restart's `restart-guard-<k>`. Every caller ends such a run with the code `takeover`. A restart's first guard with its thread already launched (`current !== null`) does not count the `takeover` of its own record, nor, with that set, a takeover comment whose `Run:` line names this run, since the record-only turn is still to come; `ownerCancel` and every other comment still count. When the only takeover evidence there is that own recorded `takeover`, the launched first guard skips the `blocked` hold so the replay reaches the record-only turn; on the take-over answer route the takeover is recorded before `question-<n>-release`.
- `type CareWrite = 'update' | 'arm' | 'auto-off' | 'reviewer'`
- `type WriteOutcome = { kind: 'done' | 'changed' } | { kind: 'refused'; reason: string } | { kind: 'hold' | 'taken-over' } | { kind: 'fail'; reason: string } | { kind: 'merged'; url: string; number: number }`
- `careWrite(deps: Deps, io: Io, v: { write: CareWrite; facts: ClaimFacts; done: readonly Done[]; runId: string; seen: readonly number[] | null; read: CareRead }): Promise<WriteOutcome>`

The calls are those of design D5. The fresh read is `gh pr view` with state, head, draft, mergeable and auto-merge; `update` also reads `behindBy` again. `auto-off` tries twice inside the step and reads back after each; still on is `refused`. The merge method comes from `repos/<repo>` `allow_squash_merge`, then `allow_merge_commit`, then `allow_rebase_merge`.

- [ ] **Step 1:** Failing guard tests: "Takeover found by a guard" from the record and from the comment; "Takeover comment of an earlier run"; a run paused between two care rounds, taken over and then resumed gives no turn and no write; a comment in `takeoversSeen`, one of another attempt and one by another account do not count; "Takeover comment after the recorded choice"; the record-only turn passes; a failed comments read throws. And: a takeover recorded between `check-<t>` and `guard-switch-1` gives no switcher, no configured thread and no Run phase write; one recorded before `phase-care`, and one before a restart's `restart-guard-1`, gives no write. Replay with `first.journal`: a restarted run interrupted after `takeover-record` still gives its record-only turn, posts one takeover comment and ends with `takeover`.
- [ ] **Step 2:** Failing tests for each of the four writes: made with the exact arguments; a moved head gives `changed` and no write; an unassigned agent gives `fail`, `blocked` gives `hold`, a takeover gives `taken-over`, a renamed board gives `fail`, each with no write in `writes()`. And: an update answered 422 with a moved head is `changed`, with the same head `refused`; arming that exits 0 and reads back off is `refused`; a merged read back of `arm` is `done`; "Owner cannot be requested"; "Auto-merge stays on" after exactly two calls.
- [ ] **Step 3:** Run. Expected: fail. Implement. Run. Expected: pass.
- [ ] **Step 4:** Commit.

## Task 8: The care loop (tasks.md 3.3)

**Files:** Create `src/conductor/care-run.mts`. Modify `lib/claim.mts` (`failed`), `lib/claim-guard.test.mts`, `lib/conductor.types.mts` (`RunRecord.modelSettled?: true`), `task-run-restart.test.mts`, `task-run.mts` (remove `carePause`, `careRound`, `careRounds`; `afterImplement` calls the new loop), `turns.mts`, `lib/pr.mts` (remove `careCases`, `unacknowledged`, `readRound`), `lib/board.mts` or `lib/owner.mts` only where a removed helper was imported, `task-run-care.test.mts`, `task-run-stops.test.mts`, `tests/support/conductor/fake-driver.mts` (`careDone(head)`).

**Interfaces (produces):** `careLoop(s: RunState, pr: PrRef, head: string): Generator<Op, RunEnd, unknown>`.

Step names of round `n`: `care-<n>` (reads, decides and writes the mark of what follows), then one of `care-<n>-auto-off`, `-update`, `-arm`, `-reviewer`, `-checks` (`prWait` with no `waiting`), `-wait`, `-notice-<i>`, or a turn. `care-<n>` returns `{ read, action }`; the handled keys and tried heads live in a `CareState` built from those values and the write outcomes, so a replay rebuilds it. The mark is `checks` before `-checks`, `care` otherwise, and is removed by the guard step of a care turn and by `care-<n>-unmark` before the question `ask-<q>` about auto-merge. After an accepted `update` the run waits 2 minutes on `<run id>/care` while the next read still shows the old head, at most five times; this wait comes before a new update, arm or reviewer on that old head. A `-checks` wait that returns early (a non-null standing) remembers its head in `earlyChecks`; the next read puts that head into `instantWait` only if it still has a required check pending or unreported (`unresolvedChecks`), since a required check is still pending on it. A `null` standing is the limit and marks nothing; a `passing`, `failing` or `none` standing followed by a read with no pending check marks nothing, while one followed by a read still pending waits on care. The step `care-<n>-turn-end` after each care turn returns the clock's time, which becomes `lastTurnEnded`.

`restartModelHeld` and the reswitch of the apply turn do not apply to the phase `care`. For a restart in `implement` or `care`, `restart-model-<t>` writes `modelSettled: true` into the run record when the model is unchanged after the apply turn. A replayed first guard of a run with that mark compares no model: it passes the model recorded at the launch as the current one.

Every guard of a turn in care — the care turn's own, the question guard's, and the answer, continue and record-only takeover turns' — passes the thread's confirmed or launch model (`s.confirmed ?? s.launchModel`) as the guard's `fixedModel`, so a changed or unresolvable `model.implement` neither switches the thread nor ends the run.

A merged pull request settles a restarted run in every resume phase: `failed()` looks for it when `phase-implement` or `phase-care` is done, and `restartPlanTurn` settles on `merged` as `restartApplyTurn` does.

A restart's first guard that passes with its thread launched (`current !== null`) puts back the `before` of a stored `hold` whose `wait` is one of its own turn, `hold-1-<g>`, or starts with `hold-restart-` (the proof's abandoned fresh-token hold), because the replay no longer reaches that wait's unmark step.

- [ ] **Step 1:** Rewrite the care tests that expect the pause. Failing tests, by scenario name, for "Care rounds" and "Care turn", and: the exact operation names of a run that arms nothing and merges after one care wait; a turn for a failed check followed by checks, an `unreviewed` turn and arming; a question and a `waiting` inside a care turn come back in the phase `care`; `refused` auto-off asks with `go on` and `stop`, `stop` ends with `owner-stop`; a held write waits on `<run id>/hold` and starts a new round; "Case still open" gives one notice over three rounds; "Thread turned auto-merge off and pushed nothing" arms again; "Owner turned auto-merge off" does not.
- [ ] **Step 2:** Failing replay tests. For arm, update and reviewer each: drive past the write, replay once with its journal entry and once with that entry removed, and assert that `writes()` holds the write once. With the entry removed the fresh read shows the write done (auto-merge on, another head, a reviewer asked), and the step answers `done` or `changed`. And: a restart in `implement` and one in `care` whose `model.implement` changes during a care wait are driven again with `first.journal` and go on; changed before the apply turn returned, the run still ends with `switch-failed`. And "Merge of a restarted run" for `plan`, `implement` and `care`: drive to `care-1-wait`, merge the pull request and close the issue, drive again with `first.journal`, and expect `completed`. A restarted run that waits in care is driven again with `blocked` set and holds, then again with the label gone: the mark is `care`. A guard test: `careWrite` of a run restarted in `care` whose pull request merged and closed the issue gives `merged`.
- [ ] **Step 3:** Run. Expected: fail. Implement with one small generator per action.
- [ ] **Step 4:** Run `pnpm run test:unit`. Expected: pass, also "Every exit has a code". Commit.

## Task 9: The tick wakes care (tasks.md 3.4)

**Files:** Modify `src/conductor/lib/reconcile.mts`, `lib/reconcile.test.mts`, `tick-guards.test.mts`, `tick.test.mts`.

**Interfaces (produces):** `careChannel(runId: string): string` in `lib/claim.mts`, `<run id>/care`; `RowAction` gains `'care'`; `careSignal(ctx, read, run)` beside `holdSignal`.

`mergeEnds` also accepts the mark `care`; both it and the signal keep the test `canWait`, so a paused or queued run gets neither, also on the signal's fresh read. One exception, for `mergeEnds` alone and for the marks `care`, `checks` and `merge`: `provingAgain(run: RunInfo, record: RunRecord): boolean` in `lib/reconcile.mts`, a detail that starts with `queue ` with `record.isRestart` and `record.claim === 'complete'`. An open issue with the mark `care`, with or without `blocked`, gives `care`: a held label is the run's own guard's business.

- [ ] **Step 1:** Failing tests: "Comment found on a tick", "Run in a turn", "Board renamed before the signal", "Merge wait and a trusted merge" (signalled, not cancelled), "Issue closed in care without a merge" (cancelled), "Paused run gets no care signal", "Merged while the run is paused in care", a merge while the run asks about auto-merge (no mark, cancelled with `settled`), a merge while a restarted run with the mark `care` or `checks` is queued for its repeated proof ("Merge while a restarted run proves itself again"), the same for an ordinary queued run (cancelled), a failed signal reported with the tick going on, and the tick makes no `pr view` call for the signal.
- [ ] **Step 2:** Run. Expected: fail. Implement. Run. Expected: pass. Commit.

## Task 10: Admission and guard of item runs (tasks.md 4.1)

**Files:** Modify `src/conductor/lib/admission.mts`, `lib/claim.mts`, `lib/claim-look.test.mts`, `lib/claim-guard.test.mts`, `lib/run-key.mts`, `lib/board.mts`, `lib/conductor.types.mts`, `lib/ready.mts`, `lib/ready.test.mts`.

**Interfaces (produces):**
- `itemKind(item: BoardItem): ItemKind | null` in `lib/admission.mts`: a plan marker gives `close`, whatever the Phase; Phase Planning gives `planning`.
- `phaseAdmission` gives `{ ok: true }` for both; the kind `item-run` goes; Outline is still refused first.
- `branchName` gives `chore/<n>-<slug>` for both. `factsOf` sets `item` only when it is not null.
- `rereadIssue` returns, beside `items` and `editIds`, `edits: { id: string; editor: string | null; deleted: boolean }[]` and `editsComplete: boolean`, each edit built from its own node; `GuardRead` carries both. `BoardItem` and its `userContentEdits` stay as they are.
- `judgeGuard(read, facts, done, current, opts?: { closedOk?: boolean })`: `closedOk` accepts a closed issue and then skips Status. `ownedOp` passes it for `run-thread` when `facts.item` is set.

- [ ] **Step 1:** Failing tests: "Planning item" and "Outline" of the look; a plan item with no Phase is admitted with `item: 'close'`; "Close run edited its own plan item", also when the body had no edit at the look; "Someone else edited the plan item"; a deleted edit and an incomplete history fail; "Task body edited by the agent" fails for a task and for `planning`; "Issue closed in the first turn" passes the Run thread write with Status Done, fails with the agent unassigned, and the same read fails for an ordinary task.
- [ ] **Step 2:** Run. Expected: fail. Implement. Run. Expected: pass. Commit.

## Task 11: The item run (tasks.md 4.2)

**Files:** Create `src/conductor/item-run.mts`, `item-run.test.mts`. Modify `task-run.mts` (`planTurn` branches on `facts.item`), `turns.mts`, `lib/owner.mts`, `lib/owner.test.mts`, `tests/support/conductor/fake-driver.mts` (`itemWorld(kind)`, `itemDone()`).

**Interfaces (produces):** `itemRun(s: RunState): Generator<Op, RunEnd, unknown>` (attempt 1, after the claim) and `afterItemTurn(s: RunState, result: StepResult): Generator<Op, RunEnd, unknown>` (routes, then the step `item-check-<t>` that reads the issue and removes the told cell). `checksRoute` is not taken in the phase `item`. `parkedText(q, limit)` and `routeQuestion` clip only when the phase is not `item`; `questionComment` prints `boardPhase(phase)`.

- [ ] **Step 1:** Failing tests: "Planning item from claim to close" with its exact operation names; "Plan item"; "Question in an item run"; `waiting` for `checks` waits on `<run id>/turn-1`; "Item done with the issue open"; "Item done after the owner closed the issue"; "Long closing entry" of 8,000 characters that holds a code fence, `{{runId}}` and CRLF reaches the comment and the ask unchanged and the notice stays at 500; an ordinary task's question is still clipped.
- [ ] **Step 2:** Run. Expected: fail. Implement. Run `pnpm run test:unit`. Expected: pass. Commit.

## Task 12: The owner's yes for a close (tasks.md 4.3)

**Files:** Modify `src/conductor/turns.mts`, `item-run.test.mts`, `cli.mts`, `cli.test.mts`, `lib/owner.mts`, `lib/status.mts`, `lib/status.test.mts`.

**Interfaces (produces):** `isCloseQuestion(text: string): boolean` in `lib/owner.mts`: the text starts with `Close question:`; `CLOSE_TITLE = 'answer on the Workflows page only'`, which the ask's title ends with and by which `runAnswer` recognises the question. `OpenQuestion` gains `title: string`, read from `request.title` of `t3 workflow questions --json` (T3 0.1.15 writes it there), or the empty string. The ask is `ask-<n>`, then `ask-<n>-2`, `ask-<n>-3`; the notice's reason is `close-answer-<n>-<k>`.

- [ ] **Step 1:** Failing tests: "Yes on the Workflows page"; "Yes by a signal" (no turn, no comment, the label unchanged, one notice, the same text asked again as `ask-1-2`), then a counted answer to the second ask goes on; "Takeover by a signal"; a withdrawn question ends with `question-withdrawn`; "Close check"; a planning item's or a task's question that starts `Close question:` is an ordinary question. In `cli.test.mts`: "Answer to a close question" exits 1, signals nothing and names the Workflows page; `--take-over` signals.
- [ ] **Step 2:** Run. Expected: fail. Implement. Run. Expected: pass. Commit.

## Task 13: Item runs in restarts and in the tick (tasks.md 4.4, 4.5)

**Files:** Modify `src/conductor/lib/restart-run.mts`, `lib/restart.mts`, `lib/repair.mts`, `lib/status.mts`, `lib/reconcile.mts`, `lib/owner.mts` (`claimHolds`), `task-run.mts`, `lib/conductor.types.mts` (remove `StatusRead.skipped`), `cli.mts`, and their tests, `task-run-restart.test.mts`, `tick.test.mts`.

**Interfaces (produces):** `itemResume(item: BoardItem): string | null` in `lib/restart.mts`: `an item run resumes only in plan, not <phase>` for an item run whose Run phase is neither `plan` nor empty. `claimHolds(deps, facts, opts?: { closedOk?: boolean })`; `finishRestart` passes `closedOk` when `facts.item` is set, and so does a restarted item run's first guard once its thread is launched (`current !== null`); before the launch a closed issue still refuses. `working(run: RunInfo, record: RunRecord | null): boolean` in `lib/reconcile.mts`: status `running`, or `waiting` with a detail that starts with `agent `, or `provingAgain(run, record)` from Task 9.

- [ ] **Step 1:** Failing restart tests: "Restarted planning item"; "Item run in implement" for the proof, the gate and the owner's command, each with no write; "Restarted item run closes its issue in its first turn" with Status Done, driven once to the end and once interrupted after `turn-1` and driven again with `first.journal`, which reaches steps 12 to 14 and `item-check-1`; the issue closed before the launch still ends the run with `guard`; a restarted close run that edited the body and asks, also replayed after its ask.
- [ ] **Step 2:** Failing tick tests: "Ready plan item", "Ready planning item with one slot", "Ready outline", "Dead item run"; the status has no skipped line; "Item run closes its own issue" with status `waiting` and detail `agent turn-1`; "Restarted item run proves itself again": the detail `queue …`, the claim `complete` and no `threadId` in its record; the same item cancelled with `settled` while it is queued before its first proof (claim `none`), and while it is at an ask, at `<run id>/turn-1` and at a hold. Replace the tests that expect the skip.
- [ ] **Step 3:** Run. Expected: fail. Implement. Run `pnpm run test:unit`. Expected: pass.
- [ ] **Step 4:** Commit.

## Task 14: Refresh (tasks.md 5.1, 5.2, 5.3)

**Files:** Create `src/conductor/lib/refresh.mts`, `lib/refresh.test.mts`. Modify `lib/run-record.mts`, `lib/run-record.test.mts`, `turns.mts`, `task-run.mts`, `item-run.mts`, `lib/switch.mts`, `tick.mts`, `task-run-restart.test.mts`, `task-run-switch.test.mts`, `tick.test.mts`, `tick-guards.test.mts`.

**Interfaces (produces):**
- `cellOf(settings: Settings): string`: `model.review` as written, or `none`.
- `swapTold(store: Store, runId: string, patch: { told?: string; refreshing?: 'sending' }): Promise<boolean>`: one atomic update that changes nothing and answers false when `told` is gone.
- `markSent(store: Store, runId: string): Promise<void>` sets `sent` when the record holds `sending`; `clearSending(store, runId)` removes `sending` after a failed send.
- `takeTold(store: Store, runId: string): Promise<'sending' | 'sent' | null>`: removes `told` and answers `refreshing`, in one update.
- `refresh(ctx: TickCtx): Generator<Op, void, unknown>`, the phase `refresh` after `stuck`, not on an ended board.

Per item: conditions, thread (Run thread, else `launchSearch` with its own subject and the answer `one`), a fresh read of board, issue, record and thread in one step, `swapTold(refreshing: 'sending')`, the send, `markSent`, then `swapTold({ told: cell })`. A `blocked` that `restartLabelOwned` accepts does not count.

The run writes `told` in the guard step of the first plan or item turn, and only while that turn's thread is not launched (`current === null`): a replayed first guard of a restart neither changes `told` nor puts it back. `check-<t>` and `item-check-<t>` call `takeTold`. When it answers `sending` or `sent`, `switchModel` runs looks `idle-0-<i>` before the first switch attempt of the run only (`s.switches === 0`), each true only when the record reads `sent` and the thread is idle.

- [ ] **Step 1:** Failing tests for every scenario of "Refresh the review model of a planning run", "Told cell recorded", "Plan done removes the told cell", "Refresh sent before the plan ended", "Plan ended while the refresh was being sent", "Refresh never finishes" (30 looks, then `guard-switch-1`), a refresh followed by a reswitch (no step name is yielded twice), several matches of the search, a failed send that leaves `told` and is retried by the next tick, a failed send that leaves `told` and lets the next item go on, a queued message in a busy thread that counts as sent so the next tick sends nothing, and a second tick that sends nothing. Two replays of a restarted plan run with `first.journal`: the cell changed after the launch leaves `told` at the launch's cell; after `takeTold` the record still has no `told`.
- [ ] **Step 2:** Failing guard tests in `tick-guards.test.mts`: the refresh refused after the board was renamed, after the cell changed back, after the thread went idle and after `told` was removed; the notice of an open case and of an answer that did not count refused after a rename and not sent twice.
- [ ] **Step 3:** Run. Expected: fail. Implement. Run `pnpm run test:unit`. Expected: pass. Commit.

## Task 15: Skill texts (tasks.md 6.1 to 6.5)

**Files:** Modify `skills/task-run/SKILL.md` and its `references/workflow-run.md`, `care-github.md`, `item-run.md`, `close-run.md`, `run-mark.md`; `skills/milestone-breakdown/SKILL.md`; `skills/task-publishing/SKILL.md`; `skills/project-conductor/references/board-thread.md`. Create `tests/integrations/task-run/worktree-sync.test.mts`.

**Interfaces (produces):** in `workflow-run.md` the sections `## Care turns`, `## Item runs` and `## Refresh`; in `care-github.md` the section `### A covered head`. The worktree commands are one `sh` fence under `## Care turns` with `branch` as its only input; it prints `up to date`, `fast-forward`, `rebased` or `conflict`, and leaves the worktree unchanged on `conflict`.

- [ ] **Step 1:** Failing integration test that extracts the fence, as `tests/integrations/task-run` tests do today, and runs it on a real repository: "Worktree behind after a branch update"; "Unpushed commit and a moved branch", where every sha of `origin/<branch>` is still an ancestor of `HEAD` and the local commit's change is there; a local merge commit is kept as a merge; a conflict prints `conflict`, with `HEAD` and the status as before.
- [ ] **Step 2:** Write the sections from the specs "Workflow run: care turns", "Workflow run: item runs", "Workflow run: review refresh" and "A covered head". Put the exception's commands only in `care-github.md`, and a pointer at each `task-run` place of the proposal's first list.
- [ ] **Step 3:** Update the places of the proposal's third list. `board-thread.md`: an answer to a close question is given on the Workflows page; the board thread never relays it.
- [ ] **Step 4:** Run `repo-search -- "workflow run care turn item run not given"` and correct every text that still says a workflow run pauses in care or skips item runs.
- [ ] **Step 5:** Run `pnpm run test:integration` and `node scripts/skills.mts validate`. Expected: pass, `SKILL.md` files under their line limit. Commit `docs(task-run): …`.

## Task 16: Build and full check (tasks.md 7.1)

**Files:** Modify `src/conductor/conductor.mts` (task `version: 3`, tick `version: 2`), `conductor.test.mts`; generated `skills/project-conductor/assets/conductor/`.

- [ ] **Step 1:** Change the two version assertions, see them fail, raise the versions, see them pass.
- [ ] **Step 2:** Run `pnpm run build`, then `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .`. Expected: all pass and `git status` shows only intended files.
- [ ] **Step 3:** Commit.

## Task 17: Pilot (tasks.md 7.2 to 7.9)

Needs the board https://github.com/users/raidenyn-shadow/projects/6, the repository `raidenyn-shadow/conductor-workflow-scratch` and the owner, who approves, comments and reviews from `raidenyn`. Ask the owner for each of these acts when it is due, and write the evidence into `real-run.md` in this change as it arises: run ids, times, the read before and after.

- [ ] **Step 1:** End the board's open runs with `cli.mjs cancel`, install with `node skills/project-conductor/assets/conductor/cli.mjs install`, and record the versions `check` prints.
- [ ] **Step 2:** Turn on "require branches to be up to date" for `main` of the pilot repository; record the setting before and after, and restore it at the end.
- [ ] **Step 3:** Run one task whose pull request first fails the check `test`. Record the care turn, the fix and the new head's review.
- [ ] **Step 4:** With the approval withheld: ask the owner for a commit on the branch, which makes the head uncovered; record auto-merge turned off by the run, the review turn, and auto-merge turned on by the run, each with its read back.
- [ ] **Step 5:** Ask the owner for one comment and one review with changes requested; record for each the run that found it and its care turn.
- [ ] **Step 6:** On the covered head, ask the owner to turn auto-merge off by hand. Push to `main`, so the branch is behind. Record two ticks with no update, the `mergeStateStatus` and auto-merge read as off. Ask the owner for the approval; record the branch update with no turn and no new `Head review:` line, auto-merge turned on for the new head, the merge and the run's end `completed`.
- [ ] **Step 7:** Measure the time from the check's `completedAt` to the next round for at least three heads, and write the judgement. Under 12 minutes, the tick's interval plus its work, is fast enough. Otherwise do the second half of tasks.md 7.6, test first.
- [ ] **Step 8:** Publish a small planning item on the board, run it to its published tasks, and record the run's status and detail during the agent turn. Change `model.review` during its first turn; record when the message arrived and what it changed.
- [ ] **Step 9:** As the last run, since the board has one slot and a reinstall needs every run to be ended, leave one run waiting in care for a day; record the journal's size and the time of one wake.
- [ ] **Step 10:** After any code change during the pilot, repeat Task 16, the install and each proof the change affects.
- [ ] **Step 11:** Write the pull request's report from tasks.md 7.9. Every row of the proposal's care table names a test by file and title, or a record in `real-run.md`.
