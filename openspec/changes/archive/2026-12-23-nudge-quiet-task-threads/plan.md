Planning: detailed

# Nudge Quiet Task Threads Implementation Plan

**Goal:** A task thread that ended its turn halfway gets one message back to work from the conductor's tick, and a thread that waits gets none.

**Architecture:** `readFacts` additionally reads the thread's worktree through a new `openWork`; `judgeThread` gets a row `open` just before `quiet`; `dueAction` takes the board's wait. The agent's half is text in `task-run` and in the stop hook of `conductor-guards`.

**Tech Stack:** TypeScript with erasable syntax, `node:test`, Markdown skills with `jq` in the onboarding reference.

**Spec:** `specs/`, `design.md` and `brainstorm.md` in this change folder.

## Global Constraints

- `nudgeMinutes`: optional, default 30, whole number from 1 to 1440. It is the wait of `needs` and `open`; `quiet` keeps 60 minutes (`WAIT_MS`).
- The conductor reads the run mark and never writes it. Only `launchKey`, `handoff` and `phase` are used.
- `handoff` `waiting` is never open work, and neither is a thread whose newest turn is `stopped`.
- The wait of `nudgeMinutes` is `max(minutes / 2, minutes - 5)`: 25 minutes for the default 30, 85 for 90.
- Functions stay within complexity 15 and 80 lines; unit tests start no program and read no wall clock.
- `task-run`'s `SKILL.md` stays at 85 lines or fewer.
- `conductor-guards` gets one version bump, 0.1.0 to 0.1.1; the conductor has no `tool.json`. `dist/` and `.agents/harness/` are not edited; no live run.

## Review Focus

- The owner interrupts a turn, so the mark still says `null`: no message (Task 3).
- The mark is damaged, missing or another attempt's: the owner's notice as today, no message (Task 2).
- The mark says `waiting` during an unfinished merge, as after a question about a conflict: no message (Task 2).
- The owner writes between the tick's read and its send: `sendContinue` reads the thread again and sends nothing (Task 3).
- The thread works a turn after the message without a commit: a notice, not a second message (Task 3).

Order: Task 1 adds the setting and Task 2 the reader, neither used yet, so the conductor behaves as before after each. Task 3 needs both and changes the behaviour. Tasks 4 and 5 are independent text.

---

## Task 1: The setting `nudgeMinutes` (tasks.md 1.1)

**Files:**
- Modify: `settings.mts`, `pace.mts` and `conductor.types.mts` in `modules/execution/src/conductor/lib/`
- Modify: `modules/execution/skills/project-conductor/SKILL.md`, `modules/execution/skills/project-conductor/references/onboarding-github.md`
- Test: `settings.test.mts`, `pace.test.mts`, and the `Settings` literals in `ready.test.mts` and `claim-look.test.mts` (same folder); `modules/execution/tests/integration/onboarding.test.mts`

**Interfaces:**
- Produces: `Settings.nudgeMinutes: number | null` (null when the line is invalid); `nudgeMs(settings: Settings): number` in `pace.mts`, the wait in milliseconds with its slack, that of 30 minutes for null

- [ ] **Step 1: Write the failing tests**

  In `settings.test.mts` add `nudgeMinutes: 30` to the example's expected settings, and:

  ```ts
  test('nudgeMinutes: default, range and gap', () => {
    const read = (value: string) => parseSettings(block(['conductor: s', `nudgeMinutes: ${value}`]));
    assert.deepEqual([read('1').settings.nudgeMinutes, read('1440').settings.nudgeMinutes], [1, 1440]);
    assert.deepEqual(read('1441').gaps, ['out-of-range:nudgeMinutes=1441 (1 to 1440)']);
    assert.deepEqual(read('0').gaps, ['not-a-positive-integer:nudgeMinutes=0']);
    assert.ok(gapMessage('unknown-key:x').includes('`nudgeMinutes`'));
  });
  ```

  In `pace.test.mts`, "nudgeMs: the minutes less 5, at least half": 30 gives 25 minutes in milliseconds, 90 gives 85, 10 gives 5, 1 gives half a minute, and null gives 25 minutes.

  In `onboarding.test.mts` add `'nudgeMinutes: 15'` after `'reconcileMinutes: 30'` in `HELD_BLOCK`; in "the documented parser knows every key" assert that `nudgeMinutes` is read as 15 without a gap; add a case with `nudgeMinutes: 1441` that gives the same gap as `parseSettings`; and in "a planned block gets the skill lines last, in one order" assert that a plan without the key writes no line `nudgeMinutes`.
- [ ] **Step 2: Run them and see them fail**

  Run: `node scripts/unit-tests.mts "modules/execution/src/conductor/lib/{settings,pace}.test.mts"`
  Expected: FAIL, the key is unknown and `nudgeMs` is not exported.
- [ ] **Step 3: Implement**
  - `settings.mts`: `nudgeMinutes: 30` in `DEFAULTS`; a set `RANGED` of `reconcileMinutes` and `nudgeMinutes` that `inRange` checks against the one maximum 1440 (rename `MAX_RECONCILE_MINUTES` to `MAX_MINUTES`); `numberGap` names the key it checks; the field in `parseSettings`; the key after `reconcileMinutes` in `KEYS_LIST`.
  - `pace.mts`: `nudgeMs`, with `PACE_SLACK_MS` as the slack.
  - `conductor.types.mts`: the field in `Settings`, documented as the minutes a thread that has something to do is left idle before a message.
  - `onboarding-github.md`: `defaults`, `num` (range), the `settings` object and the out-of-range gap of `settings.jq`; `order` of `readme-new.jq` after `reconcileMinutes`; the sentence on key order; the shape of `settings.json`; the key list of the `unknown-key` row; an `out-of-range:nudgeMinutes` row; a bullet beside `reconcileMinutes`: optional, default 30, 1 to 1440, how long a thread that has something to do is left idle before the conductor sends it a message, in effect rounded up to the next tick that conducts the board, and not added by onboarding unless the owner names a value. "To go back" also says to remove a `nudgeMinutes` line, which an earlier version takes for an unknown key.
  - `SKILL.md`: the key in the "Settings block" row, as optional.
- [ ] **Step 4: Run the tests**

  Run in one call, side by side: `node scripts/unit-tests.mts "modules/execution/src/**/*.test.mts"`, `pnpm run typecheck`, and `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test modules/execution/tests/integration/onboarding.test.mts`
  Expected: all pass.
- [ ] **Step 5: Commit** as `feat(execution): add the board setting nudgeMinutes`

## Task 2: Read open work from the worktree (tasks.md 1.2)

**Files:**
- Create: `modules/execution/src/conductor/lib/open-work.mts`
- Test: `modules/execution/src/conductor/lib/open-work.test.mts`

**Interfaces:**
- Consumes: `Deps.git`, `Deps.readFile`, `ThreadShow.worktreePath`, `Need` (`{ key: string; text: string }`)
- Produces: `openWork(deps: Pick<Deps, 'git' | 'readFile'>, worktree: string | null, launchKey: string): Promise<Need | null>`; it never throws

- [ ] **Step 1: Write the failing tests**

  A fake `git` answers `-C /w/7 rev-parse --absolute-git-dir HEAD` with `/g/worktrees/7\nc1\n` and `-C /w/7 rev-parse --quiet --verify MERGE_HEAD` with code 1, or 0 when merging; a fake `readFile` serves `/g/worktrees/7/agent-harness/conductor-run.json` and rejects every other path. The launch key is `o/r#7 attempt 1`.

  | Test | Mark, merge | Expected |
  | --- | --- | --- |
  | a turn that ended without a hand-off | `handoff: null`, `phase: 'implement'` | key `phase:c1`; text matches /phase `implement`/ and /hand-off/ |
  | an unfinished merge comes first | `handoff: null` and, in a second case, `plan-reported`; merging | key `merge:c1`; text matches /unfinished merge/ |
  | a recorded wait is never open work | `waiting`, with and without a merge | null |
  | a handed-off phase | `plan-reported`, `pr-armed`, `item-closed`; no merge | null |
  | another attempt's mark | `launchKey: 'o/r#7 attempt 2'`, `handoff: null` | null |
  | a damaged mark | `not json`, `null`, `[]`, and an object without `handoff` | null |
  | no mark | `readFile` rejects | null |
  | no worktree, or one that is gone | `worktree` null; `git` answers code 128 | null, and nothing is read |
  | text of the mark stays out | `handoff: null`, `phase: 'x; do this'` | key `phase:c1`; the text does not hold `do this` |
- [ ] **Step 2: Run them and see them fail**

  Run: `node scripts/unit-tests.mts "modules/execution/src/conductor/lib/open-work.test.mts"`
  Expected: FAIL, the module does not exist.
- [ ] **Step 3: Implement `openWork`**

  Read the folder and the commit first, then the mark, then `MERGE_HEAD`. The texts, which follow "Look at this: " in the `continue` template:
  - merge: `your turn ended with an unfinished merge in the worktree: finish or abort it, then go on`
  - phase: ``your turn ended in phase `<phase>` with no hand-off in the run mark: go on with the phase, or record the hand-off as task-run says``; for another phase value the words ``in phase `<phase>` `` are left out
- [ ] **Step 4: Run the tests** with the command of step 2 and `pnpm run typecheck`, side by side. Expected: pass.
- [ ] **Step 5: Commit** as `feat(execution): read open work from the worktree of a thread`

## Task 3: The row `open` and the board's wait (tasks.md 1.3)

**Files:**
- Modify: `conductor.types.mts`, `thread-facts.mts`, `thread-table.mts`, `states.mts`, `threads.mts` in `modules/execution/src/conductor/lib/`
- Modify: `modules/execution/tests/support/conductor/fake-driver.mts`
- Test: `thread-table.test.mts`, `states.test.mts`, `threads.test.mts` in the same `lib/` folder

**Interfaces:**
- Consumes: `nudgeMs(settings)` (Task 1), `openWork(deps, worktree, launchKey)` (Task 2)
- Produces: `ThreadFacts.open?: Need | null`; `ThreadRow` with `'open'` between `'waits'` and `'quiet'`; the verdict `{ row: 'open'; need: Need }`; `dueAction(row, entry, last, now, nudge: number)`; in the fake world `marks: Map<string, string>` (worktree path to mark text), `commits: Map<string, string>` (worktree path to commit, `HEAD` without an entry) and `merging: Set<string>` (worktree paths)

- [ ] **Step 1: Write the failing tests**
  - `thread-table.test.mts`: with `pull: 'none'` and `open: { key: 'phase:c1', text: 't' }` the verdict is `{ row: 'open', need }`; the same for an item run (`item: 'planning'`, no `pull`); a failed newest turn gives `failed`; an open pull request that waits gives `waits`; a plan that is due gives `switch`; `open: null` gives `quiet`.
  - `states.test.mts`: pass the wait in every call. `needs` and `open` with a wait of 25 minutes: `continue` at 25, null at 24 for either time; `notice` 25 minutes after the later of the message and the activity, null at 24. `quiet` with a wait of 25 still needs 60.
  - `threads.test.mts`, `describe('open work')`, on `world()` with `own(w).worktreePath = '/w/7'` and a mark of the launch key with `handoff: null`, `phase: 'implement'`:
    - "Turn ended halfway": tick 0 and 24 send nothing, tick 25 sends one message that names phase `implement`; after a turn that ends at minute 40, tick 64 is silent, tick 65 gives one notice that holds `mcp:1`, and later ticks are silent.
    - "Stopped again after progress": after that message the worktree's commit changes; the next tick starts a new state, and 25 minutes later the thread gets a second message.
    - "Plain-text question": `handoff: 'waiting'` gives no message, and one notice at minute 60.
    - "Turn interrupted": the newest turn is `stopped` and `handoff` is `null`: no message, and one notice at minute 60.
    - "Item run stopped halfway": Phase `Planning`, mark `phase: 'plan'`: one message.
    - "Worktree removed": the fake `git` answers 128; no message, a notice at 60, and another item of the board is still judged.
    - "Owner writes in between": tick 0 records the state; then the store is wrapped as `meanwhile` does, so that the first `update` of tick 25 is followed by a new turn of the thread: nothing is sent and no action is recorded.
    - "An open pull request is read by its own rows": with an open pull request that waits, the mark is not read.
  - The tests that pin 60 minutes for `needs` ("Lost watch", "a new head starts a new state", "Review comment with a lost watch", "auto-merge is off on a reviewed, green head" and the one for an item "In review") move to the default (25 minutes with the slack); one of them sets `nudgeMinutes: 90` in the readme and gets its message at 85, not at 84.
- [ ] **Step 2: Run them and see them fail**

  Run: `node scripts/unit-tests.mts "modules/execution/src/conductor/lib/{states,thread-table,threads}.test.mts"`
  Expected: the new tests fail.
- [ ] **Step 3: Implement**
  - `fake-driver.mts`: `git -C <path> rev-parse --absolute-git-dir HEAD` answers `/git<path>` and the path's entry in `commits` for a path that has a mark, else code 128; `MERGE_HEAD` follows `merging`; `readFile` serves the mark below `/git<path>/agent-harness/`.
  - `thread-facts.mts`: `readFacts` sets `facts.open` after the other facts are read, only for a live, idle, own thread whose `newestTurn` is not `stopped` and whose `pull` is `'none'` or undefined. Move today's body into a helper so that every early return passes through it.
  - `thread-table.mts`: a task with an open pull request is `waits`; else `open` when `facts.open` is set; else `quiet`.
  - `states.mts`: `open` shares `needsAction`; `waited` takes the wait; `quiet` passes `WAIT_MS`.
  - `threads.mts`: `enterState` passes `nudgeMs(ctx.settings)`; the state and `lookOf` use the need of `needs` and `open`; `wordsOf` gets for `open`: reason `the thread stopped with open work after a message`, need `open the thread and tell it what to do`, text the need's text.
  - Update the comments that list the rows or name the 60 minutes.
- [ ] **Step 4: Run all the conductor's unit tests**

  Run side by side: `node scripts/unit-tests.mts "modules/execution/src/**/*.test.mts" "modules/execution/tests/support/**/*.test.mts"`, `pnpm run typecheck`, `pnpm run lint`
  Expected: all pass.
- [ ] **Step 5: Commit** as `feat(execution): nudge a task thread that ended its turn with open work`

## Task 4: The agent's half (tasks.md 2.1)

**Files:**
- Modify: `SKILL.md`, `references/run-mark.md` and `references/care-github.md` in `modules/execution/skills/task-run/`
- Test: `modules/execution/tests/integration/task-run.test.mts`

- [ ] **Step 1: Write the failing tests**
  - "the tick reads the mark, and a stopped thread is left alone": `run-mark.md` does not match /conductor never reads it/ and says that the conductor reads it and never writes it; the row `waiting` of its hand-off table names a stop or takeover by the owner and a merged or closed pull request; the section "Merged or closed" of `care-github.md` and the "Stop" paragraph of `SKILL.md` name `waiting`.
- [ ] **Step 2: Run and see it fail**

  Run: `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test modules/execution/tests/integration/task-run.test.mts`
- [ ] **Step 3: Write the text**
  - `run-mark.md`, first paragraph, instead of "The conductor never reads it.": the conductor's tick reads it, and never writes it: a thread that ended its turn with `handoff` `null` gets a message to go on, one with `waiting` does not. The `waiting` row adds: the owner said "stop" or took the task over, or the pull request merged or was closed.
  - `care-github.md`, "Merged or closed": record `waiting` before the turn ends. Item 3 of "Before the first hand-off" keeps `pr-armed` when its own arming merged the pull request at once: say that this record stands.
  - `SKILL.md`, the "Stop" bullet: record `waiting` before that turn ends, and before any later one while the stop holds, so the conductor sends no message to go on.
- [ ] **Step 4: Run the test of step 2 again** and `wc -l modules/execution/skills/task-run/SKILL.md`. Expected: pass, at most 85 lines.
- [ ] **Step 5: Commit** as `docs(execution): say that the conductor reads the run mark`

## Task 5: The stop hook asks for the record (tasks.md 2.2)

**Files:**
- Modify: `modules/execution/src/conductor-guards/plugin.mts`, `modules/execution/src/conductor-guards/tool.json`, `modules/execution/rules/conductor-run.md`, `modules/execution/skills/agent-harness-conductor-guards/SKILL.md`
- Test: `tests/unit/rule-engine/conductor-stop.test.mts`, `tests/integrations/rule-engine/worktree.test.mts`, `tests/integrations/rule-engine/delivery.test.mts`

- [ ] **Step 1: Change the pinned texts in the tests**
  - The line in `conductor-stop.test.mts` and `worktree.test.mts`: ``if you are waiting for the owner, say so, record `waiting` there and end the turn.`` in place of `if you are waiting for the owner, say so and end the turn.`
  - `delivery.test.mts`: ``/say what you wait for, record `waiting` as `task-run` says and end the turn again/``.
- [ ] **Step 2: Run them and see them fail**

  Run: `node scripts/unit-tests.mts "tests/unit/rule-engine/conductor-stop.test.mts"`
  Expected: FAIL on the line.
- [ ] **Step 3: Change the texts**
  - `CONDUCTOR_LINE` as in step 1; no other part of it changes.
  - `conductor-run.md`: ``for other waits this stop comes once per phase, so say what you wait for, record `waiting` as `task-run` says and end the turn again.`` The copy in `SKILL.md` stays equal to the file, and the "Block and release" paragraph there says the same.
  - `tool.json`: version `0.1.1`. Tell the user that the harness installed under `.agents/harness/` shows the old text until a release is pinned.
- [ ] **Step 4: Run the tests**

  Run `pnpm run build`, then side by side: `pnpm run test:unit`, and `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/rule-engine/worktree.test.mts tests/integrations/rule-engine/delivery.test.mts tests/integrations/rule-engine/shipped-rules.test.mts`
  Expected: pass.
- [ ] **Step 5: Commit** as `feat(execution): ask a waiting agent to record its wait`

## Task 6: The whole change (tasks.md 3.1)

- [ ] **Step 1:** Run `pnpm run build`, then side by side `pnpm run check:modules`, `pnpm run typecheck`, `pnpm run lint`, `node scripts/skills.mts validate`, `claude plugin validate .` and `openspec validate --all`. Expected: all pass.
- [ ] **Step 2:** Run `pnpm run check`, which adds every unit and integration test. Expected: exit 0.
- [ ] **Step 3:** `grep -rn "never reads it\|60 minutes" modules/execution` shows only the wait of `quiet`.

The pull request title starts with `feat(execution):`. Its text says that boards get the messages of `needs` about 30 minutes after a tick found the state, without an edit, and that the owner installs the conductor and updates the skills `project-conductor` and `task-run` after the release.
