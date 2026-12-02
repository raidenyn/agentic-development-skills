# Hold a Conductor Run's Turn Open — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A worktree that `task-run` marks as a conductor run has its main agent's turn end blocked once per phase by the hooked-rules stop predicate `conductor-phase-open` until the phase is handed off; a hand-started session is never held.

**Architecture:** A new `lib/run-mark.mts` reads `<git dir>/agent-harness/conductor-run.json` of the event's checkout from disk. The handler's turn-end path evaluates every switched-on predicate under the one session lock, records run phases in a new `runStops` list of the version-1 session file, joins the parts into one block, and returns one release. Skills (`task-run`, `project-conductor`, `agent-harness-hooked-rules`) gain the handshake, the review lines and the docs.

**Tech Stack:** strict TypeScript (erasable syntax) on Node ≥ 24, `node:test`, Biome, pnpm; shipped tool built by `pnpm run build`/`pnpm run harness:update`.

**Spec:** `openspec/changes/hold-conductor-run-turn/` — `design.md` (D1–D7), `specs/conductor-phase-stop`, `specs/openspec-stop-reminder`, `specs/task-run-thread`, `specs/conductor-wake`; task [#38](https://github.com/raidenyn/agentic-development-skills/issues/38).

## Global Constraints

- Predicate name exactly `conductor-phase-open`; `STOP_PREDICATES` = `['conductor-phase-open', 'superspec-finalize-pending']`.
- Mark path `<git dir>/agent-harness/conductor-run.json`; `handoff` ∈ `null | 'plan-reported' | 'waiting' | 'pr-armed'`; `phase` ∈ `plan | implement`. Fields may be added, never renamed.
- Mark read limit 65,536 bytes; rule-text cap 9000 UTF-8 bytes per part; 40 newest `runStops` kept; session `version` stays 1.
- Handler never runs a process (no `git`); reads are non-blocking, regular files only.
- Biome: function cognitive complexity ≤ 15, ≤ 80 lines; no new override; no `!`-free rewrites needed.
- Never edit `skills/*/assets/` or `.agents/harness/` by hand; bump `src/hooked-rules/tool.json` once (0.5.0 → 0.6.0); then `pnpm run harness:update`.
- Do not switch `conductor-phase-open` on in this repo's `.agents/harness.json`; do not install `repo-conductor-run.md`; no file named `repo-unattended-run.md`.
- Instruction lines exactly `Review model: <cell>` (or `none`) and `Review rounds: <n>`, right after `Conductor thread:`.
- Conventional Commits; no new dependency.
- Every task that changes `src/hooked-rules/` ends with `pnpm run harness:update` (same version until Task 7; the update compares file hashes) before its tests and commit, and commits the regenerated `skills/agent-harness-hooked-rules/assets/` and `.agents/harness/` files; otherwise `tests/integrations/build/vendored.test.mts` fails the verify gate.

## Review Focus

1. **Mark in a linked worktree with a relative `gitdir:`** (`worktree.useRelativePaths`) — must resolve against the checkout, like `commonDir` does. Test in Task 2.
2. **Nested project root** (event root is a subdirectory of the checkout) — the checkout's git dir is used, not `<subdir>/.git`. Test in Task 2.
3. **Mark present but predicate's rule missing** (switched on, no rule lists it) — passes, no record, no lock. Test in Task 4.
4. **Session file written by the older handler** (no `runStops`) and then read by the older handler after the new one wrote `runStops` — the new parse accepts it; old one ignores the key. Test in Task 3 (new side only).
5. **Both predicates open but one already recorded** — only the unrecorded part blocks; release removes only the ids written by that block. Test in Task 4.

---

### Task 1: Register the predicate

**Files:**
- Modify: `src/hooked-rules/lib/stops-config.mts:8`
- Test: `src/hooked-rules/lib/rules.test.mts`; create `src/hooked-rules/lib/stops-config.test.mts` (none exists)

**Interfaces:**
- Produces: `STOP_PREDICATES = ['conductor-phase-open', 'superspec-finalize-pending']`; exported const `CONDUCTOR_PHASE_OPEN = 'conductor-phase-open'` from `stops-config.mts`.

- [ ] **Step 1: Write failing tests**
  - `stopsConfig({stops: ['conductor-phase-open', 'superspec-finalize-pending']})` → `{stops: [both], errors: []}`.
  - `stopsConfig({stops: ['finalize-later']})` error message includes `conductor-phase-open, superspec-finalize-pending`.
  - `parseRule('a.md', rule('pointer: "p"\nstops: ["conductor-phase-open"]'), {stops: ['superspec-finalize-pending']})` throws with `"hooked-rules": {"stops": ["conductor-phase-open"]}` in the message.
- [ ] **Step 2: Run** `node scripts/unit-tests.mts src/hooked-rules/lib/stops-config.test.mts src/hooked-rules/lib/rules.test.mts` — expect the new tests to FAIL.
- [ ] **Step 3: Implement** the constant and list.
- [ ] **Step 4: Run** the same command — PASS.
- [ ] **Sync:** `pnpm run harness:update`; include the regenerated files in the commit.
- [ ] **Step 5: Commit** `feat(hooked-rules): know the conductor-phase-open predicate`.

### Task 2: Run mark reader

**Files:**
- Modify: `src/hooked-rules/lib/stops.mts` (add `export` to `checkoutRoot` and `readLayout` only)
- Create: `src/hooked-rules/lib/run-mark.mts`, `src/hooked-rules/lib/run-mark.types.mts`
- Test: `src/hooked-rules/lib/run-mark.test.mts`
- Modify: `src/build.json` only if lib files are listed per tool (check how `stops.mts` is listed)

**Interfaces:**
- Consumes: `checkoutRoot(repoRoot: string): string | null`, `readLayout(path)`, `StopError` from `stops.mts`.
- Produces:
  - `type Handoff = null | 'plan-reported' | 'waiting' | 'pr-armed'`
  - `interface RunMark { launchKey: string; phase: 'plan' | 'implement'; handoff: Handoff }`
  - `export const RUN_MARK = ['agent-harness', 'conductor-run.json']`
  - `export function checkoutGitDir(repoRoot: string): string | null` — `.git` dir itself; else the `gitdir:` target of the `.git` file resolved against the checkout (never `commondir`); null when no checkout.
  - `export function readRunMark(repoRoot: string): RunMark | null` — null when no checkout or file absent (ENOENT/ENOTDIR); throws `StopError` otherwise invalid.

- [ ] **Step 1: Write failing tests** (temp dirs built with `fakeRepo` and plain `mkdirSync`; unit tests start no git process, so every layout is written by hand):
  - `main checkout mark` — `.git/agent-harness/conductor-run.json` with `{launchKey:'o/r#38 attempt 1', phase:'plan', handoff:null, reviewRounds:5}` → `deepEqual {launchKey, phase:'plan', handoff:null}`.
  - `linked worktree, absolute and relative gitdir` — checkout `.git` file `gitdir: ../store/worktrees/t1` → reads `store/worktrees/t1/agent-harness/conductor-run.json`; `checkoutGitDir` returns that real path.
  - `submodule` — checkout `.git` file `gitdir: ../.git/modules/sm`, no `commondir` there → reads `<super>/.git/modules/sm/agent-harness/conductor-run.json`.
  - `linked worktree ignores commondir` — the worktree's gitdir has `commondir` `../..` → the mark is still read from the worktree gitdir, not the common dir.
  - `nested root` — `readRunMark(join(dir,'a/b'))` reads the checkout's mark.
  - `absent` → `null`; `no checkout` → `null`.
  - each handoff value parses; `handoff:'done'`, `phase:'review'`, `launchKey:''`, missing `handoff`, array JSON, `not json`, invalid UTF-8 bytes, 65,537-byte file, a directory at the path → `assert.throws(..., StopError)`. (The FIFO case needs `mkfifo`, so it is an integration test in Task 4 Step 5.)
- [ ] **Step 2: Run** `node scripts/unit-tests.mts src/hooked-rules/lib/run-mark.test.mts` — FAIL (module missing).
- [ ] **Step 3: Implement.** Reading copies `readReceipt`'s pattern (O_NONBLOCK open, `fstat().isFile()`, read limit+1, fatal `TextDecoder`); a `hasOwn(value,'handoff')` check so a missing key is invalid, not null. Keep each function ≤ 15 complexity.
- [ ] **Step 4: Run** — PASS; `pnpm exec biome check src/hooked-rules` clean.
- [ ] **Sync:** `pnpm run harness:update`; include the regenerated files in the commit.
- [ ] **Step 5: Commit** `feat(hooked-rules): read the conductor run mark`.

### Task 3: `runStops` in the session file

**Files:**
- Modify: `src/hooked-rules/lib/session.types.mts`, `src/hooked-rules/lib/session.mts`
- Test: `src/hooked-rules/lib/session.test.mts`

**Interfaces:**
- Produces: `interface RunStopRecord { launchKey: string; phase: 'plan' | 'implement'; id: string }`; `SessionState.runStops?: RunStopRecord[]` (absent = none; written only when non-empty).

- [ ] **Step 1: Write failing tests**
  - `a version-1 file without runStops reads as no records` — `readSession` of `{version:1,changes:[],applied:true,stops:[]}` → `corrupt` false and `state.runStops ?? []` deep-equals `[]`.
  - `a bad runStops entry is corrupt` — `{..., runStops:[{launchKey:'', phase:'plan', id:'x'}]}` and `runStops: {}` → corrupt.
  - `runStops round-trips` through `writeSession`/`readSession`.
  - `an empty runStops is not written` — `writeSession` of a state with `runStops: []` → the file has no `runStops` key.
  - No existing test is changed; they keep comparing `{version, changes, applied, stops}`.
- [ ] **Step 2: Run** `node scripts/unit-tests.mts src/hooked-rules/lib/session.test.mts` — FAIL.
- [ ] **Step 3: Implement** `readRunStop(value): RunStopRecord | null` beside `readStop`, and `readRunStops(value: unknown): RunStopRecord[] | null | undefined` (undefined when absent, null when invalid) that `parseSession` calls once, so `parseSession` stays under complexity 15; `empty()` unchanged; `parseSession` sets `runStops` only when the key is present (must be an array of valid entries); the writer omits the key when the list is empty.
- [ ] **Step 4: Run** session and handler tests (`node scripts/unit-tests.mts "src/hooked-rules/**/*.test.mts"`) — PASS with no existing test edited.
- [ ] **Sync:** `pnpm run harness:update`; include the regenerated files in the commit.
- [ ] **Step 5: Commit** `feat(hooked-rules): keep run stop records in the session`.

### Task 4: One turn-end path for both predicates

**Files:**
- Modify: `src/hooked-rules/lib/deliver.mts` (line 57–66), `src/hooked-rules/handler.mts` (`stop`, `stopWrite`, `releaseStop`), `src/hooked-rules/handler.types.mts`
- Create test: `src/hooked-rules/conductor-stop.test.mts` (keeps `handler.test.mts` from growing; copy its `repo`/`seed`/`context`/`call`/`turnEnd` helpers)
- Modify test: `tests/integrations/hooked-rules/worktree.test.mts`

**Interfaces:**
- Consumes: `readRunMark` (Task 2), `RunStopRecord` (Task 3), `CONDUCTOR_PHASE_OPEN` (Task 1).
- Produces:
  - `export const CONDUCTOR_LINE = (launchKey: string, phase: string): string` — exact text: ``Conductor run `${launchKey}` is in phase `${phase}` and has not handed it off. Go on by the schema's steps (`openspec instructions <step> --change <name>`) and `openspec/decision-policy.md`. If the phase is done, record the hand-off in the run mark as `task-run` says; if you are waiting for the owner, say so and end the turn. The next stop in this phase is not blocked.``
  - `export function blockText(rules: Rule[], line: string): string` in `deliver.mts`; `stopText(rules, change)` unchanged in signature and returns `blockText(rules, STOP_LINE(change))`.
  - In `handler.types.mts`: `interface StopPart { text: string; add(state: SessionState): SessionState; ids: string[] }`. In `handler.mts`: `conductorPart(state, mark, rules): StopPart | null`; `finalizePart(state, ctx, rules): StopPart | null`; `releaseStop(env, session, ids: string[], lock)` removes those ids from both `stops` and `runStops`.

- [ ] **Step 1: Write failing tests** in `conductor-stop.test.mts` (config `{stops:['conductor-phase-open','superspec-finalize-pending']}`, rule `.agents/hooked-rules/repo-conductor-run.md` with `stops: ["conductor-phase-open"]` and body `Hand off before you stop.`; mark written to `<dir>/.git/agent-harness/conductor-run.json`):
  - `open phase blocks` — no session file seeded; `block === CONDUCTOR_LINE('o/r#38 attempt 1','plan') + '\n\n' + 'Hand off before you stop.'` (pin the line as a literal in the test); `stored(r).runStops` length 1 with `{launchKey, phase:'plan'}`.
  - `same phase is released` — second call `null`, still one record.
  - `implement phase blocks again` — rewrite mark with `phase:'implement'` → block; two records.
  - `handed off passes` — for each of `plan-reported`, `waiting`, `pr-armed`: `null`, session file not created.
  - `no mark passes`, `subagent passes` (`agentId:'sub'`), `background passes` (`turnEnd(1)`) — `null`, no record.
  - `switched on without a rule passes` — no rule file → `null`, no session file.
  - `not switched on passes` — config `{stops:['superspec-finalize-pending']}` and no conductor rule → `null`.
  - `malformed mark rejects` — `handoff:'done'` → `await assert.rejects(call(...), StopError)`.
  - `unarmed session still blocks for the conductor` — seeded `applied:false`.
  - `release re-arms` — `await out.release()` → `stored(r).runStops ?? []` deep-equals `[]`; next call blocks.
  - `both predicates join` — add finalize rule + pending `add-x` + armed session: `block === conductorPart + '\n\n' + STOP_LINE('add-x') + '\n\n' + 'Finalize before you stop.'`; one record in each list; `release()` empties both (`stops` is `[]`, `stored(r).runStops ?? []` is `[]`).
  - `only the unrecorded part blocks` — seed a `runStops` record for the open phase; finalize pending → block equals finalize part only; `release()` leaves the seeded run record.
  - `mark in a sibling worktree only` — mark written by hand at `<dir>/.git/worktrees/t1/agent-harness/conductor-run.json` with `handoff: null` (plus `<dir>/.git/worktrees/t1/gitdir`); a turn end at `<dir>` → `null`, no session file.
  - `older session file keeps its fields` — seed `{version:1,changes:['add-x'],applied:true,stops:[]}` with no pending change; after the block the stored state deep-equals the seed plus `runStops` with one record.
  - `lock held at turn end` — `holdLock(sessionDirOf(r))` held past the wait with an open phase → `await assert.rejects(call(...))` and no `runStops` record.
  - `the 40 newest run records are kept` — seed 40 records of other launch keys → after a block, 40 records, newest last is this phase.
- [ ] **Step 2: Run** `node scripts/unit-tests.mts "src/hooked-rules/**/*.test.mts"` — new tests FAIL; existing `handler.test.mts` PASS.
- [ ] **Step 3: Implement** per design D4: `stop()` keeps root/background/`stops.length` guards, loads rules once, splits them by predicate; whenever a conductor rule exists, read the mark exactly once with `readRunMark(ctx.repoRoot)` before the lock (a `StopError` propagates) and pass it into `stopWrite`; the unlocked peek then returns `null` when neither (armed && finalize rules) nor (mark?.handoff === null); `stopWrite` builds parts in predicate name order, returns `null` with no parts, else writes all `add`s and returns `{block: parts.map(p => p.text).join('\n\n'), release}` where the release removes `parts.flatMap(p => p.ids)`. Run records cap at 40 like `STOP_CAP`. Expired and lost-lock checks unchanged.
- [ ] **Step 4: Run** `node scripts/unit-tests.mts "src/hooked-rules/**/*.test.mts"` and `pnpm exec biome check src/hooked-rules` — PASS, no complexity errors.
- [ ] **Step 5: Integration** — in `tests/integrations/hooked-rules/worktree.test.mts`, following its `createRuntime({ repoRoot, host, handlers: [h] })` + `linkedWorktree` pattern (commit the rule file into the `tempRepo` before `linkedWorktree`, since the worktree loads rules from its own checkout; pass the conductor config to the runtime as the existing tests pass theirs), add `conductor run mark in a linked worktree blocks once`: write the mark at `join(resolve(wt.dir, wt.git('rev-parse','--git-dir').trim()), 'agent-harness', 'conductor-run.json')`, dispatch two `turn.end`s from that worktree → first blocks with the conductor line, second passes; rewrite as a new phase with `handoff:'plan-reported'` → passes. Also: `a sibling worktree's open mark does not hold the main checkout` — with the worktree's mark open, a `turn.end` at `main.dir` passes; and `a FIFO at the mark path fails open` — `mkfifo` at the mark path (skip with `t.skip` when `mkfifo` is missing, as `stops.test.mts` does: `execFileSync('mkfifo', …)` in `try`, `t.skip('mkfifo is not available'); return;` in `catch`) → the dispatch gives the handler's failure notice and no block. Run `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test tests/integrations/hooked-rules/worktree.test.mts` — PASS.
- [ ] **Sync:** `pnpm run harness:update`; include the regenerated files in the commit.
- [ ] **Step 6: Commit** `feat(hooked-rules): hold a conductor run's turn until hand-off`.

### Task 5: Conductor instructions carry the review lines

**Files:**
- Modify: `skills/project-conductor/references/run-github.md` (§ Instructions ~1191–1235; the Claim launch step ~821 and Switch apply step ~1089 if they list placeholders)

- [ ] **Step 1:** In both texts insert after `Conductor thread: <conductor id>`:
  ```text
  Review model: <review cell>
  Review rounds: <review rounds>
  ```
  and in the section intro define: `<review cell>` is `.model.review` of `<work>/settings.json` as written, or `none` when it is null; `<review rounds>` is `.reviewRounds`. Add one sentence: "The wake copies both and resolves nothing; never resolve review."
- [ ] **Step 2:** `grep -n "Review model\|Review rounds" skills/project-conductor/references/run-github.md` shows 2 lines in each text plus the definitions. `node scripts/skills.mts validate` passes.
- [ ] **Step 3: Commit** `feat(project-conductor): pass the review settings to the task thread`.

### Task 6: `task-run` trimmed to the handshake

**Files:**
- Modify: `skills/task-run/SKILL.md`

- [ ] **Step 1:** Fields table: add `Review model` (start yes, apply yes — "the review cell as written, or `none`") and `Review rounds` (yes, yes).
- [ ] **Step 2:** Rules: delete "The repository's process decides" (every owner stop); keep One branch, Trusted input, One task one pull request, Work that does not fit, Only the report line, English; keep "Stop for the owner in this thread" and append: "While you wait, record no hand-off: end the turn; the reminder blocks at most once per phase." (the `waiting` writer belongs to task `…/2`). Add rule **"The schema decides."** — "Plan and implement by the schema's steps (`openspec instructions <step> --change <name>`) and `openspec/decision-policy.md`. In a conductor run the task file is brainstorming's design approval: ask nothing it settles."
- [ ] **Step 3:** New section **Run mark** with the path, the field list from the contract, "only this skill writes it", and two commands:
  ```bash
  mark="$(git rev-parse --git-dir)/agent-harness/conductor-run.json"; mkdir -p "$(dirname "$mark")"
  jq -n --arg issue '<Issue>' --arg key '<Launch key>' --arg thread '<Conductor thread>' --arg phase <plan|implement> \
    --arg model '<Review model>' --argjson rounds <Review rounds> \
    '{issue: $issue, launchKey: $key,
      attempt: (($key | capture("attempt (?<n>[0-9]+)$").n | tonumber) // error("launch key has no attempt")),
      conductorThread: $thread, phase: $phase, reviewModel: (if $model == "none" then null else $model end),
      reviewRounds: $rounds, handoff: null, question: null}' > "$mark.tmp" && mv "$mark.tmp" "$mark"
  ```
  ```bash
  jq --arg h <plan-reported|pr-armed> '.handoff = $h' "$mark" > "$mark.tmp" && mv "$mark.tmp" "$mark"
  ```
  Plus: "A hand-started session writes no mark. Delete the file to end a run by hand."
- [ ] **Step 4:** Start instruction steps: after step 1 (check), "Write the run mark with phase `plan`"; step 4 Plan becomes "Plan by the schema (rule The schema decides) up to its plan step, which hands off to the phase report. Do not implement."; after the report step, "Record `handoff: plan-reported`", then end the turn. Apply steps: after step 2, "Write the run mark with phase `implement`"; step 4 "Implement by the schema's apply, verify and finalize steps"; step 5 is replaced: "Follow the schema's ship flow (Work that does not fit first, then `Closes <owner>/<repo>#<n>` and the task's PR report) until the pull request is ready and auto-merge is armed, or the flow reports it cannot be armed. Then record `handoff: pr-armed` and end the turn; care after that is not part of this version." Delete "up to the pull request being ready for review", "Never merge it" and "archive nothing beyond…". Remove "with every owner stop" and any restated schema step; keep the Spec references line of each section, renaming "Plan with today's stops" to "Plan and implement by the schema and the decision policy; Run mark; Hand-offs recorded in the mark".
- [ ] **Step 5:** Verify: `grep -n "every owner stop\|Never merge" skills/task-run/SKILL.md` prints nothing, and no step tells the thread to write `waiting`; in a scratch git repo, the mark command with `o/r#38 attempt 1`, `a/b#high`, `5` gives a mark for which `jq -e '.attempt == 1 and .reviewModel == "a/b#high" and .reviewRounds == 5 and .handoff == null and .phase == "plan"'` succeeds, with `none` gives `jq -e '.reviewModel == null'`, and with launch key `o/r#38` exits non-zero and leaves no mark; `grep -c "decision-policy.md\|design approval\|conductor-run.json" skills/task-run/SKILL.md` ≥ 3; the phase report JSON block is byte-identical to before (`git diff` shows no change inside it); `node scripts/skills.mts validate` passes.
- [ ] **Step 6: Commit** `feat(task-run): keep only the run handshake`.

### Task 7: Hooked-rules docs and release

**Files:**
- Modify: `skills/agent-harness-hooked-rules/SKILL.md` (frontmatter table row for `stops` ~line 64, Stop table ~line 94, new section after "Stop reminder" ~line 230, config section ~262–290)
- Modify: `src/hooked-rules/tool.json` (`0.5.0` → `0.6.0`), `tests/integrations/hooked-rules/cli.test.mts` (version pins)
- Generated: `skills/agent-harness-hooked-rules/assets/hooked-rules/**`, `.agents/harness/**`, harness lock

- [ ] **Step 1:** Docs: the `stops` row names both predicates; the Stop moment row adds "or the worktree's run mark has an open phase"; new section **Conductor phase stop** (mark path and validity rules, once per `launchKey`+`phase`, no arming, main context / no background, joined block in predicate name order, release, a bad mark fails open with the notice, only the event checkout's mark); the config example `{"stops": ["conductor-phase-open", "superspec-finalize-pending"]}` with "switch on `conductor-phase-open` only where `task-run` runs"; an example rule file:
  ```markdown
  ---
  pointer: "In a conductor run, hand off the phase before you stop; see task-run."
  stops: ["conductor-phase-open"]
  ---

  This worktree is a conductor run. Before you end the turn, finish the phase by the schema, or record the hand-off in the run mark as `task-run` says.
  ```
  saved as `.agents/hooked-rules/repo-conductor-run.md` in the adopting repo (not here).
- [ ] **Step 2:** Bump `tool.json`; change the `0.5.0` pins in `tests/integrations/hooked-rules/cli.test.mts` (lines ~69, 119, 122–128, 134, including the `install 0\.5\.0` regex and the test title) to `0.6.0`, as #114 did; run `pnpm run harness:update`. Check `git diff --stat .agents/harness.json` is empty and `ls .agents/hooked-rules/repo-conductor-run.md` fails.
- [ ] **Step 3:** README/skill descriptions: `grep -n "task-run\|hooked-rules" README.md`; edit only a sentence now wrong.
- [ ] **Step 4:** Run `pnpm run check`, `node scripts/skills.mts validate`, `claude plugin validate .`, `openspec validate hold-conductor-run-turn` — all exit 0.
- [ ] **Step 5:** Rewrite the `## Purpose` of `openspec/specs/task-run-thread/spec.md` now (tasks.md 5.2): replace "up to a pull request ready for review, and never merges" with "through the schema's ship flow until its pull request is ready with auto-merge armed, and does no pull request care after that". Sync leaves Purpose untouched, so this edit survives archive.
- [ ] **Step 6:** For the PR description (finalize): list under "Anything that differs from this task" the `cli.test.mts` version-pin update, and copy every "Decided without you" entry.
- [ ] **Step 7: Commit** `feat(hooked-rules): document conductor-phase-open and release 0.6.0`; then `pnpm run harness:update && git status --porcelain` prints nothing.
